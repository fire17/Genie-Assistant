package whatsapp

import (
	"database/sql"
	"encoding/json"
	"sync/atomic"
	"time"

	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

// A single delivery slot per thread. Only genuinely new, live messages
// populate these rows, in the same transaction as the unread counter.
// No message contents, contacts or call information are copied here.
const alertsSchema = `
 CREATE TABLE IF NOT EXISTS chat_alerts(
  jid TEXT PRIMARY KEY, ticket TEXT NOT NULL UNIQUE, version TEXT NOT NULL, id TEXT NOT NULL,
  FOREIGN KEY (jid) REFERENCES conversations(jid) ON DELETE CASCADE
 );
 CREATE TRIGGER IF NOT EXISTS alert_clear_read AFTER UPDATE OF unread,archived ON conversations
 WHEN NEW.unread=0 OR NEW.archived=1 BEGIN DELETE FROM chat_alerts WHERE jid=NEW.jid; END;
 CREATE TRIGGER IF NOT EXISTS alert_muted AFTER UPDATE OF muted ON chat_flags
 WHEN NEW.muted=1 BEGIN DELETE FROM chat_alerts WHERE jid=NEW.jid; END;
 CREATE TRIGGER IF NOT EXISTS alert_muted_initial AFTER INSERT ON chat_flags
 WHEN NEW.muted=1 BEGIN DELETE FROM chat_alerts WHERE jid=NEW.jid; END;
 CREATE TRIGGER IF NOT EXISTS alert_revoked AFTER UPDATE OF kind ON messages
 WHEN NEW.kind='deleted' BEGIN DELETE FROM chat_alerts WHERE jid=NEW.jid AND id=NEW.id; END;`

type alertState struct {
	enabled atomic.Bool
	changed chan struct{}
}

func (s *session) notifyAlerts() {
	select {
	case s.alerts.changed <- struct{}{}:
	default:
	}
}
func (s *session) queueAlert(tx *sql.Tx, jid, id string) {
	if !s.alerts.enabled.Load() {
		return
	}
	// Alerts are best-effort. A failed notification must not drop a message.
	tx.Exec(`INSERT INTO chat_alerts(jid,ticket,version,id)
 SELECT c.jid,lower(hex(randomblob(16))),lower(hex(randomblob(16))),?
 FROM conversations c LEFT JOIN chat_flags f ON c.jid=f.jid
 WHERE c.jid=? AND c.archived=0 AND coalesce(f.muted,0)=0
 ON CONFLICT(jid) DO UPDATE SET version=excluded.version,id=excluded.id`, id, jid)
}

func (s *session) peerMute(r *events.Mute) {
	if r.Action == nil || !supported(r.JID) {
		return
	}
	until := r.Action.GetMuteEndTimestamp()
	muted := r.Action.GetMuted() && (until <= 0 || receiptMillis(until) > time.Now().UnixMilli())
	_, err := s.db.ExecContext(s.ctx, `INSERT INTO chat_flags(jid,muted) VALUES(?,?)
 ON CONFLICT(jid) DO UPDATE SET muted=excluded.muted WHERE muted!=excluded.muted`, s.address(r.JID).String(), muted)
	if err == nil {
		s.rev.Add(1)
		s.notifyAlerts()
	}
}
func (s *session) peerRead(r *events.Receipt) {
	if !supported(r.Chat) || len(r.MessageIDs) == 0 {
		return
	}
	jid := s.address(r.Chat).String()
	for _, id := range r.MessageIDs {
		result, e := s.db.ExecContext(s.ctx, `UPDATE conversations SET unread=0 WHERE jid=? AND unread>0 AND ?=(
  SELECT id FROM messages WHERE jid=? AND mine=0 ORDER BY ts DESC,rowid DESC LIMIT 1)`, jid, id, jid)
		if e == nil {
			if n, _ := result.RowsAffected(); n > 0 {
				s.rev.Add(1)
				s.notifyAlerts()
				return
			}
		}
	}
}

// This channel belongs to the Android foreground service. The webpage
// request dispatcher cannot enable background operation or resolve tickets.
func (e *Engine) Alerts(input []byte) []byte {
	response, _ := json.Marshal(e.alertCommand(string(input)))
	return response
}
func (e *Engine) alertCommand(op string) object {
	s := e.current.Load()
	if op == "disable" {
		if s != nil {
			s.alerts.enabled.Store(false)
			s.db.ExecContext(s.ctx, "DELETE FROM chat_alerts")
			s.notifyAlerts()
		}
		return object{}
	}
	if op == "start" {
		// Restore an existing link on Android service recreation. Never pair.
		if _, err := e.action(request{Op: "state"}); err != nil {
			return object{"retry": true}
		}
		s = e.current.Load()
	}
	if s == nil || s.ctx.Err() != nil || !s.state()["linked"].(bool) {
		return object{"unlinked": true}
	}
	if op == "start" {
		s.alerts.enabled.Store(true)
	} else if op == "watch" {
		select {
		case <-s.ctx.Done():
			return object{"unlinked": true}
		case <-s.alerts.changed:
		case <-time.After(25 * time.Second):
		}
	} else if len(op) == 32 && s.alerts.enabled.Load() {
		var name, jid string
		if err := s.db.QueryRowContext(s.ctx, `SELECT c.jid,c.name FROM chat_alerts a JOIN conversations c USING(jid) WHERE a.ticket=? AND c.unread>0 AND c.archived=0`, op).Scan(&jid, &name); err != nil {
			return object{"expired": err == sql.ErrNoRows}
		}
		j, err := types.ParseJID(jid)
		if err != nil || !supported(j) {
			return object{}
		}
		return object{"jid": jid, "name": first(name, j.User), "group": j.Server == types.GroupServer}
	} else {
		return object{}
	}
	if !s.alerts.enabled.Load() {
		return object{}
	}
	rows, err := s.db.QueryContext(s.ctx, `SELECT a.ticket,a.version,c.unread,c.jid FROM chat_alerts a
 JOIN conversations c USING(jid) LEFT JOIN chat_flags f USING(jid) LEFT JOIN post_flags p ON a.jid=p.jid AND a.id=p.id
 WHERE c.unread>0 AND c.archived=0 AND coalesce(f.muted,0)=0 AND coalesce(p.hidden,0)=0 ORDER BY c.ts DESC LIMIT 40`)
	if err != nil {
		return object{"retry": true}
	}
	defer rows.Close()
	entries := []object{}
	for rows.Next() {
		var ticket, version, jid string
		var count int64
		if rows.Scan(&ticket, &version, &count, &jid) != nil {
			return object{"retry": true}
		}
		entries = append(entries, object{"ticket": ticket, "version": version, "count": count, "jid": jid})
	}
	if rows.Err() != nil {
		return object{"retry": true}
	}
	result := object{"alerts": entries}
	if call, ok := s.status().(object); ok && call["phase"] == "incoming" {
		result["incoming"] = call["id"]
	}
	return result
}
