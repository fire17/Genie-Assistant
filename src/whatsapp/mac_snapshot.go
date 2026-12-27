package whatsapp

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// Android native-only, never routed through Request. The first call returns
// a local account/revision stamp, with no database read. A matching stamp and
// current Mac grant are required for a read of the ordinary stored text.
var snapshotJID = regexp.MustCompile(`^[0-9]{1,24}(?:-[0-9]{1,20})?@(?:lid|s\.whatsapp\.net|g\.us)$`)
var snapshotGrant = regexp.MustCompile(`^[0-9a-f]{32}$`)

const snapshotLimit = 512 << 10

func (s *session) snapshotStamp() (stamp, device string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	owner, _ := s.friendAccount()
	if owner == "" || s.ctx.Err() != nil {
		return "", ""
	}
	return fmt.Sprintf("%s:%d:%d:%d", owner, s.rev.Load(), s.contactRev.Load(), s.privacyRev.Load()), s.client.Store.GetJID().String()
}

func (e *Engine) MacSnapshot(input []byte) []byte {
	s := e.current.Load()
	if s == nil || s.db == nil {
		return nil
	}
	stamp, device := s.snapshotStamp()
	if stamp == "" {
		return nil
	}
	if len(input) == 0 {
		return []byte(stamp)
	}
	if strings.HasPrefix(string(input), "archive/") {
		return e.macArchive(s, stamp[:64], device, string(input))
	}
	expected, grant, ok := strings.Cut(string(input), "/")
	if !ok || expected != stamp || !snapshotGrant.MatchString(grant) {
		return nil
	}
	ctx, cancel := context.WithTimeout(s.ctx, 3*time.Second)
	defer cancel()
	packet, err := s.snapshotPacket(ctx, device, stamp[:64], grant)
	// Single-connection store: release it between threads. Abort on a
	// concurrent hide, revocation, logout, or owner change, retry later.
	current, now := s.snapshotStamp()
	if err != nil || ctx.Err() != nil || e.current.Load() != s || stamp != current || device != now {
		return nil
	}
	return packet
}

func snapshotID(key string) string {
	sum := sha256.Sum256([]byte(key))
	return hex.EncodeToString(sum[:])
}

type snapshotChat struct {
	jid      string
	ID       string            `json:"id"`
	Source   string            `json:"source"`
	Name     string            `json:"name"`
	At       int64             `json:"at"`
	Unread   int64             `json:"unread"`
	Pinned   bool              `json:"pinned"`
	PinRank  int64             `json:"pinRank,omitempty"`
	Archived bool              `json:"archived"`
	Fav      bool              `json:"fav"`
	Messages []json.RawMessage `json:"messages"`
	IsSelf   bool              `json:"isSelf,omitempty"`
	Group    *bool             `json:"group,omitempty"`
	Preview  *archivePreview   `json:"preview,omitempty"`
}

func snapshotLabel(label string) string {
	label = strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, label))
	if len(label) > 1024 {
		label = string([]rune(label)[:255]) + "…"
	}
	return label
}

func (c *snapshotChat) identify(owner string) bool {
	if !snapshotJID.MatchString(c.jid) {
		return false
	}
	c.ID = snapshotID("wa:" + owner + ":" + c.jid)
	c.Source = "whatsapp"
	c.Unread = min(max(c.Unread, 0), 2147483647)
	c.Name = snapshotLabel(c.Name)
	if c.Name == "" {
		c.Name = "WhatsApp"
		if user, _, ok := strings.Cut(c.jid, "@s.whatsapp.net"); ok {
			c.Name = "+" + user
		}
	}
	return true
}

