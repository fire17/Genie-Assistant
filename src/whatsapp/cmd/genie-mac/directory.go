// Each link is authenticated by its existing transport identity. A display ID
// is only a label, never a credential. Directory entries are not account grants.
package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

const maxReport = 16 << 10
const maxMembers = 16

type service struct {
	ID      string `json:"id"`
	State   string `json:"state"`
	Account string `json:"account,omitempty"`
}
type report struct {
	ID             string    `json:"id"`
	Kind           string    `json:"kind"`
	Name           string    `json:"name"`
	Services       []service `json:"services"`
	ResetSupported bool      `json:"resetSupported,omitempty"`
}
type directoryRow struct {
	report
	LastSeen      int64 `json:"lastSeen"`
	Primary       bool  `json:"primary"`
	Browser       bool  `json:"browser,omitempty"`
	DirectoryOnly bool  `json:"directoryOnly,omitempty"`
}

// Never serialize a member over either wire. Only directoryRow is public.
type member struct {
	Digest        string
	Label         string
	Published     bool
	Browser       bool
	DirectoryOnly bool `json:",omitempty"`
	Summary       report
	Seen          int64
	savedAt       int64
}

var deviceID = regexp.MustCompile("^[a-f0-9]{32}$")
var serviceID = regexp.MustCompile("^[a-z][a-z0-9_-]{0,23}$")

// Account labels are localized aliases, never an address, account identifier or free text.
var accountAlias = regexp.MustCompile(`^(Personal|Work|Account [1-9][0-9]?|אישי|עבודה|חשבון [1-9][0-9]?)$`)

