// The LAN listener is a photo mailbox, not an interface to the WhatsApp engine.
// Existing two-sided clients retain their legacy flow. A private invitation
// requires phone confirmation and cannot use the legacy approval path.
package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image/jpeg"
	"io"
	"log"
	"math/big"
	"net"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"rsc.io/qr"
)

type dict map[string]any

const maxPhoto = 4 << 20

var unavailable = dict{"error": "unavailable"}

type pairing struct {
	Members                            []member
	ResetLink                          string `json:",omitempty"`
	SnapshotGrant                      string `json:",omitempty"`
	SnapshotBlocked                    bool   `json:",omitempty"`
	ArchiveKey                         []byte `json:",omitempty"`
	Organize                           bool
	Cert, Private                      []byte
	Address, Name, DeviceHash, Account string
	Internet                           bool
}
type photo struct {
	data    []byte
	id      string
	expires time.Time
}
type mailbox struct {
	host     report
	hostSeen int64
	vault
	offer              identityOffer
	personal           personalApproval
	grantEpoch         uint64
	resetLease         string
	snapshot           inboxSnapshot
	relay              phoneRelay
	setup              replySetup
	photos             phonePhotos
	archive            *phoneArchive
	linkKey            cipher.AEAD
	mu                 sync.Mutex
	state              pairing
	file               string
	server             *http.Server
	timer              *time.Timer
	pending, code      string
	pendingBrowser     bool
	quick              *quickInvitation
	pairedAt           time.Time
	approved           bool
	until, lastSeen    time.Time
	incoming, outgoing photo
}

var linkAAD = []byte("Genie/Mac/linked-device/v2")

