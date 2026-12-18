package whatsapp

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"io"
	"math"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	wa "github.com/polymorfa/hypermeow"
)

// DownloadToFile checks the encrypted digest, MAC and plaintext digest before
// any bytes reach a player. Keep one playback and a separate document save.
type noteProvider interface {
	DownloadToFile(context.Context, wa.DownloadableMessage, wa.File) error
}
type notePlayback struct {
	sync.Mutex
	now *noteClip
}
type noteClip struct {
	refs                                                 *atomic.Int32
	claimed                                              bool
	ctx                                                  context.Context
	cancel                                               context.CancelFunc
	file                                                 *os.File
	token, mime, op, jid, id, status, filename, revision string
	digest                                               []byte
	touched                                              time.Time
	size                                                 int64
	received                                             atomic.Int64
}

const audioLease = 2 * time.Minute
const audioChunk = 128 << 10

func (p *notePlayback) discardLocked() {
	if old := p.now; old != nil {
		p.now = nil
		old.cancel()
		if old.refs.Add(-1) == 0 {
			old.file.Close()
		}
	}
}
func (p *notePlayback) stop(token string) {
	p.Lock()
	defer p.Unlock()
	if p.now != nil && (token == "" || token == p.now.token) {
		p.discardLocked()
	}
}

// Hide file-specific read/write optimizations so the library never reserves
// space from an untrusted Content-Length and all operations stay cancellable.
type noteFile struct {
	wa.File
	note *noteClip
}

func (f noteFile) Write(b []byte) (int, error) {
	if err := f.note.ctx.Err(); err != nil {
		return 0, err
	}
	n, err := f.File.Write(b)
	f.note.received.Add(int64(n))
	return n, err
}
func (f noteFile) Seek(n int64, from int) (int64, error) {
	at, err := f.File.Seek(n, from)
	if err == nil {
		f.note.received.Store(at)
	}
	return at, err
}
func (f noteFile) Read(b []byte) (int, error) {
	if err := f.note.ctx.Err(); err != nil {
		return 0, err
	}
	n, err := f.File.Read(b)
	f.note.received.Add(int64(n))
	return n, err
}
func validAudioMIME(raw string) string {
	switch strings.ToLower(strings.TrimSpace(strings.SplitN(raw, ";", 2)[0])) {
	case "audio/aac":
		return "audio/aac"
	case "audio/mpeg", "audio/mp3":
		return "audio/mpeg"
	case "audio/m4a", "audio/mp4", "audio/x-m4a":
		return "audio/mp4"
	case "audio/wav", "audio/x-wav":
		return "audio/wav"
	case "audio/flac":
		return "audio/flac"
	case "audio/amr":
		return "audio/amr"
	case "audio/webm":
		return "audio/webm"
	case "audio/ogg", "audio/opus", "application/ogg", "":
		return "audio/ogg"
	}
	return ""
}
func (s *session) openNote(dir string, r request, client noteProvider) (object, error) {
	var source playbackMedia
	var mime, filename string
	p := &s.playing
	if r.Op == "document" {
		d, metadata, err := s.checkedDocument(s.ctx, r)
		if err != nil {
			return nil, invalid
		}
		p = &s.documents
		source, mime, filename = d, metadata["mime"].(string), metadata["filename"].(string)
	} else {
		m, err := s.playbackMessage(s.ctx, r)
		if err != nil {
			return nil, invalid
		}
		source, mime = playbackSource(m, r.Op)
	}
	if source == nil || mime == "" || source.GetFileLength() > math.MaxInt64-32 {
		return nil, invalid
	}
	temp, err := newNoteFile(dir)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(s.ctx)
	if source.GetFileLength() != 0 {
		ctx = context.WithValue(ctx, mediaBudget{}, int64(source.GetFileLength())+32)
	}
	note := &noteClip{filename: filename, revision: r.Before, ctx: ctx, cancel: cancel, file: temp, status: "loading", token: rand.Text(), mime: mime, jid: r.JID, id: r.ID, op: r.Op, digest: source.GetFileSHA256(), size: int64(source.GetFileLength()), touched: time.Now()}
	p.Lock()
	if ctx.Err() != nil {
		p.Unlock()
		cancel()
		temp.Close()
		return nil, invalid
	}
	if r.Op == "document" && p.now != nil {
		p.Unlock()
		cancel()
		temp.Close()
		return object{"status": "busy"}, nil
	}
	note.refs = new(atomic.Int32)
	note.refs.Store(1)
	p.discardLocked()
	p.now = note
	p.Unlock()
	go func() {
		err := client.DownloadToFile(ctx, source, noteFile{temp, note})
		info, statErr := temp.Stat()
		if err == nil && statErr == nil && r.Op == "openVisual" && !playableVisual(temp, mime, info.Size()) {
			err = invalid
		}
		if err == nil && statErr == nil && r.Op == "document" {
			req := request{uploadSpec: uploadSpec{Filename: filename, MIME: mime}}
			kind, e := readerKind(ctx, req, io.NewSectionReader(temp, 0, info.Size()))
			if e != nil || kind != wa.MediaDocument {
				err = invalid
			}
		}
		p.Lock()
		defer p.Unlock()
		if p.now != note {
			return
		}
		if err == nil && statErr == nil && info.Size() > 0 && (note.size == 0 || info.Size() == note.size) {
			note.status = "ready"
			note.size = info.Size()
		} else {
			note.status = previewStatus(err)
			temp.Close()
		}
	}()
	p.expire(note)
	return object{"token": note.token}, nil
}

