package whatsapp

import (
	"context"
	"github.com/polymorfa/hypermeow/types"
	"regexp"
	"strings"
)

type alertKey struct{ Ticket, Version string }

var alertAddress = regexp.MustCompile("(?i)@(s[.]whatsapp[.]net|lid|g[.]us|broadcast|newsletter|hosted|c[.]us)")

// Strip transport identifiers rather than treating a numeric LID as a name.
func alertLabel(label string) string {
	label = strings.TrimSpace(label)
	if strings.Trim(label, " +-().0123456789") == "" || alertAddress.MatchString(label) {
		return ""
	}
	return label
}

// Shared by on-device previews. Every member must still match the exact
// pending revision of this account. One bounded read, no history or network.
func (s *session) alertPreviews(ctx context.Context, account string, keys []alertKey, portraits bool) object {
	if len(keys) == 0 || len(keys) > 5 || !s.alerts.enabled.Load() {
		return object{}
	}
	args := []any{account}
	for _, key := range keys {
		if len(key.Ticket) != 32 || len(key.Version) != 32 {
			return object{}
		}
		args = append(args, key.Ticket, key.Version)
	}
	query := `SELECT alert.ticket,c.jid,substr(` + contactSQL("c.jid", "c.name") + `,1,100),
 coalesce(substr(` + contactSQL("author.peer", "m.sender") + `,1,100),''),m.kind,m.ts,
 CASE WHEN m.kind IN ('text','poll','photo','video','file','audio') THEN substr(m.body,1,320) ELSE '' END
 FROM chat_alerts alert JOIN conversations c USING(jid)
 JOIN messages m ON m.jid=alert.jid AND m.id=alert.id
 LEFT JOIN message_peers author ON author.jid=m.jid AND author.id=m.id
 LEFT JOIN chat_flags f ON f.jid=m.jid
 LEFT JOIN post_flags p ON p.jid=m.jid AND p.id=m.id
 WHERE c.unread>0 AND c.archived=0 AND m.mine=0
 AND coalesce(f.muted,0)=0 AND coalesce(p.hidden,0)=0
 AND m.kind IN ('text','poll','photo','video','file','audio','sticker','location','contact')` + " AND (alert.ticket,alert.version) IN (VALUES (?,?)" + strings.Repeat(",(?,?)", len(keys)-1) + ")"
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return object{}
	}
	defer rows.Close()
	out := object{}
	for rows.Next() {
		var ticket, jid, name, sender, kind, text string
		var stamp int64
		if rows.Scan(&ticket, &jid, &name, &sender, &kind, &stamp, &text) != nil {
			return object{}
		}
		peer, err := types.ParseJID(jid)
		if err != nil || !supported(peer) || peer.ToNonAD().String() != jid {
			continue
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
			alertAddress.MatchString(text) || strings.Contains(text, "GENIE-ASSISTANT") || strings.Contains(text, "GCF1.") {
			text = ""
		}

		value := object{"name": alertLabel(name), "group": group,
			"sender": alertLabel(sender), "text": text, "kind": kind, "time": stamp * 1000}
		if portraits {
			if pic, ok := s.pictures.get(ctx, peer, nil)["bytes"].([]byte); ok && len(pic) <= avatarMaxBytes {
				value["portrait"] = pic
			}
		}
		out[ticket] = value
	}
	if rows.Err() != nil || ctx.Err() != nil || !s.alerts.enabled.Load() {
		return object{}
	}
	return out
}
