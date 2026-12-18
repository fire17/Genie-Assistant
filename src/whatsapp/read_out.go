package whatsapp

import (
	"context"
	"database/sql"
	"sync"
	"time"

	"github.com/polymorfa/hypermeow/appstate"
	"github.com/polymorfa/hypermeow/proto/waCommon"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

// A chat read is two independent signals: a linked-device range and
// per-sender receipts. Persist only keys, in the same transaction that
// consumes unread messages. No network waits on the path to the composer.
const readOutSchema = `
CREATE TABLE IF NOT EXISTS read_out(
 jid TEXT NOT NULL,id TEXT NOT NULL,kind TEXT NOT NULL,stamp INTEGER NOT NULL,
 due INTEGER NOT NULL DEFAULT 0, failures INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(jid,kind,id)
);
CREATE INDEX IF NOT EXISTS read_out_due ON read_out(due);
`

func queueReadThrough(tx *sql.Tx, j types.JID, id string, stamp time.Time) error {
	// Limit *before* applying the visible boundary, or an off-screen arrival
	// could cause us to send receipts for older, already read history.
	if _, err := tx.Exec(`INSERT OR IGNORE INTO read_out(jid,id,kind,stamp)
 SELECT ?1,u.id,'read',?3 FROM (
  SELECT id,ts,rowid AS seq,kind FROM messages WHERE jid=?1 AND mine=0
  ORDER BY ts DESC,rowid DESC LIMIT (SELECT max(0,unread) FROM conversations WHERE jid=?1)
 ) u JOIN messages a ON a.jid=?1 AND a.id=?2
 WHERE (u.ts,u.seq)<=(a.ts,a.rowid)
 AND u.kind NOT IN ('deleted','masked','once','ephemeral','unavailable','notice')
 AND NOT EXISTS (SELECT 1 FROM post_flags f WHERE f.jid=?1 AND f.id=u.id AND f.hidden=1)`, j.String(), id, stamp.UnixMilli()); err != nil {
		return err
	}
	return queueRange(tx, j, id, stamp, true)
}

func queueRange(tx *sql.Tx, j types.JID, id string, stamp time.Time, read bool) error {
	if _, err := tx.Exec("DELETE FROM read_out WHERE jid=? AND kind IN ('range','unread')", j.String()); err != nil {
		return err
	}
	kind := "range"
	if !read {
		kind = "unread"
	}
	_, err := tx.Exec("INSERT INTO read_out(jid,id,kind,stamp) VALUES(?,?,?,?)", j.String(), id, kind, stamp.UnixMilli())
	return err
}

func queuePlayed(tx *sql.Tx, j types.JID, id string) error {
	_, err := tx.Exec("INSERT OR IGNORE INTO read_out(jid,id,kind,stamp) VALUES(?,?,'played',?)", j.String(), id, time.Now().UnixMilli())
	return err
}

func (s *session) visibleRead(ctx context.Context, r request) (object, error) {
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID || r.ID == "" {
		return nil, invalid
	}
	switch r.Op {
	case "readThrough":
		if err = s.markReadThrough(ctx, j, r.ID, time.Now()); err != nil {
			return nil, err
		}
		s.notifyAlerts()
		s.wakeReads()
		var n int
		if err = s.db.QueryRowContext(ctx, "SELECT unread FROM conversations WHERE jid=?", r.JID).Scan(&n); err != nil {
			return nil, err
		}
		return object{"ok": true, "unread": n}, nil
	case "played":
		// Only a playing event for the active verified incoming PTT may get
		// here. Opening, preloading, buffering and seeking never imply playback.
		s.playing.Lock()
		defer s.playing.Unlock()
		clip := s.validNoteLocked(&s.playing, r.Transfer)
		if clip == nil || clip.status != "ready" || clip.op != "openAudio" || clip.jid != r.JID || clip.id != r.ID {
			return nil, invalid
		}
		m, err := s.playbackMessage(ctx, r)
		if err != nil || !m.GetAudioMessage().GetPTT() {
			return nil, invalid
		}
		if err = s.markPlayed(ctx, j, r.ID); err != nil {
			return nil, err
		}
		s.wakeReads()
		return object{"ok": true}, nil
	}
	return nil, invalid
}

type readDispatcher struct {
	once sync.Once
	wake chan struct{}
}

// A single wakeable worker per linked account, idle when the queue is
// empty. Reconnect and restart both resume the same per-account queue.
func (s *session) wakeReads() {
	if !s.client.IsLoggedIn() || s.ctx.Err() != nil {
		return
	}
	d := &s.reads
	d.once.Do(func() {
		d.wake = make(chan struct{}, 1)
		go s.readLoop(d.wake)
	})
	select {
	case d.wake <- struct{}{}:
	default:
	}
}

func (s *session) readLoop(wake <-chan struct{}) {
	var next <-chan time.Time
	for {
		select {
		case <-s.ctx.Done():
			return
		case <-wake:
			if next == nil {
				next = time.After(90 * time.Millisecond)
				continue
			}
		case <-next:
		}
		next = nil
		if !s.client.IsLoggedIn() {
			continue
		}
		wait, err := s.flushReads(s.ctx, s.client)
		if err != nil {
			wait = 5 * time.Second
		}
		if wait >= 0 {
			next = time.After(wait)
		}
	}
}

type readWire interface {
	GetPrivacySettings(context.Context) types.PrivacySettings
	MarkRead(context.Context, []types.MessageID, time.Time, types.JID, types.JID, ...types.ReceiptType) error
	SendAppState(context.Context, appstate.PatchInfo) error
}

type readTarget struct {
	jid, kind, peer string
	skip            bool
}

func (k readTarget) chatState() bool { return k.kind == "range" || k.kind == "unread" }

type pendingRead struct {
	id        string
	stamp, ts int64
	failures  int
	mine      bool
}

// One bounded page per tick. Don't hold the SQLite connection across
// network operations. Missing, revoked and hidden rows are discarded.
func (s *session) flushReads(ctx context.Context, wire readWire) (time.Duration, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT o.jid,o.kind,coalesce(p.peer,''),o.id,o.stamp,o.failures,
 coalesce(m.ts,0),coalesce(m.mine,0),coalesce(m.kind,''),coalesce(f.hidden,0)
 FROM read_out o LEFT JOIN messages m USING(jid,id)
 LEFT JOIN message_peers p USING(jid,id) LEFT JOIN post_flags f USING(jid,id)
 WHERE o.due<=? ORDER BY o.due,o.rowid LIMIT 128`, time.Now().UnixMilli())
	if err != nil {
		return -1, err
	}
	groups := make(map[readTarget][]pendingRead)
	var order []readTarget
	for rows.Next() {
		var k readTarget
		var v pendingRead
		var kind string
		var hidden bool
		if err = rows.Scan(&k.jid, &k.kind, &k.peer, &v.id, &v.stamp, &v.failures, &v.ts, &v.mine, &kind, &hidden); err != nil {
			rows.Close()
			return -1, err
		}
		k.skip = hidden || v.ts <= 0
		if !k.chatState() {
			k.skip = k.skip || v.mine || k.kind == "played" && kind != "audio"
			switch kind {
			case "deleted", "masked", "once", "ephemeral", "unavailable", "notice":
				k.skip = true
			}
		}
		if len(groups[k]) == 0 {
			order = append(order, k)
		}
		groups[k] = append(groups[k], v)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return -1, err
	}
	for _, k := range order {
		if err = ctx.Err(); err != nil {
			return -1, err
		}
		batch := groups[k]
		sendCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
		sent := k.skip || s.dispatchRead(sendCtx, wire, k, batch) == nil
		cancel()
		if err = s.finishReads(ctx, k, batch, sent); err != nil {
			return -1, err
		}
	}
	var due sql.NullInt64
	if err = s.db.QueryRowContext(ctx, "SELECT min(due) FROM read_out").Scan(&due); err != nil || !due.Valid {
		return -1, err
	}
	return max(20*time.Millisecond, time.Until(time.UnixMilli(due.Int64))), nil
}

func (s *session) dispatchRead(ctx context.Context, wire readWire, k readTarget, batch []pendingRead) error {
	j, err := types.ParseJID(k.jid)
	if err != nil || !supported(j) || j.ToNonAD().String() != k.jid {
		return nil
	}
	first := batch[0]
	stamp := time.UnixMilli(first.stamp)
	sender := j
	if j.Server == types.GroupServer && !first.mine {
		sender, err = types.ParseJID(k.peer)
		if err != nil || !supported(sender) || sender.Server == types.GroupServer {
			if !k.chatState() {
				return nil
			}
			sender = types.EmptyJID
		}
		sender = sender.ToNonAD()
	}
	if k.chatState() {
		s.stateSend.Lock()
		defer s.stateSend.Unlock()
		// A newer viewport, or a subsequent explicit mark-unread from the
		// phone, supersedes a delayed range even if it was already in flight.
		var current bool
		read := k.kind == "range"
		err = s.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM read_out WHERE jid=?1 AND kind=?4 AND id=?2 AND stamp=?3)
 AND NOT EXISTS(SELECT 1 FROM chat_setting WHERE jid=?1 AND kind='read' AND stamp>?3 AND (flag!=?5 OR until>?6))`, k.jid, first.id, first.stamp, k.kind, read, first.ts*1000).Scan(&current)
		if err != nil || !current {
			return err
		}
		key := &waCommon.MessageKey{RemoteJID: proto.String(k.jid), FromMe: proto.Bool(first.mine), ID: proto.String(first.id)}
		if j.Server == types.GroupServer && !first.mine {
			if sender.IsEmpty() {
				key = nil
			} else {
				key.Participant = proto.String(sender.String())
			}
		}
		patch := appstate.BuildMarkChatAsRead(j, read, time.Unix(first.ts, 0), key)
		patch.Timestamp = stamp
		return wire.SendAppState(ctx, patch)
	}
	if sender == s.client.Store.GetJID().ToNonAD() || sender == s.client.Store.GetLID().ToNonAD() {
		return nil
	}
	public := wire.GetPrivacySettings(ctx).ReadReceipts == types.PrivacySettingAll
	receipt := types.ReceiptTypeReadSelf
	if k.kind == "played" {
		receipt = types.ReceiptTypePlayedSelf
		if public {
			receipt = types.ReceiptTypePlayed
		}
	} else if public {
		receipt = types.ReceiptTypeRead
	}
	ids := make([]types.MessageID, len(batch))
	for i, v := range batch {
		ids[i] = v.id
	}
	return wire.MarkRead(ctx, ids, stamp, j, sender, receipt)
}

// A failed peer never blocks delivery to others. A completion cannot
// remove a newer range queued while the network call was running.
func (s *session) finishReads(ctx context.Context, k readTarget, batch []pendingRead, sent bool) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, v := range batch {
		if sent {
			_, err = tx.Exec("DELETE FROM read_out WHERE jid=? AND kind=? AND id=? AND stamp=?", k.jid, k.kind, v.id, v.stamp)
		} else {
			due := time.Now().Add(time.Second << min(v.failures, 8))
			_, err = tx.Exec("UPDATE read_out SET due=?,failures=failures+1 WHERE jid=? AND kind=? AND id=? AND stamp=?", due.UnixMilli(), k.jid, k.kind, v.id, v.stamp)
		}
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}
