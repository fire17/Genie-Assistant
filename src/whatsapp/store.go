// Package whatsapp owns the linked device and chat history. Hosts supply a
// private directory and microphone / speaker frames, never account keys.
package whatsapp

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	_ "github.com/mattn/go-sqlite3"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/proto/waWeb"
	"github.com/polymorfa/hypermeow/store"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

type object = map[string]any

var invalid = errors.New("invalid request")

const schema = historySchema + "CREATE TABLE IF NOT EXISTS chat_drafts(jid TEXT PRIMARY KEY, body TEXT NOT NULL);" + draftMentionSchema + draftActivitySchema + settingSchema + incomingSchema + receiptSchema + "CREATE TABLE IF NOT EXISTS outgoing_calls(started INTEGER PRIMARY KEY,jid TEXT NOT NULL,seconds INTEGER DEFAULT 0);" +
	"CREATE TABLE IF NOT EXISTS conversations(jid TEXT PRIMARY KEY,name TEXT NOT NULL DEFAULT '',ts INTEGER DEFAULT 0,unread INTEGER DEFAULT 0,archived INTEGER DEFAULT 0,fav INTEGER DEFAULT 0);" +
	"CREATE TABLE IF NOT EXISTS messages(jid TEXT,id TEXT,ts INTEGER,mine INTEGER,sender TEXT,body TEXT,kind TEXT,media BLOB,PRIMARY KEY(jid,id));" +
	"CREATE TABLE IF NOT EXISTS reactions(jid TEXT,id TEXT,actor TEXT,emoji TEXT,stamp INTEGER,PRIMARY KEY(jid,id,actor));" +
	"CREATE TABLE IF NOT EXISTS changes(jid TEXT,id TEXT,changed INTEGER,PRIMARY KEY(jid,id));" +
	"CREATE INDEX IF NOT EXISTS thread_time ON messages(jid,ts DESC,id DESC);" +
	"CREATE TABLE IF NOT EXISTS message_peers(jid TEXT,id TEXT,peer TEXT,PRIMARY KEY(jid,id));" +
	"CREATE TABLE IF NOT EXISTS chat_flags(jid TEXT PRIMARY KEY,pinned INTEGER DEFAULT 0,muted INTEGER DEFAULT 0);" +
	"CREATE TABLE IF NOT EXISTS post_flags(jid TEXT,id TEXT,star INTEGER DEFAULT 0,hidden INTEGER DEFAULT 0,reply TEXT DEFAULT '',PRIMARY KEY(jid,id));" +
	"CREATE TABLE IF NOT EXISTS chat_migrations(version INTEGER PRIMARY KEY);" + alertsSchema + stickerSchema + quoteSchema + pollSchema + avatarSchema + readSyncSchema + readOutSchema + macArchiveSchema + macReplySchema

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
	_, err := s.db.ExecContext(s.ctx, `INSERT INTO conversations(jid,name,ts,unread,archived) VALUES(?1,?2,?3,
    coalesce((SELECT CASE WHEN flag THEN 0 ELSE max(1,?4) END FROM chat_setting WHERE jid=?1 AND kind='read' AND id='' AND until>=?3*1000),?4),
    coalesce((SELECT flag FROM chat_setting WHERE jid=?1 AND kind='archive' AND id=''),?5))
    ON CONFLICT(jid) DO UPDATE SET name=ifnull(nullif(excluded.name,''),name),ts=max(ts,excluded.ts),
    unread=CASE WHEN excluded.ts>ts THEN excluded.unread ELSE unread END,
    archived=CASE WHEN excluded.ts>ts THEN excluded.archived ELSE archived END`, j.String(), name, ts, unread, archived)
	return err
}
func (s *session) history(h *events.HistorySync) {
	if h.Data == nil {
		return
	}
	for _, r := range h.Data.GetCallLogRecords() {
		if s.ctx.Err() != nil {
			return
		}
		s.syncCall(r, 0)
	}
	for _, st := range h.Data.GetStatusV3Messages() {
		if s.ctx.Err() != nil {
			return
		}
		if st == nil || st.GetKey().GetRemoteJID() != "" && st.GetKey().GetRemoteJID() != statusFeed {
			continue
		}
		if m, e := s.client.ParseWebMessage(types.StatusBroadcastJID, st); e == nil {
			s.statusMessage(m)
		}
	}
	for _, c := range s.historyPriority(h.Data.GetConversations(), time.Now()) {
		if s.ctx.Err() != nil {
			return
		}
		j, e := types.ParseJID(first(c.GetPnJID(), c.GetID()))
		if e != nil || !supported(j) {
			continue
		}
		j = s.address(j)
		unread := int(c.GetUnreadCount())
		if c.GetMarkedAsUnread() {
			unread = max(1, unread)
		}
		if s.upsert(j, s.name(j, first(c.GetDisplayName(), c.GetName())), int64(c.GetConversationTimestamp()), unread, c.GetArchived()) != nil {
			continue
		}
		if c.Pinned != nil {
			rank := int64(c.GetPinned())
			// Compact ordinal ranks start at 1. Unix pin clocks use newest first.
			if rank > 0 && rank < 1000000 {
				rank = -rank
			} else if rank > 0 {
				rank = receiptMillis(rank)
			}
			_ = s.applySetting(j, time.Time{}, setting{kind: "pin", flag: c.GetPinned() > 0, until: rank})
		}
		if c.GetMuteEndTime() > 0 {
			s.muteUntil(j, time.Time{}, true, int64(c.GetMuteEndTime()))
		}
		for _, entry := range c.GetMessages() {
			s.historyMessagePins(j, entry.GetMessage())
			if entry.GetMessage() == nil || s.historyStub(j, entry.GetMessage()) {
				continue
			}
			if m, e := s.client.ParseWebMessage(j, entry.GetMessage()); e == nil && m != nil {
				s.insert(j, m, false)
			}
		}
		s.reconcileHistoryReads(j.String())
		s.rev.Add(1)
		s.wakeVisible(j)
	}
	s.restoreLinkedHistory()
}
func (s *session) groups() {
	ctx, cancel := context.WithTimeout(s.ctx, 35*time.Second)
	defer cancel()
	version := s.receiptGroups.version()
	groups, e := s.client.GetJoinedGroups(ctx)
	if e != nil {
		return
	}
	s.markCommunities(groups)
	s.cacheReceiptGroups(version, groups)
	for _, g := range groups {
		if g != nil {
			s.upsert(g.JID, g.Name, 0, 0, false)
		}
	}
	s.rev.Add(1)
}
func (s *session) incoming(m *events.Message) {
	if m.Info.Chat == types.StatusBroadcastJID {
		s.statusMessage(m)
		return
	}
	s.expireMutes()
	j := s.address(m.Info.Chat)
	if !supported(j) {
		return
	}
	var name string
	if !m.Info.IsFromMe && j.Server != types.GroupServer {
		name = m.Info.PushName
	}
	if s.upsert(j, s.name(j, name), 0, 0, false) == nil {
		s.insert(j, m, m.UnavailableRequestID == "")
		if j.Server == types.DefaultUserServer {
			var duplicate int
			if s.db.QueryRowContext(s.ctx, `SELECT 1 FROM whatsmeow_lid_map l JOIN conversations c ON c.jid=l.lid||'@lid' WHERE l.pn=?`, j.User).Scan(&duplicate) == nil {
				s.contactChange()
			}
		}
		if m.UnavailableRequestID != "" {
			s.reconcileHistoryReads(j.String())
		}
		s.notifyAlerts()
		s.rev.Add(1)
		s.wakeVisible(j)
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
		} else if env.album == nil {
			env.album = raw.album
		}
	}
	if m.IsViewOnce || m.IsViewOnceV2 || m.IsViewOnceV2Extension {
		env.private = "once"
	} else if m.IsEphemeral || m.SourceWebMsg.GetEphemeralDuration() > 0 || m.SourceWebMsg.GetEphemeralExpirationTimestamp() > 0 {
		env.private = "ephemeral"
	}
	jid, id := j.String(), i.ID
	if !live && env.private == "" && env.edit != nil && env.msg != nil {
		// ParseWebMessage sometimes replaces the event ID with its edit
		// target. Only use the outer history key to discard that event.
		if outer := m.SourceWebMsg.GetKey().GetID(); outer != "" && outer != env.edit.GetKey().GetID() {
			s.clearPlaceholder(jid, outer)
		}
	}
	if env.private == "" {
		if p := env.msg.GetPinInChatMessage(); p != nil {
			if !live && id != p.GetKey().GetID() {
				s.clearPlaceholder(jid, id)
			}
			duration := env.msg.GetMessageContextInfo().GetMessageAddOnDurationInSecs()
			if duration == 0 {
				duration = m.RawMessage.GetMessageContextInfo().GetMessageAddOnDurationInSecs()
			}
			s.saveMessagePin(j, p.GetKey(), p.GetType(), p.GetSenderTimestampMS(), i.Timestamp.UnixMilli(), duration)
			return
		}
		if p := env.msg.GetProtocolMessage(); p != nil && p.GetType() == e2e.ProtocolMessage_REVOKE {
			if !live && id != p.GetKey().GetID() {
				s.clearPlaceholder(jid, id)
			}
			s.revoke(jid, p.GetKey().GetID(), i.Timestamp.Unix())
			return
		}
		if env.msg.GetPollUpdateMessage() != nil {
			if !live && id != env.msg.GetPollUpdateMessage().GetPollCreationMessageKey().GetID() {
				s.clearPlaceholder(jid, id)
			}
			s.incomingBallot(j, m, env.msg)
			return
		}
		if s.processReaction(j, m, env.msg) {
			if !live && id != env.msg.GetReactionMessage().GetKey().GetID() && id != env.msg.GetEncReactionMessage().GetTargetMessageKey().GetID() {
				s.clearPlaceholder(jid, id)
			}
			return
		}
	}
	text, kind := content(env.msg)
	var raw []byte
	if env.private == "" && text != "" {
		raw = pollPayload(env.msg)
	}
	switch {
	case env.private != "":
		text, kind = privateLabel(env.private), env.private
	case text == "":
		// A repeated sync can identify an old generic bubble as metadata.
		if !live && kind == "" && !env.edited && env.msg != nil && proto.Size(env.msg) > 0 {
			s.clearPlaceholder(jid, id)
		}
		return
	case kind == "notice":
		s.save(jid, id, i.Timestamp.Unix(), false, "", text, kind, nil, false)
		return
	case raw != nil:
		kind = "poll"
	case kind == "text":
		if !i.IsFromMe {
			raw = quickReplyPayload(env.msg)
		}
		if raw == nil {
			raw = textPayload(j, text, env.msg)
		}
	case kind == "contact" || kind == "location":
		raw = sharePayload(env.msg, kind)
	case kind == "photo" || kind == "audio" || kind == "video" || kind == "sticker" || kind == "file":
		if proto.Size(env.msg) <= maxEnvelope {
			if env.album == nil && m.SourceWebMsg.GetMessage() != nil && m.SourceWebMsg.GetMessage() != m.RawMessage && m.SourceWebMsg.GetMessage() != m.Message {
				env.album = unwrap(m.SourceWebMsg.GetMessage()).album
			}
			raw, _ = proto.Marshal(withAlbum(env.msg, env.album))
			if len(raw) > maxEnvelope {
				raw, _ = proto.Marshal(env.msg)
			}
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
		if kind == "text" && isQuickReplyData(raw) && !s.acceptButtonSource(jid, id, i.Sender, text, true) {
			return
		}
		stamp := env.edit.GetTimestampMS()
		if stamp == 0 {
			stamp = i.Timestamp.UnixMilli()
		}
		if s.edit(jid, id, i.Timestamp.Unix(), stamp, i.IsFromMe, sender, text, kind, raw) != nil {
			return
		}
	} else if kind == "text" && isQuickReplyData(raw) && !s.acceptButtonSource(jid, id, i.Sender, text, false) {
		return
	} else if s.save(jid, id, i.Timestamp.Unix(), i.IsFromMe, sender, text, kind, raw, live) != nil {
		return
	}
	if j.Server == types.GroupServer && !i.IsFromMe && supported(i.Sender) && i.Sender.Server != types.GroupServer {
		s.db.ExecContext(s.ctx, "INSERT OR IGNORE INTO message_peers VALUES(?,?,?)", jid, id, i.Sender.ToNonAD().String())
	}
	reply, target := directQuote(env.msg, jid, id)
	if env.private != "" {
		reply = ""
	}
	if reply != "" && target != "" {
		s.db.ExecContext(s.ctx, recordQuote, target, jid, id)
	}
	if reply != "" || m.SourceWebMsg.GetStarred() {
		s.db.ExecContext(s.ctx, `INSERT INTO post_flags(jid,id,star,reply)
  SELECT jid,id,?,? FROM messages WHERE jid=? AND id=? AND kind NOT IN ('deleted','ephemeral','once','masked')
  ON CONFLICT(jid,id) DO UPDATE SET reply=excluded.reply WHERE post_flags.reply='' AND excluded.reply!=''`, m.SourceWebMsg.GetStarred(), reply, jid, id)
	}
	if i.IsFromMe {
		if live && j.Server == types.GroupServer && m.SourceWebMsg == nil && m.RetryCount == 0 &&
			!env.edited && !m.IsEdit && i.Edit == types.EditAttributeEmpty {
			s.rememberAudience(j, id, s.receiptGroups.mirrored(j, i.Timestamp))
		}
		s.historyReceipts(j, id, m.SourceWebMsg)
	} else if kind == "audio" && m.SourceWebMsg.GetStatus() == waWeb.WebMessageInfo_PLAYED {
		_, _ = s.db.ExecContext(s.ctx, recordIncomingPlayed, jid, id)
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
		alert := live && !mine
		if alert {
			rowID, _ := r.LastInsertId()
			alert, e = reconcileIncomingRead(tx, jid, id, ts, rowID)
			if e != nil {
				return e
			}
		}
		_, e = tx.Exec("UPDATE conversations SET ts=max(ts,?),unread=unread+? WHERE jid=?", ts, alert, jid)
		if e != nil {
			return e
		}
		if alert {
			s.queueAlert(tx, jid, id)
		}
	} else {
		// Keep unread counts stable on repeated history chunks. Only replace
		// legacy placeholders and missing data, never overwrite an edit.
		if len(raw) > 0 {
			var previous []byte
			err := tx.QueryRow(`SELECT media FROM messages WHERE jid=? AND id=? AND kind=? AND length(media) BETWEEN 1 AND ?`, jid, id, kind, maxEnvelope).Scan(&previous)
			if err == nil {
				raw = upgradedPreview(previous, raw)
				if raw == nil {
					return tx.Commit()
				}
			}
		}
		if _, e = tx.Exec(`UPDATE messages SET body=?,kind=?,media=? WHERE jid=? AND id=? AND
       ((kind='unavailable' OR (kind='text' AND ?='poll') OR (kind=? AND ?))
        AND NOT EXISTS(SELECT 1 FROM changes WHERE jid=messages.jid AND id=messages.id)
        OR (? IN ('once','ephemeral','masked') AND kind!='deleted'))`, text, kind, raw, jid, id, kind, kind, len(raw) > 0, kind); e != nil {
			return e
		}
	}
	if e = tx.Commit(); e == nil {
		s.noteRestriction(kind)
	}
	return e
}

