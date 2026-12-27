package whatsapp

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Keep only an ordered list of local conversation row numbers and the most
// recent two cursors, plus label hashes for chats already exported.
// A committed privacy change invalidates the cursor
// even across process death. No content, grant or credential is copied here.
const macArchiveSchema = `
CREATE TABLE IF NOT EXISTS mac_archive_cursor(id INTEGER PRIMARY KEY, state BLOB, stale INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS mac_archive_chats(pos INTEGER PRIMARY KEY, source INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mac_archive_known(
 source INTEGER PRIMARY KEY, at INTEGER NOT NULL, label TEXT NOT NULL, rev TEXT NOT NULL, dirty INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS mac_archive_dirty ON mac_archive_known(source) WHERE dirty=1;
CREATE TRIGGER IF NOT EXISTS mac_metadata AFTER UPDATE OF name,unread,archived,fav ON conversations
 WHEN OLD.name!=NEW.name OR OLD.unread!=NEW.unread OR OLD.archived!=NEW.archived OR OLD.fav!=NEW.fav
 BEGIN UPDATE mac_archive_known SET dirty=1 WHERE source=NEW.rowid AND dirty=0; END;
CREATE TRIGGER IF NOT EXISTS mac_pin_insert AFTER INSERT ON chat_flags WHEN NEW.pinned=1
 BEGIN UPDATE mac_archive_known SET dirty=1 WHERE source=(SELECT rowid FROM conversations WHERE jid=NEW.jid) AND dirty=0; END;
CREATE TRIGGER IF NOT EXISTS mac_pin_change AFTER UPDATE OF pinned ON chat_flags WHEN NEW.pinned!=OLD.pinned
 BEGIN UPDATE mac_archive_known SET dirty=1 WHERE source=(SELECT rowid FROM conversations WHERE jid=NEW.jid) AND dirty=0; END;
CREATE TRIGGER IF NOT EXISTS mac_pin_delete AFTER DELETE ON chat_flags WHEN OLD.pinned=1
 BEGIN UPDATE mac_archive_known SET dirty=1 WHERE source=(SELECT rowid FROM conversations WHERE jid=OLD.jid) AND dirty=0; END;
CREATE TRIGGER IF NOT EXISTS mac_changed AFTER UPDATE OF kind,body,id,jid,ts ON messages
 WHEN OLD.kind='text' OR NEW.kind='text' BEGIN UPDATE mac_archive_cursor SET stale=1 WHERE stale=0; END;
CREATE TRIGGER IF NOT EXISTS mac_deleted AFTER DELETE ON messages
 WHEN OLD.kind='text' BEGIN UPDATE mac_archive_cursor SET stale=1 WHERE stale=0; END;
CREATE TRIGGER IF NOT EXISTS mac_hidden_insert AFTER INSERT ON post_flags
 WHEN NEW.hidden=1 BEGIN UPDATE mac_archive_cursor SET stale=1 WHERE stale=0; END;
CREATE TRIGGER IF NOT EXISTS mac_hidden_update AFTER UPDATE OF hidden ON post_flags
 WHEN OLD.hidden!=NEW.hidden BEGIN UPDATE mac_archive_cursor SET stale=1 WHERE stale=0; END;
CREATE TRIGGER IF NOT EXISTS mac_removed AFTER DELETE ON conversations
 BEGIN UPDATE mac_archive_cursor SET stale=1 WHERE stale=0; END;`

type archivePosition struct {
	Page, Chat, Before int64
	ID                 string
	Done               bool
}
type archiveState struct {
	Metadata          bool
	Contacts          uint64
	Binding, Revision string
	Floor, Ceiling    int64
	Prev, Next        archivePosition
}

var archiveKey = regexp.MustCompile(`^[a-f0-9]{64}$`)

