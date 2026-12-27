// Read one photo only after the open conversation's explicit metadata query.
// This capability is independent from the original selected-photo mailbox
// and text replies. No image or request survives a restart.
package main

import (
	"bytes"
	"encoding/json"
	wa "genie/whatsapp"
	"image/jpeg"
	"io"
	"net/http"
	"strings"
	"time"
)

const (
	photoScopeSize   = 32 + 1 + 64
	maxPreviewJPEG   = 2 << 20
	maxPreviewPacket = maxPreviewJPEG + photoScopeSize + 1 + 32 + 1 + 6 + 1
	previewDeadline  = 30 * time.Second
)

type previewMeta struct {
	kind string
	size int64
}
type phonePhotos struct {
	media, chunks, portraits bool
	batch                    *portraitBatch
	mime                     string
	owner, epoch             string
	lastPull                 time.Time
	serial                   uint64
	decoding                 bool
	id, chat, photo, state   string
	start                    time.Time
	ids                      map[string]previewMeta
	data                     []byte
	timer                    *time.Timer
}

func (p *phonePhotos) clear() {
	p.dropPortraits()
	clear(p.data)
	if p.timer != nil {
		p.timer.Stop()
	}
	*p = phonePhotos{serial: p.serial + 1}
}

func (p *phonePhotos) cancel() {
	owner, epoch, lastPull, id, media, chunks := p.owner, p.epoch, p.lastPull, p.id, p.media, p.chunks
	p.clear()
	p.owner, p.epoch, p.lastPull, p.id, p.media, p.chunks = owner, epoch, lastPull, id, media, chunks
}

