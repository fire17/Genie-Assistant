package whatsapp

import (
	"bytes"
	"context"
	"crypto/sha256"
	"io"
	"math"
	"path"
	"strings"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
)

const textPreviewLimit = 64 << 10

// Only these formats can go through the document sender. Incoming documents
// have a separate, user-initiated download path.
var documentTypes = map[string]string{
	"application/pdf": ".pdf",
	"text/plain":      ".txt",
	"text/csv":        ".csv",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document":   ".docx",
	"application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":         ".xlsx",
}

const (
	binaryMIME = "application/octet-stream"
	apkMIME    = "application/vnd.android.package-archive"
)

// Do not pass untrusted content types to native viewers. Common attachments
// sent as files can use their system viewer after an explicit user action.
var incomingTypes = map[string]string{
	".apk": apkMIME, ".jpeg": "image/jpeg", ".jpg": "image/jpeg", ".png": "image/png",
	".webp": "image/webp", ".gif": "image/gif", ".mp4": "video/mp4", ".mov": "video/quicktime",
	".webm": "video/webm", ".3gp": "video/3gpp", ".mp3": "audio/mpeg", ".wav": "audio/wav",
	".aac": "audio/aac", ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".opus": "audio/ogg",
	".flac": "audio/flac", ".amr": "audio/amr",
}

func incomingDocument(d *e2e.DocumentMessage) (string, string) {
	mime := strings.ToLower(strings.TrimSpace(strings.SplitN(d.GetMimetype(), ";", 2)[0]))
	name := first(d.GetFileName(), d.GetTitle())
	if !validFilename(name) || strings.HasPrefix(name, ".") || strings.HasSuffix(name, ".") || strings.ContainsAny(name, ":*?\"<>|") {
		name = ""
	}
	ext := strings.ToLower(path.Ext(name))
	if want, ok := documentTypes[mime]; ok {
		if ext != want {
			name = "document" + want
		}
		return name, mime
	}
	if mime == apkMIME && ext != ".apk" {
		return "document.apk", apkMIME
	}
	if typ, ok := incomingTypes[ext]; ok {
		return name, typ
	}
	// Preserve familiar passive formats, including files sent with a generic
	// MIME type. Neutralize active or unfamiliar suffixes on desktop downloads.
	switch ext {
	case ".zip", ".rar", ".7z", ".gz", ".tar", ".bz2", ".xz", ".bin",
		".txt", ".csv", ".pdf", ".doc", ".xls", ".ppt", ".docx", ".xlsx", ".pptx",
		".odt", ".ods", ".odp", ".epub", ".rtf", ".md", ".json", ".xml", ".log",
		".heic", ".heif", ".avif", ".tif", ".tiff", ".bmp", ".avi", ".mkv", ".m4v":
	default:
		if name == "" || len(name) > 251 {
			name = "document"
		}
		name += ".bin"
	}
	return name, binaryMIME
}

func documentFields(d *e2e.DocumentMessage, row object) bool {
	name, mime := incomingDocument(d)
	ext, forward := documentTypes[mime]
	row["canForward"] = forward
	row["filename"], row["mime"], row["size"] = name, mime, d.GetFileLength()
	ref := d.GetDirectPath()
	if d.GetFileLength() > math.MaxInt64-32 {
		row["docStatus"] = "too_large"
		return false
	}
	if d.GetFileLength() == 0 || !validMediaPath(ref) || len(d.GetMediaKey()) != 32 || len(d.GetFileSHA256()) != 32 || len(d.GetFileEncSHA256()) != 32 {
		row["docStatus"] = "missing"
		return false
	}
	row["canSave"] = true
	row["canRead"] = d.GetFileLength() <= textPreviewLimit && (ext == ".txt" || ext == ".csv")
	return true
}

// DownloadToFile has authenticated the complete file. Preserve format checks
// on the original supported types and never parse generic files as text or
// web content. An APK needs a ZIP container, installation is left to Android.
func validDocumentDownload(ctx context.Context, name, mime string, f io.ReaderAt, size int64) bool {
	if _, ok := documentTypes[mime]; ok {
		req := request{uploadSpec: uploadSpec{Filename: name, MIME: mime}}
		kind, err := readerKind(ctx, req, io.NewSectionReader(f, 0, size))
		return err == nil && kind == wa.MediaDocument
	}
	switch mime {
	case binaryMIME:
		return true
	case apkMIME:
		var header [4]byte
		_, err := f.ReadAt(header[:], 0)
		return err == nil && string(header[:]) == "PK\x03\x04"
	default:
		return incomingTypes[strings.ToLower(path.Ext(name))] == mime
	}
}

func (s *session) checkedDocument(ctx context.Context, r request) (*e2e.DocumentMessage, object, error) {
	var raw []byte
	if r.JID == "" || r.ID == "" || r.Before == "" || s.db.QueryRowContext(ctx,
		"SELECT media FROM messages m WHERE jid=? AND id=? AND kind='file' AND length(media) BETWEEN 1 AND ? AND NOT EXISTS (SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)",
		r.JID, r.ID, maxEnvelope).Scan(&raw) != nil || thumbnailRevision(raw) != r.Before {
		return nil, nil, invalid
	}
	m, _ := decodeMedia(raw)
	d := m.GetDocumentMessage()
	row := object{}
	if d == nil || !documentFields(d, row) {
		return nil, nil, invalid
	}
	return d, row, nil
}

type documentClient interface {
	Download(context.Context, wa.DownloadableMessage) ([]byte, error)
}

func (s *session) downloadDocument(ctx context.Context, r request, c documentClient) (object, error) {
	d, info, err := s.checkedDocument(ctx, r)
	if err != nil {
		return nil, err
	}
	if r.Op != "documentText" || info["canRead"] != true {
		return nil, invalid
	}
	data, err := c.Download(withMediaLimit(ctx, int(d.GetFileLength())), d)
	if err != nil {
		return object{"status": previewStatus(err)}, nil
	}
	digest := sha256.Sum256(data)
	if uint64(len(data)) != d.GetFileLength() || !bytes.Equal(digest[:], d.GetFileSHA256()) {
		return nil, invalid
	}
	req := request{uploadSpec: uploadSpec{Filename: info["filename"].(string), MIME: info["mime"].(string)}}
	if kind, e := uploadKind(req, data); e != nil || kind != wa.MediaDocument {
		return nil, invalid
	}
	// A revoke, edit or a privacy boundary may have arrived while downloading.
	if _, _, err = s.checkedDocument(ctx, r); err != nil {
		return nil, err
	}
	return object{"text": string(data)}, nil
}
