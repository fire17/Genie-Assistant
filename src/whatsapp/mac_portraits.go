package whatsapp

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/jpeg"
	"sync"
	"time"

	"github.com/polymorfa/hypermeow/types"
)

func parseMacPortraitQuery(body []byte) (macPhotoQuery, []string, bool) {
	var p macPhotoQuery
	var rooms []string
	if !decodeMacQuery(body, map[string]any{"v": &p.version, "id": &p.id, "rooms": &rooms, "ttlMs": &p.ttl}) ||
		p.version != 3 || !snapshotGrant.MatchString(p.id) || p.ttl < 1 || p.ttl > 15000 || len(rooms) < 1 || len(rooms) > 10 {
		return p, nil, false
	}
	seen := make(map[string]bool, len(rooms))
	for _, id := range rooms {
		if !archiveKey.MatchString(id) || seen[id] {
			return p, nil, false
		}
		seen[id] = true
	}
	return p, rooms, true
}

type macPortrait struct {
	Chat  string `json:"chat"`
	Bytes []byte `json:"bytes"`
}

func (s *session) portraitRooms(ctx context.Context, owner, binding string, rooms []string) (map[string]string, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	return macEligibleRooms(tx, owner, binding, rooms)
}

// The persisted block list must be loaded for this account. A stale preview
// retained for offline phone browsing is never forwarded to a different device.
func (s *session) portraitCacheReady(owner string) bool {
	a := &s.pictures
	a.mu.Lock()
	defer a.mu.Unlock()
	self, err := types.ParseJID(a.owner)
	return err == nil && !self.IsEmpty() && a.db == s.db && friendHash(self) == owner
}

func (s *session) macPortraits(ctx context.Context, owner, binding string, rooms []string, current func() bool,
	fetch func(context.Context, types.JID, bool, bool) ([]byte, error)) []byte {
	eligible, err := s.portraitRooms(ctx, owner, binding, rooms)
	if err != nil || !current() || !s.portraitCacheReady(owner) {
		return nil
	}

	// No database transaction across provider I/O. Use the ordinary phone
	// cache's pending-request coalescing, three-slot limit and backoff.
	batch, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	subjects := make(map[string]types.JID, len(eligible))
	var wg sync.WaitGroup
	for _, room := range rooms {
		jid, err := types.ParseJID(eligible[room])
		if err != nil || !supported(jid) || jid.ToNonAD().String() != eligible[room] {
			continue
		}
		subjects[room] = jid
		wg.Go(func() {
			s.pictures.get(batch, jid, func(ctx context.Context, j types.JID, community bool) ([]byte, error) {
				if !current() || !s.portraitCacheReady(owner) {
					return nil, invalid
				}
				return fetch(ctx, j, community, true)
			})
		})
	}
	wg.Wait()
	rev := s.pictures.revision.Load()
	if !current() || !s.portraitCacheReady(owner) {
		return nil
	}
	out := make([]macPortrait, 0, len(subjects))
	for _, room := range rooms {
		jid, ok := subjects[room]
		if !ok || ctx.Err() != nil {
			continue
		}
		r := s.pictures.get(ctx, jid, nil)
		raw, _ := r["bytes"].([]byte)
		if r["stale"] == true || len(raw) == 0 {
			continue
		}
		if pic := macPortraitJPEG(raw); pic != nil {
			out = append(out, macPortrait{Chat: room, Bytes: pic})
		}
	}
	still, err := s.portraitRooms(ctx, owner, binding, rooms)
	if err != nil {
		return nil
	}
	for _, p := range out {
		if still[p.Chat] != eligible[p.Chat] {
			return nil
		}
	}
	data, err := json.Marshal(out)
	if err != nil || len(data) > 491520 || !current() || !s.portraitCacheReady(owner) || rev != s.pictures.revision.Load() {
		return nil
	}
	return data
}

// Always re-encode, even when the thumbnail already fits. In particular,
// cached metadata, comments and trailers never cross the paired boundary.
func macPortraitJPEG(raw []byte) []byte {
	if len(raw) == 0 || len(raw) > avatarMaxBytes {
		return nil
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(raw))
	if err != nil || cfg.Width < 1 || cfg.Height < 1 || max(cfg.Width, cfg.Height) > 512 {
		return nil
	}
	src, err := jpeg.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil
	}
	if side := max(cfg.Width, cfg.Height); side > 160 {
		w, h := max(1, 160*cfg.Width/side), max(1, 160*cfg.Height/side)
		dst := image.NewRGBA(image.Rect(0, 0, w, h))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				dst.Set(x, y, src.At(x*cfg.Width/w, y*cfg.Height/h))
			}
		}
		src = dst
	}
	var out bytes.Buffer
	for _, quality := range []int{85, 68} {
		out.Reset()
		if jpeg.Encode(&out, src, &jpeg.Options{Quality: quality}) == nil && out.Len() <= 32768 {
			return out.Bytes()
		}
	}
	return nil
}
