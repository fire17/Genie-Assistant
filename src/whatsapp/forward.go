package whatsapp

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"image/jpeg"
	"io"
	"math"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

// The host reviews a local snapshot. The confirmed request can only consume
// that one ticket. No caller-supplied filename, caption, key or URL is used.
type mediaReview struct {
	ticket, from, id, name, kind, revision string
	to                                     types.JID
	digest                                 [32]byte
	expires                                time.Time
}
type forwardState struct {
	sync.Mutex
	pending *mediaReview
	busy    bool
}
type forwardClient interface {
	mediaSender
	noteProvider
}
type forwardSource struct {
	playbackMedia
	typ           wa.MediaType
	meta          request
	score         uint32
	ptt, animated bool
}

var forwardJID = regexp.MustCompile("^[0-9]+(-[0-9]+)?@(s[.]whatsapp[.]net|g[.]us|lid)$")

func exactForwardApproval(data []byte, r request) bool {
	var wire map[string]string
	return json.Unmarshal(data, &wire) == nil && len(wire) == 3 && wire["op"] == r.Op && wire["id"] == r.ID && r.ID != "" && wire["phase"] == "confirmed" && r.Phase == "confirmed"
}

func (s *session) reviewedSource(ctx context.Context, review *mediaReview, initial bool) (*forwardSource, error) {
	var raw []byte
	var kind, name string
	err := s.db.QueryRowContext(ctx, "SELECT media,kind,c.name FROM messages m JOIN conversations c ON c.jid=? WHERE m.jid=? AND m.id=? AND length(media) BETWEEN 1 AND ? AND NOT EXISTS(SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)", review.to.String(), review.from, review.id, maxEnvelope).Scan(&raw, &kind, &name)
	if err != nil || thumbnailRevision(raw) != review.revision {
		return nil, invalid
	}
	digest := sha256.Sum256(raw)
	if initial {
		review.name, review.kind, review.digest = name, kind, digest
	} else if review.name != name || review.kind != kind || review.digest != digest {
		return nil, invalid
	}
	m, _ := decodeMedia(raw)
	if m == nil {
		return nil, invalid
	}
	if _, k := content(m); k != kind {
		return nil, invalid
	}
	// Reject mixed payloads so a document caption can never describe a
	// different photo or video selected by the playback helper.
	mediaCount := 0
	for _, present := range []bool{m.ImageMessage != nil, m.VideoMessage != nil, m.AudioMessage != nil, m.StickerMessage != nil, m.DocumentMessage != nil} {
		if present {
			mediaCount++
		}
	}
	if mediaCount != 1 {
		return nil, invalid
	}
	row := object{}
	thumb := mediaFields(m, row)
	f := &forwardSource{}
	var info *e2e.ContextInfo
	switch kind {
	case "photo":
		image := m.GetImageMessage()
		image.URL = nil
		f.typ, info = wa.MediaImage, image.GetContextInfo()
		f.playbackMedia, f.meta.MIME = playbackSource(m, "openVisual")
	case "video":
		video := m.GetVideoMessage()
		video.URL = nil
		f.typ, info = wa.MediaVideo, video.GetContextInfo()
		f.animated = video.GetGifPlayback()
		f.playbackMedia, f.meta.MIME = playbackSource(m, "openVisual")
	case "sticker":
		sticker := m.GetStickerMessage()
		sticker.URL = nil
		f.typ, info = wa.MediaImage, sticker.GetContextInfo()
		f.playbackMedia, f.meta.MIME = playbackSource(m, "openVisual")
	case "audio":
		audio := m.GetAudioMessage()
		audio.URL = nil
		f.typ, info = wa.MediaAudio, audio.GetContextInfo()
		f.playbackMedia, f.meta.MIME = playbackSource(m, "openAudio")
		f.ptt = audio.GetPTT()
		f.meta.Waveform, _ = row["waveform"].([]byte)
	case "file":
		doc := m.GetDocumentMessage()
		if row["canSave"] != true {
			return nil, invalid
		}
		doc.URL = nil
		f.typ, info, f.playbackMedia = wa.MediaDocument, doc.GetContextInfo(), doc
		f.meta.MIME, f.meta.Filename = row["mime"].(string), row["filename"].(string)
	default:
		return nil, invalid
	}
	if f.playbackMedia == nil || f.GetFileLength() > math.MaxInt64-32 || f.GetFileLength() == 0 {
		return nil, invalid
	}
	f.score = info.GetForwardingScore()
	if f.score < math.MaxUint32 {
		f.score++
	}
	f.meta.Width, _ = row["width"].(uint32)
	f.meta.Height, _ = row["height"].(uint32)
	f.meta.Seconds, _ = row["seconds"].(uint32)
	f.meta.Text, _ = row["caption"].(string)
	if kind == "photo" || kind == "video" {
		f.meta.Thumbnail = thumb
	}
	return f, nil
}

