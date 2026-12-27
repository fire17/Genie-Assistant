// The phone explicitly opts in by polling, independently of the read grant.
// One local user action can produce one handoff. Only the authenticated
// primary may pull it, and there is no replay queue or disk spool.
package main

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	maxRelayProof   = 32 + 1 + 64 + 1 + 32 + 1 + 7
	relayPresence   = 6 * time.Second
	relayLifetime   = 10 * time.Second
	relayResultWait = 45 * time.Second
)

// All operations are under mailbox.mu. A new grant or primary drops every
// field. A pause ends the lease but cannot authorize a different owner.
type phoneRelay struct {
	owner, epoch, nonce   string
	selfOnly              bool
	lastPull              time.Time
	serial                uint64
	id, chat, state, text string
	since                 time.Time
	timer                 *time.Timer
}

func (r *phoneRelay) clear() {
	if r.timer != nil {
		r.timer.Stop()
	}
	*r = phoneRelay{serial: r.serial + 1}
}

func (r *phoneRelay) finish(state string) {
	if r.timer != nil {
		r.timer.Stop()
		r.timer = nil
	}
	r.state, r.text = state, ""
}

func (r *phoneRelay) stop() {
	r.serial++
	r.lastPull, r.nonce = time.Time{}, ""
	switch r.state {
	case "queued":
		r.finish("failed")
	case "handed":
		r.finish("unknown")
	}
}

// Monotonic time may stop while a Mac sleeps. Trust neither a suspended
// clock nor a backwards wall-clock step to extend a live capability.
func remainingRelayTime(now, start time.Time, limit time.Duration) time.Duration {
	if start.IsZero() {
		return 0
	}
	wall := now.Round(0).Sub(start.Round(0))
	mono := now.Sub(start)
	if wall < 0 || mono < 0 {
		return 0
	}
	return limit - max(wall, mono)
}

func (m *mailbox) refreshRelay(now time.Time) {
	r := &m.relay
	if r.owner == "" {
		return
	}
	if !m.hasArchive() || m.archive == nil || m.state.ResetLink != "" || m.archive.state.Epoch != r.epoch {
		owner := r.owner
		r.clear()
		r.owner = owner
		if m.archive != nil {
			r.epoch = m.archive.state.Epoch
		}
		return
	}
	if remainingRelayTime(now, r.lastPull, relayPresence) <= 0 {
		r.lastPull, r.nonce = time.Time{}, ""
		if r.state == "queued" {
			r.finish("failed")
		}
	}
	if r.state == "queued" && remainingRelayTime(now, r.since, relayLifetime) < time.Millisecond {
		r.finish("failed")
	}
	if r.state == "handed" && remainingRelayTime(now, r.since, relayResultWait) <= 0 {
		r.finish("unknown")
	}
}

func (m *mailbox) relayStatus(out dict) {
	m.refreshRelay(time.Now())
	r := &m.relay
	ready := !r.lastPull.IsZero() && r.state != "queued" && r.state != "handed"
	out["relayReady"] = ready
	if ready {
		if r.nonce == "" {
			r.nonce = snapshotID()
		}
		out["relayNonce"] = r.nonce
	}
	if r.id != "" {
		out["relayID"], out["relayChat"], out["relayState"] = r.id, r.chat, r.state
	}
}

// Check the same authenticated row at enqueue AND handoff. A replacement
// can hide a room while the previous generation is still on disk.
func (a *phoneArchive) hasPhoneChat(id string, allowArchived bool) bool {
	return a.matchesPhoneChat(id, allowArchived, nil)
}

func (a *phoneArchive) matchesPhoneChat(id string, allowArchived bool, selfOnly *bool) bool {
	if !validEndpoint(id) {
		return false
	}
	c := a.tag("chat", []byte(id))
	var old []byte
	var gen int64
	var h archiveHeader
	return a.db.QueryRow("SELECT gen,body FROM chats WHERE c=?", c).Scan(&gen, &old) == nil &&
		(a.state.Append || gen == a.state.Generation) && a.decode("chat"+string(c), old, &h) == nil &&
		(selfOnly == nil || h.Chat.IsSelf == *selfOnly) && h.Chat.Source == "whatsapp" && h.Chat.ID == id && h.Top != "" && (allowArchived || !h.Chat.Archived)
}

func validReplyText(s string) bool {
	return len(s) <= 4096 && utf8.ValidString(s) && strings.TrimSpace(s) != "" && strings.IndexFunc(s, func(c rune) bool {
		return unicode.IsControl(c) && c != '\n' && c != '\r' && c != '\t'
	}) < 0
}

