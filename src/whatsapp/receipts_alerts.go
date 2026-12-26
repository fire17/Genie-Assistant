package whatsapp

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"sync/atomic"
	"time"

	"github.com/polymorfa/hypermeow/types"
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
 WHEN NEW.kind='deleted' BEGIN DELETE FROM chat_alerts WHERE jid=NEW.jid AND id=NEW.id; END;
 CREATE TRIGGER IF NOT EXISTS alert_restricted AFTER UPDATE OF kind ON messages
 WHEN NEW.kind IN ('masked','once','ephemeral') BEGIN DELETE FROM chat_alerts WHERE jid=NEW.jid AND id=NEW.id; END;
 CREATE TRIGGER IF NOT EXISTS alert_hidden AFTER UPDATE OF hidden ON post_flags
 WHEN NEW.hidden=1 BEGIN DELETE FROM chat_alerts WHERE jid=NEW.jid AND id=NEW.id; END;
 CREATE TRIGGER IF NOT EXISTS alert_hidden_initial AFTER INSERT ON post_flags
 WHEN NEW.hidden=1 BEGIN DELETE FROM chat_alerts WHERE jid=NEW.jid AND id=NEW.id; END;
 CREATE TRIGGER IF NOT EXISTS alert_corrected AFTER UPDATE OF body,kind ON messages
 WHEN (NEW.kind IS NOT OLD.kind OR NEW.body IS NOT OLD.body)
 AND NEW.kind NOT IN ('deleted','masked','once','ephemeral')
 BEGIN UPDATE chat_alerts SET version=lower(hex(randomblob(16))) WHERE jid=NEW.jid AND id=NEW.id; END;`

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
 ON CONFLICT(jid) DO UPDATE SET version=excluded.version,id=excluded.id
 WHERE NOT EXISTS (SELECT 1 FROM messages previous JOIN messages arriving ON arriving.jid=previous.jid
 WHERE previous.jid=excluded.jid AND previous.id=chat_alerts.id AND arriving.id=excluded.id AND previous.ts>arriving.ts)`, id, jid)
}

// The foreground service and the browser worker use this private channel.
// The browser dispatches lifecycle commands and opaque tickets only.
func (e *Engine) Alerts(input []byte) []byte {
	response, _ := json.Marshal(e.alertCommand(string(input)))
	return response
}
func (e *Engine) alertCommand(op string) object {
	s := e.current.Load()
	if op == "refreshAndroid" {
		if s != nil && s.alerts.enabled.Load() {
			s.notifyAlerts()
		}
		return object{}
	}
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
	} else if op == "watchAndroid" {
		// A linked phone has its own foreground service. Wake on a committed
		// change, with an infrequent safety snapshot for missed signals.
		select {
		case <-s.ctx.Done():
			return object{"unlinked": true}
		case <-s.alerts.changed:
			// Drain a single bounded window of the reconnect burst. Never
			// wait for quiet or delay a ringing call for the batch.
			if call, _ := s.status().(object); call["phase"] != "incoming" {
				select {
				case <-s.ctx.Done():
					return object{"unlinked": true}
				case <-time.After(150 * time.Millisecond):
				}
				select {
				case <-s.alerts.changed:
				default:
				}
			}
		case <-time.After(3 * time.Minute):
		}
	} else if op == "watch" {
		select {
		case <-s.ctx.Done():
			return object{"unlinked": true}
		case <-s.alerts.changed:
		case <-time.After(25 * time.Second):
		}
	} else if len(op) > 0 && op[0] == '{' {
		return s.notificationAction(op)
	} else if len(op) == 32 && s.alerts.enabled.Load() {
		var name, jid string
		if err := s.db.QueryRowContext(s.ctx, `SELECT c.jid,`+contactSQL("c.jid", "c.name")+` FROM chat_alerts a JOIN conversations c USING(jid)
 LEFT JOIN post_flags p ON p.jid=a.jid AND p.id=a.id
 WHERE a.ticket=?2 AND c.unread>0 AND c.archived=0 AND coalesce(p.hidden,0)=0`, s.client.Store.GetJID().String(), op).Scan(&jid, &name); err != nil {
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
	rows, err := s.db.QueryContext(s.ctx, `SELECT a.ticket,a.version,c.unread,c.jid,a.id,m.ts FROM chat_alerts a
 JOIN conversations c USING(jid) JOIN messages m ON m.jid=a.jid AND m.id=a.id LEFT JOIN chat_flags f ON f.jid=a.jid LEFT JOIN post_flags p ON a.jid=p.jid AND a.id=p.id
 WHERE c.unread>0 AND c.archived=0 AND coalesce(f.muted,0)=0 AND coalesce(p.hidden,0)=0 ORDER BY m.ts DESC,m.rowid DESC LIMIT 40`)
	if err != nil {
		return object{"retry": true}
	}
	defer rows.Close()
	entries := []object{}
	for rows.Next() {
		var ticket, version, jid, id string
		var count, stamp int64
		if rows.Scan(&ticket, &version, &count, &jid, &id, &stamp) != nil {
			return object{"retry": true}
		}
		// Keep an opaque event key stable across edits. Android refreshes
		// a visible preview silently, without reviving a dismissed one.
		event := sha256.Sum256([]byte(ticket + id))
		entries = append(entries, object{"ticket": ticket, "version": version, "event": hex.EncodeToString(event[:16]), "count": count, "jid": jid, "time": stamp * 1000})
	}
	if rows.Err() != nil {
		return object{"retry": true}
	}
	result := object{"alerts": entries, "contacts": s.contactRev.Load()}
	if call, ok := s.status().(object); ok && call["phase"] == "incoming" {
		result["incoming"] = call["id"]
	}
	return result
}
