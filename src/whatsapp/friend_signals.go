package whatsapp

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"regexp"
	"time"

	"github.com/polymorfa/hypermeow/types"
)

var friendUser = regexp.MustCompile("^[1-9][0-9]{0,19}$")

func friendHash(jid types.JID) string {
	sum := sha256.Sum256([]byte("genie.chat.v1|" + jid.ToNonAD().String()))
	return hex.EncodeToString(sum[:])
}

// Called under s.mu. The phone JID scopes storage even when a direct chat
// uses a LID. Neither a display name nor a device number is an identity.
func (s *session) friendAccount() (account, lid string) {
	if !s.linked || s.client == nil || s.client.Store == nil {
		return "", ""
	}
	self := s.client.Store.GetJID()
	if self.IsEmpty() {
		return "", ""
	}
	account = friendHash(self)
	if alias := s.client.Store.GetLID(); !alias.IsEmpty() {
		lid = friendHash(alias)
	}
	return
}

func (s *session) friendScope(r request, peer types.JID) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	account, lid := s.friendAccount()
	other := friendHash(peer)
	return account != "" && account == r.Revision && other != account && other != lid
}

// Only the two exact, case-sensitive invitation prefixes from one incoming
// direct thread are candidates. The chat decides whether a candidate is valid.
func (e *Engine) friendSignals(r request) (object, error) {
	s := e.current.Load()
	peer, err := types.ParseJID(r.JID)
	if err != nil || peer.ToNonAD().String() != r.JID || !friendUser.MatchString(peer.User) ||
		(peer.Server != types.DefaultUserServer && peer.Server != types.HiddenUserServer) ||
		r.Flag || s == nil || s.ctx == nil || s.ctx.Err() != nil || s.db == nil || !s.friendScope(r, peer) {
		return nil, invalid
	}

	ctx, cancel := context.WithTimeout(s.ctx, 2*time.Second)
	defer cancel()
	now := time.Now()
	rows, err := s.db.QueryContext(ctx, `SELECT m.id,m.body,m.ts FROM messages m
 WHERE m.jid=? AND m.ts BETWEEN ? AND ? AND m.mine=0 AND m.kind='text' AND m.id<>''
 AND length(CAST(m.body AS BLOB))<=2048 AND (m.body GLOB ? OR m.body GLOB ?)
 AND NOT EXISTS(SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)
 AND NOT EXISTS(SELECT 1 FROM changes c WHERE c.jid=m.jid AND c.id=m.id)
 ORDER BY m.ts DESC,m.id DESC LIMIT 10`, r.JID, now.Add(-7*24*time.Hour).Unix(), now.Unix(),
		"✦ Genie Chat · Invite\nGCF1.I.?*", "✦ Genie Chat · Accept\nGCF1.A.?*")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []object{}
	for rows.Next() {
		var id, text string
		var at int64
		if err = rows.Scan(&id, &text, &at); err != nil {
			return nil, err
		}
		out = append(out, object{"id": id, "text": text, "at": at * 1000, "mine": false, "kind": "text"})
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if ctx.Err() != nil || e.current.Load() != s || !s.friendScope(r, peer) {
		return nil, invalid
	}
	return object{"messages": out}, nil
}
