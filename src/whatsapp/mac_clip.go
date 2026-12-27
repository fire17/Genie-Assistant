package whatsapp

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"time"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
)

const (
	maxPhoneClip    = 2 << 20 // Legacy media permission.
	MacClipPart     = 1 << 20
	MacClipLimit    = 16 << 20
	MacClipDeadline = 90 * time.Second
)

// The index may describe an oversized clip, but never opens its stream.
func macClipSource(m *e2e.Message) (playbackMedia, string, string, uint32) {
	kind, op := "audio", "openAudio"
	seconds := m.GetAudioMessage().GetSeconds()
	if video := m.GetVideoMessage(); video != nil {
		if m.GetAudioMessage() != nil {
			return nil, "", "", 0
		}
		kind, op, seconds = "video", "openVisual", video.GetSeconds()
	} else if m.GetAudioMessage().GetPTT() {
		kind = "voice"
	}
	source, mime := playbackSource(m, op)
	if source == nil || source.GetFileLength() == 0 || source.GetFileLength() >= 1<<53 || seconds > 86400 {
		return nil, "", "", 0
	}
	switch mime {
	case "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/aac", "video/mp4":
		return source, kind, mime, seconds
	}
	return nil, "", "", 0
}

func selectedClip(ctx context.Context, c previewProvider, m *e2e.Message, chunked bool) ([]byte, string) {
	src, kind, mime, _ := macClipSource(m)
	limit, timeout := maxPhoneClip, 15*time.Second
	if chunked {
		limit, timeout = MacClipLimit, 60*time.Second
	}
	if src == nil || src.GetFileLength() > uint64(limit) || chunked && src.GetFileLength() <= maxPhoneClip {
		return nil, ""
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	raw, err := c.Download(withMediaLimit(ctx, limit), src)
	if err != nil || ctx.Err() != nil || uint64(len(raw)) != src.GetFileLength() {
		return nil, ""
	}
	sum := sha256.Sum256(raw)
	if !bytes.Equal(sum[:], src.GetFileSHA256()) || MacClipMIME(kind, raw) != mime {
		return nil, ""
	}
	return raw, kind
}

// MacClipMIME independently checks the selected class and container on
// the exporting phone and the receiving Mac. No filename or URL is used.
func MacClipMIME(kind string, data []byte) string {
	if len(data) < 12 || len(data) > MacClipLimit {
		return ""
	}
	if string(data[4:8]) == "ftyp" {
		mime := mp4ClipType(data)
		if kind == "video" && mime == "video/mp4" || (kind == "voice" || kind == "audio") && mime == "audio/mp4" {
			return mime
		}
		return ""
	}
	if kind != "audio" && kind != "voice" {
		return ""
	}
	if len(data) >= 47 && string(data[:4]) == "OggS" && data[4] == 0 && data[5]&2 != 0 && data[26] == 1 && data[27] == 19 &&
		string(data[28:36]) == "OpusHead" && data[36] == 1 && (data[37] == 1 || data[37] == 2) && data[46] == 0 {
		return "audio/ogg"
	}
	for _, pair := range [][2]string{{"audio/mpeg", ".mp3"}, {"audio/aac", ".aac"}, {"audio/wav", ".wav"}} {
		if audioFileHeader(pair[0], pair[1], bytes.NewReader(data)) {
			return pair[0]
		}
	}
	return ""
}

// Walk only marked ISO boxes, checking lengths before every slice. A
// video with a renamed extension cannot be handed to an audio player.
func mp4ClipType(data []byte) string {
	var media, sound, video bool
	boxes := 0
	var walk func([]byte, int) bool
	walk = func(b []byte, level int) bool {
		for len(b) > 0 {
			boxes++
			if len(b) < 8 || boxes > 4096 {
				return false
			}
			size := uint64(binary.BigEndian.Uint32(b))
			kind := string(b[4:8])
			off := uint64(8)
			if size == 1 {
				if len(b) < 16 {
					return false
				}
				size = binary.BigEndian.Uint64(b[8:])
				off = 16
			}
			if size == 0 {
				size = uint64(len(b))
			}
			if size < off || size > uint64(len(b)) {
				return false
			}
			body := b[off:size]
			switch {
			case level == 0 && kind == "mdat":
				media = media || len(body) > 0
			case level == 0 && kind == "moov", level == 1 && kind == "trak", level == 2 && kind == "mdia":
				if !walk(body, level+1) {
					return false
				}
			case level == 3 && kind == "hdlr" && len(body) >= 12:
				switch string(body[8:12]) {
				case "soun":
					sound = true
				case "vide":
					video = true
				}
			}
			b = b[size:]
		}
		return true
	}
	if walk(data, 0) && media {
		if video {
			return "video/mp4"
		}
		if sound {
			return "audio/mp4"
		}
	}
	return ""
}
