package whatsapp

import (
	"bytes"
	"context"
	"database/sql"
	"image/jpeg"
	"time"

	"github.com/polymorfa/hypermeow/types"
)

// This table lives in the linked device's private chat.db. The conversation
// foreign key also covers the existing account wipe and unpaired startup.
const avatarSchema = `
CREATE TABLE IF NOT EXISTS chat_avatars(
 jid TEXT PRIMARY KEY REFERENCES conversations(jid) ON DELETE CASCADE,
 owner TEXT NOT NULL, parent INTEGER NOT NULL, expires INTEGER NOT NULL,
 image BLOB NOT NULL
);`

const (
	avatarCount       = 128
	inboxAvatarCount  = 16
	inboxAvatarBudget = 192 << 10
)

// Restore the existing bounded memory cache in one pass, without extending
// any expiry or decoding full-size images. Never store misses or signed URLs.
func (a *avatarCache) bind(ctx context.Context, db *sql.DB, owner types.JID) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.db = nil
	a.entries = make(map[types.JID]*avatarEntry)
	a.communities = nil
	if owner.IsEmpty() {
		return
	}
	a.owner = owner.String()
	now := time.Now()
	_, err := db.ExecContext(ctx, `DELETE FROM chat_avatars WHERE owner<>? OR expires<=? OR expires>? OR length(image) NOT BETWEEN 1 AND ?`,
		a.owner, now.UnixMilli(), now.Add(avatarTTL).UnixMilli(), avatarMaxBytes)
	if err != nil {
		return
	}
	rows, err := db.QueryContext(ctx, `SELECT jid,parent,expires,image FROM chat_avatars WHERE owner=? ORDER BY expires DESC LIMIT ?`, a.owner, avatarCount)
	if err != nil {
		return
	}
	defer rows.Close()
	left := avatarBudget
	for rows.Next() {
		var raw string
		var parent bool
		var until int64
		var data []byte
		if rows.Scan(&raw, &parent, &until, &data) != nil {
			return
		}
		if len(data) > left {
			break
		}
		j, err := types.ParseJID(raw)
		if err != nil || !supported(j) || j.ToNonAD().String() != raw {
			continue
		}
		cfg, err := jpeg.DecodeConfig(bytes.NewReader(data))
		if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > 512 || cfg.Height > 512 {
			continue
		}
		if parent {
			if a.communities == nil {
				a.communities = make(map[types.JID]bool)
			}
			a.communities[j] = true
		}
		a.entries[j] = &avatarEntry{image: data, until: time.UnixMilli(until)}
		left -= len(data)
	}
	if rows.Err() == nil {
		a.db = db
	}
}

// Called under the cache lock, after checking the request is still current.
// Keep the disk limits independent of memory eviction and interrupted writes.
func (a *avatarCache) persist(ctx context.Context, j types.JID, entry *avatarEntry) {
	if a.db == nil || len(entry.image) == 0 || len(entry.image) > avatarMaxBytes {
		return
	}
	tx, err := a.db.BeginTx(ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `INSERT OR REPLACE INTO chat_avatars(jid,owner,parent,expires,image) VALUES(?,?,?,?,?)`,
		j.String(), a.owner, a.communities[j], entry.until.UnixMilli(), entry.image); err != nil {
		return
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM chat_avatars WHERE expires<=? OR rowid IN (
		SELECT rowid FROM (SELECT rowid, row_number() OVER recent AS n, sum(length(image)) OVER recent AS bytes
		FROM chat_avatars WINDOW recent AS (ORDER BY expires DESC,rowid DESC))
		WHERE n>? OR bytes>?)`, time.Now().UnixMilli(), avatarCount, avatarBudget); err == nil {
		_ = tx.Commit()
	}
}

func (a *avatarCache) forget(j types.JID) {
	delete(a.entries, j)
	a.deleteStored(j)
}

func (a *avatarCache) deleteStored(j types.JID) {
	if a.db != nil {
		_, _ = a.db.Exec("DELETE FROM chat_avatars WHERE jid=?", j.String())
	}
}

func (s *session) clearPictures() {
	a := &s.pictures
	a.mu.Lock()
	defer a.mu.Unlock()
	clear(a.entries)
	if a.db != nil {
		_, _ = a.db.Exec("DELETE FROM chat_avatars")
	}
	a.revision.Add(1)
	s.rev.Add(1)
}

// Opt-in only on the first inbox page. Never start a network request or
// wait for a pending avatar while the inbox is being assembled.
func (a *avatarCache) inbox(ctx context.Context, chats []object) {
	a.mu.Lock()
	defer a.mu.Unlock()
	left, n := inboxAvatarBudget, 0
	for _, c := range chats {
		if c["archived"] == true {
			continue
		}
		if n >= inboxAvatarCount || ctx.Err() != nil {
			break
		}
		n++
		j, err := types.ParseJID(c["jid"].(string))
		entry := a.entries[j]
		if err != nil || entry == nil || len(entry.image) == 0 || len(entry.image) > left {
			continue
		}
		if out := a.result(ctx, j, entry); out["bytes"] != nil {
			c["avatar"] = out
			left -= len(entry.image)
		}
	}
}