func parseReport(raw []byte) (report, bool) {
	var d report
	if len(raw) > maxReport || !utf8.Valid(raw) {
		return d, false
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if dec.Decode(&d) != nil || dec.Decode(&struct{}{}) != io.EOF || !deviceID.MatchString(d.ID) ||
		!slices.Contains([]string{"mac", "android", "iphone", "web"}, d.Kind) || !boundedText(d.Name, 48) ||
		strings.Contains(d.Name, "@") || d.Services == nil || len(d.Services) > 32 {
		return d, false
	}
	seen := map[[2]string]bool{}
	for _, s := range d.Services {
		key := [2]string{s.ID, s.Account}
		if !serviceID.MatchString(s.ID) || seen[key] ||
			!slices.Contains([]string{"active", "syncing", "action", "paused", "offline", "dependent"}, s.State) ||
			s.Account != "" && !accountAlias.MatchString(s.Account) {
			return d, false
		}
		seen[key] = true
	}
	return d, true
}

func newMember(digest, name string, seen int64) member {
	var id [16]byte
	rand.Read(id[:])
	return member{Digest: digest, Label: name, Seen: seen, Summary: report{ID: hex.EncodeToString(id[:]), Kind: "android", Name: name, Services: []service{}}}
}
func (p pairing) linked() bool { return len(p.Members) > 0 || p.DeviceHash != "" }
func (p pairing) position(digest string) int {
	return slices.IndexFunc(p.Members, func(d member) bool { return subtle.ConstantTimeCompare([]byte(d.Digest), []byte(digest)) == 1 })
}
func (p pairing) byID(id string) int {
	return slices.IndexFunc(p.Members, func(d member) bool { return d.Summary.ID == id })
}
func (p *pairing) migrate() bool {
	if len(p.Members) == 0 && validEndpoint(p.DeviceHash) {
		p.Members = []member{newMember(p.DeviceHash, p.Name, 0)}
	}
	if len(p.Members) == 0 || len(p.Members) > maxMembers {
		return false
	}
	for i, d := range p.Members {
		if d.DirectoryOnly && d.Digest == p.DeviceHash || d.Browser && (!p.Internet || d.Digest == p.DeviceHash || !browserKind(d.Summary.Kind)) {
			return false
		}
		if !validEndpoint(d.Digest) || !deviceID.MatchString(d.Summary.ID) || p.byID(d.Summary.ID) != i || p.position(d.Digest) != i {
			return false
		}
	}
	if len(p.ArchiveKey) != 0 && (len(p.ArchiveKey) != 32 || p.SnapshotGrant == "") {
		return false
	}
	if p.SnapshotGrant != "" && (!deviceID.MatchString(p.SnapshotGrant) || p.androidID() == "" || p.SnapshotBlocked) {
		return false
	}
	if p.ResetLink != "" && (!deviceID.MatchString(p.ResetLink) || p.androidID() == "" || p.SnapshotGrant != "" || !p.SnapshotBlocked || p.Account != "" || p.Organize) {
		return false
	}
	if p.DeviceHash == "" {
		return p.Account == "" && !p.Organize
	}
	return p.position(p.DeviceHash) >= 0
}
func browserKind(kind string) bool { return kind == "web" || kind == "iphone" }
func (m *mailbox) roster(local bool) []directoryRow {
	rows := []directoryRow{}
	if m.host.ID != "" {
		rows = append(rows, directoryRow{report: m.host, LastSeen: m.hostSeen})
	}
	for _, d := range m.state.Members {
		if local || d.Published {
			rows = append(rows, directoryRow{report: d.Summary, LastSeen: d.Seen, Primary: d.Digest == m.state.DeviceHash, Browser: d.Browser, DirectoryOnly: local && d.DirectoryOnly})
		}
	}
	return rows
}
func (m *mailbox) registerHost(raw []byte) bool {
	d, ok := parseReport(raw)
	if !ok || d.ResetSupported || d.Kind != "mac" || m.state.byID(d.ID) >= 0 || m.host.ID != "" && m.host.ID != d.ID {
		return false
	}
	m.host = d
	m.hostSeen = time.Now().UnixMilli()
	return true
}

// Registering is opt-in on both ends. An older paired phone remains visible
// to the local operator only until it opts in to sending a device report.
func (m *mailbox) directory(w http.ResponseWriter, r *http.Request, digest string) {
	if m.host.ID == "" {
		w.WriteHeader(412)
		return
	}
	if r.ContentLength < 1 || r.ContentLength > maxReport {
		w.WriteHeader(400)
		return
	}
	epoch := m.grantEpoch
	m.mu.Unlock()
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxReport))
	d, ok := parseReport(raw)
	m.mu.Lock()
	i := m.state.position(digest)
	if i >= 0 && epoch != m.grantEpoch && m.state.DeviceHash == digest && m.state.ResetLink != "" {
		// A reset arrived while reading this still-authenticated report.
		// Prompt a fresh report rather than reporting the peer revoked.
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	if i < 0 || epoch != m.grantEpoch {
		w.WriteHeader(403)
		return
	}
	if err != nil || !ok {
		w.WriteHeader(400)
		return
	}
	p := m.state
	cur := p.Members[i]
	if cur.Browser && !browserKind(d.Kind) || !cur.Browser && d.Kind == "web" {
		w.WriteHeader(400)
		return
	}
	if p.SnapshotGrant != "" && digest == p.DeviceHash && d.Kind != "android" {
		w.WriteHeader(409)
		return
	}
	if d.ID == m.host.ID || cur.Published && (d.ID != cur.Summary.ID || d.Kind != cur.Summary.Kind) ||
		p.byID(d.ID) >= 0 && p.byID(d.ID) != i {
		w.WriteHeader(409)
		return
	}
	supportsReset := d.ResetSupported && d.Kind == "android" && !cur.Browser
	d.ResetSupported = false // Never persist capabilities or echo them to other devices.
	now := time.Now().UnixMilli()
	// Refresh presence in memory. Checkpoint on actual changes and at most once
	// per five minutes for an unchanged device, not on every heartbeat.
	dirty := !cur.Published || cur.Summary.Name != d.Name || !slices.Equal(cur.Summary.Services, d.Services) || now-cur.savedAt >= 300000
	cur.Published, cur.Summary, cur.Seen = true, d, now
	p.Members = slices.Clone(p.Members)
	p.Members[i] = cur
	if dirty {
		p.Members[i].savedAt = now
		if m.save(p) != nil {
			w.WriteHeader(503)
			return
		}
	}
	m.state = p
	w.Header().Set("Content-Type", "application/json")
	out := dict{"devices": m.roster(false)}
	if digest == p.DeviceHash {
		switch {
		case !supportsReset:
			m.resetLease = ""
		case p.ResetLink != "":
			out["resetLink"] = p.ResetLink
		case m.resetLease == "":
			m.resetLease = snapshotID()
		}
	}
	json.NewEncoder(w).Encode(out)
}
func (m *mailbox) invite() dict {
	if !m.state.linked() || len(m.state.Members) >= maxMembers {
		return unavailable
	}
	m.cancelInvitation()
	if m.state.Internet {
		return m.showCode("genie-mac://connect/v2/" + m.state.Address)
	}
	if m.server == nil {
		return unavailable
	}
	return m.showCode("genie-mac://connect/v1/" + strings.ReplaceAll(m.state.Address, ":", "/") + "/" + hash(m.state.Cert))
}
func (m *mailbox) cancelInvitation() {
	if m.timer != nil {
		m.timer.Stop()
		m.timer = nil
	}
	m.pending, m.code, m.approved = "", "", false
	m.quick = nil
	m.pendingBrowser = false
	m.personal = personalApproval{}
	m.until = time.Time{}
}
func (m *mailbox) clearPrimary() {
	m.relay.clear()
	m.photos.clear()
	m.resetLease = ""
	m.pairedAt = time.Time{}
	m.snapshot = inboxSnapshot{}
	m.personal = personalApproval{}
	m.lastSeen = time.Time{}
	m.lastSync = 0
	m.incoming, m.outgoing = photo{}, photo{}
	m.offer = identityOffer{}
}

// Removing a primary must not implicitly promote another phone to a photo
// destination or transfer its account permissions.
func (m *mailbox) changeMember(id string, promote bool) bool {
	p := m.state
	i := p.byID(id)
	if i < 0 {
		return false
	}
	d := p.Members[i]
	primary := d.Digest == p.DeviceHash
	switch {
	case promote:
		if p.DeviceHash != "" || d.Browser || d.DirectoryOnly {
			return false
		}
		p.DeviceHash, p.Name = d.Digest, d.Label
	case len(p.Members) == 1:
		if e := os.Remove(m.file); e != nil && !os.IsNotExist(e) {
			return false
		}
		m.discardArchive()
		srv := m.server
		m.server = nil
		m.stop()
		if srv != nil {
			go func() { _ = srv.Shutdown(context.Background()) }()
		}
		return true
	default:
		p.Members = slices.Delete(slices.Clone(p.Members), i, i+1)
		if primary {
			p.DeviceHash, p.Name, p.Account, p.Organize = "", "", "", false
		}
	}
	if primary || promote {
		p.ResetLink = ""
		p.resetSnapshot()
	}
	if m.save(p) != nil {
		return false
	}
	if primary || promote {
		m.discardArchive()
	}
	m.state = p
	m.grantEpoch++
	m.cancelInvitation()
	if primary || promote {
		m.clearPrimary()
	}
	return true
}
