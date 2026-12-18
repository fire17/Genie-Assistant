package whatsapp

import (
	"bytes"
	"context"
	"crypto/sha256"
	"path"
	"strings"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
)

const textPreviewLimit = 64 << 10

// Only permit the same formats as the sender. A filename never becomes a
// filesystem path or executable content. Use a safe generic stem for hidden
// names, bidirectional overrides, path components and mismatched extensions.
var documentTypes = map[string]string{
	"application/pdf": ".pdf",
	"text/plain":      ".txt",
	"text/csv":        ".csv",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document":   ".docx",
	"application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":         ".xlsx",
}

func documentFields(d *e2e.DocumentMessage, row object) bool {
	mime := strings.ToLower(strings.TrimSpace(strings.SplitN(d.GetMimetype(), ";", 2)[0]))
	ext, ok := documentTypes[mime]
	if !ok {
		return false
	}
	name := d.GetFileName()
	if !validFilename(name) || strings.HasPrefix(name, ".") || strings.ToLower(path.Ext(name)) != ext || strings.ContainsAny(name, ":*?\"<>|") {
		name = "document" + ext
	}
	row["filename"], row["mime"], row["size"] = name, mime, d.GetFileLength()
	ref := d.GetDirectPath()
	if d.GetFileLength() > fullMediaLimit {
		row["docStatus"] = "too_large"
		return false
	}
	if d.GetFileLength() == 0 || !strings.HasPrefix(ref, "/") || strings.HasPrefix(ref, "//") || strings.ContainsAny(ref, "\r\n#") || len(ref) > 8192 || len(d.GetMediaKey()) != 32 || len(d.GetFileSHA256()) != 32 || len(d.GetFileEncSHA256()) != 32 {
		row["docStatus"] = "missing"
		return false
	}
	row["canSave"] = true
	row["canRead"] = d.GetFileLength() <= textPreviewLimit && (ext == ".txt" || ext == ".csv")
	return true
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
	if r.Op == "documentValid" {
		return object{"valid": true}, nil
	}
	if r.Op == "documentText" && info["canRead"] != true {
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
	if r.Op == "documentText" {
		return object{"text": string(data)}, nil
	}
	info["bytes"] = data
	return info, nil
}
