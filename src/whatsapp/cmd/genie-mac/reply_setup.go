package main

import (
	"io"
	"net/http"
	"time"
)

// This invitation is a UI request only. It can neither authorize nor queue
// a message. Native Android must independently install a sending grant.
// A second request is never created by polling, reconnecting or booting.
type replySetup struct {
	grant, phone, epoch, nonce string
	started                    time.Time
	handed                     bool
}

func (m *mailbox) pendingSetup(now time.Time) string {
	p := &m.setup
	if p.nonce == "" {
		return ""
	}
	if !m.hasArchive() || m.archive == nil || m.state.ResetLink != "" ||
		p.grant != m.state.SnapshotGrant || p.phone != m.state.androidID() || p.epoch != m.archive.state.Epoch ||
		remainingRelayTime(now, p.started, 90*time.Second) <= 0 {
		*p = replySetup{}
		return ""
	}
	if p.handed {
		return "phone"
	}
	return "requested"
}

func (m *mailbox) offerSetup(in input, now time.Time) bool {
	if m.pendingSetup(now) != "" || !m.hasArchive() || m.archive == nil ||
		m.state.ResetLink != "" || in.ID != m.state.SnapshotGrant || in.Phase == "" || in.Phase != m.archive.state.Epoch ||
		remainingRelayTime(now, m.lastSeen, 25*time.Second) <= 0 || in.Text != "" || len(in.Bytes) > 0 {
		return false
	}
	m.setup = replySetup{grant: in.ID, phone: m.state.androidID(), epoch: in.Phase, nonce: snapshotID(), started: now}
	return true
}

func (m *mailbox) readSetup(w http.ResponseWriter, r *http.Request) {
	if r.ContentLength != 0 || !m.hasArchive() || m.state.ResetLink != "" {
		w.WriteHeader(412)
		return
	}
	if m.pendingSetup(time.Now()) != "requested" {
		w.WriteHeader(204)
		return
	}
	m.setup.handed = true
	io.WriteString(w, m.setup.grant+"\n"+m.setup.nonce)
}
