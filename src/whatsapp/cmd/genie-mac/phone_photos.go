// Read one photo only after the open conversation's explicit metadata query.
// This capability is independent from the original selected-photo mailbox
// and text replies. No image or request survives a restart.
package main

import (
	"bytes"
	"encoding/json"
	"image/jpeg"
	"io"
	"net/http"
	"time"
)

const (
	photoScopeSize   = 32 + 1 + 64
	maxPreviewJPEG   = 2 << 20
	maxPreviewPacket = maxPreviewJPEG + photoScopeSize + 1 + 32 + 1 + 6 + 1
	previewDeadline  = 30 * time.Second
)

type phonePhotos struct {
	owner, epoch           string
	lastPull               time.Time
	serial                 uint64
	decoding               bool
	id, chat, photo, state string
	start                  time.Time
	ids                    map[string]bool
	data                   []byte
	timer                  *time.Timer
}

func (p *phonePhotos) clear() {
	if p.timer != nil {
		p.timer.Stop()
	}
	*p = phonePhotos{serial: p.serial + 1}
}

func (p *phonePhotos) cancel() {
	owner, epoch, lastPull, id := p.owner, p.epoch, p.lastPull, p.id
	p.clear()
	p.owner, p.epoch, p.lastPull, p.id = owner, epoch, lastPull, id
}

func (p *phonePhotos) fail() {
	if p.timer != nil {
		p.timer.Stop()
		p.timer = nil
	}
	p.state, p.data, p.decoding = "failed", nil, false
	if p.photo == "" {
		p.ids = nil
	}
	p.serial++
}

func (a *phoneArchive) photosAvailable() bool {
	// An append follows a completed initial import and keeps the same epoch.
	return a != nil && a.state.Epoch != "" && (a.state.Complete || a.state.Append)
}

func (m *mailbox) photoAccess(now time.Time) bool {
	p := &m.photos
	if p.owner == "" {
		return false
	}
	if !m.hasArchive() || !m.archive.photosAvailable() || m.archive.state.Epoch != p.epoch {
		p.cancel()
		p.lastPull = time.Time{}
		return false
	}
	if p.state != "" && p.state != "failed" && remainingRelayTime(now, p.start, previewDeadline) < time.Millisecond {
		p.fail()
	}
	if remainingRelayTime(now, p.lastPull, relayPresence) <= 0 {
		// A single active request can occupy the transport while the phone
		// prepares the result. Its deadline is never extended by polling.
		if p.state == "handed" {
			return true
		}
		p.ids = nil
		if p.state == "ready" || p.state == "queued" {
			p.fail()
		}
		return false
	}
	return true
}

func (m *mailbox) photoStatus(out dict) {
	out["photoReady"] = m.photoAccess(time.Now())
	p := &m.photos
	if p.state != "" {
		out["photoState"], out["photoChat"], out["photoRequest"] = p.state, p.chat, p.id
	}
}

func (m *mailbox) photoCommand(in input) dict {
	p := &m.photos
	if in.Phase == "" || in.Phase != m.state.SnapshotGrant || !deviceID.MatchString(in.Transfer) ||
		!validEndpoint(in.ID) || in.Text != "" || in.JID != "" || in.Phone != "" || in.Bytes != nil || in.Offset != 0 {
		return unavailable
	}
	same := p.id == in.Transfer && p.chat == in.ID
	if in.Op == "phone.photoCancel" {
		if !same {
			return unavailable
		}
		p.cancel()
		return dict{}
	}
	now := time.Now()
	if !m.photoAccess(now) || !m.archive.hasPhoneChat(in.ID, false) {
		return unavailable
	}
	if in.Op == "phone.photoRead" {
		if !same || in.Before != p.photo || p.state != "ready" {
			return unavailable
		}
		data := p.data
		p.timer.Stop()
		p.state, p.timer, p.data = "", nil, nil
		return dict{"bytes": data, "photoRequest": p.id, "photoChat": p.chat, "snapshotGrant": in.Phase}
	}
	if in.Transfer == p.id || p.state != "" && p.state != "failed" {
		return unavailable
	}
	if in.Before != "" {
		if in.ID != p.chat || !p.ids[in.Before] {
			return unavailable
		}
	} else {
		p.ids = nil
	}
	p.serial++
	p.id, p.chat, p.photo, p.state, p.start = in.Transfer, in.ID, in.Before, "queued", now
	serial := p.serial
	p.timer = time.AfterFunc(previewDeadline, func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		if p.serial == serial && p.state != "" {
			p.fail()
		}
	})
	out := dict{}
	m.photoStatus(out)
	return out
}