// Native wrapper receives "<revision> <next> <done>\n<packet>". Only
// <packet> can leave the phone. An empty result signals a retry.
func (e *Engine) macArchive(s *session, owner, device, command string) []byte {
	parts := strings.Split(command, "/")
	if len(parts) != 5 || parts[1] != owner || !archiveKey.MatchString(parts[2]) || !snapshotGrant.MatchString(parts[3]) {
		return nil
	}
	progress := strings.Split(parts[4], " ")
	if len(progress) != 3 || (!snapshotGrant.MatchString(progress[0]) && progress[0] != "-") || (progress[2] != "0" && progress[2] != "1") {
		return nil
	}
	next, err := strconv.ParseInt(progress[1], 10, 64)
	if err != nil || next < 0 {
		return nil
	}
	binding := snapshotID(owner + ":" + parts[2] + ":" + parts[3])
	ctx, cancel := context.WithTimeout(s.ctx, 3*time.Second)
	defer cancel()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil
	}
	defer tx.Rollback()
	a, err := loadArchive(tx, binding, progress[0], next, progress[2] == "1", s.contactRev.Load())
	if err != nil {
		return nil
	}
	if a.Next.Done {
		return []byte("current")
	}
	packet, err := a.page(tx, device, owner, parts[3])
	if err != nil || len(packet) > snapshotLimit {
		return nil
	}
	encoded, err := json.Marshal(a)
	if err != nil {
		return nil
	}
	if _, err = tx.Exec("INSERT OR REPLACE INTO mac_archive_cursor(id,state,stale) VALUES(1,?,0)", encoded); err != nil || tx.Commit() != nil {
		return nil
	}
	current, now := s.snapshotStamp()
	if ctx.Err() != nil || e.current.Load() != s || !strings.HasPrefix(current, owner+":") || now != device {
		return nil
	}
	done := 0
	if a.Next.Done {
		done = 1
	}
	return append([]byte(fmt.Sprintf("%s %d %d\n", a.Revision, a.Next.Page, done)), packet...)
}

// Rows appended by an incoming history replay can be much older than the
// visible latest message. Page by stable chat and (ts,id), fence by rowid.
func loadArchive(tx *sql.Tx, binding, revision string, next int64, done bool, contacts uint64) (archiveState, error) {
	var a archiveState
	var encoded []byte
	err := tx.QueryRow("SELECT state FROM mac_archive_cursor WHERE id=1 AND stale=0").Scan(&encoded)
	if err != nil && err != sql.ErrNoRows {
		return a, err
	}
	var ceiling, floor int64
	var refresh bool
	if err = tx.QueryRow("SELECT coalesce(max(rowid),0) FROM messages").Scan(&ceiling); err != nil {
		return a, err
	}
	if len(encoded) > 0 && json.Unmarshal(encoded, &a) == nil && a.Metadata && a.Binding == binding && a.Revision == revision && ceiling >= a.Ceiling {
		switch {
		case !done && next == a.Prev.Page:
			a.Next = a.Prev
			return a, nil
		case next == a.Next.Page && done == a.Next.Done:
			if !done {
				return a, nil
			}
			refresh = a.Contacts != contacts
			if !refresh && ceiling == a.Ceiling {
				var changed bool
				if err = tx.QueryRow("SELECT EXISTS(SELECT 1 FROM mac_archive_known WHERE dirty=1)").Scan(&changed); err != nil {
					return a, err
				}
				if !changed {
					return a, nil
				}
			}
			floor = a.Ceiling
		}
	}
	// A missing or incompatible receiver checkpoint requires replacement.
	var nonce [16]byte
	if _, err = rand.Read(nonce[:]); err != nil {
		return a, err
	}
	a = archiveState{Metadata: true, Contacts: contacts, Binding: binding, Revision: hex.EncodeToString(nonce[:]), Floor: floor, Ceiling: ceiling}
	if _, err = tx.Exec("DELETE FROM mac_archive_chats"); err != nil {
		return a, err
	}
	if floor == 0 {
		if _, err = tx.Exec("DELETE FROM mac_archive_known"); err != nil {
			return a, err
		}
	}
	query := `INSERT INTO mac_archive_chats(source) SELECT c.rowid FROM conversations c
 LEFT JOIN chat_flags f ON f.jid=c.jid `
	if floor > 0 {
		query += `WHERE c.jid IN (SELECT jid FROM messages WHERE rowid>?1 AND rowid<=?2 AND kind='text') OR c.rowid IN (SELECT source FROM mac_archive_known WHERE dirty=1 OR ?3) `
	}
	query += `ORDER BY coalesce(f.pinned,0) DESC,c.archived,(c.unread>0) DESC,c.ts DESC,c.jid`
	if floor > 0 {
		_, err = tx.Exec(query, floor, ceiling, refresh)
	} else {
		_, err = tx.Exec(query)
	}
	return a, err
}

