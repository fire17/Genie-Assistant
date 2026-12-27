package main

import (
	"bytes"
	"encoding/json"
	"image/jpeg"
	"net/http"
	"strings"
	"time"
)

// Independent of the open conversation's media index. Only the local
// SwiftUI process may choose visible rooms. Android only receives opaque IDs.
type portraitBatch struct {
	id     string
	rooms  []string
	start  time.Time
	handed bool
	data   []portrait
	timer  *time.Timer
}
type portrait struct {
	Chat  string `json:"chat"`
	Bytes []byte `json:"bytes"`
}

const portraitTTL = 15 * time.Second

func (p *phonePhotos) dropPortraits() {
	if b := p.batch; b != nil {
		if b.timer != nil {
			b.timer.Stop()
		}
		for _, pic := range b.data {
			clear(pic.Bytes)
		}
		p.batch = nil
	}
}
func (m *mailbox) roomsAllowed(ids []string) bool {
	if len(ids) == 0 || len(ids) > 10 {
		return false
	}
	seen := map[string]bool{}
	for _, id := range ids {
		if seen[id] || !m.archive.hasPhoneChat(id, false) {
			return false
		}
		seen[id] = true
	}
	return true
}
func (m *mailbox) portraitCommand(in input, now time.Time) dict {
	p := &m.photos
	if !m.photoAccess(now) || !p.media || !p.portraits || in.Phase != m.state.SnapshotGrant ||
		in.ID == "" || in.ID != p.epoch || !deviceID.MatchString(in.Transfer) || m.state.ResetLink != "" ||
		in.JID != "" || in.Phone != "" || in.Offset != 0 || in.Bytes != nil || in.Before != "" {
		return unavailable
	}
	if b := p.batch; b != nil && remainingRelayTime(now, b.start, portraitTTL) <= 0 {
		p.dropPortraits()
	}
	if in.Op == "phone.portraitRead" {
		b := p.batch
		if b == nil || b.id != in.Transfer || in.Text != "" {
			return unavailable
		}
		if b.data == nil {
			return dict{"portraitState": "waiting"}
		}
		if !m.roomsAllowed(b.rooms) {
			p.dropPortraits()
			return unavailable
		}
		out := dict{"portraitState": "ready", "portraits": b.data, "portraitID": b.id}
		b.data = nil
		p.dropPortraits()
		return out
	}
	if len(in.Text) > 649 || p.batch != nil {
		return unavailable
	}
	rooms := strings.Split(in.Text, ",")
	if !m.roomsAllowed(rooms) {
		return unavailable
	}
	b := &portraitBatch{id: in.Transfer, rooms: rooms, start: now}
	p.batch = b
	b.timer = time.AfterFunc(portraitTTL, func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		if p.batch == b {
			p.dropPortraits()
		}
	})
	return dict{"portraitState": "queued"}
}
func (m *mailbox) pullPortraits(w http.ResponseWriter, now time.Time) bool {
	p := &m.photos
	b := p.batch
	if !p.portraits || b == nil || b.handed || p.state != "" && p.state != "failed" {
		return false
	}
	ttl := remainingRelayTime(now, b.start, portraitTTL).Milliseconds()
	if ttl <= 0 || !m.roomsAllowed(b.rooms) {
		p.dropPortraits()
		return false
	}
	b.handed = true
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(dict{"v": 3, "id": b.id, "rooms": b.rooms, "ttlMs": ttl})
	return true
}
func (m *mailbox) portraitResult(w http.ResponseWriter, kind string, data []byte) {
	p := &m.photos
	b := p.batch
	now := time.Now()
	if !p.portraits || !p.media || b == nil || !b.handed || b.data != nil || !m.photoAccess(now) ||
		m.state.ResetLink != "" || remainingRelayTime(now, b.start, portraitTTL) <= 0 || !m.roomsAllowed(b.rooms) {
		w.WriteHeader(412)
		return
	}
	if kind == "failed" && len(data) == 0 {
		p.dropPortraits()
		w.WriteHeader(204)
		return
	}
	fail := func() { p.dropPortraits(); w.WriteHeader(400) }
	var pics []portrait
	if kind != "portraits" || len(data) > 491520 || json.Unmarshal(data, &pics) != nil || pics == nil || len(pics) > len(b.rooms) {
		fail()
		return
	}
	allowed := map[string]bool{}
	for _, id := range b.rooms {
		allowed[id] = true
	}
	for _, pic := range pics {
		if !allowed[pic.Chat] || len(pic.Bytes) > 32768 {
			fail()
			return
		}
		delete(allowed, pic.Chat)
		cfg, err := jpeg.DecodeConfig(bytes.NewReader(pic.Bytes))
		if err != nil || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 160 || cfg.Height > 160 {
			fail()
			return
		}
		if _, err = jpeg.Decode(bytes.NewReader(pic.Bytes)); err != nil {
			fail()
			return
		}
	}
	b.data = pics
	p.lastPull = now
	w.WriteHeader(204)
}