func (m *mailbox) queueReply(in input) bool {
	m.refreshRelay(time.Now())
	r := &m.relay
	// Older workers reject a non-empty discriminator. A self-only
	// gesture must never be interpreted as an ordinary contact reply.
	selfOnly := in.Before == "self"
	if in.JID != "" || in.Phone != "" || in.Before != "" && !selfOnly || in.Offset != 0 || in.Bytes != nil ||
		r.nonce == "" || r.nonce != in.Transfer || in.Phase != m.state.SnapshotGrant ||
		!validReplyText(in.Text) || !m.archive.matchesPhoneChat(in.ID, true, &selfOnly) {
		return false
	}
	now := time.Now()
	if remainingRelayTime(now, r.lastPull, relayPresence) <= 0 {
		return false
	}
	r.selfOnly = selfOnly
	r.id, r.chat, r.state, r.text, r.since = r.nonce, in.ID, "queued", in.Text, now
	r.nonce = ""
	id := r.id
	r.timer = time.AfterFunc(relayLifetime, func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		if m.relay.id == id && m.relay.state == "queued" {
			m.relay.finish("failed")
		}
	})
	return true
}

func (m *mailbox) relayRequest(w http.ResponseWriter, req *http.Request, digest string) {
	if m.state.androidID() == "" {
		w.WriteHeader(412)
		return
	}
	r := &m.relay
	if req.URL.Path == "/relay-stop" {
		if req.ContentLength != 0 {
			w.WriteHeader(400)
			return
		}
		r.stop()
		w.WriteHeader(204)
		return
	}
	if !m.hasArchive() {
		w.WriteHeader(412)
		return
	}
	if req.ContentLength <= 0 || req.ContentLength > maxRelayProof {
		w.WriteHeader(400)
		return
	}
	serial, grant := r.serial, m.state.SnapshotGrant
	m.mu.Unlock()
	raw, err := io.ReadAll(http.MaxBytesReader(w, req.Body, maxRelayProof))
	m.mu.Lock()
	if err != nil || int64(len(raw)) != req.ContentLength {
		w.WriteHeader(400)
		return
	}
	parts := strings.Split(string(raw), "\n")
	result := req.URL.Path == "/relay-result"
	if (!result && len(parts) != 2) || (result && len(parts) != 4) || !deviceID.MatchString(parts[0]) || !validEndpoint(parts[1]) {
		w.WriteHeader(400)
		return
	}
	if digest != m.state.DeviceHash || grant != m.state.SnapshotGrant || parts[0] != grant ||
		!m.hasArchive() || m.state.ResetLink != "" {
		w.WriteHeader(412)
		return
	}
	// A stopped foreground poll is stale. It cannot refresh the lease,
	// consume a reply or invalidate the saved pairing. A changed account,
	// grant or obsolete result still fails the authorization check.
	if r.serial != serial {
		if result || r.owner == "" || r.owner != parts[1] {
			w.WriteHeader(412)
		} else {
			w.WriteHeader(409)
		}
		return
	}
	if r.owner != "" && r.owner != parts[1] {
		r.stop()
		w.WriteHeader(412)
		return
	}
	a, err := m.openArchive()
	if err != nil {
		w.WriteHeader(503)
		return
	}
	now := time.Now()
	m.refreshRelay(now)
	if result {
		state := parts[3]
		if !deviceID.MatchString(parts[2]) || state != "sent" && state != "unknown" && state != "failed" {
			w.WriteHeader(400)
			return
		}
		if r.id != parts[2] || r.state != "handed" && r.state != state {
			w.WriteHeader(412)
			return
		}
		r.finish(state)
		w.WriteHeader(204)
		return
	}
	if a.state.Epoch == "" {
		w.WriteHeader(204)
		return
	}
	r.owner, r.epoch, r.lastPull = parts[1], a.state.Epoch, now
	if r.state != "queued" {
		w.WriteHeader(204)
		return
	}
	if !a.matchesPhoneChat(r.chat, true, &r.selfOnly) {
		r.finish("failed")
		w.WriteHeader(204)
		return
	}
	now = time.Now()
	ttl := remainingRelayTime(now, r.since, relayLifetime).Milliseconds()
	if ttl <= 0 {
		r.finish("failed")
		w.WriteHeader(204)
		return
	}
	envelope := dict{"v": 1, "id": r.id, "chat": r.chat, "text": r.text, "ttlMs": ttl}
	if r.selfOnly {
		envelope["selfOnly"] = true
	}
	payload, _ := json.Marshal(envelope)
	// Consume before writing. An interrupted write has an unknown outcome.
	r.finish("handed")
	r.since = now
	w.Header().Set("Content-Type", "application/json")
	m.mu.Unlock()
	_, _ = w.Write(payload)
	m.mu.Lock()
}
