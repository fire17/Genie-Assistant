// Package whatsapp owns the linked device and chat history. Hosts supply a
// private directory and microphone / speaker frames, never account keys.
package whatsapp

import (
	"context"
	"errors"
	"strings"
	"time"

	_ "github.com/mattn/go-sqlite3"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

type object = map[string]any

var invalid = errors.New("invalid request")

const schema = "CREATE TABLE IF NOT EXISTS outgoing_calls(started INTEGER PRIMARY KEY,jid TEXT NOT NULL,seconds INTEGER DEFAULT 0);" +
	"CREATE TABLE IF NOT EXISTS conversations(jid TEXT PRIMARY KEY,name TEXT NOT NULL DEFAULT '',ts INTEGER DEFAULT 0,unread INTEGER DEFAULT 0,archived INTEGER DEFAULT 0,fav INTEGER DEFAULT 0);" +
	"CREATE TABLE IF NOT EXISTS messages(jid TEXT,id TEXT,ts INTEGER,mine INTEGER,sender TEXT,body TEXT,kind TEXT,media BLOB,PRIMARY KEY(jid,id));" +
	"CREATE INDEX IF NOT EXISTS thread_time ON messages(jid,ts DESC,id DESC);"

func first(a ...string) string {
	for _, v := range a {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}
func supported(j types.JID) bool {
	return j.User != "" && (j.Server == types.DefaultUserServer || j.Server == types.HiddenUserServer || j.Server == types.GroupServer)
}
func (s *session) address(j types.JID) types.JID {
	j = j.ToNonAD()
	if j.Server == types.HiddenUserServer && s.client.Store.LIDs != nil {
		if pn, e := s.client.Store.LIDs.GetPNForLID(s.ctx, j); e == nil && pn.Server == types.DefaultUserServer {
			return pn.ToNonAD()
		}
	}
	return j
}
func (s *session) name(j types.JID, alt string) string {
	if j.Server == types.GroupServer || s.client.Store.Contacts == nil {
		return alt
	}
	v, _ := s.client.Store.Contacts.GetContact(s.ctx, j)
	return first(v.FullName, v.FirstName, alt, v.PushName, v.BusinessName)
}
func (s *session) upsert(j types.JID, name string, ts int64, unread int, archived bool) error {
	if !supported(j) {
		return invalid
	}
	_, err := s.db.ExecContext(s.ctx, "INSERT INTO conversations(jid,name,ts,unread,archived) VALUES(?,?,?,?,?) ON CONFLICT(jid) DO UPDATE SET name=ifnull(nullif(excluded.name,''),name),ts=max(ts,excluded.ts),unread=CASE WHEN excluded.ts>ts THEN excluded.unread ELSE unread END,archived=CASE WHEN excluded.ts>ts THEN excluded.archived ELSE archived END", j.String(), name, ts, unread, archived)
	return err
}
func (s *session) history(h *events.HistorySync) {
	if h.Data == nil {
		return
	}
	for _, c := range h.Data.GetConversations() {
		if s.ctx.Err() != nil {
			return
		}
		j, e := types.ParseJID(first(c.GetPnJID(), c.GetID()))
		if e != nil || !supported(j) {
			continue
		}
		j = s.address(j)
		if s.upsert(j, s.name(j, first(c.GetDisplayName(), c.GetName())), int64(c.GetConversationTimestamp()), int(c.GetUnreadCount()), c.GetArchived()) != nil {
			continue
		}
		for _, entry := range c.GetMessages() {
			if entry.GetMessage() == nil {
				continue
			}
			if m, e := s.client.ParseWebMessage(j, entry.GetMessage()); e == nil && m != nil {
				s.insert(j, m, false)
			}
		}
		s.rev.Add(1)
	}
}
func (s *session) groups() {
	ctx, cancel := context.WithTimeout(s.ctx, 35*time.Second)
	defer cancel()
	groups, e := s.client.GetJoinedGroups(ctx)
	if e != nil {
		return
	}
	for _, g := range groups {
		if g != nil {
			s.upsert(g.JID, g.Name, 0, 0, false)
		}
	}
	s.rev.Add(1)
}
func content(m *e2e.Message) (string, string) {
	switch {
	case m == nil:
		return "", ""
	case m.ImageMessage != nil:
		return first(m.ImageMessage.GetCaption(), "📷 Photo"), "photo"
	case m.VideoMessage != nil:
		return first(m.VideoMessage.GetCaption(), "🎥 Video"), "video"
	case m.AudioMessage != nil:
		return "🎙 Voice message", "audio"
	case m.DocumentMessage != nil:
		return first(m.DocumentMessage.GetFileName(), "Document"), "file"
	case m.StickerMessage != nil:
		return "Sticker", "sticker"
	case m.LocationMessage != nil:
		return "📍 Location", "location"
	case m.ContactMessage != nil:
		return first(m.ContactMessage.GetDisplayName(), "Contact"), "contact"
	case m.ProtocolMessage != nil || m.ReactionMessage != nil:
		return "", ""
	}
	return first(m.GetConversation(), m.GetExtendedTextMessage().GetText(), "Unsupported message"), "text"
}
func (s *session) incoming(m *events.Message) {
	j := s.address(m.Info.Chat)
	if !supported(j) {
		return
	}
	var name string
	if !m.Info.IsFromMe && j.Server != types.GroupServer {
		name = m.Info.PushName
	}
	if s.upsert(j, s.name(j, name), 0, 0, false) == nil {
		s.insert(j, m, true)
		s.rev.Add(1)
	}
}
func (s *session) insert(j types.JID, m *events.Message, live bool) {
	i := m.Info
	if i.ID == "" || m.Message == nil {
		return
	}
	if p := m.Message.GetProtocolMessage(); p != nil && p.GetType() == e2e.ProtocolMessage_REVOKE {
		s.db.ExecContext(s.ctx, "UPDATE messages SET body='Message deleted',kind='deleted',media=NULL WHERE jid=? AND id=?", j.String(), p.GetKey().GetID())
		return
	}
	text, kind := content(m.Message)
	if text == "" {
		return
	}
	var raw []byte
	if m.IsViewOnce || m.IsViewOnceV2 || m.IsViewOnceV2Extension {
		text = "View once · Open in WhatsApp"
		kind = "once"
	} else if m.IsEphemeral || m.Message.GetExtendedTextMessage().GetContextInfo().GetExpiration() > 0 {
		text = "Disappearing message · Open in WhatsApp"
		kind = "ephemeral"
	} else if kind == "photo" || kind == "audio" || kind == "video" {
		raw, _ = proto.Marshal(m.Message)
	}
	sender := ""
	if !i.IsFromMe && j.Server == types.GroupServer {
		sender = first(i.PushName, i.Sender.User)
	}
	s.save(j.String(), i.ID, i.Timestamp.Unix(), i.IsFromMe, sender, text, kind, raw, live)
}
func (s *session) save(jid, id string, ts int64, mine bool, sender, text, kind string, raw []byte, live bool) error {
	tx, e := s.db.BeginTx(s.ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	r, e := tx.Exec("INSERT OR IGNORE INTO messages VALUES(?,?,?,?,?,?,?,?)", jid, id, ts, mine, sender, text, kind, raw)
	if e != nil {
		return e
	}
	if n, _ := r.RowsAffected(); n == 1 {
		_, e = tx.Exec("UPDATE conversations SET ts=max(ts,?),unread=unread+? WHERE jid=?", ts, live && !mine, jid)
		if e != nil {
			return e
		}
	}
	return tx.Commit()
}
func (s *session) list(r request) (object, error) {
	rows, e := s.db.QueryContext(s.ctx, "SELECT c.jid,c.name,c.ts,c.unread,c.archived,c.fav,coalesce(m.body,''),coalesce(m.mine,0) FROM conversations c LEFT JOIN messages m ON m.rowid=(SELECT rowid FROM messages WHERE jid=c.jid ORDER BY ts DESC,id DESC LIMIT 1) WHERE (?='' OR instr(lower(c.name||c.jid),lower(?))>0 OR EXISTS(SELECT 1 FROM messages WHERE jid=c.jid AND instr(lower(body),lower(?))>0)) ORDER BY c.ts DESC,c.jid LIMIT 201 OFFSET ?", r.Text, r.Text, r.Text, max(r.Offset, 0))
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []object{}
	for rows.Next() {
		var jid, name, body string
		var ts, unread int64
		var archived, fav, mine bool
		if e = rows.Scan(&jid, &name, &ts, &unread, &archived, &fav, &body, &mine); e != nil {
			return nil, e
		}
		if len(out) == 200 {
			return object{"chats": out, "more": true}, nil
		}
		j, _ := types.ParseJID(jid)
		fallback := j.User
		if j.Server == types.DefaultUserServer {
			fallback = "+" + fallback
		}
		out = append(out, object{"jid": jid, "name": first(name, fallback), "group": j.Server == types.GroupServer, "at": ts * 1000, "unread": unread, "archived": archived, "fav": fav, "text": body, "mine": mine})
	}
	return object{"chats": out}, rows.Err()
}
func (s *session) thread(r request) (object, error) {
	if r.Before == "" {
		s.db.ExecContext(s.ctx, "UPDATE conversations SET unread=0 WHERE jid=?", r.JID)
	}
	query := "SELECT id,ts,mine,sender,body,kind FROM messages WHERE jid=?"
	args := []any{r.JID}
	if r.Before != "" {
		query += " AND (ts,id)<(SELECT ts,id FROM messages WHERE jid=? AND id=?)"
		args = append(args, r.JID, r.Before)
	}
	rows, e := s.db.QueryContext(s.ctx, query+" ORDER BY ts DESC,id DESC LIMIT 81", args...)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []object{}
	for rows.Next() {
		var id, sender, text, kind string
		var ts int64
		var mine bool
		if e = rows.Scan(&id, &ts, &mine, &sender, &text, &kind); e != nil {
			return nil, e
		}
		if len(out) == 80 {
			return object{"messages": out, "more": true}, nil
		}
		out = append(out, object{"id": id, "at": ts * 1000, "text": text, "sender": sender, "mine": mine, "kind": kind})
	}
	return object{"messages": out}, rows.Err()
}
func (s *session) media(ctx context.Context, r request) (object, error) {
	var raw []byte
	if e := s.db.QueryRowContext(ctx, "SELECT media FROM messages WHERE jid=? AND id=?", r.JID, r.ID).Scan(&raw); e != nil {
		return nil, e
	}
	m := &e2e.Message{}
	if proto.Unmarshal(raw, m) != nil {
		return nil, invalid
	}
	const limit = 8 << 20
	var b []byte
	var err error
	var mime string
	switch {
	case m.ImageMessage != nil && m.ImageMessage.GetFileLength() <= limit:
		b, err = s.client.Download(ctx, m.ImageMessage)
		mime = "image/jpeg"
	case m.AudioMessage != nil && m.AudioMessage.GetFileLength() <= limit:
		b, err = s.client.Download(ctx, m.AudioMessage)
		mime = "audio/ogg"
	case m.VideoMessage != nil && m.VideoMessage.GetFileLength() <= limit:
		b, err = s.client.Download(ctx, m.VideoMessage)
		mime = "video/mp4"
	default:
		return nil, invalid
	}
	if err != nil || len(b) > limit {
		return nil, invalid
	}
	return object{"bytes": b, "mime": mime}, nil
}

// Show only calls initiated from this linked account. Sample calls and
// assistant recordings are never mixed into the person's call history.
func (s *session) recentCalls() (object, error) {
	rows, err := s.db.QueryContext(s.ctx, "SELECT c.jid,c.name,o.started,o.seconds FROM outgoing_calls o JOIN conversations c ON c.jid=o.jid ORDER BY o.started DESC LIMIT 100")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	recent := []object{}
	for rows.Next() {
		var jid, name string
		var started, sec int64
		if err = rows.Scan(&jid, &name, &started, &sec); err != nil {
			return nil, err
		}
		j, _ := types.ParseJID(jid)
		recent = append(recent, object{"jid": jid, "name": first(name, j.User), "at": started, "seconds": sec})
	}
	return object{"calls": recent}, rows.Err()
}
