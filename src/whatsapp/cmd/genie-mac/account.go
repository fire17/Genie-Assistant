// Account state is independent of provider sessions and the lifetime of a
// phone link. The local service serializes all edits with device revocation.
package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const maxSettings = 512 << 10

var organizationKey = regexp.MustCompile(`^row:(archive|main):wa:[0-9a-f]{64}:[0-9]{1,24}(-[0-9]{1,20})?@(lid|s[.]whatsapp[.]net|g[.]us)$`)
var telegramKey = regexp.MustCompile(`^row:(archive|main):telegram:([1-9][0-9]{0,18}):tg[.]([1-9][0-9]{0,18})[.]-?[0-9]{1,20}$`)

func validRow(k string) bool {
	if organizationKey.MatchString(k) {
		return true
	}
	m := telegramKey.FindStringSubmatch(k)
	return m != nil && m[2] == m[3]
}

// Only return per-chat data for accounts currently named by the device.
var ownerScope = regexp.MustCompile("^(?:[0-9a-f]{64})?[|](?:[1-9][0-9]{0,18})?$")

func visibleRow(key, scope string) bool {
	if !strings.HasPrefix(key, "row:") {
		return true
	}
	wa, tg, ok := strings.Cut(scope, "|")
	parts := strings.SplitN(key, ":", 5)
	return ok && len(parts) == 5 && (parts[2] == "wa" && wa != "" && parts[3] == wa || parts[2] == "telegram" && tg != "" && parts[3] == tg)
}
func (a account) view(scope string) account {
	a.Fields = maps.Clone(a.Fields)
	a.Versions = maps.Clone(a.Versions)
	for k := range a.Fields {
		if !visibleRow(k, scope) {
			delete(a.Fields, k)
			delete(a.Versions, k)
		}
	}
	return a
}

var channels = []string{"whatsapp", "sms", "telegram", "github", "instagram", "messenger", "gmail", "genie", "agents"}

type account struct {
	ID       string            `json:"id"`
	Revision uint64            `json:"revision"`
	Fields   map[string]string `json:"fields"`
	Versions map[string]uint64 `json:"versions"`
}
type edit struct {
	ID     string            `json:"id"`
	Base   uint64            `json:"base"`
	Set    map[string]string `json:"set"`
	Owners string            `json:"owners,omitempty"`
}
type vault struct {
	key      cipher.AEAD
	user     *account
	lastSync int64
}

