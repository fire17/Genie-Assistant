package whatsapp

import (
	"bytes"
	"context"
	"crypto/rand"
	"time"

	"github.com/polymorfa/hypermeow/types"
)

// The current viewer and an approved export can outlive each other, e.g.
// when Android hides the WebView to show its document picker. Both use
// ReadAt on the same verified, private file. No second download or copy.
func (s *session) exportVisual(r request) (object, error) {
	jid, err := types.ParseJID(r.JID)
	if err != nil || !supported(jid) || jid.ToNonAD().String() != r.JID || r.Before == "" {
		return nil, invalid
	}
	s.playing.Lock()
	defer s.playing.Unlock()
	src := s.playing.now
	if src == nil || src.op != "openVisual" || src.status != "ready" || src.ctx.Err() != nil ||
		src.jid != r.JID || src.id != r.ID || src.revision != r.Before || src.token != r.Transfer {
		return nil, invalid
	}
	ext, ok := map[string]string{"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "video/mp4": ".mp4", "video/3gpp": ".3gp", "video/webm": ".webm"}[src.mime]
	if !ok || !s.exportAllowed(src) {
		return nil, invalid
	}
	p := &s.documents
	p.Lock()
	defer p.Unlock()
	if p.now != nil {
		return object{"status": "busy"}, nil
	}
	ctx, cancel := context.WithCancel(s.ctx)
	src.refs.Add(1)
	dst := &noteClip{ctx: ctx, cancel: cancel, file: src.file, refs: src.refs, op: "saveVisual", token: rand.Text(),
		jid: src.jid, id: src.id, revision: src.revision, digest: src.digest, mime: src.mime, size: src.size,
		filename: "Genie-" + time.Now().Format("20060102-150405") + ext, status: "ready", touched: time.Now()}
	p.now = dst
	p.expire(dst)
	return object{"token": dst.token, "filename": dst.filename, "size": dst.size, "mime": dst.mime}, nil
}

// Check the selected chat, revision, privacy envelope, type and digest again
// before offering a file, when the picker returns, and on each exported block.
func (s *session) exportAllowed(src *noteClip) bool {
	var raw []byte
	var kind string
	if src.ctx.Err() != nil || s.db.QueryRowContext(src.ctx, `SELECT kind,media FROM messages m
 WHERE m.jid=? AND m.id=? AND m.kind IN ('photo','video') AND length(media) BETWEEN 1 AND ?
 AND NOT EXISTS (SELECT 1 FROM post_flags p WHERE p.jid=m.jid AND p.id=m.id AND p.hidden=1)`,
		src.jid, src.id, maxEnvelope).Scan(&kind, &raw) != nil || thumbnailRevision(raw) != src.revision {
		return false
	}
	m, _ := decodeMedia(raw)
	if m == nil || m.AudioMessage != nil || m.StickerMessage != nil || m.DocumentMessage != nil ||
		(kind == "photo") != (m.ImageMessage != nil) || (kind == "video") != (m.VideoMessage != nil) {
		return false
	}
	f, mime := playbackSource(m, "openVisual")
	return f != nil && mime == src.mime && bytes.Equal(src.digest, f.GetFileSHA256()) &&
		(f.GetFileLength() == 0 || f.GetFileLength() == uint64(src.size))
}
