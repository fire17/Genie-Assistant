package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	wa "genie/whatsapp"
	"time"
)

// V2 extends just the media lease. Legacy photos and small clips keep their
// original packet and deadline. The larger grant is never inferred from size.
func validPullSize(path string, n int64) bool {
	switch path {
	case "photo-pull":
		return n == photoScopeSize
	case "media-pull":
		return n == photoScopeSize || n == photoScopeSize+2
	}
	return true
}

func (p *phonePhotos) mediaLimit() int64 {
	if p.chunks && p.media {
		return wa.MacClipLimit
	}
	return maxPreviewJPEG
}

func (p *phonePhotos) chunked() bool {
	return p.chunks && p.media && p.photo != "" && p.ids[p.photo].size > maxPreviewJPEG
}

func (p *phonePhotos) timeout() time.Duration {
	if p.chunked() {
		return wa.MacClipDeadline
	}
	return previewDeadline
}

// The caller has rechecked the active primary phone, epoch, chat, grant and
// request. A partial transfer cannot be read, resumed or spliced into another.
func (p *phonePhotos) receivePart(frame []byte, last bool) bool {
	meta := p.ids[p.photo]
	if !p.chunked() || meta.size > wa.MacClipLimit || len(frame) < 4 || int64(binary.BigEndian.Uint32(frame)) != int64(len(p.data)) {
		return false
	}
	frame = frame[4:]
	remaining := int(meta.size) - len(p.data)
	if remaining <= 0 || last != (remaining <= wa.MacClipPart) {
		return false
	}
	var digest []byte
	if last {
		if len(frame) < sha256.Size {
			return false
		}
		digest, frame = frame[:sha256.Size], frame[sha256.Size:]
	}
	if len(frame) != min(remaining, wa.MacClipPart) {
		return false
	}
	if p.data == nil {
		p.data = make([]byte, 0, int(meta.size))
	}
	p.data = append(p.data, frame...)
	if !last {
		return true
	}
	sum := sha256.Sum256(p.data)
	if !bytes.Equal(digest, sum[:]) || time.Since(p.start) >= p.timeout() {
		return false
	}
	p.mime = wa.MacClipMIME(meta.kind, p.data)
	if p.mime == "" {
		return false
	}
	p.state = "ready"
	return true
}
