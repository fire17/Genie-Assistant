package whatsapp

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/polymorfa/hypermeow/types"
)

// Only opaque operation IDs are durable. No address, message, or work queue.
const macReplySchema = "CREATE TABLE IF NOT EXISTS mac_reply_seen(id TEXT PRIMARY KEY) WITHOUT ROWID;"

type macReplyPermit struct {
	digest     string
	self       archiveSelf
	jid        types.JID
	transition <-chan struct{}
	privacy    uint64
	until      time.Time
}

type macReplyClient interface {
	receiptSender
	IsLoggedIn() bool
}

type macReplyPacket struct {
	version, ttl   int
	selfOnly       bool
	id, chat, text string
}

// This packet is deliberately not a generic engine request. Reject duplicate
// keys, unknown capabilities, hidden commands and all raw provider addresses.
func decodeMacReply(body []byte) (macReplyPacket, bool) {
	var p macReplyPacket
	if len(body) == 0 || len(body) > 32768 || !utf8.Valid(body) {
		return p, false
	}
	d := json.NewDecoder(bytes.NewReader(body))
	if v, err := d.Token(); err != nil || v != json.Delim('{') {
		return p, false
	}
	fields := map[string]any{"v": &p.version, "id": &p.id, "chat": &p.chat, "text": &p.text, "ttlMs": &p.ttl}
	for d.More() {
		k, err := d.Token()
		key, ok := k.(string)
		if key == "selfOnly" && !p.selfOnly {
			if err != nil || d.Decode(&p.selfOnly) != nil || !p.selfOnly {
				return p, false
			}
			continue
		}
		if err != nil || !ok || fields[key] == nil || d.Decode(fields[key]) != nil {
			return p, false
		}
		delete(fields, key)
	}
	if v, err := d.Token(); len(fields) != 0 || err != nil || v != json.Delim('}') {
		return p, false
	}
	if _, err := d.Token(); err != io.EOF {
		return p, false
	}
	return p, p.version == 1 && p.ttl >= 1 && p.ttl <= 10000 && snapshotGrant.MatchString(p.id) && archiveKey.MatchString(p.chat) &&
		len(p.text) <= 4096 && strings.TrimSpace(p.text) != "" && !strings.Contains(p.text, "GCF1.") && !strings.Contains(p.text, "GENIE-ASSISTANT") &&
		strings.IndexFunc(p.text, func(r rune) bool { return unicode.IsControl(r) && r != '\n' && r != '\r' && r != '\t' }) < 0
}

// Android-only JNI dispatch. No call to Engine.start, no account creation and
// no WebView operation. The empty readiness probe cannot reconnect a session.
func (e *Engine) MacReply(input []byte) []byte {
	s := e.current.Load()
	if s == nil || s.client == nil || s.db == nil {
		return nil
	}
	return e.macReply(s, s.client, input)
}

func (s *session) replyAccount(client macReplyClient) (string, <-chan struct{}) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ctx.Err() != nil || s.phase != "online" || !client.IsLoggedIn() {
		return "", nil
	}
	owner, _ := s.friendAccount()
	return owner, s.pairChanged
}

