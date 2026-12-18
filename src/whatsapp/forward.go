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
type forwardRef struct{ ID, Revision string }
type mediaReview struct {
	from, id, name, kind, revision string
	to                             types.JID
	digest                         [32]byte
}
type forwardBatch struct {
	ticket  string
	expires time.Time
	items   []mediaReview
}
type forwardState struct {
	sync.Mutex
	pending *forwardBatch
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
	err := s.db.QueryRowContext(ctx, "SELECT CASE WHEN kind='text' THEN m.body ELSE m.media END,kind,c.name FROM messages m JOIN conversations c ON c.jid=? WHERE m.jid=? AND m.id=? AND ((kind='text' AND length(cast(m.body AS blob)) BETWEEN 1 AND 65536) OR (kind IN ('photo','video','audio','file','sticker') AND length(media) BETWEEN 1 AND ?)) AND NOT EXISTS(SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)", review.to.String(), review.from, review.id, maxEnvelope).Scan(&raw, &kind, &name)
	if err != nil || thumbnailRevision(raw) != review.revision {
		return nil, invalid
	}
	digest := sha256.Sum256(raw)
	if initial {
		review.name, review.kind, review.digest = name, kind, digest
	} else if review.name != name || review.kind != kind || review.digest != digest {
		return nil, invalid
	}
	if kind == "text" {
		if strings.TrimSpace(string(raw)) == "" {
			return nil, invalid
		}
		return &forwardSource{meta: request{Text: string(raw)}}, nil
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
		if row["canSave"] != true || row["canForward"] != true {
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
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID || !forwardJID.MatchString(r.JID) || !forwardJID.MatchString(r.Before) {
		return nil, invalid
	}
	refs := r.ForwardItems
	if refs == nil {
		refs = []forwardRef{{r.ID, r.Revision}}
	} else if len(refs) < 2 || r.ID != "" || r.Revision != "" {
		return nil, invalid
	}
	batch := &forwardBatch{ticket: rand.Text(), expires: time.Now().Add(5 * time.Minute)}
	seen := map[string]bool{}
	items := make([]object, 0, len(refs))
	var total int
	for i, ref := range refs {
		if ref.ID == "" || ref.Revision == "" || seen[ref.ID] {
			return nil, invalid
		}
		seen[ref.ID] = true
		review := mediaReview{to: j, from: r.Before, id: ref.ID, revision: ref.Revision}
		f, err := s.reviewedSource(ctx, &review, true)
		if err != nil || i > 0 && review.name != batch.items[0].name {
			if len(refs) > 1 {
				return object{"error": "changed", "failed": i + 1, "sent": 0}, nil
			}
			return nil, invalid
		}
		batch.items = append(batch.items, review)
		label := review.kind
		if f.ptt {
			label = "voice message"
		}
		if f.meta.Filename != "" {
			label = f.meta.Filename
		}
		total += len(label) + len(f.meta.Text)
		// Prevent a single review from allocating an unbounded native dialog.
		// This bounds the approval text only, never the forwarded media.
		if total > 1<<20 {
			return object{"error": "reviewSize"}, nil
		}
		items = append(items, object{"item": label, "caption": f.meta.Text})
	}
	s.forward.Lock()
	defer s.forward.Unlock()
	if s.forward.busy {
		return object{"error": "busy"}, nil
	}
	s.forward.pending = batch
	name := strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) || unicode.Is(unicode.Zl, r) || unicode.Is(unicode.Zp, r) {
			return -1
		}
		return r
	}, batch.items[0].name)
	snapshot := object{"id": batch.ticket, "jid": j.String(), "name": name}
	if len(items) > 1 {
		snapshot["items"] = items
	} else {
		snapshot["item"], snapshot["caption"] = items[0]["item"], items[0]["caption"]
	}
	return snapshot, nil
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
	batch := state.pending
	if batch == nil || batch.ticket != r.ID || time.Now().After(batch.expires) || state.busy {
		state.Unlock()
		return nil, invalid
	}
	state.pending, state.busy = nil, true
	state.Unlock()
	defer func() { state.Lock(); state.busy = false; state.Unlock() }()
	if len(batch.items) == 1 {
		return s.forwardItem(ctx, &batch.items[0], c), nil
	}
	// Validate the entire approved selection before any send. Revalidate each
	// item again at its turn to catch hides, edits and revocations mid-flight.
	for i := range batch.items {
		if _, err := s.reviewedSource(ctx, &batch.items[i], false); err != nil {
			return object{"error": "changed", "sent": 0, "failed": i + 1}, nil
		}
	}
	cached := true
	for i := range batch.items {
		result := s.forwardItem(ctx, &batch.items[i], c)
		if result["error"] != nil {
			result["sent"], result["failed"], result["cached"] = i, i+1, cached
			return result, nil
		}
		cached = cached && result["cached"] == true
	}
	return object{"sent": len(batch.items), "cached": cached}, nil
}

// Each step releases its own spool before starting the next one. A failed
// or ambiguous send terminates the consumed ticket without any retry.
func (s *session) forwardItem(ctx context.Context, review *mediaReview, c forwardClient) object {
	if !c.IsLoggedIn() {
		return object{"error": "offline"}
	}
	f, err := s.reviewedSource(ctx, review, false)
	if err != nil {
		return object{"error": "changed"}
	}
	if review.kind == "text" {
		m, _, err := s.outgoing(ctx, review.to, request{Flag: true, Text: f.meta.Text})
		if err != nil {
			return object{"error": "changed"}
		}
		return s.sendReviewed(ctx, c, review.to, m)
	}
	failed := object{"error": "transfer"}
	plain, err := newUploadFile(s.uploads.dir)
	if err != nil {
		return failed
	}
	defer plain.Close()
	size := int64(f.GetFileLength())
	download := context.WithValue(ctx, mediaBudget{}, size+32)
	if err = c.DownloadToFile(download, f.playbackMedia, noteFile{plain, &noteClip{ctx: download}}); err != nil {
		return object{"error": previewStatus(err)}
	}
	if !f.valid(ctx, plain, review.kind) {
		return object{"error": "format"}
	}
	if _, err = s.reviewedSource(ctx, review, false); err != nil {
		return object{"error": "changed"}
	}
	encrypted, err := newUploadFile(s.uploads.dir)
	if err != nil {
		return failed
	}
	defer encrypted.Close()
	u, err := c.UploadReader(ctx, io.NewSectionReader(plain, 0, size), encrypted, f.typ)
	if err != nil || u.FileLength != f.GetFileLength() || !bytes.Equal(u.FileSHA256, f.GetFileSHA256()) || len(u.MediaKey) != 32 || bytes.Equal(u.MediaKey, f.GetMediaKey()) || len(u.FileEncSHA256) != 32 {
		return failed
	}
	if _, err = s.reviewedSource(ctx, review, false); err != nil {
		return object{"error": "changed"}
	}
	m := f.message(review.kind, u)
	return s.sendReviewed(ctx, c, review.to, m)
}
func (s *session) sendReviewed(ctx context.Context, c forwardClient, to types.JID, m *e2e.Message) object {
	res, err := s.sendWithReceipts(ctx, c, to, m)
	if err != nil {
		return object{"error": "uncertain"}
	}
	body, k := content(m)
	var raw []byte
	if k != "text" {
		raw, err = proto.Marshal(m)
	}
	if err == nil {
		err = s.save(to.String(), res.ID, res.Timestamp.Unix(), true, "", body, k, raw, false)
	}
	s.rev.Add(1)
	return object{"id": res.ID, "at": res.Timestamp.UnixMilli(), "cached": err == nil}
}