func (p *notePlayback) expire(note *noteClip) {
	// The player renews while loading, playing or paused. The lease only
	// reclaims an orphaned player after navigation, a crash or a lost bridge.
	go func() {
		ticker := time.NewTicker(audioLease / 2)
		defer ticker.Stop()
		for {
			select {
			case <-note.ctx.Done():
				return
			case now := <-ticker.C:
				p.Lock()
				if p.now == note && now.Sub(note.touched) >= audioLease {
					p.discardLocked()
				}
				p.Unlock()
			}
		}
	}()
}

// Recheck the live message before metadata and range reads. A hidden,
// revoked, replaced or newly private message immediately loses access.
func (s *session) validNoteLocked(p *notePlayback, token string) *noteClip {
	note := p.now
	if note == nil || token == "" || token != note.token || note.ctx.Err() != nil {
		return nil
	}
	if note.op == "saveVisual" {
		if !s.exportAllowed(note) {
			p.discardLocked()
			return nil
		}
		note.touched = time.Now()
		return note
	}
	if note.op == "document" {
		d, _, err := s.checkedDocument(note.ctx, request{JID: note.jid, ID: note.id, Before: note.revision})
		if err != nil || !bytes.Equal(note.digest, d.GetFileSHA256()) {
			p.discardLocked()
			return nil
		}
		note.touched = time.Now()
		return note
	}
	m, err := s.playbackMessage(note.ctx, request{JID: note.jid, ID: note.id})
	source, mime := playbackSource(m, note.op)
	if err != nil || source == nil || mime != note.mime || !bytes.Equal(note.digest, source.GetFileSHA256()) {
		p.discardLocked()
		return nil
	}
	note.touched = time.Now()
	return note
}
func (s *session) noteStatus(token string) object {
	return s.mediaStatus(&s.playing, token)
}
func (s *session) mediaStatus(p *notePlayback, token string) object {
	p.Lock()
	defer p.Unlock()
	n := s.validNoteLocked(p, token)
	if n == nil {
		return object{"status": "missing"}
	}
	return object{"filename": n.filename, "status": n.status, "size": n.size, "mime": n.mime, "received": n.received.Load()}
}

type noteReader struct {
	s     *session
	p     *notePlayback
	token string
}

func (r noteReader) ReadAt(b []byte, offset int64) (int, error) {
	if offset < 0 || len(b) > audioChunk {
		return 0, invalid
	}
	r.p.Lock()
	defer r.p.Unlock()
	n := r.s.validNoteLocked(r.p, r.token)
	if n == nil || n.status != "ready" {
		return 0, invalid
	}
	return n.file.ReadAt(b, offset)
}

// NoteStream exposes a seekable, read-only range to the local desktop
// handler. No account key, file path or message identifier enters the URL.
func (e *Engine) NoteStream(token string) (io.ReadSeeker, string) {
	s := e.current.Load()
	if s == nil {
		return nil, ""
	}
	s.playing.Lock()
	defer s.playing.Unlock()
	n := s.validNoteLocked(&s.playing, token)
	if n == nil || n.status != "ready" {
		return nil, ""
	}
	return io.NewSectionReader(noteReader{s, &s.playing, token}, 0, n.size), n.mime
}

// The desktop exposes only a download response for this separate, short-lived
// handle. No document bytes are ever served by the inline media endpoint.
func (e *Engine) DocumentStream(token string) (io.Reader, string, int64, func()) {
	s := e.current.Load()
	if s == nil {
		return nil, "", 0, nil
	}
	p := &s.documents
	p.Lock()
	defer p.Unlock()
	n := s.validNoteLocked(p, token)
	if n == nil || n.status != "ready" || n.claimed {
		return nil, "", 0, nil
	}
	n.claimed = true
	return io.NewSectionReader(noteReader{s, p, token}, 0, n.size), n.filename, n.size, func() { p.stop(token) }
}

// Native Android fetches fixed-size blocks directly into WebView's InputStream.
// The JS bridge sees only an opaque player handle, never base64 media.
func (e *Engine) NoteBytes(input []byte) []byte {
	var req struct {
		Token    string
		Document bool
		Offset   int64
		Count    int
	}
	s := e.current.Load()
	if s == nil || json.Unmarshal(input, &req) != nil || req.Token == "" || req.Count < 0 || req.Count > audioChunk {
		return nil
	}
	p := &s.playing
	if req.Document {
		p = &s.documents
	}
	if req.Count == 0 {
		b, _ := json.Marshal(s.mediaStatus(p, req.Token))
		return b
	}
	b := make([]byte, req.Count)
	n, err := (noteReader{s, p, req.Token}).ReadAt(b, req.Offset)
	if err != nil && err != io.EOF {
		return nil
	}
	return b[:n]
}