// Only inspect small, local audio descriptors for inbox and quote previews.
// Oversized records keep their text fallback. Never load the recording itself.
const maxPreviewAudioEnvelope = 64 << 10

const incomingPlayedColumn = `CASE WHEN m.mine=0 AND m.kind='audio' THEN EXISTS(
 SELECT 1 FROM incoming_played WHERE jid=m.jid AND id=m.id) ELSE 0 END`

func (s *session) list(r request) (object, error) {
	// Rank and search first. Resolve the last visible message, draft and
	// receipts only for this page (including one look-ahead row). Keep the
	// outer order explicit so ties paginate identically on every host.
	rows, e := s.db.QueryContext(s.ctx, `WITH named AS (SELECT b.jid,b.ts,b.unread,b.archived,b.fav, `+contactSQL("b.jid", "b.name")+` AS name FROM conversations b), page AS (
    SELECT c.jid,c.name,c.ts,c.unread,c.archived,c.fav,coalesce(cf.pinned,0) AS pinned,
      CASE WHEN cf.pinned THEN coalesce(nullif(pin.stamp,0),pin.until,0) ELSE 0 END AS pin_rank,
      coalesce(cf.muted,0) AS muted, coalesce(da.edited,0) AS draft_at,
      CASE WHEN cf.pinned THEN 0 ELSE coalesce(da.edited,0) END AS draft_rank
    FROM named c LEFT JOIN chat_flags cf ON cf.jid=c.jid
    LEFT JOIN draft_activity da ON da.jid=c.jid
    LEFT JOIN chat_setting pin ON pin.jid=c.jid AND pin.kind='pin' AND pin.id=''
    WHERE (?='' OR instr(lower(c.name||c.jid),lower(?))>0 OR EXISTS(
      SELECT 1 FROM messages v LEFT JOIN post_flags p ON p.jid=v.jid AND p.id=v.id
      WHERE v.jid=c.jid AND coalesce(p.hidden,0)=0 AND instr(lower(v.body),lower(?))>0))
    ORDER BY pinned DESC,pin_rank DESC,draft_rank DESC,c.ts DESC,c.jid LIMIT 201 OFFSET ?
  )
  SELECT c.jid,c.name,c.ts,c.unread,c.archived,c.fav,coalesce(m.body,''),coalesce(m.kind,''),coalesce(m.mine,0),
    c.pinned,c.pin_rank,c.muted,c.draft_at,coalesce(substr(d.body,1,96),''),`+receiptColumn+`,
    CASE WHEN m.kind='audio' AND length(m.media) BETWEEN 1 AND ? THEN m.media END,`+incomingPlayedColumn+`
  FROM page c LEFT JOIN chat_drafts d ON d.jid=c.jid
  LEFT JOIN messages m ON m.rowid=(
    SELECT v.rowid FROM messages v LEFT JOIN post_flags p ON p.jid=v.jid AND p.id=v.id
    WHERE v.jid=c.jid AND coalesce(p.hidden,0)=0 ORDER BY v.ts DESC,v.id DESC LIMIT 1)
  ORDER BY c.pinned DESC,c.pin_rank DESC,c.draft_rank DESC,c.ts DESC,c.jid`, s.client.Store.GetJID().String(), r.Text, r.Text, r.Text, max(r.Offset, 0), maxPreviewAudioEnvelope)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []object{}
	var more bool
	var lids []types.JID
	byLID := make(map[types.JID]object)
	for rows.Next() {
		var jid, name, body, kind, draft string
		var receipt, audio []byte
		var ts, unread int64
		var pinRank, draftAt int64
		var archived, fav, mine, pinned, muted, played bool
		if e = rows.Scan(&jid, &name, &ts, &unread, &archived, &fav, &body, &kind, &mine, &pinned, &pinRank, &muted, &draftAt, &draft, &receipt, &audio, &played); e != nil {
			return nil, e
		}
		if len(out) == 200 {
			more = true
			break
		}
		j, _ := types.ParseJID(jid)
		fallback := j.User
		if j.Server == types.DefaultUserServer {
			fallback = "+" + fallback
		}
		row := object{"draftAt": draftAt, "draftPreview": draft, "receipt": json.RawMessage(receipt), "jid": jid, "name": first(name, fallback), "group": j.Server == types.GroupServer, "at": ts * 1000, "unread": unread, "archived": archived, "fav": fav, "pinned": pinned, "pinRank": pinRank, "muted": muted, "text": body, "kind": kind, "mine": mine}
		if j.Server == types.HiddenUserServer && j.ToNonAD() == j && j.String() == jid && groupIdentity.MatchString(j.User) {
			lids = append(lids, j)
			byLID[j] = row
		}
		if len(audio) > 0 {
			m, private := decodeMedia(audio)
			if private != "" {
				row["text"], row["kind"] = privateLabel(private), private
			} else if a := m.GetAudioMessage(); a != nil {
				row["seconds"], row["fileAudio"] = a.GetSeconds(), !a.GetPTT()
				if played && a.GetPTT() {
					row["incomingPlayed"] = true
				}
			}
		}
		out = append(out, row)
	}
	// The linked device's LID map shares this single SQLite connection.
	// Release even the look-ahead row before doing one local batch lookup.
	if err := rows.Close(); err != nil {
		return nil, err
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// A mapping may arrive after an old thread was stored under its LID.
	// Keep the original JID for every action. Never infer a phone from the
	// digits of an opaque identifier or query the network for a match.
	if len(lids) != 0 && s.client.Store.LIDs != nil {
		batch, ok := s.client.Store.LIDs.(store.LIDBatchReverseStore)
		var phones map[types.JID]types.JID
		if ok {
			if mapped, err := batch.GetManyPNsForLIDs(s.ctx, lids); err == nil {
				phones = mapped
			}
		}
		for _, lid := range lids {
			pn := phones[lid]
			if !ok {
				pn = s.address(lid)
			}
			if phoneJID(pn) && number.MatchString(pn.User) {
				byLID[lid]["identityPhone"] = "+" + pn.User
			}
		}
	}
	result := object{"chats": out}
	if more {
		result["more"] = true
	}
	return result, nil
}
func (s *session) thread(r request) (object, error) {
	if r.Phase == "buttons" {
		if r.ID == "" {
			return nil, invalid
		}
		return s.readThread(request{JID: r.JID}, r.ID)
	}
	if r.Phase == "pins" {
		pins, err := s.messagePins(r.JID)
		return object{"pins": pins}, err
	}
	return s.threadWindow(r, r.Before == "" && r.Phase != "sync")
}

// A search result can open a composer even when its window begins in history.
// Ordinary pagination reuses the open composer and needs no copy of the draft.
func (s *session) threadWindow(r request, withDraft bool) (object, error) {
	result, err := s.readThread(r, "")
	if err == nil && (withDraft || r.Phase == "sync") {
		result["pins"], err = s.messagePins(r.JID)
	}
	if err != nil || !withDraft {
		return result, err
	}
	// An outgoing run can span the entire recent window. Only the time
	// of the last visible inbound post is needed for reply selection.
	var inbound int64
	err = s.db.QueryRowContext(s.ctx, `SELECT m.ts FROM messages m LEFT JOIN post_flags p ON p.jid=m.jid AND p.id=m.id
		WHERE m.jid=? AND m.mine=0 AND m.kind NOT IN ('notice','deleted','unavailable') AND coalesce(p.hidden,0)=0
		ORDER BY m.ts DESC,m.id DESC LIMIT 1`, r.JID).Scan(&inbound)
	if err != nil && err != sql.ErrNoRows {
		return nil, err
	}
	result["lastInbound"] = inbound * 1000
	var text string
	err = s.db.QueryRowContext(s.ctx, "SELECT body FROM chat_drafts WHERE jid=?", r.JID).Scan(&text)
	if err == nil {
		result["draft"] = text
		if tags := s.draftTags(s.ctx, r.JID, text); len(tags) > 0 {
			result["draftTags"] = tags
		}
	} else if err != sql.ErrNoRows {
		return nil, err
	}
	return result, nil
}
func (s *session) readThread(r request, onlyID string) (object, error) {
	// Fetching, preloading and searching never imply the user saw a message.
	query := `SELECT m.rowid,m.id,m.ts,m.mine,` + contactSQL("author.peer", "m.sender") + `,m.body,m.kind,
		CASE WHEN length(m.media)<=? THEN m.media END,
		EXISTS(SELECT 1 FROM changes WHERE jid=m.jid AND id=m.id),
		(SELECT json_group_array(json_object('emoji',emoji,'count',n)) FROM
			(SELECT emoji,count(*) n FROM reactions WHERE jid=m.jid AND id=m.id AND emoji!=''
			 GROUP BY emoji ORDER BY n DESC,emoji LIMIT 8))
		,coalesce(p.star,0),CASE WHEN p.reply<>'' AND EXISTS(SELECT 1 FROM changes c WHERE c.jid=orig.jid AND c.id=orig.id)
  THEN substr(orig.body,1,240) ELSE coalesce(p.reply,'') END,
  coalesce(q.target,''),coalesce(orig.mine,0),coalesce(` + contactSQL("quoted.peer", "orig.sender") + `,''),coalesce(orig.kind,''),coalesce(qf.hidden,0),
  CASE WHEN orig.kind='audio' AND coalesce(qf.hidden,0)=0 AND p.reply<>'' AND length(orig.media) BETWEEN 1 AND ? THEN orig.media END,
  coalesce(author.peer,''),
  ` + incomingPlayedColumn + `,
  coalesce((SELECT emoji FROM reactions WHERE jid=m.jid AND id=m.id AND actor='self'),''),` + receiptColumn + `
  FROM messages m LEFT JOIN post_flags p ON p.jid=m.jid AND p.id=m.id
  LEFT JOIN quote_targets q ON q.jid=m.jid AND q.id=m.id
  LEFT JOIN messages orig ON orig.jid=q.jid AND orig.id=q.target
  LEFT JOIN post_flags qf ON qf.jid=q.jid AND qf.id=q.target
  LEFT JOIN message_peers author ON author.jid=m.jid AND author.id=m.id
  LEFT JOIN message_peers quoted ON quoted.jid=q.jid AND quoted.id=q.target
  WHERE m.jid=? AND coalesce(p.hidden,0)=0`
	args := []any{s.client.Store.GetJID().String(), maxEnvelope, maxPreviewAudioEnvelope, r.JID}
	if onlyID != "" {
		query += " AND m.id=?"
		args = append(args, onlyID)
	}
	if r.Before != "" {
		query += " AND (m.ts,m.id)<(SELECT ts,id FROM messages WHERE jid=? AND id=?)"
		args = append(args, r.JID, r.Before)
	}
	// Keep search, quotes and earlier clients on their existing window.
	// Bound the SQL read itself, before decoding any media envelopes.
	limit := 80
	forward := false
	read := s.db.QueryContext
	var conn *sql.Conn
	if onlyID == "" && r.Op == "thread" {
		switch r.Phase {
		case "recent":
			limit = 24
		case "page":
			limit = 32
		case "sync":
			// The usual tight window also updates recent edits and receipts.
			// After a lengthy disconnect, never jump straight over a gap.
			// Probe just the indexed keys, then decode one contiguous page.
			if r.Tail != nil && r.Before == "" && *r.Tail == "" {
				forward = true
			} else if r.Tail != nil && r.Before == "" {
				// Keep the single connection across both reads. Otherwise
				// an arrival between them could push the first new row out.
				var err error
				conn, err = s.db.Conn(s.ctx)
				if err != nil {
					return nil, err
				}
				defer conn.Close()
				read = conn.QueryContext
				var found int
				err = conn.QueryRowContext(s.ctx, `SELECT 1 FROM messages m
                    LEFT JOIN post_flags p ON p.jid=m.jid AND p.id=m.id
                    WHERE m.jid=? AND (m.ts,m.id)>(SELECT ts,id FROM messages WHERE jid=? AND id=?)
                    AND coalesce(p.hidden,0)=0 ORDER BY m.ts ASC,m.id ASC LIMIT 1 OFFSET ?`,
					r.JID, r.JID, *r.Tail, limit).Scan(&found)
				if err != nil && err != sql.ErrNoRows {
					return nil, err
				}
				forward = err == nil
			}
			if forward && *r.Tail != "" {
				query += " AND (m.ts,m.id)>(SELECT ts,id FROM messages WHERE jid=? AND id=?)"
				args = append(args, r.JID, *r.Tail)
			} else if r.ID != "" && r.Before == "" {
				// Start at the oldest loaded row, not the beginning of the
				// database. A removed cursor falls back to the latest window.
				query += " AND (m.ts,m.id)>=(SELECT ts,id FROM messages WHERE jid=? AND id=? UNION ALL SELECT 0,'' LIMIT 1)"
				args = append(args, r.JID, r.ID)
			}
		}
	}
	args = append(args, limit+1)
	order := " ORDER BY m.ts DESC,m.id DESC LIMIT ?"
	if forward {
		order = " ORDER BY m.ts ASC,m.id ASC LIMIT ?"
	}
	rows, e := read(s.ctx, query+order, args...)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []object{}
	var edge object
	var more bool
	var lastTS, lastRow int64
	for rows.Next() {
		var id, sender, text, kind string
		var rowID, ts int64
		var peer string
		var mine, edited, star, played bool
		var reply, ownReaction, originID, originAuthor, originKind string
		var originMine, originHidden bool
		var media, reactions, receipt, originAudio []byte
		if e = rows.Scan(&rowID, &id, &ts, &mine, &sender, &text, &kind, &media, &edited, &reactions, &star, &reply, &originID, &originMine, &originAuthor, &originKind, &originHidden, &originAudio, &peer, &played, &ownReaction, &receipt); e != nil {
			return nil, e
		}
		if len(out) == limit {
			more = true
			break
		}
		row := object{"id": id, "at": ts * 1000, "text": text, "sender": sender, "mine": mine, "kind": kind}
		// Keep pagination stable, but break same-second read ties by arrival,
		// never by random protocol IDs. Do not expose local database row IDs.
		if onlyID == "" && r.Before == "" && (edge == nil || ts > lastTS || ts == lastTS && rowID > lastRow) {
			delete(edge, "readEdge")
			edge, lastTS, lastRow = row, ts, rowID
			row["readEdge"] = true
		}
		if played {
			row["incomingPlayed"] = true
		}
		if kind == "notice" {
			row["hasPeer"] = false
			out = append(out, row)
			continue
		}
		if len(receipt) > 0 {
			row["receipt"] = json.RawMessage(receipt)
		}
		if kind == "text" {
			if replies := parseQuickReplies(media); len(replies) > 0 && !mine {
				labels := make([]string, len(replies))
				for i, b := range replies {
					labels[i] = b.Label
				}
				row["quickReplies"] = labels
				row["quickReplyRevision"] = quickReplyRevision(r.JID, id, text, media)
			} else if len(media) != 0 {
				refs, card := splitTextPayload(media)
				if card != nil {
					row["linkPreview"] = card
				}
				if len(refs) > 0 {
					row["_mentionRefs"] = refs
				}
			}
			row["textRev"] = thumbnailRevision([]byte(text))
		}
		row["star"] = star
		row["hasPeer"] = mine || peer != "" || !strings.HasSuffix(r.JID, "@"+types.GroupServer)
		if kind == "contact" || kind == "location" {
			var c sharedCard
			if json.Unmarshal(media, &c) == nil && c.valid(kind) {
				row["shared"] = &c
				row["caption"] = ""
			}
		}
		if kind == "poll" {
			var p pollCard
			if json.Unmarshal(media, &p) == nil && p.valid() {
				row["poll"] = &p
			}
		}
		if kind == "unavailable" {
			row["reason"] = "missing_history"
			if text != unavailable {
				row["reason"] = "format"
			}
		}
		if kind == "photo" || kind == "video" || kind == "audio" || kind == "sticker" || kind == "file" {
			m, private := decodeMedia(media)
			if private != "" {
				row["text"], row["kind"] = privateLabel(private), private
			} else if m != nil {
				mediaFields(m, row)
				if album, ok := row["album"].(string); ok && peer != "" {
					row["albumSender"] = thumbnailRevision([]byte(album + "\x00" + peer))
				}
				row["thumbRev"] = thumbnailRevision(media)
			} else {
				if kind != "file" {
					row["caption"] = ""
				}
			}
		}
		if row["kind"] != "deleted" && row["kind"] != "once" && row["kind"] != "ephemeral" && row["kind"] != "masked" {
			if reply != "" {
				switch {
				case originID == "":
					row["reply"] = reply // legacy snippet with no verified destination
				case originHidden || originKind == "" || originKind == "deleted" || originKind == "once" || originKind == "masked" || originKind == "ephemeral" || originKind == "unavailable" || originKind == "notice":
					row["replyBlocked"] = true
				default:
					if len(originAudio) > 0 {
						origin, private := decodeMedia(originAudio)
						if private != "" {
							row["replyBlocked"] = true
							break
						}
						if a := origin.GetAudioMessage(); a != nil {
							row["replySeconds"], row["replyFileAudio"] = a.GetSeconds(), !a.GetPTT()
						}
					}
					row["replyKind"] = originKind
					row["reply"], row["replyId"] = reply, originID
					row["replyMine"], row["replyAuthor"] = originMine, originAuthor
				}
			}
			if ownReaction != "" {
				row["ownReaction"] = ownReaction
			}
			if len(reactions) > 2 && kind != "unavailable" {
				row["reactions"] = json.RawMessage(reactions)
			}
		}
		if edited && kind != "deleted" {
			row["edited"] = true
		}
		out = append(out, row)
	}
	rows.Close()
	// Mention and poll resolution perform independent database reads.
	if conn != nil {
		conn.Close()
	}
	s.resolveMentions(out)
	s.pollResults(r.JID, out)
	if forward {
		slices.Reverse(out)
	}
	result := object{"messages": out}
	if more {
		result["more"] = true
		if forward {
			result["follow"] = true
		}
	}
	return result, rows.Err()
}
func (s *session) media(ctx context.Context, r request) (object, error) {
	m, err := s.storedMedia(ctx, r)
	if err != nil {
		return nil, err
	}
	const limit = fullMediaLimit
	ctx = withMediaLimit(ctx, limit)
	var b []byte
	var mime string
	switch {
	case m.ImageMessage != nil && m.ImageMessage.GetFileLength() <= limit:
		b, err = s.client.Download(ctx, m.ImageMessage)
		mime = "image/jpeg"
	case m.VideoMessage != nil && m.VideoMessage.GetFileLength() <= limit:
		b, err = s.client.Download(ctx, m.VideoMessage)
		mime = "video/mp4"
	case m.StickerMessage != nil && !m.StickerMessage.GetIsLottie() && m.StickerMessage.GetFileLength() <= limit:
		b, err = s.client.Download(ctx, m.StickerMessage)
		mime = "image/webp"
	default:
		return nil, invalid
	}
	if err != nil {
		return object{"status": previewStatus(err)}, nil
	}
	if len(b) > limit {
		return nil, invalid
	}
	return object{"bytes": b, "mime": mime}, nil
}

func (s *session) recentCalls() (object, error) { return s.callPage(request{}) }
func (s *session) callPage(r request) (object, error) {
	// Never guess by title or recording time. A synced row can replace a
	// local one only when the existing dedup window is unique on both sides.
	rows, err := s.db.QueryContext(s.ctx, `SELECT p.*,CASE
 WHEN p.identifier='' THEN p.started
 WHEN p.direction='outgoing' THEN (
  SELECT min(o.started) FROM outgoing_calls o WHERE o.jid=p.jid AND o.seconds>0 AND o.started BETWEEN p.started-1500 AND p.started+1500
  HAVING count(*)=1 AND (SELECT count(*) FROM synced_calls x WHERE x.jid=p.jid AND x.direction='outgoing' AND x.started BETWEEN o.started-1500 AND o.started+1500)=1)
 WHEN p.direction='incoming' THEN (
  SELECT min(i.started) FROM incoming_calls i WHERE i.jid=p.jid AND i.outcome='incoming' AND i.started BETWEEN p.started-1500 AND p.started+1500
  HAVING count(*)=1 AND (SELECT count(*) FROM synced_calls x WHERE x.jid=p.jid AND x.direction!='outgoing' AND x.started BETWEEN i.started-1500 AND i.started+1500)=1)
 END FROM (SELECT * FROM (SELECT c.jid,c.name,o.started AS started,o.seconds,'outgoing' AS direction,1,0,'' AS identifier FROM outgoing_calls o JOIN conversations c ON c.jid=o.jid
 WHERE NOT EXISTS(SELECT 1 FROM synced_calls l WHERE l.jid=o.jid AND l.direction='outgoing' AND l.started BETWEEN o.started-1500 AND o.started+1500)
 UNION ALL SELECT i.jid,COALESCE(NULLIF(c.name,''),i.name),i.started,i.seconds,i.outcome,c.jid IS NOT NULL,0,''
 FROM incoming_calls i LEFT JOIN conversations c ON c.jid=i.jid
 WHERE NOT EXISTS(SELECT 1 FROM synced_calls l WHERE l.jid=i.jid AND l.direction!='outgoing' AND l.started BETWEEN i.started-1500 AND i.started+1500)
 UNION ALL SELECT l.jid,coalesce(c.name,''),l.started,l.seconds,l.direction,c.jid IS NOT NULL,l.video,l.id
 FROM synced_calls l LEFT JOIN conversations c ON c.jid=l.jid) WHERE (?1='' OR jid=?1) AND (NOT ?2 OR direction='missed') ORDER BY started DESC,identifier LIMIT 101 OFFSET ?3) p ORDER BY p.started DESC,p.identifier`, r.JID, r.Flag, max(r.Offset, 0))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	recent := []object{}
	for rows.Next() {
		var jid, name string
		var started, sec int64
		var outcome string
		var known, video bool
		var id string
		if len(recent) == 100 {
			return object{"calls": recent, "more": true}, nil
		}
		var localAt sql.NullInt64
		if err = rows.Scan(&jid, &name, &started, &sec, &outcome, &known, &video, &id, &localAt); err != nil {
			return nil, err
		}
		j, _ := types.ParseJID(jid)
		entry := object{"jid": jid, "name": first(name, j.User), "at": started, "seconds": sec, "direction": outcome, "known": known, "video": video}
		if key := callRecordingKey(jid, outcome, localAt.Int64); sec > 0 && key != "" {
			entry["recordingKey"] = key
		}
		recent = append(recent, entry)
	}
	return object{"calls": recent}, rows.Err()
}