func (m *mailbox) save(p pairing) error {
	if m.linkKey == nil {
		return errors.New("locked")
	}
	b, err := json.Marshal(p)
	if err != nil {
		return err
	}
	nonce := make([]byte, m.linkKey.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return err
	}
	enc := m.linkKey.Seal(nonce, nonce, b, linkAAD)
	return atomicWrite(m.file, append([]byte("GL2"), enc...))
}
func (m *mailbox) guardLink(raw []byte) bool {
	if len(raw) != 32 {
		return false
	}
	if m.linkKey != nil {
		return true
	}
	block, err := aes.NewCipher(raw)
	if err != nil {
		return false
	}
	key, err := cipher.NewGCM(block)
	if err != nil {
		return false
	}
	b, e := os.ReadFile(m.file)
	if os.IsNotExist(e) {
		m.linkKey = key
		return true
	}
	if e != nil || len(b) > maxSettings || len(b) < 3+key.NonceSize() {
		return false
	}
	legacy := b[0] == '{'
	if !legacy {
		if string(b[:3]) != "GL2" {
			return false
		}
		n := 3 + key.NonceSize()
		b, e = key.Open(nil, b[3:n], b[n:], linkAAD)
		if e != nil {
			return false
		}
	}
	var p pairing
	if json.Unmarshal(b, &p) != nil || (legacy && len(p.Members) > 0) {
		return false
	}
	migrate := len(p.Members) == 0
	if migrate {
		// A legacy record cannot authorize inbox replication.
		p.resetSnapshot()
	}
	if !p.migrate() {
		return false
	}
	if p.Internet {
		if legacy || !validEndpoint(p.Address) || len(p.Private) != 32 {
			return false
		}
		m.linkKey = key
		if migrate && m.save(p) != nil {
			m.linkKey = nil
			return false
		}
		m.state = p
		return true
	}
	host, port, err := net.SplitHostPort(p.Address)
	ip := net.ParseIP(host)
	if err != nil || port == "" || ip.To4() == nil || !(ip.IsPrivate() || ip.IsLoopback()) {
		return false
	}
	m.linkKey = key
	if legacy {
		p.Account, p.Organize = "", false
	}
	if legacy || migrate {
		if m.save(p) != nil {
			m.linkKey = nil
			return false
		}
	}
	m.state = p
	_ = m.listen()
	return true
}
func hash(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }
func fresh(addr string) (pairing, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return pairing{}, err
	}
	secret, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return pairing{}, err
	}
	serial, e := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	if e != nil {
		return pairing{}, e
	}
	leaf := x509.Certificate{Subject: pkix.Name{CommonName: "Genie for Mac"}, SerialNumber: serial, NotBefore: time.Now().Add(-5 * time.Minute), NotAfter: time.Now().AddDate(1, 0, 0), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}, IPAddresses: []net.IP{net.ParseIP(addr)}}
	der, e := x509.CreateCertificate(rand.Reader, &leaf, &leaf, &key.PublicKey, key)
	return pairing{Address: net.JoinHostPort(addr, "0"), Cert: der, Private: secret}, e
}
func (m *mailbox) listen() error {
	key, e := x509.ParsePKCS8PrivateKey(m.state.Private)
	if e != nil {
		return e
	}
	listener, e := net.Listen("tcp4", m.state.Address)
	if e != nil {
		return e
	}
	m.state.Address = listener.Addr().String()
	tlsConfig := &tls.Config{MinVersion: tls.VersionTLS13, Certificates: []tls.Certificate{{Certificate: [][]byte{m.state.Cert}, PrivateKey: key}}}
	srv := &http.Server{Handler: m, MaxHeaderBytes: 4096, ReadHeaderTimeout: 4 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 22 * time.Second, IdleTimeout: 10 * time.Second, ErrorLog: log.New(io.Discard, "", 0)}
	m.server = srv
	go srv.Serve(tls.NewListener(listener, tlsConfig))
	return nil
}
func (m *mailbox) stop() {
	m.cancelInvitation()
	if m.server != nil {
		_ = m.server.Close()
		m.server = nil
	}
	m.grantEpoch++
	m.closeArchive(false)
	m.state = pairing{}
	m.clearPrimary()
}
func localIP() string {
	interfaces, _ := net.Interfaces()
	for _, i := range interfaces {
		if i.Flags&net.FlagUp == 0 || !strings.HasPrefix(i.Name, "en") {
			continue
		}
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			ip, _, _ := net.ParseCIDR(a.String())
			if ip.To4() != nil && ip.IsPrivate() {
				return ip.String()
			}
		}
	}
	return ""
}
func (m *mailbox) start(ip string) dict {
	return m.startLAN(ip, false, false)
}
func (m *mailbox) startLAN(ip string, quick, personal bool) dict {
	if ip == "" || m.state.linked() || m.linkKey == nil {
		return unavailable
	}
	m.stop()
	p, err := fresh(ip)
	if err != nil {
		return unavailable
	}
	m.state = p
	if m.listen() != nil {
		m.stop()
		return unavailable
	}
	if quick {
		return m.issueQuick(personal, false, false)
	}
	uri := "genie-mac://connect/v1/" + strings.ReplaceAll(m.state.Address, ":", "/") + "/" + hash(p.Cert)
	return m.showCode(uri)
}
func (m *mailbox) showCode(uri string) dict {
	qrCode, e := qr.Encode(uri, qr.M)
	if e != nil {
		if !m.state.linked() {
			m.stop()
		} else {
			m.cancelInvitation()
		}
		return unavailable
	}
	m.until = time.Now().Add(2 * time.Minute)
	deadline := m.until
	m.timer = time.AfterFunc(2*time.Minute, func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		if m.until.Equal(deadline) {
			if m.state.linked() {
				m.cancelInvitation()
			} else {
				m.stop()
			}
		}
	})
	return dict{"qr": qrCode.PNG(), "quickRemainingMs": m.remaining(time.Now())}
}
func (m *mailbox) workerCommand(in input) dict {
	op, id, data := in.Op, in.ID, in.Bytes
	m.mu.Lock()
	defer m.mu.Unlock()
	now := time.Now()
	var conflicts []string
	switch op {
	case "phone.portraitQuery", "phone.portraitRead":
		return m.portraitCommand(in, now)
	case "phone.photoQuery", "phone.photoRead", "phone.photoCancel":
		return m.photoCommand(in)
	case "phone.requestReplies":
		if !m.offerSetup(in, now) {
			return unavailable
		}
	case "phone.relaySend":
		if !m.queueReply(in) {
			return unavailable
		}
	case "phone.resetLink":
		if !m.resetPrimary(id, string(data)) {
			return unavailable
		}
	case "phone.snapshotOn":
		if id == "" || id != m.state.androidID() || !m.allowSnapshot(true, false) {
			return unavailable
		}
	case "phone.snapshotOff":
		if (id != "" && id != m.state.androidID()) || !m.allowSnapshot(false, false) {
			return unavailable
		}
	case "phone.snapshotRead":
		if id == "" || id != m.state.SnapshotGrant || m.state.androidID() == "" || m.snapshot.rev == "" {
			return unavailable
		}
		return dict{"snapshotGrant": id, "snapshotRev": m.snapshot.rev, "bytes": m.snapshot.raw}
	case "phone.directory":
		if !m.registerHost(data) {
			return unavailable
		}
	case "phone.add":
		return m.invite()
	case "phone.addQuick", "phone.addBrowserQuick":
		if in.Text != "" {
			return unavailable
		}
		return m.issueQuick(false, op == "phone.addBrowserQuick", true)
	case "phone.primary", "phone.revoke":
		if !m.changeMember(id, op == "phone.primary") {
			return unavailable
		}
	case "phone.guard":
		if !m.guardLink(data) {
			return unavailable
		}
	case "phone.unlock":
		if !m.unlock(data) {
			return unavailable
		}
	case "phone.recover":
		if !m.recoverAccount(data) {
			return unavailable
		}
	case "phone.adopt":
		if !m.adopt(id) {
			return unavailable
		}
	case "phone.create":
		if !m.create(data) {
			return unavailable
		}
	case "phone.organize", "phone.basic":
		if !m.shared() || id != m.user.ID {
			return unavailable
		}
		next := m.state
		next.Organize = op == "phone.organize"
		if m.save(next) != nil {
			return unavailable
		}
		m.state = next
		m.grantEpoch++
	case "phone.share", "phone.pause":
		if op == "phone.share" && id == "" {
			return unavailable
		}
		if op == "phone.pause" {
			if m.personal.digest != "" && !m.shared() {
				m.personal = personalApproval{}
				break
			}
			id = ""
		}
		if !m.grant(id) {
			return unavailable
		}
		m.grantEpoch++
	case "phone.edit":
		e, ok := parseEdit(data)
		if !ok {
			return unavailable
		}
		if conflicts, ok = m.update(e); !ok {
			return unavailable
		}
	case "phone.internet", "phone.internetQuick", "phone.internetBrowserQuick":
		quick := op != "phone.internet"
		browser := op == "phone.internetBrowserQuick"
		if quick && in.Text != "" && (in.Text != "personal" || browser) {
			return unavailable
		}
		if !validEndpoint(id) || len(data) != 32 || m.linkKey == nil || m.state.linked() {
			return unavailable
		}
		m.stop()
		m.state = pairing{Internet: true, Address: id, Private: bytes.Clone(data)}
		if quick {
			return m.issueQuick(in.Text == "personal", browser, false)
		}
		return m.showCode("genie-mac://connect/v2/" + id)
	case "phone.startQuick":
		if in.Text != "" && in.Text != "personal" {
			return unavailable
		}
		return m.startLAN(localIP(), true, in.Text == "personal")
	case "phone.start":
		return m.start(localIP())
	case "phone.cancel":
		if m.state.linked() {
			m.cancelInvitation()
		} else {
			m.stop()
		}
	case "phone.approve", "phone.approvePersonal":
		if m.quick != nil || m.pending == "" || m.remaining(now) == 0 || id != m.code {
			return unavailable
		}
		// Repeated taps or a retry cannot alter the original choice.
		if op == "phone.approvePersonal" && m.personalReady(now) && m.key != nil {
			m.personal = personalApproval{m.pending, m.until}
		}
		m.approved = true
	case "phone.unlink":
		if e := os.Remove(m.file); e != nil && !os.IsNotExist(e) {
			return unavailable
		}
		m.discardArchive()
		m.stop()
	case "phone.retry":
		if !m.state.Internet && m.state.linked() && m.server == nil && m.listen() != nil {
			return unavailable
		}
	case "phone.send":
		if m.state.ResetLink != "" || (m.server == nil && !m.state.Internet) || m.state.DeviceHash == "" || !validJPEG(data) {
			return unavailable
		}
		if now.Before(m.outgoing.expires) {
			return dict{"error": "pending"}
		}
		m.outgoing = makePhoto(data)
	case "phone.receive":
		if now.Before(m.incoming.expires) && m.incoming.id == id {
			out := dict{"bytes": m.incoming.data}
			m.incoming = photo{}
			return out
		}
		return unavailable
	}
	if !now.Before(m.outgoing.expires) {
		m.outgoing = photo{}
	}
	if !now.Before(m.incoming.expires) {
		m.incoming = photo{}
	}
	response := dict{"organize": m.shared() && m.state.Organize, "internet": m.state.Internet, "genieProfile": m.user, "conflicts": conflicts, "sharing": m.shared(), "lastSync": m.lastSync, "paired": m.state.linked(), "hasPrimary": m.state.DeviceHash != "", "adding": m.state.linked() && now.Before(m.until), "devices": m.roster(true), "profile": m.state.Name, "active": m.server != nil || m.state.Internet, "online": now.Sub(m.lastSeen) < 25*time.Second, "code": m.code, "approved": m.approved, "incoming": m.incoming.id, "queued": m.outgoing.id != ""}
	if !m.pairedAt.IsZero() {
		response["pairElapsedMs"] = now.Sub(m.pairedAt).Milliseconds()
	}

	response["resetPending"] = m.state.ResetLink != ""
	response["resetSupported"] = m.resetLease != ""
	if m.resetLease != "" {
		response["resetLease"] = m.resetLease
	}
	response["personalReady"] = m.quick == nil && m.personalReady(now)
	response["personalPending"] = m.personalPending(now)
	response["snapshotBlocked"] = m.state.SnapshotBlocked
	if m.state.SnapshotGrant != "" && m.state.androidID() != "" {
		response["snapshotGrant"] = m.state.SnapshotGrant
		m.archiveStatus(response)
		if m.snapshot.rev != "" {
			response["snapshotRev"] = m.snapshot.rev
		}
	}
	m.relayStatus(response)
	if response["relayReady"] == true {
		m.setup = replySetup{}
	}
	if status := m.pendingSetup(now); status != "" {
		response["replySetup"] = status
	}
	m.photoStatus(response)
	if now.Before(m.offer.expires) && m.user == nil {
		response["offer"] = dict{"id": m.offer.id, "name": m.offer.name, "ticket": m.offer.ticket}
	} else {
		m.offer = identityOffer{}
	}
	// The endpoint key can only leave via the trusted local worker pipe during startup.
	if op == "phone.guard" && m.state.Internet {
		response["bytes"] = m.state.Private
	}
	if left := m.remaining(time.Now()); left > 0 {
		response["quickRemainingMs"] = left
		response["quickActive"] = m.quick != nil
	} else {
		response["quickActive"] = false
		response["adding"] = false
	}
	return response
}
func makePhoto(data []byte) photo {
	var id [16]byte
	rand.Read(id[:])
	return photo{data, hex.EncodeToString(id[:]), time.Now().Add(2 * time.Minute)}
}
func validJPEG(b []byte) bool {
	if len(b) > maxPhoto {
		return false
	}
	cfg, e := jpeg.DecodeConfig(bytes.NewReader(b))
	return e == nil && cfg.Width > 0 && cfg.Height > 0 && cfg.Width <= 2560 && cfg.Height <= 2560
}
func (m *mailbox) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	deny := func() { w.WriteHeader(http.StatusForbidden) }
	if r.TLS == nil || r.Method != "POST" || r.Header.Get("Origin") != "" || r.URL.RawQuery != "" {
		deny()
		return
	}
	auth := r.Header.Get("Authorization")
	if len(auth) != 71 || !strings.HasPrefix(auth, "Bearer ") {
		deny()
		return
	}
	token, e := hex.DecodeString(auth[7:])
	if e != nil {
		deny()
		return
	}
	digest := hash(token)
	m.mu.Lock()
	defer m.mu.Unlock()
	if r.Host != m.state.Address || m.server == nil || m.state.Internet {
		deny()
		return
	}
	m.exchange(w, r, digest, false)
}