func (s *session) snapshotRows(ctx context.Context, device, owner string) ([]snapshotChat, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT b.jid,coalesce(f.pinned,0),b.archived,b.fav,b.unread,`+contactSQL("b.jid", "b.name")+`
 FROM conversations b LEFT JOIN chat_flags f ON f.jid=b.jid
 ORDER BY coalesce(f.pinned,0) DESC,b.archived,(b.unread>0) DESC,b.ts DESC,b.jid LIMIT 200`, device)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var chats []snapshotChat
	for rows.Next() {
		var c snapshotChat
		if err = rows.Scan(&c.jid, &c.Pinned, &c.Archived, &c.Fav, &c.Unread, &c.Name); err != nil {
			return nil, err
		}
		if !c.identify(owner) {
			continue
		}
		chats = append(chats, c)
	}
	return chats, rows.Err()
}

// The transfer and its count use exactly the same visibility predicates.
const snapshotTextSQL = `m.kind='text' AND length(CAST(m.body AS BLOB)) BETWEEN 1 AND 16384
 AND NOT EXISTS(SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)`

func snapshotTextEligible(id string, sec int64, body string) bool {
	if sec <= 0 || sec > 253402300799 || id == "" || !utf8.ValidString(body) || strings.TrimSpace(body) == "" ||
		strings.Contains(body, "GCF1.") || strings.Contains(body, "GENIE-ASSISTANT") ||
		strings.IndexFunc(body, func(r rune) bool { return unicode.IsControl(r) && r != '\n' && r != '\r' && r != '\t' }) >= 0 {
		return false
	}
	return true
}

func (c *snapshotChat) message(id string, sec int64, mine bool, body, sender string) []byte {
	return c.orderedMessage(id, sec, mine, body, sender, 0)
}

func (c *snapshotChat) orderedMessage(id string, sec int64, mine bool, body, sender string, order int64) []byte {
	if !snapshotTextEligible(id, sec, body) {
		return nil
	}
	item := object{"id": snapshotID(c.ID + ":" + id), "at": sec * 1000, "mine": mine, "text": body}
	if order > 0 {
		item["order"] = order
	}
	if label := snapshotLabel(sender); !mine && label != "" {
		item["sender"] = label
	}
	data, _ := json.Marshal(item)
	return data
}

// Bound the index walk even for media-only threads. Never query the
// provider, request a thread, resolve media, advance read cursors or include
// a draft, quote, button payload, hidden row or restricted message.
func (c *snapshotChat) load(ctx context.Context, q *sql.Stmt, device string, depth, budget int) error {
	rows, err := q.QueryContext(ctx, device, c.jid, depth)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, body, sender string
		var sec int64
		var mine bool
		if err = rows.Scan(&id, &sec, &mine, &body, &sender); err != nil {
			return err
		}
		data := c.message(id, sec, mine, body, sender)
		if data == nil {
			continue
		}
		if len(data) > budget && len(c.Messages) > 0 {
			break
		}
		budget -= len(data) + 1
		if len(c.Messages) == 0 {
			c.At = sec * 1000
		}
		c.Messages = append(c.Messages, data)
		if budget <= 0 {
			break
		}
	}
	return rows.Err()
}

func (s *session) snapshotPacket(ctx context.Context, device, owner, grant string) ([]byte, error) {
	chats, err := s.snapshotRows(ctx, device, owner)
	if err != nil {
		return nil, err
	}
	q, err := s.db.PrepareContext(ctx, `SELECT m.id,m.ts,m.mine,m.body,coalesce(`+contactSQL("p.peer", "m.sender")+`,'')
 FROM (SELECT id,jid,ts,mine,sender,body,kind FROM messages WHERE jid=?2 ORDER BY ts DESC,id DESC LIMIT ?3) m
 LEFT JOIN message_peers p ON p.jid=m.jid AND p.id=m.id
 WHERE `+snapshotTextSQL+`
 ORDER BY m.ts DESC,m.id DESC`)
	if err != nil {
		return nil, err
	}
	defer q.Close()

	// Reserve the newest text of as many chats as fit before adding depth
	// in priority order. Include the exact JSON escaping cost in the budget.
	used := 128
	out := []snapshotChat{}
	for i, c := range chats {
		depth, budget := 12, 4096
		if i < 6 {
			depth, budget = 100, 32768
		} else if i < 36 {
			depth, budget = 32, 12288
		}
		if err = c.load(ctx, q, device, depth, budget); err != nil {
			return nil, err
		}
		if len(c.Messages) == 0 {
			continue
		}
		header, err := json.Marshal(snapshotChat{ID: c.ID, Source: c.Source, Name: c.Name, At: c.At, Unread: c.Unread, Pinned: c.Pinned, Archived: c.Archived, Fav: c.Fav})
		if err != nil {
			return nil, err
		}
		cost := len(header) + len(c.Messages[0]) + 1
		if used+cost > snapshotLimit {
			continue
		}
		used += cost
		out = append(out, c)
	}
	for i := range out {
		entries := out[i].Messages
		n := 1
		for n < len(entries) && used+len(entries[n])+1 <= snapshotLimit {
			used += len(entries[n]) + 1
			n++
		}
		out[i].Messages = entries[:n]
		slices.Reverse(out[i].Messages)
	}
	packet, err := json.Marshal(object{"v": 1, "grant": grant, "chats": out})
	if len(packet) > snapshotLimit {
		return nil, invalid
	}
	return packet, err
}