// Never copy arbitrary sidecar bytes or EXIF from an embedded thumbnail.
func cleanForwardThumbnail(b []byte) []byte {
	if len(b) == 0 || len(b) > 128<<10 {
		return nil
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(b))
	if err != nil || cfg.Width > 512 || cfg.Height > 512 {
		return nil
	}
	img, err := jpeg.Decode(bytes.NewReader(b))
	if err != nil {
		return nil
	}
	var out bytes.Buffer
	if jpeg.Encode(&out, img, nil) != nil || out.Len() > 64<<10 {
		return nil
	}
	return out.Bytes()
}

func (s *session) reviewForward(ctx context.Context, r request) (object, error) {
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID || !forwardJID.MatchString(r.JID) || !forwardJID.MatchString(r.Before) || r.ID == "" || r.Revision == "" {
		return nil, invalid
	}
	review := &mediaReview{to: j, from: r.Before, id: r.ID, revision: r.Revision, ticket: rand.Text(), expires: time.Now().Add(5 * time.Minute)}
	f, err := s.reviewedSource(ctx, review, true)
	if err != nil {
		return nil, invalid
	}
	s.forward.Lock()
	defer s.forward.Unlock()
	if s.forward.busy {
		return object{"error": "busy"}, nil
	}
	s.forward.pending = review
	label := review.kind
	if f.ptt {
		label = "voice message"
	}
	if f.meta.Filename != "" {
		label = f.meta.Filename
	}
	name := strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) || unicode.Is(unicode.Zl, r) || unicode.Is(unicode.Zp, r) {
			return -1
		}
		return r
	}, review.name)
	return object{"id": review.ticket, "jid": j.String(), "name": name, "item": label, "caption": f.meta.Text}, nil
}

// Check containers against their claimed format after authenticated download.
func (f *forwardSource) valid(ctx context.Context, file *os.File, kind string) bool {
	n := int64(f.GetFileLength())
	stat, err := file.Stat()
	if err != nil || stat.Size() != n {
		return false
	}
	mime := f.meta.MIME
	reader := io.NewSectionReader(file, 0, n)
	switch f.typ {
	case wa.MediaDocument:
		k, err := readerKind(ctx, request{uploadSpec: f.meta.uploadSpec}, reader)
		return err == nil && k == wa.MediaDocument
	case wa.MediaImage, wa.MediaVideo:
		if !playableVisual(file, mime, n) {
			return false
		}
		if kind == "sticker" {
			var h [32]byte
			read, _ := file.ReadAt(h[:], 0)
			w, height := webpCanvas(h[:read], n)
			if w < 1 || height < 1 || w > 512 || height > 512 {
				return false
			}
			f.meta.Width, f.meta.Height = uint32(w), uint32(height)
			f.animated = string(h[12:16]) == "VP8X" && h[20]&2 != 0
		}
		return true
	case wa.MediaAudio:
		var h [64]byte
		read, _ := file.ReadAt(h[:], 0)
		b := h[:read]
		switch mime {
		case "audio/ogg":
			return bytes.HasPrefix(b, []byte("OggS")) && (!f.ptt || bytes.Contains(b, []byte("OpusHead")))
		case "audio/webm":
			return bytes.HasPrefix(b, []byte{0x1a, 0x45, 0xdf, 0xa3})
		case "audio/amr":
			return bytes.HasPrefix(b, []byte("#!AMR"))
		case "audio/flac":
			return bytes.HasPrefix(b, []byte("fLaC"))
		}
		ext := map[string]string{"audio/mpeg": ".mp3", "audio/aac": ".aac", "audio/wav": ".wav", "audio/mp4": ".m4a"}[mime]
		return audioFileHeader(mime, ext, reader)
	}
	return false
}