// Called with the mailbox locked. Peer identity comes from the verified transport.
func (m *mailbox) exchange(w http.ResponseWriter, r *http.Request, digest string, browser bool) {
	deny := func() { w.WriteHeader(http.StatusForbidden) }
	idx := m.state.position(digest)
	primary := subtle.ConstantTimeCompare([]byte(m.state.DeviceHash), []byte(digest)) == 1
	// Bind the enrollment challenge, confirmation and every subsequent
	// request to the ALPN selected by the trusted endpoint. User-supplied
	// device metadata can never upgrade a browser to a native account peer.
	if idx >= 0 && m.state.Members[idx].Browser != browser || browser && primary {
		deny()
		return
	}
	if idx < 0 && !primary {
		if m.quick != nil && browser != m.quick.browser || m.remaining(time.Now()) == 0 || m.pending != "" && (m.pending != digest || m.pendingBrowser != browser) {
			deny()
			return
		}
		switch r.URL.Path {
		case "/request":
			if m.pending == "" {
				n, e := rand.Int(rand.Reader, big.NewInt(1000000))
				if e != nil {
					deny()
					return
				}
				m.pending = digest
				m.pendingBrowser = browser
				m.code = fmt.Sprintf("%06d", n)
			}
			io.WriteString(w, m.code)
		case "/confirm-v3":
			if m.quick == nil || m.state.Internet || browser || r.ContentLength < 75 || r.ContentLength > 240 {
				deny()
				return
			}
			invite := m.quick
			m.mu.Unlock()
			b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 240))
			m.mu.Lock()
			if err != nil || int64(len(b)) != r.ContentLength || invite != m.quick || !m.confirmQuick(digest, b, false) {
				deny()
				return
			}
			io.WriteString(w, "linked")
		case "/confirm":
			if !m.approved || m.pending != digest {
				deny()
				return
			}
			if r.ContentLength <= 0 || r.ContentLength > 160 {
				deny()
				return
			}
			deadline := m.until
			m.mu.Unlock()
			b, e := io.ReadAll(http.MaxBytesReader(w, r.Body, 160))
			m.mu.Lock()
			if e != nil || !m.until.Equal(deadline) || m.quick != nil || !m.approved || !m.finishPair(digest, b, browser, m.personal.digest == digest && time.Now().Before(m.personal.until), browser) {
				deny()
				return
			}
			io.WriteString(w, "linked")
		default:
			deny()
		}
		return
	}
	if primary && m.state.ResetLink != "" && r.URL.Path != "/directory" && r.URL.Path != "/unlink" && r.URL.Path != "/reset-ack" {
		w.WriteHeader(http.StatusPreconditionFailed)
		return
	}
	if primary {
		m.lastSeen = time.Now()
	}
	if idx >= 0 && !m.state.Members[idx].Published {
		m.state.Members[idx].Seen = time.Now().UnixMilli()
	}
	switch r.URL.Path {
	case "/directory":
		m.directory(w, r, digest)
		return
	case "/unlink":
		if idx < 0 || !m.changeMember(m.state.Members[idx].Summary.ID, false) {
			deny()
			return
		}
		w.WriteHeader(204)
		return
	case "/confirm":
		io.WriteString(w, "linked")
		return
	}
	if !primary {
		switch r.URL.Path {
		case "/pull":
			w.WriteHeader(204)
		case "/reply-setup", "/snapshot", "/snapshot-stop", "/snapshot-enable", "/archive", "/archive-progress", "/personal", "/reset-ack", "/relay-pull", "/relay-result", "/relay-stop", "/photo-pull", "/photo-result", "/photo-stop", "/media-pull", "/media-result", "/media-stop":
			w.WriteHeader(http.StatusPreconditionFailed)
		default:
			deny()
		}
		return
	}
	switch r.URL.Path {
	case "/photo-pull", "/photo-result", "/photo-stop", "/media-pull", "/media-result", "/media-stop":
		m.photoRequest(w, r, digest)
	case "/reply-setup":
		m.readSetup(w, r)
	case "/relay-pull", "/relay-result", "/relay-stop":
		m.relayRequest(w, r, digest)
	case "/snapshot", "/snapshot-stop", "/snapshot-enable":
		m.syncSnapshot(w, r, digest)
	case "/archive", "/archive-progress":
		m.syncArchive(w, r, digest)
	case "/reset-ack":
		m.finishReset(w, r, digest)
	case "/personal":
		m.acceptPersonal(w, r, digest)
	case "/offer":
		m.propose(w, r, digest)
	case "/options":
		if !m.shared() {
			deny()
			return
		}
		if m.state.Organize {
			io.WriteString(w, "inbox")
		} else {
			io.WriteString(w, "basic")
		}
	case "/sync", "/inbox":
		m.syncAccount(w, r, digest)
	case "/push":
		epoch := m.grantEpoch
		m.mu.Unlock()
		data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPhoto))
		m.mu.Lock()
		if err != nil || epoch != m.grantEpoch || m.state.DeviceHash != digest || !validJPEG(data) {
			deny()
			return
		}
		if time.Now().Before(m.incoming.expires) {
			w.WriteHeader(409)
			return
		}
		m.incoming = makePhoto(data)
		w.WriteHeader(204)
	case "/pull":
		item := m.outgoing
		if !time.Now().Before(item.expires) {
			w.WriteHeader(204)
			return
		}
		w.Header().Set("X-Genie-Photo", item.id)
		w.Header().Set("Content-Type", "image/jpeg")
		m.mu.Unlock()
		_, _ = w.Write(item.data)
		m.mu.Lock()
	case "/ack":
		if m.outgoing.id == "" || r.Header.Get("X-Genie-Photo") != m.outgoing.id {
			deny()
			return
		}
		m.outgoing = photo{}
		w.WriteHeader(204)
	default:
		deny()
	}
}

