// SPDX-License-Identifier: AGPL-3.0-or-later
package main

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"time"

	"go.mau.fi/mautrix-meta/pkg/messagix/table"
)

// Messenger may deliver encrypted events only once. Store a bounded recent
// window under the phone's per-account key. Never cache the sign-in session.
type messengerCache struct {
	file           string
	aead           cipher.AEAD
	aad            []byte
	dirty, stopped chan struct{}
}
type messengerRecord struct {
	ID    int64
	Group bool
	Post  messengerPost
}

func loadMessengerCache(dir string, uid int64, key []byte) *messengerCache {
	if len(key) != 32 {
		return nil
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil
	}
	return &messengerCache{file: filepath.Join(dir, "recent.v1"), aead: aead, aad: []byte("messenger/recent/v1/" + messengerID(uid)), dirty: make(chan struct{}, 1), stopped: make(chan struct{})}
}
func (m *messengerClient) restoreSecureMessages() {
	d := m.disk
	if d == nil {
		return
	}
	stat, err := os.Stat(d.file)
	if err != nil || stat.Size() > 4<<20 {
		return
	}
	data, err := os.ReadFile(d.file)
	if err != nil {
		return
	}
	raw, err := d.aead.Open(nil, nil, data, d.aad)
	if err != nil {
		return
	}
	var rows []messengerRecord
	if json.Unmarshal(raw, &rows) != nil || len(rows) > 512 {
		return
	}
	for _, row := range rows {
		if row.ID <= 0 || !row.Post.Encrypted {
			continue
		}
		t := m.room(row.ID)
		t.kind = table.ENCRYPTED_OVER_WA_ONE_TO_ONE
		if row.Group {
			t.kind = table.ENCRYPTED_OVER_WA_GROUP
		}
		t.chat.Group = row.Group
		t.add(row.Post)
		t.chat.Unread = 0
	}
	m.trimThreads()
}
func (m *messengerClient) saveSoon() {
	if m.disk != nil {
		select {
		case m.disk.dirty <- struct{}{}:
		default:
		}
	}
}
func (m *messengerClient) cacheLoop() {
	defer close(m.disk.stopped)
	for {
		select {
		case <-m.disk.dirty:
			select {
			case <-time.After(180 * time.Millisecond):
			case <-m.ctx.Done():
			}
			m.saveMessages()
		case <-m.ctx.Done():
			select {
			case <-m.disk.dirty:
				m.saveMessages()
			default:
			}
			return
		}
	}
}
func (m *messengerClient) saveMessages() {
	d := m.disk
	m.mu.Lock()
	var rows []messengerRecord
	for id, t := range m.threads {
		if t.hidden || t.disappearing || !t.kind.IsWhatsApp() {
			continue
		}
		for _, p := range t.messages {
			if p.Encrypted {
				rows = append(rows, messengerRecord{id, t.chat.Group, p})
			}
		}
	}
	m.mu.Unlock()
	slices.SortFunc(rows, func(a, b messengerRecord) int {
		if a.Post.At > b.Post.At {
			return -1
		}
		if b.Post.At > a.Post.At {
			return 1
		}
		return 0
	})
	budget := 1 << 19
	n := 0
	for n < min(len(rows), 512) {
		budget -= len(rows[n].Post.Text)
		if budget < 0 {
			break
		}
		n++
	}
	if n == 0 {
		os.Remove(d.file)
		return
	}
	slices.Reverse(rows[:n])
	raw, err := json.Marshal(rows[:n])
	if err != nil {
		return
	}
	sealed := d.aead.Seal(nil, nil, raw, d.aad)
	tmp := d.file + ".tmp"
	if os.WriteFile(tmp, sealed, 0600) != nil || os.Rename(tmp, d.file) != nil {
		os.Remove(tmp)
		// Do not resurrect messages that were just deleted.
		os.Remove(d.file)
	}
}
