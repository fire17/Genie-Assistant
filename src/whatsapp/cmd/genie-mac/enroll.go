// A paired phone can propose its local identity. Only the trusted Mac UI
// may accept the exact proposal. An identifier is never an access token.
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
	if m.user != nil || m.state.Account != "" || m.state.DeviceHash == "" {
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
	id, name, ok := strings.Cut(string(data), "\n")
	_, err = hex.DecodeString(id)
	if !ok || len(id) != 32 || err != nil || strings.ToLower(id) != id || !boundedText(name, 40) {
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
