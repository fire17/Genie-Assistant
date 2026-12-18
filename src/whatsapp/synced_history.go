package whatsapp

import (
	"context"
	"github.com/polymorfa/hypermeow/appstate"
	"time"

	"github.com/polymorfa/hypermeow/proto/waSyncAction"
	"github.com/polymorfa/hypermeow/types"
)

const historySchema = `
CREATE TABLE IF NOT EXISTS synced_calls(
 id TEXT PRIMARY KEY, jid TEXT NOT NULL, started INTEGER NOT NULL,
 seconds INTEGER NOT NULL, direction TEXT NOT NULL, video INTEGER NOT NULL, stamp INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS synced_call_time ON synced_calls(started DESC,id);
CREATE INDEX IF NOT EXISTS synced_call_peer ON synced_calls(jid,started);
CREATE TABLE IF NOT EXISTS synced_status(
 jid TEXT NOT NULL,id TEXT NOT NULL,created INTEGER NOT NULL,mine INTEGER NOT NULL,
 kind TEXT NOT NULL,body TEXT NOT NULL,media BLOB,PRIMARY KEY(jid,id)
) WITHOUT ROWID;`

// The creator of an outgoing call is normally us. Prefer a group or the
// remote participant and never infer a recipient from an unlabelled call link.
func (s *session) syncCall(v *waSyncAction.CallLogRecord, stamp int64) {
	if v == nil || v.GetCallID() == "" || v.GetStartTime() <= 0 || v.GetCallResult() == waSyncAction.CallLogRecord_UPCOMING {
		return
	}
	self := s.address(s.client.Store.GetJID())
	other := func(raw string) types.JID {
		j, err := types.ParseJID(raw)
		if err != nil || !supported(j) {
			return types.EmptyJID
		}
		j = s.address(j)
		if j == self || j == s.client.Store.GetLID().ToNonAD() {
			return types.EmptyJID
		}
		return j
	}
	peer := other(v.GetGroupJID())
	if peer.IsEmpty() {
		peer = other(v.GetCallCreatorJID())
	}
	if peer.IsEmpty() {
		for _, p := range v.GetParticipants() {
			if j := other(p.GetUserJID()); !j.IsEmpty() {
				peer = j
				break
			}
		}
	}
	if peer.IsEmpty() {
		return
	}
	direction := "outgoing"
	if v.GetIsIncoming() {
		direction = "incoming"
		switch v.GetCallResult() {
		case waSyncAction.CallLogRecord_REJECTED:
			direction = "declined"
		case waSyncAction.CallLogRecord_MISSED, waSyncAction.CallLogRecord_CANCELLED, waSyncAction.CallLogRecord_ABANDONED:
			direction = "missed"
		}
	}
	started := receiptMillis(v.GetStartTime())
	if started == 0 {
		return
	}
	result, err := s.db.ExecContext(s.ctx, `INSERT INTO synced_calls VALUES(?,?,?,?,?,?,?)
 ON CONFLICT(id) DO UPDATE SET jid=excluded.jid,started=excluded.started,seconds=excluded.seconds,
 direction=excluded.direction,video=excluded.video,stamp=excluded.stamp
 WHERE excluded.stamp>=stamp AND (excluded.stamp>stamp OR excluded.seconds>seconds OR excluded.direction!=direction)`,
		v.GetCallID(), peer.String(), started, max(0, v.GetDuration()), direction, v.GetIsVideo(), stamp)
	if err == nil {
		if n, _ := result.RowsAffected(); n > 0 {
			s.rev.Add(1)
		}
	}
}

// A pin can arrive under a LID before the mapping to the phone-number chat.
// Reconcile the small set of flags after history and on an existing link.
func (s *session) restorePins() {
	rows, err := s.db.QueryContext(s.ctx, `SELECT jid,stamp,flag,until FROM chat_setting WHERE kind='pin' AND jid LIKE '%@lid'`)
	if err != nil {
		return
	}
	type pin struct {
		jid         string
		stamp, rank int64
		flag        bool
	}
	var pins []pin
	for rows.Next() {
		var p pin
		if rows.Scan(&p.jid, &p.stamp, &p.flag, &p.rank) == nil {
			pins = append(pins, p)
		}
	}
	rows.Close()
	for _, p := range pins {
		j, err := types.ParseJID(p.jid)
		if err == nil && s.address(j) != j {
			_ = s.applySetting(j, time.UnixMilli(p.stamp), setting{kind: "pin", flag: p.flag, until: p.rank})
		}
	}
}

// Fetch any missing regular-low changes on reconnect as well as at link time.
// Keep the existing patch cursor. A missing cursor will request a snapshot.
func (s *session) syncPins() {
	s.restorePins()
	ctx, cancel := context.WithTimeout(s.ctx, 25*time.Second)
	defer cancel()
	if s.client.FetchAppState(ctx, appstate.WAPatchRegularLow, false, false) == nil {
		s.restorePins()
	}
}