func (e *Engine) macReply(s *session, client macReplyClient, input []byte) []byte {
	started := time.Now()
	owner, transition := s.replyAccount(client)
	if len(input) == 0 {
		return []byte(owner)
	}
	if len(input) > 33000 {
		return nil
	}
	header, body, ok := bytes.Cut(input, []byte("\n"))
	if !ok || len(header) > 160 {
		return nil
	}
	parts := strings.Split(string(header), "/")
	if len(parts) != 4 || (parts[0] != "prepare" && parts[0] != "commit") || !archiveKey.MatchString(parts[2]) {
		return nil
	}
	p, ok := decodeMacReply(body)
	if !ok {
		return nil
	}
	answer := func(status string) []byte { return []byte(p.id + "\n" + status) }
	elapsed, err := strconv.Atoi(parts[3])
	if err != nil || elapsed < 0 || elapsed >= p.ttl || owner == "" || owner != parts[1] || transition == nil || s != e.current.Load() {
		return answer("failed")
	}
	deadline := started.Add(time.Duration(p.ttl-elapsed) * time.Millisecond)
	digest := snapshotID(parts[2] + ":" + string(body))
	if parts[0] == "prepare" {
		privacy := s.privacyRev.Load()
		ctx, cancel := context.WithDeadline(s.ctx, deadline)
		defer cancel()
		var self archiveSelf
		if p.selfOnly {
			self = s.archiveIdentity(owner, "")
			if self.transition != transition {
				return answer("failed")
			}
		}
		jid, duplicate, err := s.reserveReply(ctx, owner, parts[2], p, self)
		if duplicate {
			return answer("unknown")
		}
		if err != nil || ctx.Err() != nil {
			return answer("failed")
		}
		s.mu.Lock()
		s.macReply = &macReplyPermit{digest, self, jid, transition, privacy, deadline}
		s.mu.Unlock()
		return answer("ready")
	}

	// Java has rechecked foreground, unlock, incognito, pairing and local
	// consent after the database lookup. No dispatch from a restored cache.
	s.mu.Lock()
	permit := s.macReply
	s.macReply = nil
	s.mu.Unlock()
	if permit == nil || permit.digest != digest || permit.transition != transition || permit.privacy != s.privacyRev.Load() ||
		s != e.current.Load() || !time.Now().Before(permit.until) || !time.Now().Before(deadline) {
		return answer("failed")
	}
	select {
	case <-transition:
		return answer("failed")
	default:
	}
	to := permit.jid
	if p.selfOnly {
		// A contact lookup can remap a phone number. Deliver only to our
		// current authenticated LID, retaining the original local thread.
		if !permit.self.matches(permit.jid.String()) || permit.self != s.archiveIdentity(owner, "") {
			return answer("failed")
		}
		to = permit.self.lid
	}
	ctx, cancel := context.WithDeadline(s.ctx, permit.until)
	defer cancel()
	result, err := s.deliverText(ctx, client, to, request{JID: permit.jid.String(), Text: p.text})
	if err != nil || result["id"] == "" {
		return answer("unknown")
	}
	return answer("sent")
}

// Resolve exclusively from this account's current export. A name, partial
// phone number, newly discovered thread or another grant cannot be a route.
func (s *session) reserveReply(ctx context.Context, owner, binding string, p macReplyPacket, self archiveSelf) (types.JID, bool, error) {
	var none types.JID
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return none, false, err
	}
	defer tx.Rollback()
	var raw []byte
	var archive archiveState
	if tx.QueryRow("SELECT state FROM mac_archive_cursor WHERE id=1 AND stale=0").Scan(&raw) != nil ||
		json.Unmarshal(raw, &archive) != nil || archive.Binding != binding {
		return none, false, invalid
	}
	rows, err := tx.Query("SELECT c.jid,k.label FROM mac_archive_known k JOIN conversations c ON c.rowid=k.source WHERE k.at>0")
	if err != nil {
		return none, false, err
	}
	defer rows.Close()
	var address string
	for rows.Next() {
		var jid, label string
		if rows.Scan(&jid, &label) != nil {
			return none, false, invalid
		}
		if snapshotID("wa:"+owner+":"+jid) == p.chat {
			// A stale UI may neither drop nor assert the guard on a
			// different recipient. Repeat the identity check at dispatch.
			if strings.HasPrefix(label, "self:") != p.selfOnly || p.selfOnly && (!self.matches(jid) || archive.SelfScope != self.scope()) {
				return none, false, invalid
			}
			address = jid
			break
		}
	}
	if rows.Err() != nil || rows.Close() != nil || !snapshotJID.MatchString(address) {
		return none, false, invalid
	}
	j, err := types.ParseJID(address)
	if err != nil || !supported(j) || j.String() != address {
		return none, false, invalid
	}
	// Reserve before sending. Even a lost provider acknowledgement, relay
	// reconnect or app restart cannot re-send this operation.
	result, err := tx.Exec("INSERT OR IGNORE INTO mac_reply_seen(id) VALUES(?)", snapshotID(owner+":"+p.id))
	if err != nil {
		return none, false, err
	}
	count, err := result.RowsAffected()
	if err != nil || count != 1 {
		return none, count == 0 && err == nil, invalid
	}
	return j, false, tx.Commit()
}