func (a *archiveState) page(tx *sql.Tx, device, owner, grant string) ([]byte, error) {
	a.Prev = a.Next
	n := &a.Next
	chats := []snapshotChat{}
	packet := object{"v": 1, "grant": grant, "revision": a.Revision, "page": n.Page}
	if n.Page == 0 {
		if a.Floor > 0 {
			packet["append"] = true
		} else {
			packet["reset"] = true
		}
	}
	used := 256
	lookup, err := tx.Prepare(`SELECT i.pos,i.source,coalesce(k.at,0),coalesce(k.label,''),coalesce(k.rev,''),coalesce(k.dirty,0),c.jid,coalesce(f.pinned,0),c.archived,c.fav,c.unread,` + contactSQL("c.jid", "c.name") + `
 FROM mac_archive_chats i JOIN conversations c ON c.rowid=i.source LEFT JOIN mac_archive_known k ON k.source=i.source LEFT JOIN chat_flags f ON f.jid=c.jid
 WHERE i.pos>?2 ORDER BY i.pos LIMIT 1`)
	if err != nil {
		return nil, err
	}
	defer lookup.Close()
	query, err := tx.Prepare(`SELECT m.id,m.ts,m.mine,m.body,coalesce(` + contactSQL("p.peer", "m.sender") + `,'')
 FROM messages m LEFT JOIN message_peers p ON p.jid=m.jid AND p.id=m.id
 WHERE m.jid=?2 AND (m.ts,m.id)<(?3,?4) AND m.rowid>?5 AND m.rowid<=?6
 AND m.kind='text' AND length(CAST(m.body AS BLOB)) BETWEEN 1 AND 16384
 AND NOT EXISTS(SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)
 ORDER BY m.ts DESC,m.id DESC LIMIT 101`)
	if err != nil {
		return nil, err
	}
	defer query.Close()
	for scanned := 0; scanned < 200; scanned++ {
		var c snapshotChat
		var pos, source, at int64
		var label, sent string
		var dirty bool
		err = lookup.QueryRow(device, n.Chat).Scan(&pos, &source, &at, &label, &sent, &dirty, &c.jid, &c.Pinned, &c.Archived, &c.Fav, &c.Unread, &c.Name)
		if err == sql.ErrNoRows {
			n.Done = true
			break
		}
		if err != nil {
			return nil, err
		}
		if !c.identify(owner) {
			n.Chat = pos
			continue
		}
		if n.Before == 0 {
			n.Before = 253402300800
		}
		partial := false
		if a.Floor != a.Ceiling {
			partial, err = a.readChat(query, &c, device, &used)
		}
		if err != nil {
			return nil, err
		}
		// Only a chat with a previously copied eligible message may be
		// refreshed without content. Keep this revision replayable until ack.
		hash := snapshotID(c.Name)
		if !partial && len(c.Messages) == 0 && a.Floor > 0 && at > 0 && (dirty || hash != label || sent == a.Revision) {
			c.At, c.Messages = at, []json.RawMessage{}
			header, _ := json.Marshal(c)
			if used+len(header)+1 > snapshotLimit {
				break
			}
			used += len(header) + 1
		}
		if c.Messages != nil {
			_, err = tx.Exec("INSERT OR REPLACE INTO mac_archive_known(source,at,label,rev) VALUES(?,?,?,?)", source, max(at, c.At), hash, a.Revision)
			if err != nil {
				return nil, err
			}
			slices.Reverse(c.Messages)
			chats = append(chats, c)
		}
		if partial {
			break
		}
		n.Chat, n.Before, n.ID = pos, 0, ""
	}
	n.Page++
	packet["chats"], packet["last"] = chats, n.Done
	return json.Marshal(packet)
}

func (a *archiveState) readChat(query *sql.Stmt, c *snapshotChat, device string, used *int) (bool, error) {
	n := &a.Next
	rows, err := query.Query(device, c.jid, n.Before, n.ID, a.Floor, a.Ceiling)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	for i := 0; rows.Next(); i++ {
		if i == 100 {
			return true, nil
		}
		var id, body, sender string
		var sec int64
		var mine bool
		if err = rows.Scan(&id, &sec, &mine, &body, &sender); err != nil {
			return false, err
		}
		if data := c.message(id, sec, mine, body, sender); data != nil {
			cost := len(data) + 1
			if len(c.Messages) == 0 {
				c.At = sec * 1000
				header, _ := json.Marshal(c)
				cost += len(header) + 1
			}
			if *used+cost > snapshotLimit {
				return true, nil
			}
			*used += cost
			c.Messages = append(c.Messages, data)
		}
		n.Before, n.ID = sec, id
	}
	return false, rows.Err()
}
