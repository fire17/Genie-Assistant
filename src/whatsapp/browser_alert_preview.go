//go:build !android

package whatsapp

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"
	"time"

	"github.com/polymorfa/hypermeow/types"
)

var browserAlertToken = regexp.MustCompile("^[a-f0-9]{32}$")
var browserAddress = regexp.MustCompile("(?i)@(s[.]whatsapp[.]net|lid|g[.]us|broadcast|newsletter|hosted|c[.]us)")

// Strip transport identifiers rather than treating a numeric LID as a name.
func browserAlertLabel(label string) string {
	label = strings.TrimSpace(label)
	if strings.Trim(label, " +-().0123456789") == "" || browserAddress.MatchString(label) {
		return ""
	}
	return label
}

// BrowserAlertPreview only resolves an exact pending revision. It never
// starts a session, expires mutes, marks messages read or dispatches a
// native notification action. No second copy of the preview is stored.
func (e *Engine) BrowserAlertPreview(raw []byte) []byte {
	empty := []byte("{}")
	if len(raw) > 256 {
		return empty
	}
	fields := pushFields(raw)
	ticket, version := pushString(fields["ticket"]), pushString(fields["version"])
	if len(fields) != 3 || pushString(fields["op"]) != "browserAlertPreview" ||
		!browserAlertToken.MatchString(ticket) || !browserAlertToken.MatchString(version) {
		return empty
	}
	s := e.current.Load()
	if s == nil || s.ctx == nil || s.db == nil {
		return empty
	}
	owner := func() string {
		s.mu.Lock()
		defer s.mu.Unlock()
		if !s.linked || s.client == nil || s.client.Store == nil || s.ctx.Err() != nil ||
			!s.alerts.enabled.Load() || e.current.Load() != s {
			return ""
		}
		return s.client.Store.GetJID().String()
	}
	account := owner()
	if account == "" {
		return empty
	}
	ctx, cancel := context.WithTimeout(s.ctx, 2*time.Second)
	defer cancel()
	var jid, name, sender, kind, text string
	var stamp int64
	// Contact names can arrive after the message. Resolve them at display
	// time, using exactly the same device and alias lookup as the inbox.
	err := s.db.QueryRowContext(ctx, `SELECT c.jid,substr(`+contactSQL("c.jid", "c.name")+`,1,100),
 coalesce(substr(`+contactSQL("author.peer", "m.sender")+`,1,100),''),m.kind,m.ts,
 CASE WHEN m.kind IN ('text','poll','photo','video','file','audio') THEN substr(m.body,1,320) ELSE '' END
 FROM chat_alerts alert JOIN conversations c USING(jid)
 JOIN messages m ON m.jid=alert.jid AND m.id=alert.id
 LEFT JOIN message_peers author ON author.jid=m.jid AND author.id=m.id
 LEFT JOIN chat_flags f ON f.jid=m.jid
 LEFT JOIN post_flags p ON p.jid=m.jid AND p.id=m.id
 WHERE alert.ticket=?2 AND alert.version=?3 AND c.unread>0 AND c.archived=0 AND m.mine=0
 AND coalesce(f.muted,0)=0 AND coalesce(p.hidden,0)=0
 AND m.kind IN ('text','poll','photo','video','file','audio','sticker','location','contact')`,
		account, ticket, version).Scan(&jid, &name, &sender, &kind, &stamp, &text)
	peer, parseErr := types.ParseJID(jid)
	if err != nil || parseErr != nil || !supported(peer) || peer.ToNonAD().String() != jid ||
		ctx.Err() != nil || owner() != account {
		return empty
	}
	group := peer.Server == types.GroupServer
	if !group {
		sender = ""
	}
	// Let the UI localize default media labels. Never show internal
	// invitation material, a transport identifier or an unrecognized audio body.
	if (kind == "photo" && text == "📷 Photo") || (kind == "video" && text == "🎥 Video") ||
		(kind == "file" && text == "Document") ||
		(kind == "audio" && text != "🎙 Voice message" && text != "🎵 Audio") ||
		browserAddress.MatchString(text) || strings.Contains(text, "GENIE-ASSISTANT") || strings.Contains(text, "GCF1.") {
		text = ""
	}
	out, _ := json.Marshal(object{"name": browserAlertLabel(name), "group": group,
		"sender": browserAlertLabel(sender), "text": text, "kind": kind, "time": stamp * 1000})
	return out
}
