package whatsapp

import (
	"bytes"
	"context"
	"encoding/binary"
	"image/jpeg"
	"image/png"
	"time"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"google.golang.org/protobuf/proto"
)

const (
	previewLimit = 256 << 10
	previewEdge  = 2048
	maxEnvelope  = 1 << 20
)

// Width and height describe the source, not its tiny inline thumbnail. A thread
// can reserve the right space before the visible rows request their previews.
func mediaFields(m *e2e.Message, row object) []byte {
	var width, height, seconds uint32
	var caption string
	var thumb []byte
	switch {
	case m.ImageMessage != nil:
		i := m.ImageMessage
		width, height, caption, thumb = i.GetWidth(), i.GetHeight(), i.GetCaption(), i.GetJPEGThumbnail()
	case m.VideoMessage != nil:
		v := m.VideoMessage
		width, height, seconds, caption, thumb = v.GetWidth(), v.GetHeight(), v.GetSeconds(), v.GetCaption(), v.GetJPEGThumbnail()
	case m.AudioMessage != nil:
		seconds = m.AudioMessage.GetSeconds()
	case m.StickerMessage != nil:
		st := m.StickerMessage
		width, height, thumb = st.GetWidth(), st.GetHeight(), st.GetPngThumbnail()
	default:
		return nil
	}
	row["width"], row["height"], row["seconds"], row["caption"] = width, height, seconds, caption
	return thumb
}

// Existing installs already have serialized image/video messages. Keep private
// wrappers and corrupt or oversized records out of both media access paths.
func decodeMedia(raw []byte) (*e2e.Message, string) {
	m := &e2e.Message{}
	if len(raw) == 0 || len(raw) > maxEnvelope || (proto.UnmarshalOptions{RecursionLimit: 32}).Unmarshal(raw, m) != nil {
		return nil, ""
	}
	envelope := unwrap(m)
	if envelope.private != "" {
		return nil, envelope.private
	}
	return envelope.msg, ""
}

func (s *session) storedMedia(ctx context.Context, r request) (*e2e.Message, error) {
	var raw []byte
	if r.ID == "" || r.JID == "" || s.db.QueryRowContext(ctx, "SELECT media FROM messages WHERE jid=? AND id=? AND kind IN ('photo','video','audio','sticker') AND length(media) BETWEEN 1 AND ?", r.JID, r.ID, maxEnvelope).Scan(&raw) != nil {
		return nil, invalid
	}
	m, _ := decodeMedia(raw)
	if m == nil {
		return nil, invalid
	}
	return m, nil
}

// Stickers normally carry a WebP, sometimes a separate PNG. Inspect the canvas
// header only. Native hosts still bound the decoded bitmap independently.
func webpSize(b []byte) (int, int) {
	if len(b) < 30 || string(b[:4]) != "RIFF" || string(b[8:12]) != "WEBP" || int(binary.LittleEndian.Uint32(b[4:8])) != len(b)-8 {
		return 0, 0
	}
	switch string(b[12:16]) {
	case "VP8X":
		size := func(i int) int { return 1 + (int(b[i]) | int(b[i+1])<<8 | int(b[i+2])<<16) }
		return size(24), size(27)
	case "VP8L":
		if b[20] == 0x2f {
			size := binary.LittleEndian.Uint32(b[21:25])
			return int(size&0x3fff) + 1, int((size>>14)&0x3fff) + 1
		}
	case "VP8 ":
		if b[23] == 0x9d && b[24] == 1 && b[25] == 0x2a {
			return int(binary.LittleEndian.Uint16(b[26:28]) & 0x3fff), int(binary.LittleEndian.Uint16(b[28:30]) & 0x3fff)
		}
	}
	return 0, 0
}

func previewMIME(b []byte) string {
	if len(b) < 2 || len(b) > previewLimit {
		return ""
	}
	valid := func(w, h int) bool { return w > 0 && h > 0 && w <= previewEdge && h <= previewEdge }
	switch b[0] {
	case 0xff:
		if c, err := jpeg.DecodeConfig(bytes.NewReader(b)); err == nil && valid(c.Width, c.Height) {
			return "image/jpeg"
		}
	case 0x89:
		if c, err := png.DecodeConfig(bytes.NewReader(b)); err == nil && valid(c.Width, c.Height) {
			return "image/png"
		}
	case 'R':
		if valid(webpSize(b)) {
			return "image/webp"
		}
	}
	return ""
}

func (s *session) preview(ctx context.Context, r request) (object, error) {
	m, err := s.storedMedia(ctx, r)
	if err != nil {
		return nil, err
	}
	out := object{}
	b := mediaFields(m, out)
	// Never fetch video/audio for a preview. A small ordinary sticker can be
	// its own preview when the sender omitted a separate thumbnail.
	if st := m.StickerMessage; st != nil && len(b) == 0 && !st.GetIsLottie() && st.GetFileLength() > 0 && st.GetFileLength() <= previewLimit && s.client.IsLoggedIn() {
		ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		b, _ = s.client.Download(ctx, st)
	}
	if mime := previewMIME(b); mime != "" {
		out["mime"], out["bytes"] = mime, b
	}
	return out, nil
}