func boundedText(s string, n int) bool {
	return s != "" && strings.TrimSpace(s) == s && utf8.ValidString(s) && utf8.RuneCountInString(s) <= n && strings.IndexFunc(s, func(r rune) bool { return unicode.IsControl(r) || unicode.Is(unicode.Cf, r) }) < 0
}
func validField(k, v string) bool {
	if strings.HasPrefix(k, "row:") {
		return validRow(k) && (v == "1" || v == "0" || v == "-")
	}
	switch k {
	case "name":
		return boundedText(v, 48)
	case "order":
		list := strings.Split(v, ",")
		if len(list) != len(channels) {
			return false
		}
		for _, p := range channels {
			if !slices.Contains(list, p) {
				return false
			}
		}
		return true
	case "unified", "dot.main":
		return v == "0" || v == "1"
	default:
		prefix, p, _ := strings.Cut(k, ".")
		return (prefix == "main" || prefix == "dot") && slices.Contains(channels, p) && (v == "0" || v == "1")
	}
}
func parseEdit(data []byte) (edit, bool) {
	var e edit
	if len(data) > maxSettings || !utf8.Valid(data) {
		return e, false
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if dec.Decode(&e) != nil || dec.Decode(&struct{}{}) != io.EOF {
		return e, false
	}
	for k, v := range e.Set {
		if !validField(k, v) {
			return e, false
		}
	}
	return e, true
}
func (m *mailbox) accountFile() string { return filepath.Join(filepath.Dir(m.file), "account.v1") }
func atomicWrite(dest string, b []byte) error {
	f, err := os.CreateTemp(filepath.Dir(dest), ".save-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(b); err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	if err = os.Rename(f.Name(), dest); err != nil {
		return err
	}
	if dir, e := os.Open(filepath.Dir(dest)); e == nil {
		_ = dir.Sync()
		_ = dir.Close()
	}
	return nil
}

var accountAAD = []byte("Genie/Mac/account/v1")

func (m *mailbox) unlock(key []byte) bool {
	if len(key) != 32 {
		return false
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return false
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return false
	}
	b, err := os.ReadFile(m.accountFile())
	if os.IsNotExist(err) && m.user == nil {
		m.key = aead
		return true
	}
	n := aead.NonceSize()
	if err != nil || len(b) <= n || len(b) > maxSettings {
		return false
	}
	plain, err := aead.Open(nil, b[:n], b[n:], accountAAD)
	var a account
	if err != nil || json.Unmarshal(plain, &a) != nil || len(a.ID) != 32 || a.Revision < 1 || a.Fields["name"] == "" || len(a.Fields) != len(a.Versions) {
		return false
	}
	for k, v := range a.Fields {
		if !validField(k, v) || a.Versions[k] == 0 || a.Versions[k] > a.Revision {
			return false
		}
	}
	m.key = aead
	m.user = &a
	return true
}
func (m *mailbox) commit(a account) bool {
	if m.key == nil {
		return false
	}
	data, err := json.Marshal(a)
	if err != nil {
		return false
	}
	nonce := make([]byte, m.key.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return false
	}
	sealed := m.key.Seal(nonce, nonce, data, accountAAD)
	if len(sealed) > maxSettings || atomicWrite(m.accountFile(), sealed) != nil {
		return false
	}
	m.user = &a
	return true
}

// Only the private process pipe can create a principal or grant replication.
func (m *mailbox) create(data []byte) bool {
	if m.user != nil || m.key == nil || !boundedText(string(data), 48) {
		return false
	}
	if _, e := os.Stat(m.accountFile()); !errors.Is(e, os.ErrNotExist) {
		return false
	}
	var id [16]byte
	if _, e := rand.Read(id[:]); e != nil {
		return false
	}
	return m.commit(account{hex.EncodeToString(id[:]), 1, map[string]string{"name": string(data)}, map[string]uint64{"name": 1}})
}
func (m *mailbox) grant(id string) bool {
	if m.user == nil || m.state.ResetLink != "" || m.state.DeviceHash == "" || id != "" && id != m.user.ID {
		return false
	}
	s := m.state
	s.Account = id
	if id == "" {
		s.Organize = false
	}
	if m.save(s) != nil {
		return false
	}
	m.state = s
	m.lastSync = 0
	return true
}
func (m *mailbox) shared() bool {
	return m.user != nil && m.state.DeviceHash != "" && m.state.Account == m.user.ID
}

// Field revisions avoid clock skew. An offline write may merge across
// unrelated edits. The same field requires an explicit conflict resolution.
func (m *mailbox) update(e edit) ([]string, bool) {
	a := m.user
	if a == nil || a.ID != e.ID || e.Base > a.Revision {
		return nil, false
	}
	next := account{a.ID, a.Revision + 1, maps.Clone(a.Fields), maps.Clone(a.Versions)}
	var conflicts []string
	changed := false
	for k, v := range e.Set {
		if a.Fields[k] == v {
			continue
		}
		if a.Versions[k] > e.Base {
			conflicts = append(conflicts, k)
			continue
		}
		next.Fields[k] = v
		next.Versions[k] = next.Revision
		changed = true
	}
	slices.Sort(conflicts)
	return conflicts, !changed || m.commit(next)
}
func (m *mailbox) syncAccount(w http.ResponseWriter, r *http.Request, digest string) {
	organize := r.URL.Path == "/inbox"
	if (organize && !m.state.Organize) || !m.shared() || r.ContentLength < 0 || r.ContentLength > maxSettings {
		w.WriteHeader(403)
		return
	}
	generation := m.grantEpoch
	m.mu.Unlock()
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxSettings))
	m.mu.Lock()
	if err != nil || !m.shared() || m.state.DeviceHash != digest || generation != m.grantEpoch {
		w.WriteHeader(403)
		return
	}
	var conflicts []string
	scope := ""
	if len(b) > 0 {
		e, ok := parseEdit(b)
		if !ok || e.ID != m.user.ID || e.Base > m.user.Revision {
			w.WriteHeader(400)
			return
		}
		if organize {
			if !ownerScope.MatchString(e.Owners) {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			scope = e.Owners
		}
		for k := range e.Set {
			if !visibleRow(k, scope) {
				w.WriteHeader(http.StatusForbidden)
				return
			}
		}
		if len(e.Set) == 0 && e.Base == m.user.Revision {
			m.lastSync = time.Now().Unix()
			w.WriteHeader(204)
			return
		}
		if conflicts, ok = m.update(e); !ok {
			w.WriteHeader(503)
			return
		}
	}
	m.lastSync = time.Now().Unix()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(dict{"account": m.user.view(scope), "conflicts": conflicts})
}

// Only a fresh, unpaired profile can import a locally authenticated backup.
// Do not restore device grants, trust state or pending sync operations.
func (m *mailbox) recoverAccount(data []byte) bool {
	if m.key == nil || m.user != nil || m.server != nil || m.state.Internet || m.state.linked() || len(data) > maxSettings {
		return false
	}
	if _, err := os.Stat(m.accountFile()); !os.IsNotExist(err) {
		return false
	}
	var a account
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if dec.Decode(&a) != nil || dec.Decode(&struct{}{}) != io.EOF || len(a.ID) != 32 || a.Revision < 1 || a.Revision >= 1<<52 || a.Fields["name"] == "" {
		return false
	}
	if _, err := hex.DecodeString(a.ID); err != nil {
		return false
	}
	a.Versions = map[string]uint64{}
	for k, v := range a.Fields {
		if !validField(k, v) {
			return false
		}
		a.Versions[k] = a.Revision
	}
	return m.commit(a)
}
