package whatsapp

import (
	"bytes"
	"image/jpeg"
	"image/png"
	"io"
	"strings"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
)

type playbackMedia interface {
	wa.DownloadableMessage
	GetFileLength() uint64
}

// Route only the expected media class. URLs and file types supplied by a
// browser are never accepted as authority to fetch or serve a file.
func playbackSource(m *e2e.Message, op string) (playbackMedia, string) {
	var source playbackMedia
	var mime string
	if op == "openVisual" {
		switch {
		case m.GetImageMessage() != nil && !m.GetImageMessage().GetViewOnce():
			image := m.GetImageMessage()
			source = image
			switch strings.ToLower(strings.TrimSpace(strings.SplitN(image.GetMimetype(), ";", 2)[0])) {
			case "", "image/jpeg", "image/jpg":
				mime = "image/jpeg"
			case "image/png":
				mime = "image/png"
			case "image/webp":
				mime = "image/webp"
			}
		case m.GetVideoMessage() != nil && !m.GetVideoMessage().GetViewOnce():
			video := m.GetVideoMessage()
			source = video
			switch strings.ToLower(strings.TrimSpace(strings.SplitN(video.GetMimetype(), ";", 2)[0])) {
			case "", "video/mp4", "video/quicktime":
				mime = "video/mp4"
			case "video/3gpp":
				mime = "video/3gpp"
			case "video/webm":
				mime = "video/webm"
			}
		case m.GetStickerMessage() != nil && !m.GetStickerMessage().GetIsLottie():
			source = m.GetStickerMessage()
			mime = "image/webp"
		}
	} else if audio := m.GetAudioMessage(); audio != nil && !audio.GetViewOnce() {
		source = audio
		mime = validAudioMIME(audio.GetMimetype())
	}
	if source == nil || mime == "" || len(source.GetMediaKey()) != 32 || len(source.GetFileEncSHA256()) != 32 || len(source.GetFileSHA256()) != 32 {
		return nil, ""
	}
	path := source.GetDirectPath()
	if !strings.HasPrefix(path, "/") || strings.HasPrefix(path, "//") || len(path) > 8192 || strings.ContainsAny(path, "\r\n#") {
		return nil, ""
	}
	return source, mime
}

// Confirm container signatures after authenticated decryption. Reject unsafe
// decoded canvases without reading the entire image into memory.
func playableVisual(f io.ReaderAt, mime string, length int64) bool {
	var signature [32]byte
	h := signature[:]
	n, _ := f.ReadAt(h, 0)
	reader := io.NewSectionReader(f, 0, length)
	valid := func(w, h int) bool {
		return w > 0 && h > 0 && w <= 16384 && h <= 16384 && int64(w)*int64(h) <= 64000000
	}
	switch mime {
	case "image/webp":
		return valid(webpCanvas(h[:n], length))
	case "image/jpeg":
		cfg, err := jpeg.DecodeConfig(reader)
		return err == nil && valid(cfg.Width, cfg.Height)
	case "image/png":
		cfg, err := png.DecodeConfig(reader)
		return err == nil && valid(cfg.Width, cfg.Height)
	case "video/mp4", "video/3gpp":
		return n >= 12 && string(h[4:8]) == "ftyp"
	case "video/webm":
		return n >= 4 && bytes.Equal(h[:4], []byte{0x1a, 0x45, 0xdf, 0xa3})
	}
	return false
}