// finishPair runs under the transport lock after the corresponding approval.
// Only a successful durable write consumes the invitation and starts timing.
func (m *mailbox) finishPair(digest string, label []byte, browser, personal, directoryOnly bool) bool {
	name := strings.TrimSpace(string(label))
	if !utf8.Valid(label) || len([]rune(name)) > 48 || name == "" || strings.IndexFunc(name, func(r rune) bool { return unicode.IsControl(r) || unicode.Is(unicode.Cf, r) }) != -1 || m.pending != digest || m.pendingBrowser != browser || m.remaining(time.Now()) == 0 {
		return false
	}
	p := m.state
	if len(p.Members) >= maxMembers {
		return false
	}
	if p.DeviceHash == "" && !browser && !directoryOnly {
		p.DeviceHash = digest
		p.Name = name
	}
	entry := newMember(digest, name, time.Now().UnixMilli())
	entry.DirectoryOnly = directoryOnly
	if browser {
		entry.Browser = true
		entry.Summary.Kind = "web"
	}
	p.Members = append(slices.Clone(p.Members), entry)
	if m.save(p) != nil {
		return false
	}
	now := time.Now()
	m.state = p
	m.cancelInvitation()
	if digest == m.state.DeviceHash {
		m.lastSeen, m.pairedAt = now, now
		if personal && m.key != nil && m.state.androidID() != "" && m.vacant() {
			m.personal = personalApproval{digest, now.Add(2 * time.Minute)}
		}
	}
	return true
}
