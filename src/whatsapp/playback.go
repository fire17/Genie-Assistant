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
// any bytes reach a player. Only one note is staged per linked account.
type noteProvider interface {
	DownloadToFile(context.Context, wa.DownloadableMessage, wa.File) error
}
type notePlayback struct {
	sync.Mutex
	now *noteClip
}
type noteClip struct {
	ctx                          context.Context
	cancel                       context.CancelFunc
	file                         *os.File
	token, mime, jid, id, status string
	digest                       []byte
	touched                      time.Time
	size                         int64
	received                     atomic.Int64
}

const audioLease = 2 * time.Minute
const audioChunk = 128 << 10

func (p *notePlayback) discardLocked() {
	if old := p.now; old != nil {
		p.now = nil
		old.cancel()
		old.file.Close()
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
	m, err := s.storedMedia(s.ctx, r)
	if err != nil {
		return nil, invalid
	}
	a := m.GetAudioMessage()
	mime := validAudioMIME(a.GetMimetype())
	// A declared length bounds only this item's encrypted body including
	// padding and tag. There is no media-size or duration policy for voice.
	if a == nil || mime == "" || a.GetViewOnce() || len(a.GetMediaKey()) != 32 || len(a.GetFileEncSHA256()) != 32 || len(a.GetFileSHA256()) != 32 || !strings.HasPrefix(a.GetDirectPath(), "/") || a.GetFileLength() > math.MaxInt64-32 {
		return nil, invalid
	}
	temp, err := newNoteFile(dir)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(s.ctx)
	if a.GetFileLength() != 0 {
		ctx = context.WithValue(ctx, mediaBudget{}, int64(a.GetFileLength())+32)
	}
	note := &noteClip{ctx: ctx, cancel: cancel, file: temp, status: "loading", token: rand.Text(), mime: mime, jid: r.JID, id: r.ID, digest: a.GetFileSHA256(), size: int64(a.GetFileLength()), touched: time.Now()}
	p := &s.playing
	p.Lock()
	if ctx.Err() != nil {
		p.Unlock()
		cancel()
		temp.Close()
		return nil, invalid
	}
	p.discardLocked()
	p.now = note
	p.Unlock()
	go func() {
		err := client.DownloadToFile(ctx, a, noteFile{temp, note})
		info, statErr := temp.Stat()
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
	// The player renews while loading, playing or paused. The lease only
	// reclaims an orphaned player after navigation, a crash or a lost bridge.
	go func() {
		ticker := time.NewTicker(audioLease / 2)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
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
	return object{"token": note.token}, nil
}

// Recheck the live message before metadata and range reads. A hidden,
// revoked, replaced or newly private message immediately loses access.
func (s *session) validNoteLocked(token string) *noteClip {
	p := &s.playing
	note := p.now
	if note == nil || token == "" || token != note.token || note.ctx.Err() != nil {
		return nil
	}
	m, err := s.storedMedia(note.ctx, request{JID: note.jid, ID: note.id})
	if err != nil || m.GetAudioMessage().GetViewOnce() || !bytes.Equal(note.digest, m.GetAudioMessage().GetFileSHA256()) {
		p.discardLocked()
		return nil
	}
	note.touched = time.Now()
	return note
}
func (s *session) noteStatus(token string) object {
	s.playing.Lock()
	defer s.playing.Unlock()
	n := s.validNoteLocked(token)
	if n == nil {
		return object{"status": "missing"}
	}
	return object{"status": n.status, "size": n.size, "mime": n.mime, "received": n.received.Load()}
}

type noteReader struct {
	s     *session
	token string
}

func (r noteReader) ReadAt(b []byte, offset int64) (int, error) {
	if offset < 0 || len(b) > audioChunk {
		return 0, invalid
	}
	r.s.playing.Lock()
	defer r.s.playing.Unlock()
	n := r.s.validNoteLocked(r.token)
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
	n := s.validNoteLocked(token)
	if n == nil || n.status != "ready" {
		return nil, ""
	}
	return io.NewSectionReader(noteReader{s, token}, 0, n.size), n.mime
}

// Native Android fetches fixed-size blocks directly into WebView's InputStream.
// The JS bridge sees only an opaque player handle, never base64 audio.
func (e *Engine) NoteBytes(input []byte) []byte {
	var req struct {
		Token  string
		Offset int64
		Count  int
	}
	s := e.current.Load()
	if s == nil || json.Unmarshal(input, &req) != nil || req.Token == "" || req.Count < 0 || req.Count > audioChunk {
		return nil
	}
	if req.Count == 0 {
		b, _ := json.Marshal(s.noteStatus(req.Token))
		return b
	}
	b := make([]byte, req.Count)
	n, err := (noteReader{s, req.Token}).ReadAt(b, req.Offset)
	if err != nil && err != io.EOF {
		return nil
	}
	return b[:n]
}
