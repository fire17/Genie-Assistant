// Package whatsapp owns the linked device and chat history. Hosts supply a
// private directory and microphone / speaker frames, never account keys.
package whatsapp

import (
	"context"
	"encoding/json"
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
	"CREATE TABLE IF NOT EXISTS reactions(jid TEXT,id TEXT,actor TEXT,emoji TEXT,stamp INTEGER,PRIMARY KEY(jid,id,actor));" +
	"CREATE TABLE IF NOT EXISTS changes(jid TEXT,id TEXT,changed INTEGER,PRIMARY KEY(jid,id));" +
	"CREATE INDEX IF NOT EXISTS thread_time ON messages(jid,ts DESC,id DESC);" +
	"CREATE TABLE IF NOT EXISTS chat_migrations(version INTEGER PRIMARY KEY);"

// Old builds checked wrapper flags but could miss restrictions set directly
// on a media item. Scrub positively identified private content once, before
// search or inbox summaries can show its caption. Keep normal history intact.
func (s *session) prepareMessages() error {
	if _, err := s.db.ExecContext(s.ctx, schema); err != nil {
		return err
	}
	tx, err := s.db.BeginTx(s.ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	result, err := tx.Exec("INSERT OR IGNORE INTO chat_migrations VALUES(1)")
	if err != nil {
		return err
	}
	if n, _ := result.RowsAffected(); n == 0 {
		return tx.Commit()
	}
	if _, err = tx.Exec("UPDATE messages SET kind='unavailable',body='Message unavailable' WHERE kind='text' AND body='Unsupported message' AND media IS NULL"); err != nil {
		return err
	}
	rows, err := tx.Query("SELECT rowid,media FROM messages WHERE length(media) BETWEEN 1 AND ?", maxEnvelope)
	if err != nil {
		return err
	}
	defer rows.Close()
	private := map[int64]string{}
	for rows.Next() {
		var id int64
		var raw []byte
		if err = rows.Scan(&id, &raw); err != nil {
			return err
		}
		if _, kind := decodeMedia(raw); kind != "" {
			private[id] = kind
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	for id, kind := range private {
		if _, err = tx.Exec("UPDATE messages SET kind=?,body=?,media=NULL WHERE rowid=?", kind, privateLabel(kind), id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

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
	s.markCommunities(groups)
	for _, g := range groups {
		if g != nil {
			s.upsert(g.JID, g.Name, 0, 0, false)
		}
	}
	s.rev.Add(1)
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
	env := unwrap(m.Message)
	if m.RawMessage != nil && m.RawMessage != m.Message {
		// ParseWebMessage replaces history edits with their new payload and
		// target ID. Recover the protocol timestamp from the original envelope.
		raw := unwrap(m.RawMessage)
		if raw.edit != nil || raw.private != "" {
			env = raw
		}
	}
	if m.IsViewOnce || m.IsViewOnceV2 || m.IsViewOnceV2Extension {
		env.private = "once"
	} else if m.IsEphemeral || m.SourceWebMsg.GetEphemeralDuration() > 0 || m.SourceWebMsg.GetEphemeralExpirationTimestamp() > 0 {
		env.private = "ephemeral"
	}
	jid, id := j.String(), i.ID
	if env.private == "" {
		if p := env.msg.GetProtocolMessage(); p != nil && p.GetType() == e2e.ProtocolMessage_REVOKE {
			s.revoke(jid, p.GetKey().GetID(), i.Timestamp.Unix())
			return
		}
		if s.processReaction(j, m, env.msg) {
			return
		}
	}
	text, kind := content(env.msg)
	var raw []byte
	switch {
	case env.private != "":
		text, kind = privateLabel(env.private), env.private
	case text == "":
		// A repeated sync can identify an old generic bubble as metadata.
		if !live {
			s.db.ExecContext(s.ctx, "DELETE FROM messages WHERE jid=? AND id=? AND kind='unavailable'", jid, id)
		}
		return
	case kind == "photo" || kind == "audio" || kind == "video" || kind == "sticker":
		if proto.Size(env.msg) <= maxEnvelope {
			raw, _ = proto.Marshal(env.msg)
		}
	}
	sender := ""
	if !i.IsFromMe && j.Server == types.GroupServer {
		sender = first(i.PushName, i.Sender.User)
	}
	if env.edited || m.IsEdit || i.Edit == types.EditAttributeMessageEdit {
		if env.edit != nil {
			id = env.edit.GetKey().GetID()
		}
		if id == "" {
			return
		}
		stamp := env.edit.GetTimestampMS()
		if stamp == 0 {
			stamp = i.Timestamp.UnixMilli()
		}
		if s.edit(jid, id, i.Timestamp.Unix(), stamp, i.IsFromMe, sender, text, kind, raw) != nil {
			return
		}
	} else if s.save(jid, id, i.Timestamp.Unix(), i.IsFromMe, sender, text, kind, raw, live) != nil {
		return
	}
	for _, r := range m.SourceWebMsg.GetReactions() {
		s.reaction(j, id, r.GetKey().GetParticipant(), r.GetKey().GetFromMe(), r.GetText(), r.GetSenderTimestampMS())
	}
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
	} else {
		// Keep unread counts stable on repeated history chunks. Only replace
		// legacy placeholders and missing data, never overwrite an edit.
		if _, e = tx.Exec(`UPDATE messages SET body=?,kind=?,media=? WHERE jid=? AND id=? AND
		    (kind='unavailable' OR (kind='sticker' AND media IS NULL AND ?='sticker')
		    OR (? IN ('once','ephemeral') AND kind!='deleted'))`, text, kind, raw, jid, id, kind, kind); e != nil {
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
	if r.Before == "" && r.Flag {
		s.db.ExecContext(s.ctx, "UPDATE conversations SET unread=0 WHERE jid=?", r.JID)
	}
	query := `SELECT m.id,m.ts,m.mine,m.sender,m.body,m.kind,
		CASE WHEN length(m.media)<=? THEN m.media END,
		EXISTS(SELECT 1 FROM changes WHERE jid=m.jid AND id=m.id),
		(SELECT json_group_array(json_object('emoji',emoji,'count',n)) FROM
			(SELECT emoji,count(*) n FROM reactions WHERE jid=m.jid AND id=m.id AND emoji!=''
			 GROUP BY emoji ORDER BY n DESC,emoji LIMIT 8))
		FROM messages m WHERE m.jid=?`
	args := []any{maxEnvelope, r.JID}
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
		var mine, edited bool
		var media, reactions []byte
		if e = rows.Scan(&id, &ts, &mine, &sender, &text, &kind, &media, &edited, &reactions); e != nil {
			return nil, e
		}
		if len(out) == 80 {
			return object{"messages": out, "more": true}, nil
		}
		row := object{"id": id, "at": ts * 1000, "text": text, "sender": sender, "mine": mine, "kind": kind}
		if kind == "photo" || kind == "video" || kind == "audio" || kind == "sticker" {
			m, private := decodeMedia(media)
			if private != "" {
				row["text"], row["kind"] = privateLabel(private), private
			} else if m != nil {
				mediaFields(m, row)
			} else {
				row["caption"] = ""
			}
		}
		if edited && kind != "deleted" {
			row["edited"] = true
		}
		if len(reactions) > 2 && kind != "deleted" {
			row["reactions"] = json.RawMessage(reactions)
		}
		out = append(out, row)
	}
	return object{"messages": out}, rows.Err()
}
func (s *session) media(ctx context.Context, r request) (object, error) {
	m, err := s.storedMedia(ctx, r)
	if err != nil {
		return nil, err
	}
	const limit = 8 << 20
	var b []byte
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
	case m.StickerMessage != nil && !m.StickerMessage.GetIsLottie() && m.StickerMessage.GetFileLength() <= limit:
		b, err = s.client.Download(ctx, m.StickerMessage)
		mime = "image/webp"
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
