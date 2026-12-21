package whatsapp

import (
	"context"
	"database/sql"
	"strings"
	"time"

	"github.com/polymorfa/hypermeow/types"
)

// Bound the result set and keep media bytes behind the existing preview API.
// Times describe a half-open local day, including 23- and 25-hour days.
type findOptions struct {
	Category, Author string
	FromMS, UntilMS  int64
}

const visibleMessages = `
 FROM messages m JOIN conversations c ON c.jid=m.jid
 LEFT JOIN post_flags p ON p.jid=m.jid AND p.id=m.id
 WHERE coalesce(p.hidden,0)=0 AND m.kind NOT IN ('once','ephemeral','masked','deleted','unavailable','notice')`

func (s *session) findPosts(ctx context.Context, r request) (object, error) {
	if len(r.Text) > 1024 || len(r.Author) > 512 || r.Offset < 0 || r.Offset > 1000000 {
		return nil, invalid
	}
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	if r.Category == "calendar" {
		return s.calendarNeighbors(ctx, r)
	}
	query := `WITH linked AS (SELECT ?1 AS account) SELECT m.jid,m.id,m.ts,m.mine,` + contactSQL("source.peer", "m.sender") + `,substr(m.body,1,640),m.kind,` + contactSQL("c.jid", "c.name") + `,coalesce(p.star,0)` + strings.Replace(visibleMessages, " WHERE coalesce(p.hidden", " LEFT JOIN message_peers source ON source.jid=m.jid AND source.id=m.id WHERE coalesce(p.hidden", 1)
	var args []any
	if r.JID != "" {
		query += " AND m.jid=?"
		args = append(args, r.JID)
	}
	switch r.Category {
	case "", "all":
	case "star":
		query += " AND p.star=1"
	case "media":
		query += " AND m.kind IN ('photo','video','sticker')"
	case "links":
		query += " AND (instr(lower(m.body),'https://')>0 OR instr(lower(m.body),'http://')>0 OR instr(lower(m.body),'www.')>0)"
	case "file", "audio", "photo", "video":
		query += " AND m.kind=?"
		args = append(args, r.Category)
	default:
		return nil, invalid
	}
	if q := strings.TrimSpace(r.Text); q != "" {
		query = strings.Replace(query, "substr(m.body,1,640)", "substr(m.body,max(1,instr(lower(m.body),lower(?))-32),640)", 1)
		args = append([]any{q}, args...)
		query += " AND instr(lower(m.body),lower(?))>0"
		args = append(args, q)
	}
	if a := strings.TrimSpace(r.Author); a != "" {
		if a == "@me" {
			query += " AND m.mine=1"
		} else {
			query += " AND m.mine=0 AND instr(lower(coalesce(nullif(" + contactSQL("source.peer", "m.sender") + ",'')," + contactSQL("c.jid", "c.name") + ")),lower(?))>0"
			args = append(args, a)
		}
	}
	if r.FromMS > 0 {
		query += " AND m.ts>=?"
		args = append(args, r.FromMS/1000)
	}
	if r.UntilMS > 0 {
		query += " AND m.ts<?"
		args = append(args, r.UntilMS/1000)
	}
	args = append(args, r.Offset)
	args = append([]any{s.client.Store.GetJID().String()}, args...)
	rows, err := s.db.QueryContext(ctx, query+" ORDER BY m.ts DESC,m.jid,m.id DESC LIMIT 41 OFFSET ?", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	matches := make([]object, 0, 40)
	for rows.Next() {
		if len(matches) == 40 {
			return object{"matches": matches, "more": true}, nil
		}
		var jid, id, sender, body, kind, name string
		var ts int64
		var mine, star bool
		if err = rows.Scan(&jid, &id, &ts, &mine, &sender, &body, &kind, &name, &star); err != nil {
			return nil, err
		}
		j, e := types.ParseJID(jid)
		if e != nil || !supported(j) {
			continue
		}
		matches = append(matches, object{"jid": jid, "id": id, "at": ts * 1000, "mine": mine, "sender": sender, "text": body, "kind": kind, "name": name, "star": star, "group": j.Server == types.GroupServer})
	}
	return object{"matches": matches}, rows.Err()
}

// Position the standard thread reader just after the chosen post. No unbounded
// history materialization and no mark-as-read side effect from searching.
func (s *session) around(ctx context.Context, r request) (object, error) {
	if r.ID == "" || r.JID == "" {
		return nil, invalid
	}
	r.Before = ""
	r.Flag = false
	err := s.db.QueryRowContext(ctx, `SELECT m.id FROM messages m LEFT JOIN post_flags p ON p.jid=m.jid AND p.id=m.id
 WHERE m.jid=? AND coalesce(p.hidden,0)=0 AND (m.ts,m.id)>=(SELECT ts,id FROM messages WHERE jid=? AND id=?)
 ORDER BY m.ts,m.id LIMIT 1 OFFSET 16`, r.JID, r.JID, r.ID).Scan(&r.Before)
	if err != nil && err != sql.ErrNoRows {
		return nil, err
	}
	result, err := s.threadWindow(r, true)
	if err != nil {
		return nil, err
	}
	for _, post := range result["messages"].([]object) {
		if post["id"] == r.ID {
			result["historical"] = r.Before != ""
			return result, nil
		}
	}
	return nil, invalid
}
