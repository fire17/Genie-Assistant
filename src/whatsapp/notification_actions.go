package whatsapp

import (
	"context"
	"encoding/json"
	"github.com/polymorfa/hypermeow/types"
	"strings"
	"time"
)

// Only channel 7 can submit an action. Resolve the *exact* displayed revision
// under this session so a late action can never target a newer link or message.
type notificationAction struct {
	Action, Ticket, Version, Text string
	SkipRead                      bool
	Keys                          []alertKey
}

func (s *session) notificationAction(raw string) object {
	var a notificationAction
	if !s.alerts.enabled.Load() || json.Unmarshal([]byte(raw), &a) != nil {
		return object{}
	}
	ctx, cancel := context.WithTimeout(s.ctx, 20*time.Second)
	defer cancel()
	if a.Action == "preview" || a.Action == "previews" {
		keys := a.Keys
		if a.Action == "preview" {
			keys = []alertKey{{Ticket: a.Ticket, Version: a.Version}}
		}
		owner := s.client.Store.GetJID().String()
		result := s.alertPreviews(ctx, owner, keys, a.Action == "previews")
		if s.client.Store.GetJID().String() != owner || ctx.Err() != nil {
			return object{}
		}
		if a.Action == "previews" {
			return result
		}
		if v, ok := result[a.Ticket].(object); ok {
			return v
		}
		return object{}
	}
	if len(a.Ticket) != 32 || len(a.Version) != 32 {
		return object{}
	}
	var jid, id string
	err := s.db.QueryRowContext(ctx, `SELECT a.jid,a.id
 FROM chat_alerts a JOIN conversations c USING(jid)
 JOIN messages m ON m.jid=a.jid AND m.id=a.id
 LEFT JOIN post_flags p ON p.jid=a.jid AND p.id=a.id
 LEFT JOIN chat_flags f ON f.jid=a.jid
 WHERE a.ticket=? AND a.version=? AND c.unread>0 AND c.archived=0 AND m.mine=0
 AND coalesce(f.muted,0)=0 AND coalesce(p.hidden,0)=0 AND m.kind!='deleted'`, a.Ticket, a.Version).Scan(&jid, &id)
	j, parse := types.ParseJID(jid)
	if err != nil || parse != nil || !supported(j) || j.ToNonAD().String() != jid || !s.alerts.enabled.Load() {
		return object{}
	}
	switch a.Action {
	case "reply":
		if !s.client.IsLoggedIn() || strings.TrimSpace(a.Text) == "" || len(a.Text) > 65536 {
			return object{}
		}
		msg, _, err := s.outgoing(ctx, j, request{JID: jid, Op: "send", Text: a.Text})
		if err != nil {
			return object{}
		}
		res, err := s.sendWithReceipts(ctx, s.client, j, msg)
		if err != nil {
			return object{"uncertain": true}
		}
		_ = s.save(jid, res.ID, res.Timestamp.Unix(), true, "", a.Text, "text", nil, false)
		s.rev.Add(1)
		// A receipt error must not cause an acknowledged reply to be sent twice.
		if !a.SkipRead {
			_, _ = s.visibleRead(ctx, request{Op: "readThrough", JID: jid, ID: id})
		}
		return object{"ok": true}
	case "read":
		if a.SkipRead {
			return object{}
		}
		out, _ := s.visibleRead(ctx, request{Op: "readThrough", JID: jid, ID: id})
		return out
	}
	return object{}
}
