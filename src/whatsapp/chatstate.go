package whatsapp

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/polymorfa/hypermeow/appstate"
	"github.com/polymorfa/hypermeow/proto/waCommon"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

// Keep only the latest value and clock per setting. Synchronization can be
// replayed, arrive before its history page, or race a local confirmation.
const settingSchema = `
CREATE TABLE IF NOT EXISTS chat_setting(
 jid TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,
 stamp INTEGER NOT NULL,flag INTEGER NOT NULL,until INTEGER NOT NULL,
 PRIMARY KEY(jid,kind,id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS chat_mute_due ON chat_setting(until) WHERE kind='mute' AND until>0;
`

type setting struct {
	kind, id string
	flag     bool
	until    int64 // mute expiry or the latest read message, in milliseconds
}

func (s *session) applySetting(j types.JID, stamp time.Time, x setting) error {
	if !supported(j) || x.kind == "star" && x.id == "" {
		return invalid
	}
	j = s.address(j)
	jid := j.String()
	tx, err := s.db.BeginTx(s.ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	changed, err := updateSetting(tx, jid, max(stamp.UnixMilli(), 0), x)
	if err != nil || !changed {
		return err
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	if x.kind == "mute" && x.flag && x.until > 0 {
		s.nextMuteCheck(x.until)
	}
	s.rev.Add(1)
	if x.kind != "star" && x.kind != "pin" {
		s.notifyAlerts()
	}
	return nil
}
func updateSetting(tx *sql.Tx, jid string, stamp int64, x setting) (bool, error) {
	res, err := tx.Exec(`INSERT INTO chat_setting(jid,kind,id,stamp,flag,until) VALUES(?,?,?,?,?,?)
 ON CONFLICT(jid,kind,id) DO UPDATE SET stamp=excluded.stamp,flag=excluded.flag,until=excluded.until
 WHERE excluded.stamp>stamp OR (excluded.stamp=stamp AND (excluded.flag!=flag OR excluded.until!=until))`, jid, x.kind, x.id, stamp, x.flag, x.until)
	if err != nil {
		return false, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return false, nil
	}
	switch x.kind {
	case "mute":
		_, err = tx.Exec("INSERT INTO chat_flags(jid,muted) VALUES(?,?) ON CONFLICT(jid) DO UPDATE SET muted=excluded.muted", jid, x.flag)
	case "pin":
		_, err = tx.Exec("INSERT INTO chat_flags(jid,pinned) VALUES(?,?) ON CONFLICT(jid) DO UPDATE SET pinned=excluded.pinned", jid, x.flag)
	case "archive":
		_, err = tx.Exec("UPDATE conversations SET archived=? WHERE jid=?", x.flag, jid)
		if x.flag && err == nil {
			_, err = updateSetting(tx, jid, stamp, setting{kind: "pin"})
		}
	case "star":
		// A peer star updates one bit. Never unhide a message or discard its quote.
		_, err = tx.Exec("INSERT INTO post_flags(jid,id,star) VALUES(?,?,?) ON CONFLICT(jid,id) DO UPDATE SET star=excluded.star", jid, x.id, x.flag)
	case "read":
		if x.flag {
			// Late read markers have no authority over newer incoming messages.
			_, err = tx.Exec(`UPDATE conversations SET unread=CASE WHEN ts<=? THEN 0 ELSE MIN(unread,
    (SELECT COUNT(*) FROM messages m WHERE m.jid=conversations.jid AND m.mine=0 AND m.ts>?)) END
    WHERE jid=? AND unread>0`, x.until/1000, x.until/1000, jid)
		} else {
			_, err = tx.Exec("UPDATE conversations SET unread=max(1,unread) WHERE jid=?", jid)
		}
	default:
		return false, invalid
	}
	return err == nil, err
}

func (s *session) peerMute(r *events.Mute) {
	if r.Action == nil || r.Action.Muted == nil {
		return
	}
	s.muteUntil(r.JID, r.Timestamp, r.Action.GetMuted(), r.Action.GetMuteEndTimestamp())
}
func (s *session) muteUntil(j types.JID, stamp time.Time, muted bool, end int64) {
	expiry := receiptMillis(end)
	if expiry > 0 && expiry <= time.Now().UnixMilli() {
		muted = false
	}
	if !muted {
		expiry = 0
	}
	_ = s.applySetting(j, stamp, setting{kind: "mute", flag: muted, until: expiry})
}
func (s *session) peerChatRead(v *events.MarkChatAsRead) {
	if v.Action == nil || v.Action.Read == nil {
		return
	}
	cutoff := receiptMillis(v.Action.GetMessageRange().GetLastMessageTimestamp())
	if cutoff == 0 {
		cutoff = v.Timestamp.UnixMilli()
	}
	if cutoff <= 0 && v.Action.GetRead() {
		return
	}
	_ = s.applySetting(v.JID, v.Timestamp, setting{kind: "read", flag: v.Action.GetRead(), until: cutoff})
}

// Expired temporary mutes are cleared on resume and before queuing a
// notification. Use a single atomic deadline rather than one timer per chat.
func (s *session) nextMuteCheck(until int64) {
	for {
		old := s.muteDue.Load()
		if until <= 0 || old > 0 && old <= until {
			return
		}
		if s.muteDue.CompareAndSwap(old, until) {
			return
		}
	}
}
func (s *session) expireMutes() {
	due := s.muteDue.Load()
	if due == 0 {
		return
	}
	now := time.Now().UnixMilli()
	if due > now || !s.muteDue.CompareAndSwap(due, 0) {
		return
	}
	success := false
	defer func() {
		if !success {
			s.nextMuteCheck(1)
		}
	}()
	tx, err := s.db.BeginTx(s.ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	res, err := tx.Exec(`UPDATE chat_flags SET muted=0 WHERE jid IN(
 SELECT jid FROM chat_setting WHERE kind='mute' AND until>0 AND until<=?)`, now)
	if err != nil {
		return
	}
	if _, err = tx.Exec("UPDATE chat_setting SET flag=0,until=0 WHERE kind='mute' AND until>0 AND until<=?", now); err != nil {
		return
	}
	var next int64
	if tx.QueryRow("SELECT coalesce(min(until),0) FROM chat_setting WHERE kind='mute' AND until>0").Scan(&next) != nil || tx.Commit() != nil {
		return
	}
	success = true
	s.nextMuteCheck(next)
	if n, _ := res.RowsAffected(); n > 0 {
		s.rev.Add(1)
	}
}

// Include a range marker for archive when history is known. No text or
// media leaves the account. This is not a read receipt.
func (s *session) archivePatch(ctx context.Context, j types.JID, archive bool) (appstate.PatchInfo, error) {
	var id, peer string
	var ts int64
	var mine bool
	err := s.db.QueryRowContext(ctx, `SELECT m.id,m.ts,m.mine,coalesce(p.peer,'') FROM messages m LEFT JOIN message_peers p USING(jid,id)
 WHERE m.jid=? AND NOT EXISTS(SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)
 ORDER BY m.ts DESC,m.id DESC LIMIT 1`, j.String()).Scan(&id, &ts, &mine, &peer)
	if errors.Is(err, sql.ErrNoRows) {
		return appstate.BuildArchive(j, archive, time.Time{}, nil), nil
	}
	if err != nil {
		return appstate.PatchInfo{}, err
	}
	key := &waCommon.MessageKey{RemoteJID: proto.String(j.String()), FromMe: proto.Bool(mine), ID: proto.String(id)}
	if !mine && j.Server == types.GroupServer {
		if peer == "" {
			key = nil
		} else {
			key.Participant = proto.String(peer)
		}
	}
	return appstate.BuildArchive(j, archive, time.Unix(ts, 0), key), nil
}

func (s *session) sendSetting(ctx context.Context, j types.JID, x setting, patch appstate.PatchInfo) (object, error) {
	s.stateSend.Lock()
	defer s.stateSend.Unlock()
	patch.Timestamp = time.Now()
	if err := s.client.SendAppState(ctx, patch); err != nil {
		return nil, err
	}
	err := s.applySetting(j, patch.Timestamp, x)
	return object{"cached": err == nil}, nil
}
