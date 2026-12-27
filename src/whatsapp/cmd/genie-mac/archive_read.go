// Only the native process pipe accepts these reads. The index decrypts chat
// headers and the requested thread's order, never the whole message corpus.
package main

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"sort"
	"strconv"
	"strings"
)

type postIndex struct {
	ID string
	At int64
}

type threadOrder struct {
	id    string
	posts []postIndex
}

type archiveResult struct {
	Version int           `json:"v"`
	Grant   string        `json:"grant"`
	Chats   []archiveChat `json:"chats"`
	More    bool          `json:"more"`
	Next    string        `json:"next,omitempty"`
}

const maxReadItems = 100
const readBudget = maxSnapshot - 512 // Envelope, commas and escaped continuation.

func (m *mailbox) archiveRead(in input) dict {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !m.hasArchive() || m.state.SnapshotGrant != in.ID || len(in.Text) > 1024 || len(in.Before) > 160 || len(in.JID) > 160 || in.Offset < 0 {
		return unavailable
	}
	a, err := m.openArchive()
	if err != nil || a.state.Rev == "" {
		return unavailable
	}
	batch := archiveResult{Version: 1, Grant: in.ID, Chats: []archiveChat{}}
	switch in.Op {
	case "phone.archiveList":
		err = a.list(&batch, in.Offset, in.Text)
	case "phone.archiveThread":
		err = a.thread(&batch, in.JID, in.Before)
	default:
		return unavailable
	}
	if err != nil {
		return unavailable
	}
	data, err := json.Marshal(batch)
	if err != nil || len(data) > maxSnapshot {
		return unavailable
	}
	reply := dict{"snapshotGrant": in.ID, "bytes": data}
	a.status(reply)
	return reply
}

func (a *phoneArchive) orderedHeaders() ([]archiveHeader, error) {
	if a.headers != nil {
		return a.headers, nil
	}
	rows, err := a.db.Query("SELECT c,body FROM chats")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var headers []archiveHeader
	for rows.Next() {
		var c, payload []byte
		var h archiveHeader
		if err = rows.Scan(&c, &payload); err != nil {
			return nil, err
		}
		if err = a.decode("chat"+string(c), payload, &h); err != nil {
			return nil, err
		}
		headers = append(headers, h)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	sort.Slice(headers, func(i, j int) bool {
		l, r := headers[i].Chat, headers[j].Chat
		if l.Pinned != r.Pinned {
			return l.Pinned
		}
		if l.At != r.At {
			return l.At > r.At
		}
		return l.ID < r.ID
	})
	a.headers = headers
	return headers, nil
}

func (a *phoneArchive) list(batch *archiveResult, offset int, query string) error {
	headers, err := a.orderedHeaders()
	if err != nil {
		return err
	}
	query = strings.ToLower(strings.TrimSpace(query))
	remaining := readBudget
	skipped := 0
	for _, h := range headers {
		chat := h.Chat
		if query != "" && !strings.Contains(strings.ToLower(chat.Name), query) {
			continue
		}
		if skipped < offset {
			skipped++
			continue
		}
		chat.Messages = []archiveMessage{}
		if h.Top != "" {
			post, err := a.message(a.tag("chat", []byte(chat.ID)), h.Top)
			if err != nil {
				return err
			}
			chat.Messages = append(chat.Messages, post)
		}
		raw, _ := json.Marshal(chat)
		remaining -= len(raw) + 1
		if remaining < 0 || len(batch.Chats) == maxReadItems {
			batch.More = true
			batch.Next = strconv.Itoa(offset + len(batch.Chats))
			break
		}
		batch.Chats = append(batch.Chats, chat)
	}
	return nil
}

func (a *phoneArchive) message(c []byte, id string) (archiveMessage, error) {
	var p archiveMessage
	var raw []byte
	k := a.tag("message"+string(c), []byte(id))
	err := a.db.QueryRow("SELECT body FROM messages WHERE c=? AND k=?", c, k).Scan(&raw)
	if err != nil {
		return p, err
	}
	err = a.decode("message"+string(c)+string(k), raw, &p)
	return p, err
}

func (a *phoneArchive) orderedPosts(c []byte, id string) ([]postIndex, error) {
	if a.order.id == id {
		return a.order.posts, nil
	}
	rows, err := a.db.Query("SELECT k,stamp FROM messages WHERE c=?", c)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var posts []postIndex
	for rows.Next() {
		var k, payload []byte
		var p postIndex
		if err = rows.Scan(&k, &payload); err != nil {
			return nil, err
		}
		if err = a.decode("stamp"+string(c)+string(k), payload, &p); err != nil {
			return nil, err
		}
		if !bytes.Equal(k, a.tag("message"+string(c), []byte(p.ID))) {
			return nil, errors.New("invalid archive index")
		}
		posts = append(posts, p)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	sort.Slice(posts, func(i, j int) bool {
		if posts[i].At != posts[j].At {
			return posts[i].At > posts[j].At
		}
		return posts[i].ID > posts[j].ID
	})
	a.order = threadOrder{id, posts}
	return posts, nil
}

func (a *phoneArchive) thread(batch *archiveResult, id, before string) error {
	c := a.tag("chat", []byte(id))
	var raw []byte
	var h archiveHeader
	if err := a.db.QueryRow("SELECT body FROM chats WHERE c=?", c).Scan(&raw); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		return err
	}
	if err := a.decode("chat"+string(c), raw, &h); err != nil {
		return err
	}
	posts, err := a.orderedPosts(c, id)
	if err != nil {
		return err
	}
	if before != "" {
		idx := slices.IndexFunc(posts, func(p postIndex) bool { return p.ID == before })
		if idx < 0 {
			return errors.New("missing archive cursor")
		}
		posts = posts[idx+1:]
	}
	chat := h.Chat
	chat.Messages = []archiveMessage{}
	header, _ := json.Marshal(chat)
	remaining := readBudget - len(header)
	for _, p := range posts {
		post, err := a.message(c, p.ID)
		if err != nil {
			return err
		}
		encoded, _ := json.Marshal(post)
		remaining -= len(encoded) + 1
		if remaining < 0 || len(chat.Messages) == maxReadItems {
			batch.More = true
			batch.Next = chat.Messages[len(chat.Messages)-1].ID
			break
		}
		chat.Messages = append(chat.Messages, post)
	}
	slices.Reverse(chat.Messages)
	batch.Chats = append(batch.Chats, chat)
	return nil
}