func photoIndex(raw []byte) map[string]bool {
	if len(raw) > 8192 || !validSnapshotEncoding(raw) {
		return nil
	}
	s := snapshotJSON{json.NewDecoder(bytes.NewReader(raw))}
	s.UseNumber()
	ids := make(map[string]bool)
	ok := s.list(30, func(seen map[string]bool) bool {
		return s.object(3, "", func(key string) bool {
			switch key {
			case "id":
				id, _ := s.next().(string)
				if !validEndpoint(id) || seen[id] {
					return false
				}
				seen[id], ids[id] = true, true
				return true
			case "at":
				return s.integer(lastMillis)
			case "mine":
				_, valid := s.next().(bool)
				return valid
			}
			return false
		})
	})
	if _, err := s.Token(); !ok || err != io.EOF {
		return nil
	}
	return ids
}

func (m *mailbox) photoRequest(w http.ResponseWriter, req *http.Request, digest string) {
	p := &m.photos
	if m.state.androidID() == "" {
		w.WriteHeader(412)
		return
	}
	if req.URL.Path == "/photo-stop" {
		if req.ContentLength != 0 {
			w.WriteHeader(400)
			return
		}
		p.cancel()
		p.lastPull = time.Time{}
		w.WriteHeader(204)
		return
	}
	if !m.hasArchive() {
		w.WriteHeader(412)
		return
	}
	pull := req.URL.Path == "/photo-pull"
	if req.ContentLength < photoScopeSize || req.ContentLength > maxPreviewPacket || pull && req.ContentLength != photoScopeSize {
		w.WriteHeader(400)
		return
	}
	serial, grant := p.serial, m.state.SnapshotGrant
	m.mu.Unlock()
	raw, err := io.ReadAll(http.MaxBytesReader(w, req.Body, maxPreviewPacket))
	m.mu.Lock()
	if err != nil || int64(len(raw)) != req.ContentLength {
		w.WriteHeader(400)
		return
	}
	fields := bytes.SplitN(raw, []byte{'\n'}, 5)
	if (pull && len(fields) != 2) || (!pull && len(fields) != 5) || !deviceID.Match(fields[0]) || !validEndpoint(string(fields[1])) {
		w.WriteHeader(400)
		return
	}
	owner := string(fields[1])
	if m.state.DeviceHash != digest || grant != m.state.SnapshotGrant || grant != string(fields[0]) || !m.hasArchive() {
		w.WriteHeader(412)
		return
	}
	if p.serial != serial {
		if pull {
			w.WriteHeader(204)
		} else {
			w.WriteHeader(412)
		}
		return
	}
	if p.owner != "" && p.owner != owner {
		p.cancel()
		p.lastPull = time.Time{}
		w.WriteHeader(412)
		return
	}
	a, err := m.openArchive()
	if err != nil {
		w.WriteHeader(503)
		return
	}
	now := time.Now()
	m.photoAccess(now)
	if !a.photosAvailable() {
		if pull {
			w.WriteHeader(204)
		} else {
			w.WriteHeader(412)
		}
		return
	}
	if pull {
		p.owner, p.epoch, p.lastPull = owner, a.state.Epoch, now
		if p.state != "queued" {
			w.WriteHeader(204)
			return
		}
		if !a.hasPhoneChat(p.chat, false) {
			p.fail()
			w.WriteHeader(204)
			return
		}
		ttl := remainingRelayTime(time.Now(), p.start, previewDeadline).Milliseconds()
		if ttl <= 0 {
			p.fail()
			w.WriteHeader(204)
			return
		}
		p.state = "handed"
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(dict{"v": 1, "id": p.id, "chat": p.chat, "photo": p.photo, "ttlMs": ttl})
		return
	}
	if p.decoding || p.state != "handed" || p.id != string(fields[2]) || !a.hasPhoneChat(p.chat, false) {
		w.WriteHeader(412)
		return
	}
	data := fields[4]
	switch string(fields[3]) {
	case "failed":
		if len(data) != 0 {
			w.WriteHeader(400)
			return
		}
		p.fail()
		w.WriteHeader(204)
		return
	case "index":
		if p.photo != "" {
			p.fail()
			w.WriteHeader(400)
			return
		}
		p.ids = photoIndex(data)
		if p.ids == nil {
			p.fail()
			w.WriteHeader(400)
			return
		}
	case "image":
		if p.photo == "" || len(data) > maxPreviewJPEG || !validJPEG(data) {
			p.fail()
			w.WriteHeader(400)
			return
		}
		p.decoding = true
		m.mu.Unlock()
		_, decodeErr := jpeg.Decode(bytes.NewReader(data))
		m.mu.Lock()
		if p.serial != serial {
			w.WriteHeader(412)
			return
		}
		p.decoding = false
		if !m.photoAccess(time.Now()) || p.state != "handed" || !a.hasPhoneChat(p.chat, false) {
			w.WriteHeader(412)
			return
		}
		if decodeErr != nil {
			p.fail()
			w.WriteHeader(400)
			return
		}
	default:
		p.fail()
		w.WriteHeader(400)
		return
	}
	p.lastPull, p.state, p.data = time.Now(), "ready", data
	w.WriteHeader(204)
}
