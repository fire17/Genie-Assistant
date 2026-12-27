// The Mac may approve a specific profile offer or authorize a new phone to
// supply one during personal pairing. An identifier alone grants no access.
package main

import (
	"crypto/rand"
	"encoding/hex"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

type identityOffer struct {
	id, name, ticket string
	expires          time.Time
}

func (m *mailbox) vacant() bool {
	return m.state.DeviceHash != "" && m.emptyProfile()
}

func (m *mailbox) emptyProfile() bool {
	if m.user != nil || m.state.Account != "" || m.state.Organize {
		return false
	}
	_, err := os.Stat(m.accountFile())
	return os.IsNotExist(err)
}

func (m *mailbox) propose(w http.ResponseWriter, r *http.Request, digest string) {
	if !m.vacant() || r.ContentLength < 34 || r.ContentLength > 256 {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	generation := m.grantEpoch
	m.mu.Unlock()
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 256))
	m.mu.Lock()
	if err != nil || generation != m.grantEpoch || m.state.DeviceHash != digest || !m.vacant() {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	id, name, ok := parseIdentity(data)
	if !ok {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if time.Now().Before(m.offer.expires) {
		if id != m.offer.id || name != m.offer.name {
			w.WriteHeader(http.StatusConflict)
			return
		}
	} else {
		var ticket [16]byte
		if _, err := rand.Read(ticket[:]); err != nil {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		m.offer = identityOffer{id, name, hex.EncodeToString(ticket[:]), time.Now().Add(2 * time.Minute)}
	}
	w.WriteHeader(http.StatusNoContent)
}

func (m *mailbox) adopt(ticket string) bool {
	o := m.offer
	if !m.vacant() || o.ticket == "" || o.ticket != ticket || !time.Now().Before(o.expires) {
		return false
	}
	if !m.commit(account{o.id, 1, map[string]string{"name": o.name}, map[string]uint64{"name": 1}}) {
		return false
	}
	m.offer = identityOffer{}
	return true
}

func parseIdentity(data []byte) (string, string, bool) {
	id, name, ok := strings.Cut(string(data), "\n")
	return id, name, ok && deviceID.MatchString(id) && boundedText(name, 40)
}

// This authority exists in memory only, for one new phone. The normal
// approval, a text inbox grant and an old link do not provide this consent.
type personalApproval struct {
	digest string
	until  time.Time
}

func (m *mailbox) personalReady(now time.Time) bool {
	return !m.approved && !m.state.linked() && m.pending != "" && !m.pendingBrowser &&
		now.Before(m.until) && m.emptyProfile()
}

func (m *mailbox) personalPending(now time.Time) bool {
	p := m.personal
	if p.digest == "" || !now.Before(p.until) || m.key == nil || !m.emptyProfile() {
		return false
	}
	if !m.state.linked() {
		return m.approved && m.pending == p.digest && !m.pendingBrowser
	}
	return m.state.DeviceHash == p.digest && m.state.androidID() != ""
}

// The Mac grants only the profile created by this request. A pre-existing
// account, including a matching ID with sharing paused, is never attached.
func (m *mailbox) acceptPersonal(w http.ResponseWriter, r *http.Request, digest string) {
	p := m.personal
	if p.digest != digest || !m.personalPending(time.Now()) {
		w.WriteHeader(412)
		return
	}
	if r.ContentLength == 0 {
		w.WriteHeader(204)
		return
	}
	if r.ContentLength < 34 || r.ContentLength > 256 {
		w.WriteHeader(400)
		return
	}
	m.mu.Unlock()
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 256))
	m.mu.Lock()
	if p != m.personal || m.state.DeviceHash != digest || !m.personalPending(time.Now()) {
		w.WriteHeader(412)
		return
	}
	id, name, ok := parseIdentity(raw)
	if err != nil || int64(len(raw)) != r.ContentLength || !ok {
		w.WriteHeader(400)
		return
	}
	if time.Now().Before(m.offer.expires) && (id != m.offer.id || name != m.offer.name) {
		w.WriteHeader(409)
		return
	}
	// Save the profile first. A crash between the two writes can leave an
	// unshared local profile, never a grant to an unverified account.
	if !m.commit(account{id, 1, map[string]string{"name": name}, map[string]uint64{"name": 1}}) {
		w.WriteHeader(503)
		return
	}
	m.personal = personalApproval{}
	m.offer = identityOffer{}
	pair := m.state
	// Per-chat organization would include provider identifiers. The
	// ordinary profile and layout approval never opts into that scope.
	pair.Account, pair.Organize = id, false
	if m.save(pair) != nil {
		w.WriteHeader(503)
		return
	}
	m.state = pair
	m.lastSync = 0
	m.grantEpoch++
	w.WriteHeader(204)
}
