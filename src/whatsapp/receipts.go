package whatsapp

import (
	"crypto/sha256"
	"encoding/hex"
	"time"

	"github.com/polymorfa/hypermeow/proto/waWeb"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

// Status values match WebMessageInfo. The empty actor is the direct recipient
// or a group-wide status from history or all recipients at send time.
// A receipt from just one member of a larger group never
// produces an "everyone read this" check mark.
const receiptSchema = `
CREATE TABLE IF NOT EXISTS chat_receipts(
 jid TEXT NOT NULL,id TEXT NOT NULL,actor TEXT NOT NULL,
 status INTEGER NOT NULL,delivered INTEGER,seen INTEGER,played INTEGER,
 PRIMARY KEY(jid,id,actor)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS chat_receipt_audiences(
 jid TEXT NOT NULL,id TEXT NOT NULL,expected INTEGER NOT NULL,digest BLOB NOT NULL,
 PRIMARY KEY(jid,id)
) WITHOUT ROWID;`

const receiptColumn = `
 CASE WHEN m.mine=1 AND m.kind!='deleted' THEN (
  SELECT json_object(
   'status',coalesce(max(CASE WHEN actor='' THEN status END),2),
   'deliveredAt',min(delivered),'readAt',min(seen),'playedAt',min(played),
   'delivered',count(CASE WHEN actor!='' AND status>=3 THEN 1 END),
   'read',count(CASE WHEN actor!='' AND status>=4 THEN 1 END),
   'played',count(CASE WHEN actor!='' AND status>=5 THEN 1 END))
  FROM chat_receipts r WHERE r.jid=m.jid AND r.id=m.id) END`

// Receipt timestamps use seconds on the wire. Some imports already have ms.
func receiptMillis(t int64) int64 {
	if t < 1 || t > 253402300799999 {
		return 0
	}
	if t < 100000000000 {
		return t * 1000
	}
	return t
}
func (s *session) receiptActor(j, sender types.JID) (string, bool) {
	if !supported(sender) || sender.Server == types.GroupServer {
		return "", false
	}
	// Deduplicate device, phone number and LID variants without returning
	// identifiers, or persisting a second participant list in the database.
	sender = s.address(sender)
	if sender == s.client.Store.GetJID().ToNonAD() || sender == s.client.Store.GetLID().ToNonAD() {
		return "", false
	}
	if j.Server != types.GroupServer {
		return "", sender == j
	}
	return receiptKey(j, sender), true
}
func receiptKey(j, sender types.JID) string {
	digest := sha256.Sum256([]byte(j.String() + "\x00" + sender.String()))
	return hex.EncodeToString(digest[:16])
}

func (s *session) saveReceipt(jid, id, actor string, status int, delivered, read, played int64) bool {
	return s.saveReceiptFor(jid, "", id, actor, status, delivered, read, played)
}

func (s *session) saveReceiptFor(jid, alias, id, actor string, status int, delivered, read, played int64) bool {
	if id == "" || status < 0 || status > 5 {
		return false
	}
	// Acknowledgements may precede the send callback. Accept only for known
	// conversations. Incoming bubbles can never display outgoing receipts.
	result, err := s.db.ExecContext(s.ctx, `
 INSERT INTO chat_receipts(jid,id,actor,status,delivered,seen,played)
 SELECT jid,?,?,?,nullif(?,0),nullif(?,0),nullif(?,0) FROM conversations
 WHERE jid=CASE WHEN ?8<>'' AND EXISTS(SELECT 1 FROM messages WHERE jid=?8 AND id=?1)
                THEN ?8 ELSE ?7 END
 AND NOT EXISTS(SELECT 1 FROM messages WHERE jid=conversations.jid AND id=?1 AND (mine=0 OR kind='deleted'))
 AND (?3<>2 OR EXISTS(SELECT 1 FROM chat_receipts WHERE jid=conversations.jid AND id=?1 AND actor=?2 AND status<2))
 ON CONFLICT(jid,id,actor) DO UPDATE SET
 status=max(status,excluded.status),
 delivered=coalesce(min(delivered,excluded.delivered),delivered,excluded.delivered),
 seen=coalesce(min(seen,excluded.seen),seen,excluded.seen),
 played=coalesce(min(played,excluded.played),played,excluded.played)
 WHERE excluded.status>status OR (excluded.delivered IS NOT NULL AND (delivered IS NULL OR excluded.delivered<delivered))
 OR (excluded.seen IS NOT NULL AND (seen IS NULL OR excluded.seen<seen))
 OR (excluded.played IS NOT NULL AND (played IS NULL OR excluded.played<played))`,
		id, actor, status, delivered, read, played, jid, alias)
	if err != nil {
		return false
	}
	changed, _ := result.RowsAffected()
	return changed > 0
}

func (s *session) receipt(r *events.Receipt) {
	if r == nil || r.IsFromMe || r.Timestamp.IsZero() || !supported(r.Chat) {
		return
	}
	stamp := r.Timestamp.UnixMilli()
	if stamp <= 0 || r.Timestamp.After(time.Now().Add(24*time.Hour)) {
		return
	}
	var delivered, read, played int64
	var status int
	switch r.Type {
	case types.ReceiptTypeDelivered, types.ReceiptTypeInactive:
		delivered, status = stamp, 3
	case types.ReceiptTypeRead:
		read, status = stamp, 4
	case types.ReceiptTypePlayed:
		played, status = stamp, 5
	default:
		return
	}
	j := s.address(r.Chat)
	sender := r.Sender
	if sender.IsEmpty() && j.Server != types.GroupServer {
		sender = j
	}
	if j.Server == types.GroupServer && sender.Server == types.HiddenUserServer && r.SenderAlt.Server == types.DefaultUserServer {
		sender = r.SenderAlt
	}
	actor, ok := s.receiptActor(j, sender)
	if !ok {
		return
	}
	// A linked device may address the receipt by LID even when we sent
	// using the phone-number JID (and vice versa). Prefer a stored message
	// under its original address before the fallback for a racing send.
	jid, alias := j.String(), ""
	if j.Server != types.GroupServer {
		if chats := s.readChats(r.Chat, r.SenderAlt); len(chats) == 2 {
			jid, alias = chats[0], chats[1]
		}
	}
	changed := false
	for _, id := range r.MessageIDs {
		if s.saveReceiptFor(jid, alias, id, actor, status, delivered, read, played) {
			if actor != "" {
				s.confirmGroupReceipts(jid, id)
			}
			changed = true
		}
	}
	if changed {
		s.rev.Add(1)
	}
}

// A receipt-only history replay has no message for ParseWebMessage to
// unwrap. Only attach its status to an existing row in this conversation.
func (s *session) historyReceiptOnly(j types.JID, m *waWeb.WebMessageInfo) {
	key := m.GetKey()
	if key.FromMe == nil || (m.Status == nil && len(m.UserReceipt) == 0) {
		return
	}
	if !key.GetFromMe() {
		if m.GetStatus() == waWeb.WebMessageInfo_PLAYED {
			_, _ = s.db.ExecContext(s.ctx, recordIncomingPlayed, j.String(), key.GetID())
		}
		return
	}
	var exists int
	if err := s.db.QueryRowContext(s.ctx, `SELECT 1 FROM messages WHERE jid=? AND id=? AND mine=1 AND kind!='deleted'`, j.String(), key.GetID()).Scan(&exists); err == nil {
		s.historyReceipts(j, key.GetID(), m)
	}
}

func (s *session) historyReceipts(j types.JID, id string, m *waWeb.WebMessageInfo) {
	if m == nil {
		return
	}
	if m.Status != nil {
		s.saveReceipt(j.String(), id, "", int(m.GetStatus()), 0, 0, 0)
	}
	var changed bool
	for _, r := range m.GetUserReceipt() {
		sender, _ := types.ParseJID(r.GetUserJID())
		actor, ok := s.receiptActor(j, sender)
		if !ok {
			continue
		}
		delivered, read, played := receiptMillis(r.GetReceiptTimestamp()), receiptMillis(r.GetReadTimestamp()), receiptMillis(r.GetPlayedTimestamp())
		var status int
		switch {
		case played > 0:
			status = 5
		case read > 0:
			status = 4
		case delivered > 0:
			status = 3
		default:
			continue
		}
		if s.saveReceipt(j.String(), id, actor, status, delivered, read, played) {
			changed = true
		}
	}
	if changed && j.Server == types.GroupServer {
		s.confirmGroupReceipts(j.String(), id)
	}
}
