package whatsapp

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image/jpeg"
	"io"
	"os"
	"path"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

// The host limits each JSON request to 100 kB. Parts are staged locally,
// in order, for exactly one recipient and transfer. Only the host-confirmed
// upload operation can invoke the network. No file names are used as paths.
const uploadPartBytes = 60 << 10

type uploadSpec struct {
	LocalAlbum               *localAlbum
	Transfer, Filename, MIME string
	Size, Cursor             int64
	Seconds, Width, Height   uint32
	Thumbnail, Waveform      []byte
	PTV                      bool
}

type uploadBuffer struct {
	mu     sync.Mutex
	dir    string
	active *pendingFile
}

type pendingFile struct {
	token, jid, mime string
	size, written    int64
	visualOnce       bool
	spool            *os.File
	expiry           *time.Timer
}

func (f *pendingFile) close() {
	f.spool.Close()
}

func (u *uploadBuffer) discard() {
	if u.active != nil {
		u.active.expiry.Stop()
		u.active.close()
		u.active = nil
	}
}

func (r request) visualOnceMedia() bool {
	return r.Flag && (r.MIME == "image/jpeg" || r.MIME == "video/mp4") && !r.PTV && r.LocalAlbum == nil
}

// Only accept the host-confirmed final request. Mixed-case aliases must
// not change the operation, destination or privacy of the reviewed item.
func exactVisualApproval(data []byte, r request) bool {
	var wire map[string]json.RawMessage
	if !r.visualOnceMedia() || r.Phase != "confirmed" || json.Unmarshal(data, &wire) != nil {
		return false
	}
	for k := range wire {
		switch k {
		case "op", "phase", "jid", "id", "name", "flag", "text", "filename", "mime", "width", "height", "seconds", "size", "transfer":
		default:
			return false
		}
	}
	return true
}

