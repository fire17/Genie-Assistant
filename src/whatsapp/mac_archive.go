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

// Store local conversation and message cursors, plus label hashes for chats
// already exported. mac_archive_chats is retained for in-flight upgrades.
// A committed privacy change invalidates the cursor
// even across process death. No content, grant or credential is copied here.
const macArchiveSchema = `
CREATE TABLE IF NOT EXISTS mac_archive_cursor(id INTEGER PRIMARY KEY, state BLOB, stale INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS mac_archive_chats(pos INTEGER PRIMARY KEY, source INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mac_archive_queue(
 source INTEGER NOT NULL, lo INTEGER NOT NULL, hi INTEGER NOT NULL,
 priority INTEGER NOT NULL, ts INTEGER NOT NULL, before_ts INTEGER NOT NULL DEFAULT 253402300800,
 before_id TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS mac_archive_order ON mac_archive_queue(priority DESC,ts DESC,hi DESC,source DESC);
CREATE TABLE IF NOT EXISTS mac_archive_known(
 source INTEGER PRIMARY KEY, at INTEGER NOT NULL, label TEXT NOT NULL, rev TEXT NOT NULL, dirty INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS mac_archive_dirty ON mac_archive_known(source) WHERE dirty=1;
-- The original unsigned export collapsed compact pin ranks. Refresh
-- only approved pin headers once on upgrade, without replacing history.
UPDATE mac_archive_known SET dirty=1 WHERE NOT EXISTS(SELECT 1 FROM chat_migrations WHERE version=3)
 AND source IN (SELECT c.rowid FROM chat_flags f JOIN conversations c USING(jid) WHERE f.pinned=1);
INSERT OR IGNORE INTO chat_migrations(version) VALUES(3);
CREATE TRIGGER IF NOT EXISTS mac_metadata AFTER UPDATE OF name,unread,archived,fav ON conversations
 WHEN OLD.name!=NEW.name OR OLD.unread!=NEW.unread OR OLD.archived!=NEW.archived OR OLD.fav!=NEW.fav
 BEGIN UPDATE mac_archive_known SET dirty=1 WHERE source=NEW.rowid AND dirty=0; END;
CREATE TRIGGER IF NOT EXISTS mac_pin_insert AFTER INSERT ON chat_flags WHEN NEW.pinned=1
 BEGIN UPDATE mac_archive_known SET dirty=1 WHERE source=(SELECT rowid FROM conversations WHERE jid=NEW.jid) AND dirty=0; END;
CREATE TRIGGER IF NOT EXISTS mac_pin_change AFTER UPDATE OF pinned ON chat_flags WHEN NEW.pinned!=OLD.pinned
 BEGIN UPDATE mac_archive_known SET dirty=1 WHERE source=(SELECT rowid FROM conversations WHERE jid=NEW.jid) AND dirty=0; END;
CREATE TRIGGER IF NOT EXISTS mac_pin_delete AFTER DELETE ON chat_flags WHEN OLD.pinned=1
 BEGIN UPDATE mac_archive_known SET dirty=1 WHERE source=(SELECT rowid FROM conversations WHERE jid=OLD.jid) AND dirty=0; END;
CREATE TRIGGER IF NOT EXISTS mac_pin_rank_insert AFTER INSERT ON chat_setting WHEN NEW.kind='pin' AND NEW.id=''
 BEGIN UPDATE mac_archive_known SET dirty=1 WHERE source=(SELECT rowid FROM conversations WHERE jid=NEW.jid) AND dirty=0; END;
CREATE TRIGGER IF NOT EXISTS mac_pin_rank_update AFTER UPDATE OF stamp,until ON chat_setting WHEN NEW.kind='pin' AND NEW.id=''
 AND (OLD.stamp IS NOT NEW.stamp OR OLD.until IS NOT NEW.until)
 BEGIN UPDATE mac_archive_known SET dirty=1 WHERE source=(SELECT rowid FROM conversations WHERE jid=NEW.jid) AND dirty=0; END;
CREATE TRIGGER IF NOT EXISTS mac_pin_rank_delete AFTER DELETE ON chat_setting WHEN OLD.kind='pin' AND OLD.id=''
 BEGIN UPDATE mac_archive_known SET dirty=1 WHERE source=(SELECT rowid FROM conversations WHERE jid=OLD.jid) AND dirty=0; END;
CREATE TRIGGER IF NOT EXISTS mac_changed AFTER UPDATE OF kind,body,id,jid,ts ON messages
 WHEN OLD.kind='text' OR NEW.kind='text' BEGIN UPDATE mac_archive_cursor SET stale=1 WHERE stale=0; END;
CREATE TRIGGER IF NOT EXISTS mac_deleted AFTER DELETE ON messages
 WHEN OLD.kind='text' BEGIN UPDATE mac_archive_cursor SET stale=1 WHERE stale=0; END;
-- SQLite reuses the highest rowid after deletion. The next text can
-- otherwise occupy exactly the previous high water mark and disappear.
CREATE TRIGGER IF NOT EXISTS mac_reclaimed AFTER DELETE ON messages
 WHEN OLD.kind IS NOT 'text' AND OLD.rowid>coalesce((SELECT max(rowid) FROM messages),0)
 BEGIN UPDATE mac_archive_cursor SET stale=1 WHERE stale=0; END;
-- A conversation can be learned after its first provider history rows.
CREATE TRIGGER IF NOT EXISTS mac_late_chat AFTER INSERT ON conversations
 WHEN EXISTS(SELECT 1 FROM messages WHERE jid=NEW.jid AND kind='text')
 BEGIN UPDATE mac_archive_cursor SET stale=1 WHERE stale=0; END;
CREATE TRIGGER IF NOT EXISTS mac_direction AFTER UPDATE OF mine,sender ON messages
 WHEN NEW.kind='text' AND (NEW.mine IS NOT OLD.mine OR NEW.sender IS NOT OLD.sender)
 BEGIN UPDATE mac_archive_cursor SET stale=1 WHERE stale=0; END;
CREATE TRIGGER IF NOT EXISTS mac_tail_change AFTER UPDATE OF kind,media,ts,mine ON messages
 WHEN OLD.kind IN ('photo','video','audio','file','sticker') OR NEW.kind IN ('photo','video','audio','file','sticker')
 BEGIN UPDATE mac_archive_known SET dirty=1 WHERE source=(SELECT rowid FROM conversations WHERE jid=OLD.jid) AND dirty=0; END;
CREATE TRIGGER IF NOT EXISTS mac_tail_delete AFTER DELETE ON messages
 WHEN OLD.kind IN ('photo','video','audio','file','sticker')
 BEGIN UPDATE mac_archive_known SET dirty=1 WHERE source=(SELECT rowid FROM conversations WHERE jid=OLD.jid) AND dirty=0; END;
CREATE TRIGGER IF NOT EXISTS mac_hidden_insert AFTER INSERT ON post_flags
 WHEN NEW.hidden=1 BEGIN UPDATE mac_archive_cursor SET stale=1 WHERE stale=0; END;
CREATE TRIGGER IF NOT EXISTS mac_hidden_update AFTER UPDATE OF hidden ON post_flags
 WHEN OLD.hidden!=NEW.hidden BEGIN UPDATE mac_archive_cursor SET stale=1 WHERE stale=0; END;
CREATE TRIGGER IF NOT EXISTS mac_hidden_delete AFTER DELETE ON post_flags
 WHEN OLD.hidden=1 BEGIN UPDATE mac_archive_cursor SET stale=1 WHERE stale=0; END;
CREATE TRIGGER IF NOT EXISTS mac_removed AFTER DELETE ON conversations
 BEGIN UPDATE mac_archive_cursor SET stale=1 WHERE stale=0; END;`

