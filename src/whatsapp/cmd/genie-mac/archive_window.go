package main

import (
	"database/sql"
	"slices"
)

// One encrypted look-ahead page per deep thread. An opaque nonce in the
// encrypted header binds it to this version. No message body is duplicated.
// A full index is still available for explicit paging and legacy databases.
type archiveBoundary struct {
	Key   string
	Floor postIndex
}

type archiveQuery interface {
	Query(string, ...any) (*sql.Rows, error)
	QueryRow(string, ...any) *sql.Row
}

func (a *phoneArchive) readHead(q archiveQuery, c []byte, edge *archiveBoundary) []postIndex {
	var raw []byte
	var posts []postIndex
	if q.QueryRow("SELECT body FROM heads WHERE c=?", c).Scan(&raw) != nil ||
		a.decode("head"+string(c)+edge.Key, raw, &posts) != nil || len(posts) != maxReadItems+1 ||
		posts[maxReadItems] != edge.Floor {
		return nil
	}
	return posts
}

func (a *phoneArchive) saveHead(tx *sql.Tx, c []byte, h *archiveHeader, posts []postIndex) error {
	h.Head = &archiveBoundary{snapshotID(), posts[maxReadItems]}
	_, err := tx.Exec("INSERT OR REPLACE INTO heads VALUES(?,?)", c, a.encode("head"+string(c)+h.Head.Key, posts[:maxReadItems+1]))
	return err
}

func (a *phoneArchive) updateHead(tx *sql.Tx, c []byte, h *archiveHeader, incoming []archiveMessage, overlap bool) error {
	if h.Head == nil {
		// Incoming pages are at most 100 messages per chat. Build only at
		// the crossing, never scan a large legacy history while ingesting.
		var available bool
		if err := tx.QueryRow("SELECT count(*) BETWEEN ? AND ? FROM (SELECT 1 FROM messages WHERE c=? LIMIT ?)", maxReadItems+1, 2*maxReadItems, c, 2*maxReadItems+1).Scan(&available); err != nil {
			return err
		}
		if !available {
			return nil
		}
		posts, err := a.loadOrder(tx, c)
		if err != nil {
			return err
		}
		return a.saveHead(tx, c, h, posts)
	}
	if !overlap && !slices.ContainsFunc(incoming, func(m archiveMessage) bool {
		return comparePosts(postIndex{m.ID, m.At, m.Order}, h.Head.Floor) < 0
	}) {
		return nil
	}
	posts := a.readHead(tx, c, h.Head)
	if posts == nil {
		h.Head = nil
		return nil
	}
	add := make(map[string]postIndex, len(incoming))
	for _, m := range incoming {
		add[m.ID] = postIndex{m.ID, m.At, m.Order}
	}
	for _, p := range posts {
		if updated, ok := add[p.ID]; ok {
			// A changed timestamp could expose a row outside the cached page.
			if updated != p {
				h.Head = nil
				return nil
			}
			delete(add, p.ID)
		}
	}
	for _, p := range add {
		if comparePosts(p, h.Head.Floor) < 0 {
			posts = append(posts, p)
		}
	}
	if len(posts) == maxReadItems+1 {
		return nil
	}
	slices.SortFunc(posts, comparePosts)
	return a.saveHead(tx, c, h, posts)
}

func (a *phoneArchive) threadOrder(c []byte, h *archiveHeader, before string) ([]postIndex, error) {
	if before == "" && h.Head != nil && a.order.id != h.Chat.ID {
		if page := a.readHead(a.db, c, h.Head); page != nil {
			return page, nil
		}
		h.Head = nil // Missing or damaged hint. Rebuild from the authenticated stamps.
	}
	posts, err := a.orderedPosts(c, h.Chat.ID)
	if err == nil && len(posts) > maxReadItems && h.Head == nil && (a.state.Reset || a.state.Append || a.state.Complete) {
		// Lazy migration. A cache write failure must never hide offline messages.
		if tx, e := a.db.Begin(); e == nil {
			defer tx.Rollback()
			if a.saveHead(tx, c, h, posts) == nil {
				if _, e = tx.Exec("UPDATE chats SET body=? WHERE c=?", a.encode("chat"+string(c), *h), c); e == nil {
					_ = tx.Commit()
				}
			}
		}
	}
	return posts, err
}
