package whatsapp

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/proto/waMmsRetry"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

const (
	maxPhotoBytes  = 3 << 20
	fullMediaLimit = 8 << 20
	previewLimit   = 256 << 10
	previewEdge    = 2048
	maxEnvelope    = 1 << 20
)

// Width and height describe the source, not its tiny inline thumbnail. A thread
// can reserve the right space before the visible rows request their previews.
func mediaFields(m *e2e.Message, row object) []byte {
	var width, height, seconds uint32
	var caption string
	var thumb []byte
	if _, mime := playbackSource(m, "openVisual"); mime != "" {
		row["streamMedia"] = true
	}
	switch {
	case m.DocumentMessage != nil:
		d := m.DocumentMessage
		caption, thumb = d.GetCaption(), d.GetJPEGThumbnail()
		documentFields(d, row)
		row["docThumb"] = previewMIME(thumb) != "" || hasRemoteThumbnail(d)
	case m.ImageMessage != nil:
		i := m.ImageMessage
		width, height, caption, thumb = i.GetWidth(), i.GetHeight(), i.GetCaption(), i.GetJPEGThumbnail()
	case m.VideoMessage != nil:
		v := m.VideoMessage
		width, height, seconds, caption, thumb = v.GetWidth(), v.GetHeight(), v.GetSeconds(), v.GetCaption(), v.GetJPEGThumbnail()
	case m.AudioMessage != nil:
		seconds = m.AudioMessage.GetSeconds()
		row["fileAudio"] = !m.AudioMessage.GetPTT()
		// Send at most one small amplitude envelope to the UI. Do not
		// decode or download audio to paint rows in the conversation.
		if peaks := m.AudioMessage.GetWaveform(); len(peaks) != 0 {
			if len(peaks) > 64 {
				bins := make([]byte, 64)
				for i, v := range peaks {
					j := int(int64(i) * 64 / int64(len(peaks)))
					if v > bins[j] {
						bins[j] = v
					}
				}
				peaks = bins
			}
			row["waveform"] = peaks
		}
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
	if envelope.msg != nil {
		restoreMediaPath(envelope.msg)
	}
	return envelope.msg, ""
}

func validMediaPath(ref string) bool {
	return len(ref) > 1 && len(ref) <= 8192 && ref[0] == '/' && ref[1] != '/' && !strings.ContainsAny(ref, "\r\n#\\")
}

// Some history records carry the encrypted media URL without a direct path.
// Only extract a path. The transport always selects its own WhatsApp host,
// and the original media key and both hashes are still required.
func restoreMediaPath(m *e2e.Message) {
	src, ref := mediaRef(m)
	if src == nil || src.GetDirectPath() != "" || len(src.GetMediaKey()) != 32 || len(src.GetFileSHA256()) != 32 || len(src.GetFileEncSHA256()) != 32 {
		return
	}
	raw := src.GetURL()
	if len(raw) == 0 || len(raw) > 8192 {
		return
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Fragment != "" || !strings.HasSuffix(strings.ToLower(u.Host), ".whatsapp.net") ||
		!strings.HasSuffix(u.Path, ".enc") || !validMediaPath(u.RequestURI()) {
		return
	}
	*ref = proto.String(u.RequestURI())
}

func (s *session) storedMedia(ctx context.Context, r request) (*e2e.Message, error) {
	var raw []byte
	if r.ID == "" || r.JID == "" || s.db.QueryRowContext(ctx, "SELECT media FROM messages m WHERE jid=? AND id=? AND NOT EXISTS(SELECT 1 FROM post_flags p WHERE p.jid=m.jid AND p.id=m.id AND p.hidden=1) AND kind IN ('photo','video','audio','sticker','file') AND length(media) BETWEEN 1 AND ?", r.JID, r.ID, maxEnvelope).Scan(&raw) != nil {
		return nil, invalid
	}
	if r.Op == "openVisual" && r.Before != "" && thumbnailRevision(raw) != r.Before {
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
func webpSize(b []byte) (int, int) { return webpCanvas(b, int64(len(b))) }
func webpCanvas(b []byte, length int64) (int, int) {
	if len(b) < 30 || string(b[:4]) != "RIFF" || string(b[8:12]) != "WEBP" || int64(binary.LittleEndian.Uint32(b[4:8])) != length-8 {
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

// A later history chunk can fill in the missing thumbnail or download path
// for an already-present message. A thinner duplicate cannot remove either.
func improvesPreview(previous, raw []byte) bool {
	if bytes.Equal(previous, raw) {
		return false
	}
	a, private := decodeMedia(previous)
	b, _ := decodeMedia(raw)
	if private != "" || b == nil {
		return false
	}
	if a == nil {
		return true
	}
	fields := func(m *e2e.Message) int {
		flags := 0
		row := object{}
		if previewMIME(mediaFields(m, row)) != "" {
			flags |= 1
		}
		if hasRemoteThumbnail(m.GetImageMessage()) || hasRemoteThumbnail(m.GetVideoMessage()) || hasRemoteThumbnail(m.GetDocumentMessage()) {
			flags |= 2
		}
		if src, _ := mediaRef(m); src != nil && validMediaPath(src.GetDirectPath()) {
			flags |= 4
		}
		if _, mime := playbackSource(m, "openAudio"); mime != "" || row["streamMedia"] == true || row["canSave"] == true {
			flags |= 8
		}
		return flags
	}
	old, next := fields(a), fields(b)
	return next != old && next&old == old
}

func thumbnailRevision(raw []byte) string {
	hash := sha256.Sum256(raw)
	return hex.EncodeToString(hash[:8])
}

// The standard download path validates the encrypted and plaintext digests.
// Limit the upstream read as well as the decoded result. A peer's declared
// size alone cannot bound memory use. Leave unrelated sync requests intact.
type mediaBudget struct{}
type mediaTransport struct{ base http.RoundTripper }

func withMediaLimit(ctx context.Context, limit int) context.Context {
	// The library also reads up to a block of padding and the media tag.
	return context.WithValue(ctx, mediaBudget{}, int64(limit+32))
}
func (t mediaTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	res, err := t.base.RoundTrip(req)
	limit, _ := req.Context().Value(mediaBudget{}).(int64)
	if err != nil || limit == 0 {
		return res, err
	}
	if res.ContentLength > limit {
		res.Body.Close()
		return nil, invalid
	}
	res.Body = struct {
		io.Reader
		io.Closer
	}{io.LimitReader(res.Body, limit), res.Body}
	return res, nil
}
func previewHTTPClient() *http.Client {
	return &http.Client{Transport: mediaTransport{http.DefaultTransport}}
}

type previewProvider interface {
	IsLoggedIn() bool
	Download(context.Context, wa.DownloadableMessage) ([]byte, error)
	DownloadMediaWithPath(context.Context, string, []byte, []byte, []byte, wa.MediaType, string, bool) ([]byte, error)
}

func hasRemoteThumbnail(ref wa.DownloadableThumbnail) bool {
	return validMediaPath(ref.GetThumbnailDirectPath()) && len(ref.GetThumbnailEncSHA256()) == 32 && len(ref.GetThumbnailSHA256()) == 32 && len(ref.GetMediaKey()) == 32
}

// WhatsApp may send document, image or video thumbnails separately from the original.
// The pinned client's DownloadThumbnail only recognizes link previews. Use
// its authenticated media API with each thumbnail's own path and digests.
func remoteThumbnail(ctx context.Context, c previewProvider, m *e2e.Message) ([]byte, error) {
	var ref wa.DownloadableThumbnail
	var keyType wa.MediaType
	var media string
	switch {
	case m.DocumentMessage != nil:
		ref, keyType, media = m.DocumentMessage, "WhatsApp Document Thumbnail Keys", "thumbnail-document"
	case m.ImageMessage != nil:
		ref, keyType, media = m.ImageMessage, "WhatsApp Image Thumbnail Keys", "thumbnail-image"
	case m.VideoMessage != nil:
		ref, keyType, media = m.VideoMessage, "WhatsApp Video Thumbnail Keys", "thumbnail-video"
	default:
		return nil, nil
	}
	path := ref.GetThumbnailDirectPath()
	if !hasRemoteThumbnail(ref) {
		return nil, nil
	}
	thumb, cancel := context.WithTimeout(withMediaLimit(ctx, previewLimit), 3500*time.Millisecond)
	defer cancel()
	return c.DownloadMediaWithPath(thumb, path, ref.GetThumbnailEncSHA256(), ref.GetThumbnailSHA256(), ref.GetMediaKey(), keyType, media, false)
}

// Downsample an ordinary JPEG in memory when the sender provided only the
// photo. Cap dimensions, pixel count and transfer bytes before decoding.
func photoPreview(data []byte) []byte {
	if len(data) > maxPhotoBytes {
		return nil
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		if previewMIME(data) != "" {
			return data
		}
		return nil
	}
	w, h := cfg.Width, cfg.Height
	if w < 1 || h < 1 || w > 6000 || h > 6000 || w*h > 9600000 {
		return nil
	}
	if len(data) <= previewLimit && w <= 640 && h <= 640 {
		return data
	}
	src, err := jpeg.Decode(bytes.NewReader(data))
	if err != nil {
		return nil
	}
	edge := max(640, w, h)
	dst := image.NewRGBA(image.Rect(0, 0, max(1, w*640/edge), max(1, h*640/edge)))
	for y := 0; y < dst.Rect.Dy(); y++ {
		for x := 0; x < dst.Rect.Dx(); x++ {
			dst.Set(x, y, src.At(x*w/dst.Rect.Dx(), y*h/dst.Rect.Dy()))
		}
	}
	var b bytes.Buffer
	if jpeg.Encode(&b, dst, &jpeg.Options{Quality: 78}) != nil || b.Len() > previewLimit {
		return nil
	}
	return b.Bytes()
}
func previewStatus(err error) string {
	switch {
	case err == nil:
		return "missing"
	case errors.Is(err, wa.ErrMediaDownloadFailedWith403), errors.Is(err, wa.ErrMediaDownloadFailedWith404), errors.Is(err, wa.ErrMediaDownloadFailedWith410):
		return "expired"
	default:
		return "retry"
	}
}
func makePreview(ctx context.Context, c previewProvider, m *e2e.Message) object {
	out := object{}
	set := func(b []byte, source string) bool {
		mime := previewMIME(b)
		if mime == "" {
			return false
		}
		out["bytes"], out["mime"], out["source"] = b, mime, source
		return true
	}
	if set(mediaFields(m, out), "embedded") {
		return out
	}
	if !c.IsLoggedIn() {
		out["status"] = "offline"
		return out
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	b, err := remoteThumbnail(ctx, c, m)
	if err == nil && set(b, "thumbnail") {
		return out
	}
	switch {
	case m.ImageMessage != nil:
		i := m.ImageMessage
		if i.GetFileLength() > maxPhotoBytes {
			out["status"] = "too_large"
			return out
		}
		if i.GetFileLength() > 0 && strings.HasPrefix(i.GetDirectPath(), "/") {
			b, err = c.Download(withMediaLimit(ctx, maxPhotoBytes), i)
			if err == nil && set(photoPreview(b), "photo") {
				return out
			}
		}
	case m.VideoMessage != nil:
		v := m.VideoMessage
		if v.GetFileLength() > fullMediaLimit {
			out["status"] = "too_large"
			return out
		}
		if v.GetFileLength() > 0 && strings.HasPrefix(v.GetDirectPath(), "/") {
			out["canFrame"] = true
		}
	case m.StickerMessage != nil:
		st := m.StickerMessage
		// Some animated stickers carry the original WebP without a PNG thumb.
		const stickerPreview = 512 << 10
		if !st.GetIsLottie() && st.GetFileLength() > 0 && st.GetFileLength() <= stickerPreview {
			b, err = c.Download(withMediaLimit(ctx, stickerPreview), st)
			if w, h := webpSize(b); err == nil && len(b) > previewLimit && len(b) <= stickerPreview && w > 0 && h > 0 && w <= 512 && h <= 512 {
				out["bytes"], out["mime"], out["source"] = b, "image/webp", "sticker"
				return out
			}
			if err == nil && set(b, "sticker") {
				return out
			}
		}
	}
	out["status"] = previewStatus(err)
	return out
}
func (s *session) preview(ctx context.Context, r request) (object, error) {
	m, err := s.storedMedia(ctx, r)
	if err != nil {
		return nil, err
	}
	return makePreview(ctx, s.client, m), nil
}

type mediaReference interface {
	wa.DownloadableMessage
	GetURL() string
}

func mediaRef(m *e2e.Message) (mediaReference, **string) {
	switch {
	case m.DocumentMessage != nil:
		return m.DocumentMessage, &m.DocumentMessage.DirectPath
	case m.ImageMessage != nil:
		return m.ImageMessage, &m.ImageMessage.DirectPath
	case m.VideoMessage != nil:
		return m.VideoMessage, &m.VideoMessage.DirectPath
	case m.AudioMessage != nil:
		return m.AudioMessage, &m.AudioMessage.DirectPath
	case m.StickerMessage != nil:
		return m.StickerMessage, &m.StickerMessage.DirectPath
	}
	return nil, nil
}

// Only an explicit recovery action asks the linked primary phone for a
// refreshed media path. Background previews never emit retry receipts.
func (s *session) recoverMedia(ctx context.Context, r request) (object, error) {
	missing := object{"status": "missing"}
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID {
		return missing, nil
	}
	m, err := s.storedMedia(ctx, r)
	if err != nil {
		return missing, nil
	}
	src, _ := mediaRef(m)
	selected, err := s.selected(ctx, j, r.ID)
	if err != nil || src == nil || len(src.GetMediaKey()) != 32 {
		return missing, nil
	}
	author := selected.sender
	if selected.mine && s.client.Store.ID != nil {
		author = s.client.Store.ID.ToNonAD()
	}
	if author.IsEmpty() {
		return missing, nil
	}
	if !s.client.IsLoggedIn() {
		return object{"status": "offline"}, nil
	}
	info := types.MessageInfo{ID: r.ID, MessageSource: types.MessageSource{Chat: j, Sender: author, IsFromMe: selected.mine, IsGroup: j.Server == types.GroupServer}}
	if err = s.client.SendMediaRetryReceipt(ctx, &info, src.GetMediaKey()); err != nil {
		return object{"status": "retry"}, nil
	}
	return object{"requested": true}, nil
}

func (s *session) mediaRenewed(evt *events.MediaRetry) {
	j := s.address(evt.ChatID)
	if !supported(j) || evt.Error != nil || len(evt.IV) != 12 {
		return
	}
	r := request{JID: j.String(), ID: evt.MessageID}
	m, err := s.storedMedia(s.ctx, r)
	if err != nil {
		return
	}
	src, _ := mediaRef(m)
	if src == nil || len(src.GetMediaKey()) != 32 {
		return
	}
	data, err := wa.DecryptMediaRetryNotification(evt, src.GetMediaKey())
	if err != nil || data.GetResult() != waMmsRetry.MediaRetryNotification_SUCCESS {
		return
	}
	if data.GetStanzaID() != "" && data.GetStanzaID() != r.ID {
		return
	}
	s.replaceMediaPath(r, m, data.GetDirectPath())
}
func (s *session) replaceMediaPath(r request, m *e2e.Message, newPath string) {
	if !validMediaPath(newPath) {
		return
	}
	_, path := mediaRef(m)
	if path == nil {
		return
	}
	// Compare against the original wire bytes, even when history used a
	// caption wrapper or lacked a direct path.
	var old []byte
	if s.db.QueryRowContext(s.ctx, "SELECT media FROM messages WHERE jid=? AND id=? AND length(media) BETWEEN 1 AND ?", r.JID, r.ID, maxEnvelope).Scan(&old) != nil {
		return
	}
	if current, _ := decodeMedia(old); !proto.Equal(current, m) {
		return
	}
	*path = proto.String(newPath)
	raw, err := proto.Marshal(m)
	if err != nil || len(raw) > maxEnvelope {
		return
	}
	// An edit, privacy change or revoke while waiting invalidates the update.
	res, err := s.db.ExecContext(s.ctx, `UPDATE messages SET media=? WHERE jid=? AND id=? AND media=? AND kind IN ('photo','video','audio','sticker','file')
 AND NOT EXISTS(SELECT 1 FROM post_flags f WHERE f.jid=messages.jid AND f.id=messages.id AND f.hidden=1)`, raw, r.JID, r.ID, old)
	if err == nil {
		if n, _ := res.RowsAffected(); n == 1 {
			s.rev.Add(1)
		}
	}
}
