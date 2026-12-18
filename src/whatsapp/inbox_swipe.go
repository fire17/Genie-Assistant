package whatsapp

import (
	"context"
	"database/sql"
	"time"

	"github.com/polymorfa/hypermeow/types"
)

// A swipe or undo must not consume messages received since the row was
// displayed. An inbox action syncs the flag without claiming any playback
// or emitting individual read receipts for messages that weren't viewed.
type swipeMark struct {
	At      int64
	Was, To int
}

func (s *session) swipeRead(ctx context.Context, r request) (object, error) {
	m := r.Swipe
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID || r.Op != "seen" || m != nil && (m.At < 0 ||
		m.Was < 0 || m.To < 0 || m.To > 2147483647 || m.Was > 2147483647 || (m.To == 0) == (m.Was == 0) || r.Flag != (m.To > 0)) {
		return nil, invalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var result sql.Result
	if m == nil {
		result, err = tx.Exec("UPDATE conversations SET unread=? WHERE jid=?", r.Flag, r.JID)
	} else {
		result, err = tx.Exec("UPDATE conversations SET unread=? WHERE jid=? AND ts*1000=? AND unread=?", m.To, r.JID, m.At, m.Was)
	}
	if err != nil {
		return nil, err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return nil, err
	}
	if n != 1 {
		return object{"error": "changed"}, nil
	}
	var id string
	var ts int64
	err = tx.QueryRow(`SELECT id,ts FROM messages m WHERE jid=? AND NOT EXISTS
	 (SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)
	 ORDER BY ts DESC,rowid DESC LIMIT 1`, r.JID).Scan(&id, &ts)
	if err == nil {
		now := time.Now()
		if _, err = updateSetting(tx, r.JID, now.UnixMilli(), setting{kind: "read", flag: !r.Flag, until: ts * 1000}); err != nil {
			return nil, err
		}
		if err = queueRange(tx, j, id, now, !r.Flag); err != nil {
			return nil, err
		}
	} else if err != sql.ErrNoRows {
		return nil, err
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	s.wakeReads()
	s.rev.Add(1)
	return object{}, nil
}