func (u *uploadBuffer) stage(r request) (*pendingFile, error) {
	if len(r.Transfer) != 36 || r.JID == "" {
		return nil, invalid
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	f := u.active
	offset := int64(r.Offset)
	if r.Cursor != 0 {
		offset = r.Cursor
	}
	// Separate bridge operations keep older hosts from treating a
	// one-time attachment as a normal file, even if optional fields vanish.
	visualOnce := r.Op == "uploadVisualPart" || r.Op == "uploadVisualOnce"
	if visualOnce && !r.visualOnceMedia() {
		return nil, invalid
	}
	if r.Op == "uploadVisualOnce" && r.Phase != "confirmed" {
		return nil, invalid
	}
	part := r.Op == "uploadPart" || r.Op == "uploadVisualPart"
	if part && offset == 0 {
		if r.Size < 1 || f != nil && r.Transfer == f.token {
			return nil, invalid
		}
		u.discard()
		staged, err := newUploadFile(u.dir)
		if err != nil {
			return nil, err
		}
		f = &pendingFile{token: r.Transfer, jid: r.JID, mime: r.MIME, size: r.Size, spool: staged, visualOnce: visualOnce}
		f.expiry = time.AfterFunc(3*time.Minute, func() {
			u.mu.Lock()
			defer u.mu.Unlock()
			if u.active == f {
				u.discard()
			}
		})
		u.active = f
	}
	if f == nil || f.token != r.Transfer || f.jid != r.JID {
		return nil, invalid
	}
	if r.Op == "uploadCancel" {
		u.discard()
		return nil, nil
	}
	if f.size != r.Size || r.MIME != f.mime || f.visualOnce != visualOnce {
		return nil, invalid
	}
	if r.Op == "upload" || r.Op == "uploadVisualOnce" {
		if f.written != r.Size {
			return nil, invalid
		}
		f.expiry.Stop()
		u.active = nil
		return f, nil
	}
	if !part || offset != f.written || len(r.Text) > 81920 {
		return nil, invalid
	}
	data, err := base64.StdEncoding.Strict().DecodeString(r.Text)
	if err != nil || len(data) == 0 || int64(len(data)) != min(uploadPartBytes, r.Size-offset) {
		return nil, invalid
	}
	if _, err = f.spool.Write(data); err != nil {
		u.discard()
		return nil, err
	}
	f.written += int64(len(data))
	// Reap abandoned transfers only. A moving stream has no duration limit.
	f.expiry.Reset(3 * time.Minute)
	return nil, nil
}

func validFilename(name string) bool {
	return len(name) > 0 && len(name) <= 255 && name == strings.TrimSpace(name) && name != "." && name != ".." &&
		!strings.ContainsAny(name, "/\\") && strings.IndexFunc(name, func(r rune) bool { return unicode.IsControl(r) || unicode.In(r, unicode.Cf) }) < 0
}

func uploadKind(r request, data []byte) (wa.MediaType, error) {
	return readerKind(context.Background(), r, bytes.NewReader(data))
}

// The untrusted size from the picker never becomes an allocation. Only a
// small header or UTF-8 window is examined before the encrypted upload.
func readerKind(ctx context.Context, r request, source io.Reader) (wa.MediaType, error) {
	if !validFilename(r.Filename) || !utf8.ValidString(r.Text) || len(r.Text) > 8192 || utf8.RuneCountInString(r.Text) > 1024 {
		return "", invalid
	}
	if r.PTV && (r.MIME != "video/mp4" || r.Width != r.Height || r.Text != "") {
		return "", invalid
	}
	if r.Op == "uploadVisualOnce" {
		if !r.visualOnceMedia() {
			return "", invalid
		}
	} else if r.Flag && !recordedVoice(r.MIME) {
		return "", invalid
	}
	if len(r.Thumbnail) > 0 {
		cfg, err := jpeg.DecodeConfig(bytes.NewReader(r.Thumbnail))
		if len(r.Thumbnail) > 32768 || err != nil || cfg.Width > 320 || cfg.Height > 320 {
			return "", invalid
		}
	}
	if r.Width > 16384 || r.Height > 16384 {
		return "", invalid
	}
	ext := strings.ToLower(path.Ext(r.Filename))
	var header [13]byte
	if r.MIME == "video/mp4" || r.MIME == "application/pdf" || strings.HasPrefix(r.MIME, "application/vnd.openxmlformats-") {
		n, _ := io.ReadFull(source, header[:])
		if n < 4 {
			return "", invalid
		}
	}
	switch r.MIME {
	case "image/jpeg":
		cfg, err := jpeg.DecodeConfig(source)
		if err == nil && uint32(cfg.Width) == r.Width && uint32(cfg.Height) == r.Height && int64(cfg.Width)*int64(cfg.Height) <= 16000000 {
			return wa.MediaImage, nil
		}
	case "video/mp4":
		if string(header[4:8]) == "ftyp" && r.Width > 0 && r.Height > 0 && r.Seconds > 0 {
			return wa.MediaVideo, nil
		}
	case "audio/mpeg", "audio/mp4", "audio/wav", "audio/aac":
		if r.Seconds == 0 || r.Text != "" || len(r.Waveform) > 0 || len(r.Thumbnail) > 0 || !audioFileHeader(r.MIME, ext, source) {
			return "", invalid
		}
		return wa.MediaAudio, nil
	case "audio/webm", "audio/ogg":
		if r.Text == "" && r.Seconds > 0 && len(r.Waveform) <= 64 && len(r.Thumbnail) == 0 {
			return wa.MediaAudio, nil
		}
	case "application/pdf":
		if ext == ".pdf" && bytes.HasPrefix(header[:], []byte("%PDF-")) {
			return wa.MediaDocument, nil
		}
	case "text/plain", "text/csv":
		if ((r.MIME == "text/plain" && ext == ".txt") || (r.MIME == "text/csv" && ext == ".csv")) && validText(ctx, source) {
			return wa.MediaDocument, nil
		}
	case "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
		"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		"application/vnd.openxmlformats-officedocument.presentationml.presentation":
		suffix := map[string]string{".docx": "wordprocessingml.document", ".xlsx": "spreadsheetml.sheet", ".pptx": "presentationml.presentation"}[ext]
		if suffix != "" &&
			strings.HasSuffix(r.MIME, suffix) && bytes.HasPrefix(header[:], []byte("PK\x03\x04")) {
			return wa.MediaDocument, nil
		}
	}
	return "", invalid
}

func recordedVoice(mime string) bool {
	return mime == "audio/webm" || mime == "audio/ogg"
}

// Validate the file format independently of the name supplied by the picker.
// File audio remains ordinary audio. Only recordings become PTT messages.
func audioFileHeader(mime, ext string, source io.Reader) bool {
	var h [12]byte
	if _, err := io.ReadFull(source, h[:]); err != nil {
		return false
	}
	switch mime {
	case "audio/mpeg":
		return ext == ".mp3" && (string(h[:3]) == "ID3" || h[0] == 0xff && h[1]&0xe6 == 0xe2)
	case "audio/mp4":
		return ext == ".m4a" && string(h[4:8]) == "ftyp"
	case "audio/wav":
		return ext == ".wav" && string(h[:4]) == "RIFF" && string(h[8:12]) == "WAVE"
	case "audio/aac":
		return ext == ".aac" && h[0] == 0xff && h[1]&0xf6 == 0xf0
	}
	return false
}

// Retain an incomplete code point at the boundary, not the whole document.
func validText(ctx context.Context, src io.Reader) bool {
	buf := make([]byte, 64<<10)
	held := 0
	for ctx.Err() == nil {
		n, err := io.ReadFull(src, buf[held:])
		end := held + n
		if bytes.IndexByte(buf[:end], 0) >= 0 {
			return false
		}
		if err == io.EOF || err == io.ErrUnexpectedEOF {
			return utf8.Valid(buf[:end])
		}
		if err != nil {
			return false
		}
		split := end - 1
		for split > 0 && end-split < utf8.UTFMax && !utf8.RuneStart(buf[split]) {
			split--
		}
		if utf8.FullRune(buf[split:end]) {
			split = end
		}
		if !utf8.Valid(buf[:split]) {
			return false
		}
		held = copy(buf, buf[split:end])
	}
	return false
}

type mediaSender interface {
	IsLoggedIn() bool
	UploadReader(context.Context, io.Reader, io.ReadWriteSeeker, wa.MediaType) (wa.UploadResponse, error)
	SendMessage(context.Context, types.JID, *e2e.Message, ...wa.SendRequestExtra) (wa.SendResponse, error)
}

func uploadedMessage(kind wa.MediaType, r request, u wa.UploadResponse, reply *e2e.ContextInfo) *e2e.Message {
	stamp := proto.Int64(time.Now().Unix())
	m := &e2e.Message{}
	switch kind {
	case wa.MediaImage:
		m.ImageMessage = &e2e.ImageMessage{
			URL: &u.URL, DirectPath: &u.DirectPath, MediaKey: u.MediaKey, FileEncSHA256: u.FileEncSHA256, FileSHA256: u.FileSHA256, FileLength: &u.FileLength,
			MediaKeyTimestamp: stamp, Mimetype: &r.MIME, Width: &r.Width, Height: &r.Height, Caption: &r.Text, JPEGThumbnail: r.Thumbnail, ContextInfo: reply,
		}
	case wa.MediaVideo:
		m.VideoMessage = &e2e.VideoMessage{
			URL: &u.URL, DirectPath: &u.DirectPath, MediaKey: u.MediaKey, FileEncSHA256: u.FileEncSHA256, FileSHA256: u.FileSHA256, FileLength: &u.FileLength,
			MediaKeyTimestamp: stamp, Mimetype: &r.MIME, Width: &r.Width, Height: &r.Height, Caption: &r.Text, JPEGThumbnail: r.Thumbnail, Seconds: &r.Seconds, ContextInfo: reply,
		}
		if r.PTV {
			m.PtvMessage, m.VideoMessage = m.VideoMessage, nil
		}
	case wa.MediaDocument:
		m.DocumentMessage = &e2e.DocumentMessage{
			URL: &u.URL, DirectPath: &u.DirectPath, MediaKey: u.MediaKey, FileEncSHA256: u.FileEncSHA256, FileSHA256: u.FileSHA256, FileLength: &u.FileLength,
			MediaKeyTimestamp: stamp, Mimetype: &r.MIME, FileName: &r.Filename, Title: &r.Filename, Caption: &r.Text, ContextInfo: reply,
		}
	case wa.MediaAudio:
		voice := recordedVoice(r.MIME)
		if voice {
			r.MIME = "audio/ogg; codecs=opus"
		}
		m.AudioMessage = &e2e.AudioMessage{
			URL: &u.URL, DirectPath: &u.DirectPath, MediaKey: u.MediaKey, FileEncSHA256: u.FileEncSHA256, FileSHA256: u.FileSHA256, FileLength: &u.FileLength,
			MediaKeyTimestamp: stamp, Mimetype: &r.MIME, Seconds: &r.Seconds, PTT: proto.Bool(voice), Waveform: r.Waveform, ContextInfo: reply,
		}
		if r.Flag {
			m.AudioMessage.ViewOnce = proto.Bool(true)
			return &e2e.Message{ViewOnceMessageV2Extension: &e2e.FutureProofMessage{Message: m}}
		}
	}
	if r.Op == "uploadVisualOnce" {
		switch {
		case m.ImageMessage != nil:
			m.ImageMessage.ViewOnce = proto.Bool(true)
			m.ImageMessage.JPEGThumbnail = nil
		case m.VideoMessage != nil:
			m.VideoMessage.ViewOnce = proto.Bool(true)
			m.VideoMessage.JPEGThumbnail = nil
		default:
			return nil
		}
		return &e2e.Message{ViewOnceMessageV2: &e2e.FutureProofMessage{Message: m}}
	}
	return m
}

func (s *session) uploadAction(ctx context.Context, r request) (object, error) {
	return s.uploadWith(ctx, r, s.client)
}

func (s *session) uploadWith(ctx context.Context, r request, c mediaSender) (object, error) {
	file, err := s.uploads.stage(r)
	if err != nil {
		return nil, err
	}
	if r.Op != "upload" && r.Op != "uploadVisualOnce" {
		return object{"staged": true}, nil
	}
	defer file.close()
	if !c.IsLoggedIn() {
		return object{"error": "offline"}, nil
	}
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.String() != r.JID {
		return nil, invalid
	}
	var exists int
	if s.db.QueryRowContext(ctx, "SELECT 1 FROM conversations WHERE jid=?", r.JID).Scan(&exists) != nil {
		return nil, invalid
	}
	kind, err := readerKind(ctx, r, io.NewSectionReader(file.spool, 0, file.written))
	if err != nil {
		return object{"error": "format"}, nil
	}
	var reply *e2e.ContextInfo
	var quoted string
	if r.ID != "" {
		q, label, e := s.outgoing(ctx, j, r)
		if e != nil {
			return object{"error": "quote"}, nil
		}
		reply = q.GetExtendedTextMessage().GetContextInfo()
		quoted = label
	}
	var u wa.UploadResponse
	if kind == wa.MediaAudio && recordedVoice(r.MIME) {
		u, err = uploadVoice(ctx, c, file.spool, s.uploads.dir, r.MIME)
		if errors.Is(err, invalid) {
			return object{"error": "format"}, nil
		}
	} else {
		encrypted, e := newUploadFile(s.uploads.dir)
		if e != nil {
			return object{"error": "transfer"}, nil
		}
		defer encrypted.Close()
		u, err = c.UploadReader(ctx, io.NewSectionReader(file.spool, 0, file.written), encrypted, kind)
	}
	if err != nil {
		return object{"error": "transfer"}, nil
	}
	m := uploadedMessage(kind, r, u, reply)
	if m == nil {
		return nil, invalid
	}
	res, err := s.sendWithReceipts(ctx, c, j, m)
	if err != nil {
		// No automatic retry. The recipient may have received the message before
		// connectivity was lost. Keep this distinct from an upload-only failure.
		return object{"error": "uncertain"}, nil
	}
	body, k := content(m)
	var raw []byte
	if r.Flag {
		body, k, quoted = privateLabel("once"), "once", ""
	} else {
		raw, _ = proto.Marshal(cachedGalleryItem(m, r.LocalAlbum))
	}
	err = s.save(r.JID, res.ID, res.Timestamp.Unix(), true, "", body, k, raw, false)
	if err == nil && quoted != "" {
		err = s.saveSentQuote(r.JID, res.ID, r.ID, quoted)
	}
	s.rev.Add(1)
	return object{"id": res.ID, "at": res.Timestamp.UnixMilli(), "cached": err == nil}, nil
}
