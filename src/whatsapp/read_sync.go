package whatsapp

import (
	"context"
	"database/sql"
	"encoding/json"
	"math"
	"time"

	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

// The existing chat_setting read watermark survives offline history replays.
// Only unmatched receipt IDs need temporary storage. Played markers are
// separate from outbound recipient receipts, and live only with the note.
const readSyncSchema = `
 CREATE INDEX IF NOT EXISTS incoming_time ON messages(jid,ts) WHERE mine=0;
 CREATE TABLE IF NOT EXISTS pending_self_reads(
   jid TEXT NOT NULL,id TEXT NOT NULL,stamp INTEGER NOT NULL,played INTEGER NOT NULL,PRIMARY KEY(jid,id));
 CREATE TABLE IF NOT EXISTS incoming_played(
   jid TEXT NOT NULL,id TEXT NOT NULL,PRIMARY KEY(jid,id),
   FOREIGN KEY (jid,id) REFERENCES messages(jid,id) ON DELETE CASCADE
 ) WITHOUT ROWID;
 CREATE TRIGGER IF NOT EXISTS forget_played AFTER UPDATE OF kind ON messages
 WHEN OLD.kind='audio' AND NEW.kind!='audio' BEGIN DELETE FROM incoming_played WHERE jid=NEW.jid AND id=NEW.id; END;`

const recordIncomingPlayed = `INSERT OR IGNORE INTO incoming_played(jid,id)
 SELECT jid,id FROM messages WHERE jid=? AND id=? AND mine=0 AND kind='audio'`

func (s *session) isOwnReceipt(r *events.Receipt) bool {
	switch r.Type {
	case types.ReceiptTypeRead, types.ReceiptTypeReadSelf, types.ReceiptTypePlayed, types.ReceiptTypePlayedSelf:
	default:
		return false
	}
	if r.IsFromMe {
		return true
	}
	// Hypermeow fills in Sender after parsing the outer grouped receipt.
	// Its IsFromMe flag on those events still belongs to the outer envelope.
	sender := r.Sender.ToNonAD()
	return r.Chat.Server == types.GroupServer && !sender.IsEmpty() &&
		(sender == s.client.Store.GetJID().ToNonAD() || sender == s.client.Store.GetLID().ToNonAD())
}

// An account may start receiving LIDs before the phone number mapping is
// available. Resolve both *before* the transaction (the store shares one DB).
func (s *session) readChats(j, alternate types.JID) []string {
	j = j.ToNonAD()
	if j.Server == types.GroupServer {
		return []string{j.String()}
	}
	alias := s.pictureAlias(j)
	if alias == j && supported(alternate) && alternate.Server != types.GroupServer && alternate.Server != j.Server {
		alias = alternate.ToNonAD()
	}
	if alias == j {
		return []string{j.String()}
	}
	if j.Server == types.HiddenUserServer {
		return []string{alias.String(), j.String()}
	}
	return []string{j.String(), alias.String()}
}

// Only local, visible reads enter the outbox. Synced device events never
// bounce back over the network. Queue and clear in the same transaction.
func (s *session) markReadThrough(ctx context.Context, j types.JID, id string, stamp time.Time) error {
	if !supported(j) || id == "" {
		return invalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var ts, rowID, unread int64
	err = tx.QueryRow(`SELECT m.ts,m.rowid,c.unread FROM messages m JOIN conversations c USING(jid)
      WHERE m.jid=? AND m.id=? AND NOT EXISTS(SELECT 1 FROM post_flags p WHERE p.jid=m.jid AND p.id=m.id AND p.hidden=1)`, j.String(), id).Scan(&ts, &rowID, &unread)
	if err != nil || unread == 0 {
		return err
	}
	if err = queueReadThrough(tx, j, id, stamp); err != nil {
		return err
	}
	changed, err := readThrough(tx, j.String(), stamp.UnixMilli(), ts, rowID)
	if err != nil || !changed {
		// Discard the candidate outbox entries too. A stale viewport
		// must never replace the pending range for a more recent one.
		return err
	}
	if err = tx.Commit(); err == nil {
		s.rev.Add(1)
		s.notifyAlerts()
	}
	return err
}

func (s *session) markPlayed(ctx context.Context, j types.JID, id string) error {
	if !supported(j) || id == "" {
		return invalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var played bool
	err = tx.QueryRow(`SELECT EXISTS (SELECT 1 FROM incoming_played WHERE jid=m.jid AND id=m.id)
        FROM messages m WHERE m.jid=? AND m.id=? AND m.mine=0 AND m.kind='audio'`, j.String(), id).Scan(&played)
	if err != nil || played {
		return err
	}
	if err = queuePlayed(tx, j, id); err != nil {
		return err
	}
	if _, err = tx.Exec(recordIncomingPlayed, j.String(), id); err != nil {
		return err
	}
	if err = tx.Commit(); err == nil {
		s.rev.Add(1)
	}
	return err
}

// A receipt's event clock orders it relative to an explicit "mark unread".
// Its actual message, never the time the receipt arrived, bounds what it can
// clear. Count only the unread suffix and break one-second ties by arrival.
func readThrough(tx *sql.Tx, jid string, stamp, ts, rowID int64) (bool, error) {
	res, err := tx.Exec(`INSERT INTO chat_setting(jid,kind,id,stamp,flag,until) VALUES(?,'read','',?,1,?)
    ON CONFLICT(jid,kind,id) DO UPDATE SET stamp=max(stamp,excluded.stamp),flag=1,until=excluded.until
    WHERE (flag=1 AND (excluded.until>until OR (excluded.until=until AND (? OR excluded.stamp>stamp))))
       OR (flag=0 AND excluded.stamp>stamp)`, jid, max(stamp, 0), ts*1000, rowID != math.MaxInt64)
	if err != nil {
		return false, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return false, nil
	}
	res, err = tx.Exec(`WITH remaining AS MATERIALIZED (
        SELECT count(*) AS n FROM (SELECT 1 FROM messages
        WHERE jid=?1 AND mine=0 AND ts>=?2 AND (ts>?2 OR rowid>?3)
        LIMIT coalesce((SELECT unread FROM conversations WHERE jid=?1),0)))
      UPDATE conversations SET unread=(SELECT n FROM remaining) WHERE jid=?1 AND unread>(SELECT n FROM remaining)`, jid, ts, rowID)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

func (s *session) peerRead(r *events.Receipt) {
	if !supported(r.Chat) || len(r.MessageIDs) == 0 || r.Timestamp.After(time.Now().Add(24*time.Hour)) {
		return
	}
	jids := s.readChats(r.Chat, r.RecipientAlt)
	played := r.Type == types.ReceiptTypePlayed || r.Type == types.ReceiptTypePlayedSelf
	tx, err := s.db.BeginTx(s.ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	ids, _ := json.Marshal(r.MessageIDs)
	stamp := max(r.Timestamp.UnixMilli(), 0)
	changed := false
	for _, jid := range jids {
		if played {
			res, err := tx.Exec(`INSERT OR IGNORE INTO incoming_played(jid,id)
              SELECT jid,id FROM messages WHERE jid=? AND id IN(SELECT value FROM json_each(?))
              AND mine=0 AND kind='audio'`, jid, string(ids))
			if err != nil {
				return
			}
			if n, _ := res.RowsAffected(); n > 0 {
				changed = true
			}
		}
		var ts, rowID int64
		// Probe the composite key once per ID, even if none has arrived.
		err = tx.QueryRow(`SELECT m.ts,m.rowid FROM json_each(?) k CROSS JOIN messages m
          WHERE m.jid=? AND m.id=k.value AND m.mine=0 AND (?=0 OR m.kind='audio')
          ORDER BY m.ts DESC,m.rowid DESC LIMIT 1`, string(ids), jid, played).Scan(&ts, &rowID)
		if err == sql.ErrNoRows {
			continue
		}
		if err != nil {
			return
		}
		cleared, err := readThrough(tx, jid, stamp, ts, rowID)
		if err != nil {
			return
		}
		changed = changed || cleared
	}
	if rememberMissingReads(tx, jids, ids, stamp, played) != nil {
		return
	}
	if tx.Commit() == nil && changed {
		s.rev.Add(1)
		s.notifyAlerts()
	}
}

// Protect against multi-device receipts preceding their live/history row.
// Missing and expired messages cannot grow an unbounded queue.
func rememberMissingReads(tx *sql.Tx, jids []string, ids []byte, stamp int64, played bool) error {
	res, err := tx.Exec(`INSERT INTO pending_self_reads(jid,id,stamp,played)
      SELECT ?1,value,?2,?3 FROM json_each(?4) WHERE length(value) BETWEEN 1 AND 256
      AND NOT EXISTS(SELECT 1 FROM messages WHERE jid IN (?1,?5) AND id=value)
      ON CONFLICT(jid,id) DO UPDATE SET stamp=max(stamp,excluded.stamp),played=max(played,excluded.played)`,
		jids[0], stamp, played, string(ids), jids[len(jids)-1])
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n > 0 {
		_, err = tx.Exec(`DELETE FROM pending_self_reads WHERE rowid IN (
           SELECT rowid FROM pending_self_reads ORDER BY rowid DESC LIMIT -1 OFFSET 2048)`)
	}
	return err
}

func reconcileIncomingRead(tx *sql.Tx, jid, id string, ts, rowID int64) (bool, error) {
	var stamp int64
	var played bool
	err := tx.QueryRow(`DELETE FROM pending_self_reads WHERE jid=? AND id=? RETURNING stamp,played`, jid, id).Scan(&stamp, &played)
	if err == sql.ErrNoRows {
		// Same-second arrivals after a read must stay unread unless the ID
		// was explicitly included in the receipt.
		var older bool
		err = tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM chat_setting WHERE jid=? AND kind='read' AND id='' AND flag=1 AND until>?)`, jid, ts*1000).Scan(&older)
		return !older, err
	}
	if err != nil {
		return false, err
	}
	if played {
		res, e := tx.Exec(recordIncomingPlayed, jid, id)
		if e != nil {
			return false, e
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return true, nil
		}
	}
	_, err = readThrough(tx, jid, stamp, ts, rowID)
	return false, err
}

// Import order is not guaranteed. A receipt for the first row of a history
// page cannot safely trim its unread count until all newer rows are present.
// Probe once per page instead of doing any extra work per history message.
func (s *session) reconcileHistoryReads(jid string) {
	var pending bool
	if s.db.QueryRowContext(s.ctx, "SELECT EXISTS(SELECT 1 FROM pending_self_reads WHERE jid=?)", jid).Scan(&pending) != nil || !pending {
		return
	}
	tx, err := s.db.BeginTx(s.ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	if _, err = tx.Exec(`INSERT OR IGNORE INTO incoming_played(jid,id)
	  SELECT p.jid,p.id FROM pending_self_reads p JOIN messages m USING(jid,id)
	  WHERE p.jid=? AND p.played=1 AND m.mine=0 AND m.kind='audio'`, jid); err != nil {
		return
	}
	var stamp, ts, rowID int64
	err = tx.QueryRow(`SELECT p.stamp,m.ts,m.rowid FROM pending_self_reads p CROSS JOIN messages m
	  WHERE p.jid=? AND m.jid=p.jid AND m.id=p.id AND m.mine=0 AND (p.played=0 OR m.kind='audio')
	  ORDER BY m.ts DESC,m.rowid DESC LIMIT 1`, jid).Scan(&stamp, &ts, &rowID)
	if err != nil && err != sql.ErrNoRows {
		return
	}
	changed := false
	if err == nil {
		changed, err = readThrough(tx, jid, stamp, ts, rowID)
		if err != nil {
			return
		}
	}
	if _, err = tx.Exec(`DELETE FROM pending_self_reads WHERE jid=?
	  AND EXISTS(SELECT 1 FROM messages m WHERE m.jid=pending_self_reads.jid AND m.id=pending_self_reads.id)`, jid); err != nil {
		return
	}
	if tx.Commit() == nil && changed {
		s.notifyAlerts()
	}
}

// A range's most recent key disambiguates simultaneous arrivals. If its
// message has not synced yet, trust only older seconds until it arrives.
func (s *session) peerChatRead(v *events.MarkChatAsRead) {
	if !supported(v.JID) || v.Action == nil || v.Action.Read == nil {
		return
	}
	rng := v.Action.GetMessageRange()
	cutoff := receiptMillis(rng.GetLastMessageTimestamp())
	for _, entry := range rng.GetMessages() {
		cutoff = max(cutoff, receiptMillis(entry.GetTimestamp()))
	}
	if cutoff == 0 {
		cutoff = v.Timestamp.UnixMilli()
	}
	if cutoff <= 0 && v.Action.GetRead() {
		return
	}
	jids := s.readChats(v.JID, types.EmptyJID)
	tx, err := s.db.BeginTx(s.ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	changed := false
	stamp := max(v.Timestamp.UnixMilli(), 0)
	var ids []byte
	if v.Action.GetRead() {
		var keys []string
		for _, entry := range rng.GetMessages() {
			id := entry.GetKey().GetID()
			at := receiptMillis(entry.GetTimestamp()) / 1000
			if id != "" && (at == 0 || at == cutoff/1000) {
				keys = append(keys, id)
			}
		}
		if len(keys) > 0 {
			ids, _ = json.Marshal(keys)
			if rememberMissingReads(tx, jids, ids, stamp, false) != nil {
				return
			}
		}
	}
	for _, jid := range jids {
		var applied bool
		if !v.Action.GetRead() {
			applied, err = updateSetting(tx, jid, stamp, setting{kind: "read", until: cutoff})
		} else {
			rowID := int64(math.MaxInt64)
			if len(ids) > 0 {
				err = tx.QueryRow(`SELECT coalesce(max(m.rowid),0) FROM json_each(?) k CROSS JOIN messages m
					WHERE m.jid=? AND m.id=k.value AND m.ts=?`, string(ids), jid, cutoff/1000).Scan(&rowID)
				if err != nil {
					return
				}
			}
			applied, err = readThrough(tx, jid, stamp, cutoff/1000, rowID)
		}
		if err != nil {
			return
		}
		changed = changed || applied
	}
	if tx.Commit() == nil && changed {
		s.rev.Add(1)
		s.notifyAlerts()
	}
}
