package whatsapp

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"image/jpeg"
	"time"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

// This table lives in the linked device's private chat.db. The conversation
// foreign key also covers the existing account wipe and unpaired startup.
const avatarSchema = `
CREATE TABLE IF NOT EXISTS chat_avatars(
 jid TEXT PRIMARY KEY REFERENCES conversations(jid) ON DELETE CASCADE,
 owner TEXT NOT NULL, parent INTEGER NOT NULL, expires INTEGER NOT NULL,
 image BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_portraits(
 jid TEXT PRIMARY KEY REFERENCES chat_avatars(jid) ON DELETE CASCADE,
 image BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_avatar_blocks(
 jid TEXT PRIMARY KEY REFERENCES conversations(jid) ON DELETE CASCADE,
 owner TEXT NOT NULL
);`

const (
	avatarCount       = 128
	inboxAvatarCount  = 32
	inboxAvatarBudget = 192 << 10
)

// Restore the existing bounded memory cache in one pass, without extending
// any expiry or decoding full-size images. Never store misses or signed URLs.
func (a *avatarCache) bind(ctx context.Context, db *sql.DB, owner types.JID) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.db = nil
	a.owner = ""
	a.entries = make(map[types.JID]*avatarEntry)
	a.communities = nil
	a.blocked = make(map[types.JID]bool)
	a.next, a.backoff = time.Time{}, time.Time{}
	a.delta.Store(nil)
	if owner.IsEmpty() {
		return
	}
	a.owner = owner.String()
	if _, err := db.ExecContext(ctx, "DELETE FROM chat_avatar_blocks WHERE owner<>?", a.owner); err != nil {
		return
	}
	blocks, err := db.QueryContext(ctx, "SELECT jid FROM chat_avatar_blocks WHERE owner=?", a.owner)
	if err != nil {
		return
	}
	for blocks.Next() {
		var raw string
		if blocks.Scan(&raw) != nil {
			blocks.Close()
			return
		}
		if j, err := types.ParseJID(raw); err == nil {
			a.blocked[j] = true
		}
	}
	blocks.Close()
	if blocks.Err() != nil {
		return
	}
	now := time.Now()
	// Legacy builds already wrote expires = last successful fetch + 10 min.
	// Keep this freshness timestamp unchanged; migration never renews a photo.
	_, err = db.ExecContext(ctx, `DELETE FROM chat_avatars WHERE owner<>? OR expires<=? OR expires>? OR length(image) NOT BETWEEN 1 AND ? OR jid IN (SELECT jid FROM chat_avatar_blocks)`,
		a.owner, now.Add(avatarTTL-avatarRetention).UnixMilli(), now.Add(avatarTTL).UnixMilli(), avatarMaxBytes)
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
	if a.db == nil || a.blocked[j] || len(entry.image) == 0 || len(entry.image) > avatarMaxBytes {
		return
	}
	tx, err := a.db.BeginTx(ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	// REPLACE deletes the old parent and cascades to the detail. Only do
	// that when the owner, community or the miniature actually changed.
	result, err := tx.ExecContext(ctx, `UPDATE chat_avatars SET expires=? WHERE jid=? AND owner=? AND parent=? AND image=?`,
		entry.until.UnixMilli(), j.String(), a.owner, a.communities[j], entry.image)
	if err != nil {
		return
	}
	if n, err := result.RowsAffected(); err != nil {
		return
	} else if n == 0 {
		if _, err = tx.ExecContext(ctx, `INSERT OR REPLACE INTO chat_avatars(jid,owner,parent,expires,image) VALUES(?,?,?,?,?)`,
			j.String(), a.owner, a.communities[j], entry.until.UnixMilli(), entry.image); err != nil {
			return
		}
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM chat_avatars WHERE expires<=? OR rowid IN (
		SELECT rowid FROM (SELECT rowid, row_number() OVER recent AS n, sum(length(image)) OVER recent AS bytes
		FROM chat_avatars WINDOW recent AS (ORDER BY expires DESC,rowid DESC))
		WHERE n>? OR bytes>?)`, time.Now().Add(avatarTTL-avatarRetention).UnixMilli(), avatarCount, avatarBudget); err == nil {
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

func (s *session) leftGroup(members []types.JID) bool {
	for _, jid := range members {
		j := jid.ToNonAD()
		if !j.IsEmpty() && (j == s.client.Store.GetJID().ToNonAD() || j == s.client.Store.GetLID().ToNonAD()) {
			return true
		}
	}
	return false
}

func (s *session) clearPictures(changes ...events.BlocklistChange) {
	a := &s.pictures
	a.mu.Lock()
	defer a.mu.Unlock()
	clear(a.entries)
	if a.db != nil {
		_, _ = a.db.Exec("DELETE FROM chat_avatars")
	}
	// The service can still return a picture for someone the owner
	// blocked. Remember explicit block/unblock events across app restarts.
	for _, change := range changes {
		if !supported(change.JID) {
			continue
		}
		for _, jid := range a.aliases(change.JID) {
			switch change.Action {
			case events.BlocklistChangeActionBlock:
				if a.blocked == nil {
					a.blocked = make(map[types.JID]bool)
				}
				a.blocked[jid] = true
				if a.db != nil {
					_, _ = a.db.Exec("INSERT OR REPLACE INTO chat_avatar_blocks(jid,owner) SELECT jid,? FROM conversations WHERE jid=?", a.owner, jid.String())
				}
			case events.BlocklistChangeActionUnblock:
				delete(a.blocked, jid)
				if a.db != nil {
					_, _ = a.db.Exec("DELETE FROM chat_avatar_blocks WHERE jid=?", jid.String())
				}
			}
		}
	}
	a.invalidate()
	s.rev.Add(1)
}

// Opt-in only on the first inbox page. Never start a network request or
// wait for a pending avatar while the inbox is being assembled.
func (a *avatarCache) inbox(ctx context.Context, chats []object) bool {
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
		j, err := types.ParseJID(c["jid"].(string))
		entry := a.entries[j]
		if err != nil || entry == nil || len(entry.image) == 0 || len(entry.image) > left {
			continue
		}
		if out := a.result(ctx, j, entry); out["bytes"] != nil {
			c["avatar"] = out
			left -= len(entry.image)
			n++
		}
	}
	// Advertise only that local images exist, never names or keys for
	// conversations outside this page. This scan is bounded by avatarCount.
	if n > 0 {
		return true
	}
	now := time.Now()
	for j, entry := range a.entries {
		if !a.blocked[j] && len(entry.image) > 0 && now.Before(entry.expires()) && !entry.until.After(now.Add(avatarTTL)) {
			return true
		}
	}
	return false
}

// Keep only minis in the startup working set. A full portrait belongs to a
// specific mini and cascades away on replacement, block, unlink or expiry.
// Never renew a mini's lifetime merely by reading or upgrading its portrait.
func (a *avatarCache) detail(ctx context.Context, j types.JID, fetch func(context.Context, types.JID, bool) ([]byte, error)) object {
	a.mu.Lock()
	entry := a.entries[j]
	valid := func() bool {
		return entry != nil && a.entries[j] == entry && !a.blocked[j] && len(entry.image) > 0 && entry.pending == nil && time.Now().Before(entry.expires()) && ctx.Err() == nil
	}
	if !valid() {
		a.mu.Unlock()
		return object{}
	}
	result := func(data []byte) object {
		out := a.result(ctx, j, entry)
		if out["bytes"] != nil {
			out["bytes"] = data
			delete(out, "upgrade")
		}
		return out
	}
	if a.db != nil {
		var data []byte
		if a.db.QueryRowContext(ctx, "SELECT p.image FROM chat_portraits p JOIN chat_avatars a ON a.jid=p.jid WHERE p.jid=? AND a.owner=? AND a.expires=? AND length(p.image) BETWEEN 1 AND ?", j.String(), a.owner, entry.until.UnixMilli(), avatarMaxBytes).Scan(&data) == nil {
			if cfg, err := jpeg.DecodeConfig(bytes.NewReader(data)); err == nil && cfg.Width <= 512 && cfg.Height <= 512 {
				defer a.mu.Unlock()
				return result(data)
			}
		}
	}
	now := time.Now()
	if fetch == nil || !now.Before(entry.until) || now.Before(a.backoff) || a.next.Sub(now) > time.Second {
		a.mu.Unlock()
		return object{}
	}
	if a.slots == nil {
		a.slots = make(chan struct{}, 3)
	}
	start := a.next
	if start.Before(now) {
		start = now
	}
	a.next = start.Add(160 * time.Millisecond)
	community := a.communities[j]
	stamp := entry.until
	a.mu.Unlock()
	data, err := a.run(ctx, start, func() ([]byte, error) { return fetch(ctx, j, community) })
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.entries[j] != entry || entry.until != stamp {
		return object{}
	}
	if avatarDenied(err) || err == nil && len(data) == 0 {
		a.denyPicture(j, entry, time.Now())
		return object{"missing": true, "ttl": int(avatarMissTTL / time.Second)}
	}
	if errors.Is(err, wa.ErrIQRateOverLimit) {
		a.backoff = time.Now().Add(avatarMissTTL)
	}
	if err != nil || !valid() || len(data) == 0 || len(data) > avatarMaxBytes {
		return object{}
	}
	if a.db != nil {
		if tx, e := a.db.BeginTx(ctx, nil); e == nil {
			defer tx.Rollback()
			if _, e = tx.ExecContext(ctx, `INSERT OR REPLACE INTO chat_portraits(jid,image)
    SELECT jid,? FROM chat_avatars WHERE jid=? AND owner=? AND expires=?`, data, j.String(), a.owner, stamp.UnixMilli()); e == nil {
				if _, e = tx.ExecContext(ctx, `DELETE FROM chat_portraits WHERE rowid IN (
     SELECT rowid FROM (SELECT rowid,sum(length(image)) OVER (ORDER BY rowid DESC) AS bytes FROM chat_portraits)
     WHERE bytes>?)`, 4<<20); e == nil {
					_ = tx.Commit()
				}
			}
		}
	}
	return result(data)
}