func (p *phonePhotos) fail() {
	clear(p.data)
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
	if p.state != "" && p.state != "failed" && remainingRelayTime(now, p.start, p.timeout()) < time.Millisecond {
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
	out["mediaReady"] = out["photoReady"] == true && m.photos.media
	out["portraitsReady"] = out["mediaReady"] == true && m.photos.portraits
	if out["portraitsReady"] != true {
		m.photos.dropPortraits()
	}
	p := &m.photos
	if p.media && out["mediaReady"] == true {
		out["mediaMaxBytes"] = p.mediaLimit()
		if p.chunked() && (p.state == "handed" || p.state == "ready") {
			out["photoReceived"] = len(p.data)
		}
	}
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
		if !same || (in.Before != "" && in.Before != p.photo) {
			return unavailable
		}
		// Cancelling just the selected item keeps the open thread's index.
		// Closing the thread (no Before) always drops it, as do stop and revoke.
		keep := in.Before != "" && p.media && p.state != "" && p.ids[in.Before].kind != "photo" && m.photoAccess(time.Now()) && m.archive.hasPhoneChat(in.ID, false)
		ids, chat := p.ids, p.chat
		// Closing a thread leaves the sidebar's in-flight request intact.
		// A stop, grant change or owner change still cancels both.
		batch, portraits := p.batch, p.portraits
		p.batch = nil
		p.cancel()
		p.batch, p.portraits = batch, portraits
		if keep {
			p.ids, p.chat = ids, chat
		}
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
		reply := dict{"bytes": data, "photoRequest": p.id, "photoChat": p.chat, "snapshotGrant": in.Phase}
		if p.mime != "" {
			reply["mime"] = p.mime
		}
		p.mime = ""
		return reply
	}
	if in.Transfer == p.id || p.state != "" && p.state != "failed" {
		return unavailable
	}
	if in.Before != "" {
		if meta, ok := p.ids[in.Before]; in.ID != p.chat || !ok || meta.size > p.mediaLimit() {
			return unavailable
		}
	} else {
		p.ids = nil
	}
	p.serial++
	p.mime = ""
	p.id, p.chat, p.photo, p.state, p.start = in.Transfer, in.ID, in.Before, "queued", now
	serial := p.serial
	p.timer = time.AfterFunc(p.timeout(), func() {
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

func photoIndex(raw []byte) map[string]previewMeta { return previewIndex(raw, false) }
func previewIndex(raw []byte, media bool) map[string]previewMeta {
	if len(raw) > 8192 || !validSnapshotEncoding(raw) {
		return nil
	}
	s := snapshotJSON{json.NewDecoder(bytes.NewReader(raw))}
	s.UseNumber()
	ids := make(map[string]previewMeta)
	fields := 3
	if media {
		fields = 5
	}
	ok := s.list(30, func(seen map[string]bool) bool {
		var id, kind string
		var size, seconds int64 = -1, -1
		valid := s.object(fields, "size seconds", func(key string) bool {
			switch key {
			case "id":
				id, _ = s.next().(string)
				if !validEndpoint(id) || seen[id] {
					return false
				}
				seen[id] = true
				return true
			case "post":
				post, _ := s.next().(string)
				return media && validEndpoint(post)
			case "at":
				return s.integer(lastMillis)
			case "mine":
				_, valid := s.next().(bool)
				return valid
			case "kind":
				kind, _ = s.next().(string)
				return media && (kind == "photo" || kind == "audio" || kind == "voice" || kind == "video")
			case "size", "seconds":
				n, ok := s.next().(json.Number)
				value, err := n.Int64()
				if !media || !ok || err != nil {
					return false
				}
				if key == "size" {
					size = value
					return value > 0 && value < 1<<53
				}
				seconds = value
				return value >= 0 && value <= 86400
			}
			return false
		})
		if !valid {
			return false
		}
		if !media {
			kind = "photo"
		}
		if kind == "photo" {
			if size != -1 || seconds != -1 {
				return false
			}
		} else if size < 1 || seconds < 0 {
			return false
		}
		ids[id] = previewMeta{kind, size}
		return true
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
	media := strings.HasPrefix(req.URL.Path, "/media-")
	if req.URL.Path == "/media-stop" || req.URL.Path == "/photo-stop" {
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
	pull := req.URL.Path == "/photo-pull" || req.URL.Path == "/media-pull"
	if req.ContentLength < photoScopeSize || req.ContentLength > maxPreviewPacket || !validPullSize(req.URL.Path[1:], req.ContentLength) {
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
	chunks, portraits := false, false
	if req.URL.Path == "/media-pull" && len(raw) == photoScopeSize+2 {
		flags := raw[photoScopeSize+1]
		if raw[photoScopeSize] != 10 || flags < '1' || flags > '3' {
			w.WriteHeader(400)
			return
		}
		chunks, portraits = flags == '2' || flags == '3', flags == '1' || flags == '3'
		raw = raw[:photoScopeSize]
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
	if !pull && media && p.batch != nil && p.batch.id == string(fields[2]) && p.owner == owner {
		m.portraitResult(w, string(fields[3]), fields[4])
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
		// Changing permissions invalidates queued requests, selected ids
		// and unread bytes. A photo-only pull can never claim a clip.
		if p.media != media || p.chunks != chunks {
			p.clear()
			p.media, p.chunks = media, chunks
		}
		if p.portraits != portraits {
			p.dropPortraits()
			p.portraits = portraits
		}
		p.owner, p.epoch, p.lastPull = owner, a.state.Epoch, now
		if m.pullPortraits(w, now) {
			return
		}
		if p.state != "queued" {
			w.WriteHeader(204)
			return
		}
		if !a.hasPhoneChat(p.chat, false) {
			p.fail()
			w.WriteHeader(204)
			return
		}
		ttl := remainingRelayTime(time.Now(), p.start, p.timeout()).Milliseconds()
		if ttl <= 0 {
			p.fail()
			w.WriteHeader(204)
			return
		}
		p.state = "handed"
		w.Header().Set("Content-Type", "application/json")
		version := 1
		if p.chunked() {
			version = 2
		}
		json.NewEncoder(w).Encode(dict{"v": version, "id": p.id, "chat": p.chat, "photo": p.photo, "ttlMs": ttl})
		return
	}
	if p.media != media || p.decoding || p.state != "handed" || p.id != string(fields[2]) || !a.hasPhoneChat(p.chat, false) {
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
		p.ids = previewIndex(data, media)
		if p.ids == nil {
			p.fail()
			w.WriteHeader(400)
			return
		}
	case "image":
		if p.photo == "" || p.ids[p.photo].kind != "photo" || len(data) > maxPreviewJPEG || !validJPEG(data) {
			p.fail()
			w.WriteHeader(400)
			return
		}
		p.mime = "image/jpeg"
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
	case "part", "last":
		if !p.receivePart(data, string(fields[3]) == "last") {
			p.fail()
			w.WriteHeader(400)
			return
		}
		p.lastPull = time.Now()
		w.WriteHeader(204)
		return
	case "voice", "audio", "video":
		kind := string(fields[3])
		meta, ok := p.ids[p.photo]
		if !media || !ok || meta.kind != kind || int64(len(data)) != meta.size || len(data) > maxPreviewJPEG {
			p.fail()
			w.WriteHeader(400)
			return
		}
		p.mime = wa.MacClipMIME(kind, data)
		if p.mime == "" {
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
