// A snapshot is a one-way, read-only view of a phone inbox. Its grant is
// sealed with the pairing. Message bytes never enter that persistent record.
package main

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"io"
	"net/http"
)

const maxSnapshot = 512 << 10

type inboxSnapshot struct {
	raw       []byte
	rev       string
	uploading bool
}

func snapshotID() string {
	var id [16]byte
	rand.Read(id[:])
	return hex.EncodeToString(id[:])
}

// The directory ID selects the member locally. Only the authenticated
// transport digest determines which phone may use the grant.
func (p pairing) androidID() string {
	i := p.position(p.DeviceHash)
	if i < 0 || p.Members[i].Browser || p.Members[i].Summary.Kind != "android" {
		return ""
	}
	return p.Members[i].Summary.ID
}

// Caller holds m.mu. Never acknowledge a change that did not reach storage.
func (m *mailbox) allowSnapshot(allow bool) bool {
	p := m.state
	if allow == (p.SnapshotGrant != "") {
		return true
	}
	p.SnapshotGrant = ""
	if allow {
		p.SnapshotGrant = snapshotID()
	}
	if m.save(p) != nil {
		return false
	}
	m.state = p
	m.snapshot = inboxSnapshot{}
	return true
}

func (m *mailbox) syncSnapshot(w http.ResponseWriter, r *http.Request, digest string) {
	if m.state.androidID() == "" {
		w.WriteHeader(http.StatusPreconditionFailed)
		return
	}
	if r.URL.Path == "/snapshot-stop" {
		if r.ContentLength != 0 {
			w.WriteHeader(http.StatusBadRequest)
		} else if !m.allowSnapshot(false) {
			w.WriteHeader(http.StatusServiceUnavailable)
		} else {
			w.WriteHeader(http.StatusNoContent)
		}
		return
	}
	grant := m.state.SnapshotGrant
	switch {
	case grant == "":
		w.WriteHeader(http.StatusPreconditionFailed)
		return
	case r.ContentLength == 0:
		io.WriteString(w, grant)
		return
	case r.ContentLength < 0 || r.ContentLength > maxSnapshot:
		w.WriteHeader(http.StatusBadRequest)
		return
	case m.snapshot.uploading:
		w.WriteHeader(http.StatusConflict)
		return
	}

	// Serialize replacements but allow immediate revocation during a slow
	// upload. A newly approved link always has its own grant and upload slot.
	m.snapshot.uploading = true
	m.mu.Unlock()
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxSnapshot))
	got, valid := parseSnapshot(raw)
	m.mu.Lock()
	if m.state.DeviceHash != digest || m.state.SnapshotGrant != grant || m.state.androidID() == "" {
		w.WriteHeader(http.StatusPreconditionFailed)
		return
	}
	m.snapshot.uploading = false
	switch {
	case err != nil || int64(len(raw)) != r.ContentLength || !valid:
		w.WriteHeader(http.StatusBadRequest)
	case got != grant:
		w.WriteHeader(http.StatusPreconditionFailed)
	default:
		if !bytes.Equal(raw, m.snapshot.raw) {
			m.snapshot = inboxSnapshot{raw: raw, rev: snapshotID()}
		}
		w.WriteHeader(http.StatusNoContent)
	}
}
