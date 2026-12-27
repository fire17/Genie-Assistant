package main

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
)

// Bind confirmation to this running worker's authenticated primary. The
// visible device ID can survive re-pairing, so is insufficient on its own.
// Keep just enough authority for the phone to learn of and finish removal.
func (m *mailbox) resetPrimary(id, lease string) bool {
	if id == "" || m.state.androidID() != id || lease == "" || lease != m.resetLease {
		return false
	}
	if m.state.ResetLink != "" {
		return true
	}
	p := m.state
	p.ResetLink = snapshotID()
	p.resetSnapshot()
	p.SnapshotBlocked = true
	p.Account, p.Organize = "", false
	if m.save(p) != nil {
		return false
	}
	m.discardArchive()
	m.state = p
	m.grantEpoch++
	m.cancelInvitation()
	m.clearPrimary()
	m.resetLease = lease
	return true
}

// The handset durably parks the link first. A lost reply may cause an
// acknowledgement retry, which must never revoke a replacement pairing.
func (m *mailbox) finishReset(w http.ResponseWriter, r *http.Request, digest string) {
	if m.state.ResetLink == "" || r.ContentLength != 32 {
		w.WriteHeader(412)
		return
	}
	m.mu.Unlock()
	nonce, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 32))
	m.mu.Lock()
	if err != nil || len(nonce) != 32 {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	if digest != m.state.DeviceHash || string(nonce) != m.state.ResetLink {
		w.WriteHeader(412)
		return
	}
	if !m.changeMember(m.state.androidID(), false) {
		w.WriteHeader(503)
		return
	}
	w.WriteHeader(204)
}

var archiveArtifact = regexp.MustCompile(`^phone-history-[0-9a-f]{32}\.db(-wal|-journal|-shm)?$`)
var linkTemp = regexp.MustCompile(`^\.save-[0-9]{1,10}$`)

// A crash after removing or replacing the grant file can leave inaccessible
// encrypted pages behind. Only this profile's exact generated filenames are
// eligible. Account saves share the .save- prefix, so check the link marker.
func (m *mailbox) discardArchive() {
	m.closeArchive(true)
	if filepath.Base(m.file) != "phone.json" {
		return
	}
	dir := filepath.Dir(m.file)
	files, _ := os.ReadDir(dir)
	for _, entry := range files {
		name := entry.Name()
		if !entry.Type().IsRegular() {
			continue
		}
		path := filepath.Join(dir, name)
		if linkTemp.MatchString(name) {
			f, err := os.Open(path)
			if err != nil {
				continue
			}
			var tag [3]byte
			_, err = io.ReadFull(f, tag[:])
			f.Close()
			if err != nil || string(tag[:]) != "GL2" {
				continue
			}
		} else if !archiveArtifact.MatchString(name) {
			continue
		}
		_ = os.Remove(path)
	}
}