type archivePosition struct {
	Page, Chat, Before int64
	ID                 string
	Done               bool
}
type archiveMove struct {
	Row, Before, At int64
	ID              string
}
type archiveState struct {
	Queued            bool
	Moves             []archiveMove
	Metadata          bool
	Contacts          uint64
	Binding, Revision string
	BaseRevision      string
	BasePage          int64
	Tail, Photos      bool
	SelfScope         string `json:"selfScope,omitempty"`
	RepairTies        bool
	CheckedHeads      bool
	Floor, Ceiling    int64
	Counted, Eligible int64
	replay            bool
	Prev, Next        archivePosition
}

var archiveKey = regexp.MustCompile(`^[a-f0-9]{64}$`)

// Native wrapper receives "<revision> <next> <done>\n<packet>". Only
// <packet> can leave the phone. An empty result signals a retry.
func (e *Engine) macArchive(s *session, owner, device, command string) []byte {
	command, own := strings.CutSuffix(command, "/self")
	command, photos := strings.CutSuffix(command, "/photos")
	command, tail := strings.CutSuffix(command, "/tail")
	if (own || photos) && !tail {
		return nil
	}
	command, totals := strings.CutSuffix(command, "/total")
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
	var identity archiveSelf
	if own {
		identity = s.archiveIdentity(owner, device)
	}
	binding := snapshotID(owner + ":" + parts[2] + ":" + parts[3])
	ctx, cancel := context.WithTimeout(s.ctx, 3*time.Second)
	defer cancel()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil
	}
	defer tx.Rollback()
	a, err := loadArchive(tx, binding, progress[0], next, progress[2] == "1", s.contactRev.Load(), tail, photos, identity)
	if err != nil {
		return nil
	}
	if a.Next.Done {
		return []byte("current")
	}
	packet, err := a.page(tx, device, owner, parts[3], totals, identity)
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
	if ctx.Err() != nil || e.current.Load() != s || !strings.HasPrefix(current, owner+":") || now != device || own && identity != s.archiveIdentity(owner, device) {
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
func loadArchive(tx *sql.Tx, binding, revision string, next int64, done bool, contacts uint64, tail, photos bool, identity archiveSelf) (archiveState, error) {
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
	if len(encoded) > 0 && json.Unmarshal(encoded, &a) == nil && a.Metadata && a.Binding == binding && ceiling >= a.Ceiling {
		// The first incremental page is committed locally before handoff to
		// Android. If canceled before delivery the receiver still reports the
		// previous complete generation. Replay that page, not a full reset.
		sameMode := a.Tail == tail && a.Photos == photos
		if done && sameMode && a.Floor > 0 && a.Prev.Page == 0 && revision == a.BaseRevision && next == a.BasePage {
			a.Next = a.Prev
			a.replay = true
			return a, nil
		}
		switch {
		case sameMode && a.Revision == revision && !done && next == a.Prev.Page:
			a.Next = a.Prev
			a.replay = true
			// Only an old sender may have advanced its cursor before this upgrade.
			if !a.Queued {
				err = a.resume(tx, a.Ceiling)
				return a, err
			}
			return a, nil
		case (sameMode || done) && a.Revision == revision && next == a.Next.Page && done == a.Next.Done:
			// Correct only previously eligible rows, including during a long
			// backfill. A header does not disturb an unfinished text cursor.
			const ownRows = `label LIKE 'self:%' OR source IN (SELECT rowid FROM conversations WHERE jid IN (?,?))`
			if !done {
				if err = a.resume(tx, ceiling); err != nil {
					return a, err
				}
				if a.SelfScope != identity.scope() {
					a.SelfScope = identity.scope()
					_, err = tx.Exec(`INSERT INTO mac_archive_queue(source,lo,hi,priority,ts)
 SELECT source,?1,?1,2,at/1000 FROM mac_archive_known WHERE `+ownRows, ceiling, identity.pn.String(), identity.lid.String())
				}
				return a, err
			}
			refresh = !sameMode || a.Contacts != contacts
			if a.SelfScope != identity.scope() {
				_, err = tx.Exec("UPDATE mac_archive_known SET dirty=1 WHERE "+ownRows, identity.pn.String(), identity.lid.String())
				if err != nil {
					return a, err
				}
			}
			if !refresh && a.SelfScope == identity.scope() && ceiling == a.Ceiling && (!tail || a.CheckedHeads) {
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
	counted, eligible := a.Counted, a.Eligible
	recheck := tail && !a.CheckedHeads && floor > 0
	repairTies := tail && !a.Tail && floor > 0
	a = archiveState{SelfScope: identity.scope(), Queued: true, Metadata: true, CheckedHeads: true, RepairTies: repairTies, Tail: tail, Photos: photos, Contacts: contacts, Binding: binding, Revision: hex.EncodeToString(nonce[:]), Floor: floor, Ceiling: ceiling}
	if floor > 0 {
		a.Counted, a.Eligible = counted, eligible
		a.BaseRevision, a.BasePage = revision, next
	}
	if _, err = tx.Exec("DELETE FROM mac_archive_chats; DELETE FROM mac_archive_queue"); err != nil {
		return a, err
	}
	if floor == 0 {
		if _, err = tx.Exec("DELETE FROM mac_archive_known"); err != nil {
			return a, err
		}
	}
	// Give the newest activity first place even on an outgoing, read or
	// archived chat. Reserve a few slots for pins without draining their past.
	if floor == 0 {
		_, err = tx.Exec(`INSERT INTO mac_archive_queue(source,lo,hi,priority,ts)
 SELECT c.rowid,0,?1,CASE WHEN c.ts=(SELECT max(ts) FROM conversations) THEN 2
 WHEN c.jid IN (SELECT f.jid FROM chat_flags f LEFT JOIN chat_setting pin
 ON pin.jid=f.jid AND pin.kind='pin' AND pin.id='' WHERE f.pinned=1
 ORDER BY coalesce(nullif(pin.stamp,0),pin.until,0) DESC,f.jid LIMIT 4) THEN 1 ELSE 0 END,c.ts
 FROM conversations c`, ceiling)
	} else {
		err = a.queueArrivals(tx, floor, ceiling)
		// Repair older completed cursors in place. The receiver upserts stable
		// message IDs. Keep actual arrivals ahead of this bounded replay.
		if err == nil && recheck {
			_, err = tx.Exec(`INSERT INTO mac_archive_queue(source,lo,hi,priority,ts)
 SELECT c.rowid,-1,?1,2,c.ts FROM conversations c JOIN mac_archive_known k ON k.source=c.rowid
 WHERE k.at>0 AND k.source NOT IN (SELECT source FROM mac_archive_queue)
 ORDER BY c.ts DESC,c.rowid DESC LIMIT 96`, ceiling)
		}
		if err == nil {
			_, err = tx.Exec(`INSERT INTO mac_archive_queue(source,lo,hi,priority,ts)
 SELECT k.source,?1,?1,0,k.at/1000 FROM mac_archive_known k
 WHERE (dirty=1 OR ?2) AND k.source NOT IN (SELECT source FROM mac_archive_queue)`, ceiling, refresh)
		}
	}
	return a, err
}

// New rows get a disjoint range. A provider history replay can insert old
// texts, so sort the new work by message time, never by unread count.
func (a *archiveState) queueArrivals(tx *sql.Tx, lo, hi int64) error {
	if lo == hi {
		return nil
	}
	_, err := tx.Exec(`INSERT INTO mac_archive_queue(source,lo,hi,priority,ts)
 SELECT c.rowid,?1,?2,3,max(m.ts) FROM messages m CROSS JOIN conversations c ON c.jid=m.jid
 WHERE m.rowid>?1 AND m.rowid<=?2 AND (m.kind='text' OR (?3 AND m.kind IN ('photo','video','audio','file','sticker')
 AND EXISTS (SELECT 1 FROM mac_archive_known WHERE source=c.rowid))) GROUP BY c.rowid`, lo, hi, a.Tail)
	return err
}

// Move a thread only after the receiver confirms the previous page. A lost
// acknowledgement leaves the same ordered page available after restart.
func (a *archiveState) resume(tx *sql.Tx, ceiling int64) error {
	if !a.Queued {
		// Import a partially completed legacy traversal without starting over.
		if _, err := tx.Exec("DELETE FROM mac_archive_queue"); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO mac_archive_queue(source,lo,hi,priority,ts,before_ts,before_id)
 SELECT i.source,?1,?2,0,c.ts,CASE WHEN i.pos=?3+1 AND ?4>0 THEN ?4 ELSE 253402300800 END,
 CASE WHEN i.pos=?3+1 THEN ?5 ELSE '' END FROM mac_archive_chats i JOIN conversations c ON c.rowid=i.source WHERE i.pos>?3`,
			a.Floor, a.Ceiling, a.Next.Chat, a.Next.Before, a.Next.ID); err != nil {
			return err
		}
		a.Queued = true
	}
	for _, m := range a.Moves {
		var err error
		if m.At < 0 {
			_, err = tx.Exec("DELETE FROM mac_archive_queue WHERE rowid=?", m.Row)
		} else {
			_, err = tx.Exec("UPDATE mac_archive_queue SET priority=0,ts=CASE WHEN lo=hi THEN ts ELSE ? END,before_ts=?,before_id=? WHERE rowid=?", m.At, m.Before, m.ID, m.Row)
		}
		if err != nil {
			return err
		}
	}
	if err := a.queueArrivals(tx, a.Ceiling, ceiling); err != nil {
		return err
	}
	a.Ceiling = ceiling
	return nil
}

// Count after the first visible page, in bounded rowid slices under the
// same snapshot as the outgoing packet. The watermark and count commit
// with its resume cursor. New arrivals extend the range, privacy resets
// invalidate it. A count is never estimated or used as a completion signal.
func (a *archiveState) countText(tx *sql.Tx) {
	const chunk = 8192
	until := a.Counted + min(a.Ceiling-a.Counted, int64(chunk))
	eligible := a.Eligible
	rows, err := tx.Query(`SELECT m.rowid,m.jid,m.id,m.ts,m.body FROM messages m NOT INDEXED
 WHERE m.rowid>?1 AND m.rowid<=?2 AND m.ts>0 AND m.ts<=253402300799 AND m.id!=''
 AND `+snapshotTextSQL+`
 AND EXISTS(SELECT 1 FROM conversations c WHERE c.jid=m.jid)
 ORDER BY m.rowid`, a.Counted, until)
	if err != nil {
		return
	}
	defer rows.Close()
	deadline := time.Now().Add(20 * time.Millisecond)
	var jid string
	var linked bool
	for i := 1; rows.Next(); i++ {
		var row, sec int64
		var chat, id, text string
		if err = rows.Scan(&row, &chat, &id, &sec, &text); err != nil {
			return
		}
		if chat != jid {
			jid, linked = chat, snapshotJID.MatchString(chat)
		}
		if linked && snapshotTextEligible(id, sec, text) {
			eligible++
		}
		if i%128 == 0 && time.Now().After(deadline) {
			until = row
			break
		}
	}
	if err = rows.Err(); err != nil {
		return
	}
	// Commit only a successful scan. An unavailable count must never
	// abort a valid page or expose a partial result.
	a.Counted, a.Eligible = until, eligible
}

func (a *archiveState) page(tx *sql.Tx, device, owner, grant string, totals bool, identity archiveSelf) ([]byte, error) {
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
	// A small broad first page gets the inbox on screen promptly. Subsequent
	// pages rotate threads by their next eligible timestamp, not pin rank.
	type work struct {
		row, source, lo, hi, before, boundary int64
		id                                    string
	}
	rows, err := tx.Query(`SELECT rowid,source,lo,hi,before_ts,before_id,ts FROM mac_archive_queue
 ORDER BY priority DESC,ts DESC,hi DESC,source DESC LIMIT 201`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var tasks []work
	for rows.Next() {
		var w work
		if err = rows.Scan(&w.row, &w.source, &w.lo, &w.hi, &w.before, &w.id, &w.boundary); err != nil {
			return nil, err
		}
		tasks = append(tasks, w)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if err = rows.Close(); err != nil {
		return nil, err
	}

	used, depth, limit, budget := 256, 100, 200, snapshotLimit
	if len(tasks) > 1 {
		if n.Page == 0 && a.Floor == 0 {
			depth, limit, budget = 3, 64, 96<<10
		} else if len(tasks) > 12 {
			depth = 16
		}
	}
	lookup, err := tx.Prepare(`SELECT coalesce(k.at,0),coalesce(k.label,''),coalesce(k.rev,''),coalesce(k.dirty,0),c.jid,coalesce(f.pinned,0),c.archived,c.fav,c.unread,
 -- WhatsApp history ordinals are stored as -1 to -999999. Translate
 -- every signed pin sort key to the non-negative range of old receivers.
 CASE WHEN f.pinned AND ?3 THEN 1000000+max(-999999,min(9007199253740991,coalesce(nullif(pin.stamp,0),pin.until,0))) ELSE 0 END,` + contactSQL("c.jid", "c.name") + `
 FROM conversations c LEFT JOIN mac_archive_known k ON k.source=c.rowid LEFT JOIN chat_flags f ON f.jid=c.jid
 LEFT JOIN chat_setting pin ON pin.jid=c.jid AND pin.id='' AND pin.kind='pin' WHERE c.rowid=?2`)
	if err != nil {
		return nil, err
	}
	defer lookup.Close()
	const recentWindow = 128
	chatQuery := `SELECT m.id,m.ts,m.mine,m.body,coalesce(` + contactSQL("p.peer", "m.sender") + `,'')
 FROM messages m LEFT JOIN message_peers p ON p.jid=m.jid AND p.id=m.id
 WHERE m.jid=?2 AND (m.ts,m.id)<(?3,?4) AND m.rowid>?5 AND m.rowid<=?6
 AND ` + snapshotTextSQL + `
 ORDER BY m.ts DESC,m.id DESC LIMIT ?7`
	var tail *sql.Stmt
	if a.Tail {
		tail, err = tx.Prepare(archiveTailQuery)
		if err != nil {
			return nil, err
		}
		defer tail.Close()
	}
	chatQuery = orderedArchiveQuery(chatQuery, a.Tail)
	query, err := tx.Prepare(chatQuery)
	if err != nil {
		return nil, err
	}
	defer query.Close()
	// One new text in a long thread must never scan all of that thread
	// to find the end of a tiny rowid window.
	delta, err := tx.Prepare(deltaArchiveQuery(chatQuery, a.Tail))
	if err != nil {
		return nil, err
	}
	defer delta.Close()
	// Upgraded links need the order of existing tied previews, but not
	// another transfer of all their history.
	var repair, review *sql.Stmt
	if a.Tail {
		// An unread change can arrive with no change to max(rowid).
		// Compare the newest eligible text against the sent timestamp.
		review, err = tx.Prepare(strings.Replace(chatQuery, "m.rowid>?5", "m.ts>=?5", 1))
		if err != nil {
			return nil, err
		}
		defer review.Close()
	}
	if a.RepairTies {
		repair, err = tx.Prepare(strings.Replace(chatQuery, "m.rowid>?5", `m.ts>=?5 AND (m.ts>?5 OR EXISTS(
  SELECT 1 FROM messages x WHERE x.jid=?2 AND x.ts=?5 AND x.kind='text' LIMIT 1 OFFSET 1))`, 1))
		if err != nil {
			return nil, err
		}
		defer repair.Close()
	}
	a.Moves = nil
	n.Done = true
	seen := map[int64]bool{}
	for i, w := range tasks {
		if i >= limit || used >= budget {
			n.Done = false
			break
		}
		// A new live range may share a chat with a much older history range.
		if seen[w.source] {
			n.Done = false
			continue
		}
		seen[w.source] = true
		var c snapshotChat
		var at int64
		var label, sent string
		var dirty bool
		err = lookup.QueryRow(device, w.source, a.Tail).Scan(&at, &label, &sent, &dirty, &c.jid, &c.Pinned, &c.Archived, &c.Fav, &c.Unread, &c.PinRank, &c.Name)
		if err != nil {
			return nil, err
		}
		move := archiveMove{Row: w.row, Before: w.before, ID: w.id, At: -1}
		if c.identify(owner) {
			c.IsSelf = identity.matches(c.jid)
			if tail != nil {
				if err = c.archiveTail(tail, a.Photos); err != nil {
					return nil, err
				}
			}
			if w.lo != w.hi || (repair != nil || review != nil) && at > 0 {
				stmt := query
				if w.lo > 0 && (a.Tail || w.hi-w.lo <= recentWindow) {
					stmt = delta
				}
				if w.lo == -1 && review != nil {
					// Recompute the lower bound from the same fenced source
					// on retries. Equal-second siblings belong together.
					var earliest int64
					err = tx.QueryRow(`SELECT coalesce(min(ts),0) FROM (
 SELECT m.ts FROM messages m WHERE m.jid=?1 AND m.rowid<=?2 AND `+snapshotTextSQL+`
 ORDER BY m.ts DESC,m.id DESC LIMIT 8)`, c.jid, w.hi).Scan(&earliest)
					if err != nil {
						return nil, err
					}
					stmt = review
					w.lo = earliest
				} else if w.lo == w.hi {
					stmt = review
					// The queue retains the pre-repair boundary over partial pages.
					w.lo = w.boundary + 1
					if repair != nil {
						stmt = repair
						w.lo = w.boundary
					}
				}
				if err = move.readChat(stmt, &c, device, &used, w.lo, w.hi, depth, budget); err != nil {
					return nil, err
				}
				if move.At >= 0 {
					n.Done = false
					// If the first item cannot fit, leave this cursor intact.
					if move.Before == w.before && move.ID == w.id {
						break
					}
				}
			}
			hash := snapshotID(c.Name)
			if a.Tail {
				preview, _ := json.Marshal(c.Preview)
				hash = snapshotID(c.Name + "\x00" + string(preview))
			}
			if c.IsSelf {
				hash = "self:" + hash
			}
			// Send metadata alone only for a previously eligible chat.
			if move.At < 0 && len(c.Messages) == 0 && (a.Floor > 0 || w.lo > 0) && at > 0 && (dirty || hash != label || sent == a.Revision) {
				c.At, c.Messages = at, []json.RawMessage{}
				header, _ := json.Marshal(c)
				if used+len(header)+1 > snapshotLimit {
					n.Done = false
					break
				}
				used += len(header) + 1
			}
			if c.Messages != nil {
				_, err = tx.Exec("INSERT OR REPLACE INTO mac_archive_known(source,at,label,rev) VALUES(?,?,?,?)", w.source, max(at, c.At), hash, a.Revision)
				if err != nil {
					return nil, err
				}
				slices.Reverse(c.Messages)
				chats = append(chats, c)
			}
		}
		a.Moves = append(a.Moves, move)
	}
	if totals && (n.Page > 0 || a.Floor > 0) {
		if !a.replay && a.Counted < a.Ceiling && !n.Done {
			a.countText(tx)
		}
		if a.Counted == a.Ceiling {
			packet["total"] = a.Eligible
		}
	}
	n.Page++
	packet["chats"], packet["last"] = chats, n.Done
	return json.Marshal(packet)
}

func (m *archiveMove) readChat(query *sql.Stmt, c *snapshotChat, device string, used *int, lo, hi int64, depth, budget int) error {
	rows, err := query.Query(device, c.jid, m.Before, m.ID, lo, hi, depth+1)
	if err != nil {
		return err
	}
	defer rows.Close()
	for i := 0; rows.Next(); i++ {
		var id, body, sender string
		var sec, order int64
		var mine bool
		if err = rows.Scan(&id, &sec, &mine, &body, &sender, &order); err != nil {
			return err
		}
		if i == depth || *used >= budget {
			m.At = sec
			return nil
		}
		if data := c.orderedMessage(id, sec, mine, body, sender, order); data != nil {
			cost := len(data) + 1
			if len(c.Messages) == 0 {
				c.At = sec * 1000
				header, _ := json.Marshal(c)
				cost += len(header) + 1
			}
			if *used+cost > snapshotLimit {
				m.At = sec
				return nil
			}
			*used += cost
			c.Messages = append(c.Messages, data)
		}
		m.Before, m.ID = sec, id
	}
	return rows.Err()
}