func (f *forwardSource) message(kind string, u wa.UploadResponse) *e2e.Message {
	// Only allowlisted content metadata survives. In particular, no participant,
	// quoted message, mentions, tracking fields or source encryption material.
	info := &e2e.ContextInfo{IsForwarded: proto.Bool(true), ForwardingScore: &f.score}
	if kind == "sticker" {
		return &e2e.Message{StickerMessage: &e2e.StickerMessage{
			URL: &u.URL, DirectPath: &u.DirectPath, FileLength: &u.FileLength, MediaKey: u.MediaKey, FileSHA256: u.FileSHA256, FileEncSHA256: u.FileEncSHA256,
			Mimetype: proto.String("image/webp"), Width: &f.meta.Width, Height: &f.meta.Height, IsAnimated: &f.animated, ContextInfo: info}}
	}
	f.meta.Thumbnail = cleanForwardThumbnail(f.meta.Thumbnail)
	m := uploadedMessage(f.typ, f.meta, u, info)
	if a := m.AudioMessage; a != nil {
		a.PTT = &f.ptt
		a.Mimetype = &f.meta.MIME
		if f.ptt && f.meta.MIME == "audio/ogg" {
			a.Mimetype = proto.String("audio/ogg; codecs=opus")
		}
	}
	if v := m.VideoMessage; v != nil {
		v.GifPlayback = &f.animated
	}
	return m
}

func (s *session) forwardMedia(ctx context.Context, r request, c forwardClient) (object, error) {
	if r.Phase != "confirmed" {
		return nil, invalid
	}
	state := &s.forward
	state.Lock()
	review := state.pending
	if review == nil || review.ticket != r.ID || time.Now().After(review.expires) || state.busy {
		state.Unlock()
		return nil, invalid
	}
	state.pending, state.busy = nil, true
	state.Unlock()
	defer func() { state.Lock(); state.busy = false; state.Unlock() }()
	if !c.IsLoggedIn() {
		return object{"error": "offline"}, nil
	}
	f, err := s.reviewedSource(ctx, review, false)
	if err != nil {
		return object{"error": "changed"}, nil
	}
	failed := object{"error": "transfer"}
	plain, err := newUploadFile(s.uploads.dir)
	if err != nil {
		return failed, nil
	}
	defer plain.Close()
	size := int64(f.GetFileLength())
	download := context.WithValue(ctx, mediaBudget{}, size+32)
	if err = c.DownloadToFile(download, f.playbackMedia, noteFile{plain, &noteClip{ctx: download}}); err != nil {
		return object{"error": previewStatus(err)}, nil
	}
	if !f.valid(ctx, plain, review.kind) {
		return object{"error": "format"}, nil
	}
	if _, err = s.reviewedSource(ctx, review, false); err != nil {
		return object{"error": "changed"}, nil
	}
	encrypted, err := newUploadFile(s.uploads.dir)
	if err != nil {
		return failed, nil
	}
	defer encrypted.Close()
	u, err := c.UploadReader(ctx, io.NewSectionReader(plain, 0, size), encrypted, f.typ)
	if err != nil || u.FileLength != f.GetFileLength() || !bytes.Equal(u.FileSHA256, f.GetFileSHA256()) || len(u.MediaKey) != 32 || bytes.Equal(u.MediaKey, f.GetMediaKey()) || len(u.FileEncSHA256) != 32 {
		return failed, nil
	}
	if _, err = s.reviewedSource(ctx, review, false); err != nil {
		return object{"error": "changed"}, nil
	}
	m := f.message(review.kind, u)
	res, err := c.SendMessage(ctx, review.to, m)
	if err != nil {
		return object{"error": "uncertain"}, nil
	}
	raw, err := proto.Marshal(m)
	if err == nil {
		body, k := content(m)
		err = s.save(review.to.String(), res.ID, res.Timestamp.Unix(), true, "", body, k, raw, false)
	}
	s.rev.Add(1)
	return object{"id": res.ID, "at": res.Timestamp.UnixMilli(), "cached": err == nil}, nil
}
