package whatsapp

import (
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"testing"
	"time"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

type documentFixture struct {
	data   []byte
	before func()
}

func (f *documentFixture) Download(ctx context.Context, message wa.DownloadableMessage) ([]byte, error) {
	if f.before != nil {
		f.before()
	}
	return f.data, nil
}
func fixtureDocument(data []byte) *e2e.Message {
	sum := sha256.Sum256(data)
	return &e2e.Message{DocumentMessage: &e2e.DocumentMessage{
		Mimetype: proto.String("text/plain; charset=utf-8"), DirectPath: proto.String("/file"), FileName: proto.String("../name.cmd"),
		FileSHA256: sum[:], FileEncSHA256: make([]byte, 32), MediaKey: make([]byte, 32), FileLength: proto.Uint64(uint64(len(data))),
	}}
}
func TestDocumentAccess(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("222", types.DefaultUserServer)
	if err := s.upsert(j, "Sample", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	data := []byte("שלום")
	m := fixtureDocument(data)
	raw, _ := proto.Marshal(m)
	r := request{JID: j.String(), ID: "text", Op: "documentText", Before: thumbnailRevision(raw)}
	if err := s.save(r.JID, r.ID, 3, false, "", "old", "file", nil, false); err != nil {
		t.Fatal(err)
	}
	if err := s.save(r.JID, r.ID, 3, false, "", "message", "file", raw, false); err != nil {
		t.Fatal(err)
	}
	f := &documentFixture{data: data}
	body, err := s.downloadDocument(s.ctx, r, f)
	if err != nil || body["text"] != string(data) || body["bytes"] != nil {
		t.Fatal(body, err)
	}
	f.data = []byte("wrong")
	if _, err = s.downloadDocument(s.ctx, r, f); err == nil {
		t.Fatal("digest mismatch")
	}
	f.data = data
	f.before = func() { s.revoke(r.JID, r.ID, 3) }
	if _, err = s.downloadDocument(s.ctx, r, f); err == nil {
		t.Fatal("revoked during download")
	}
}
func TestDocumentsBlocked(t *testing.T) {
	_, s := local(t)
	data := []byte("sample")
	for name, mutate := range map[string]func(*e2e.Message){
		"huge":        func(m *e2e.Message) { m.DocumentMessage.FileLength = proto.Uint64(^uint64(0)) },
		"unsupported": func(m *e2e.Message) { m.DocumentMessage.Mimetype = proto.String("text/html") },
		"private":     func(m *e2e.Message) { m.DocumentMessage.ContextInfo = &e2e.ContextInfo{Expiration: proto.Uint32(120)} },
		"badref":      func(m *e2e.Message) { m.DocumentMessage.DirectPath = proto.String("//invalid") },
		"restricted":  func(m *e2e.Message) { m.ViewOnceMessage = &e2e.FutureProofMessage{Message: fixtureDocument(data)} },
		"incomplete":  func(m *e2e.Message) { m.DocumentMessage.FileSHA256 = nil },
	} {
		m := fixtureDocument(data)
		mutate(m)
		raw, _ := proto.Marshal(m)
		r := request{JID: "222@s.whatsapp.net", ID: name, Op: "documentText", Before: thumbnailRevision(raw)}
		if err := s.save(r.JID, r.ID, 3, false, "", "file", "file", raw, false); err != nil {
			t.Fatal(err)
		}
		f := &documentFixture{before: func() { t.Fatal("download should not start") }}
		if _, err := s.downloadDocument(s.ctx, r, f); err == nil {
			t.Fatal(name)
		}
	}
}

func (f *documentFixture) DownloadToFile(ctx context.Context, m wa.DownloadableMessage, out wa.File) error {
	if f.before != nil {
		f.before()
	}
	_, err := out.Write(f.data)
	return err
}
func TestDocumentSaveStream(t *testing.T) {
	e, s := local(t)
	j := types.NewJID("222", types.DefaultUserServer)
	if err := s.upsert(j, "Sample", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	data := bytes.Repeat([]byte("אב"), (9<<20)/4)
	raw, _ := proto.Marshal(fixtureDocument(data))
	r := request{JID: j.String(), ID: "file", Op: "document", Before: thumbnailRevision(raw)}
	if e := s.save(r.JID, r.ID, 1, false, "", "sample", "file", raw, false); e != nil {
		t.Fatal(e)
	}
	f := &documentFixture{data: data}
	if _, err := s.downloadDocument(s.ctx, r, f); err == nil {
		t.Fatal("non-preview document entered JSON bridge")
	}
	result, err := s.openNote(e.dir, r, f)
	if err != nil {
		t.Fatal(err)
	}
	token := result["token"].(string)
	if other, _ := s.openNote(e.dir, r, f); other["status"] != "busy" {
		t.Fatal("second transfer replaced user save")
	}
	until := time.Now().Add(4 * time.Second)
	var meta object
	for time.Now().Before(until) {
		meta = s.mediaStatus(&s.documents, token)
		if meta["status"] == "ready" {
			break
		}
		time.Sleep(time.Millisecond)
	}
	if meta["status"] != "ready" || meta["filename"] != "document.txt" {
		t.Fatal(meta)
	}
	if stream, _ := e.NoteStream(token); stream != nil {
		t.Fatal("document exposed to inline media viewer")
	}
	if b := e.NoteBytes([]byte(fmt.Sprintf(`{"token":"%s","offset":0,"count":32}`, token))); b != nil {
		t.Fatal("document exposed to audio bridge")
	}
	read := func(n int) []byte {
		return e.NoteBytes([]byte(fmt.Sprintf(`{"document":true,"token":"%s","offset":8388608,"count":%d}`, token, n)))
	}
	if !bytes.Equal(read(audioChunk), data[8388608:8388608+audioChunk]) || read(audioChunk+1) != nil {
		t.Fatal("JNI file range")
	}
	stream, filename, size, close := e.DocumentStream(token)
	if filename != "document.txt" || size != int64(len(data)) {
		t.Fatal("download name or size")
	}
	defer close()
	if n, err := io.CopyN(io.Discard, stream, 9<<19); err != nil || n != 9<<19 {
		t.Fatal(err, n)
	}
	s.revoke(r.JID, r.ID, 2)
	if n, _ := stream.Read(make([]byte, 1024)); n > 0 || read(1) != nil {
		t.Fatal("revoked file still accessible")
	}
}

func TestCaptionedPackageFromStoredHistory(t *testing.T) {
	e, s := local(t)
	j := types.NewJID("245", types.DefaultUserServer)
	if err := s.upsert(j, "Sample", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	data := make([]byte, 21<<20)
	copy(data, "PK\x03\x04")
	msg := fixtureDocument(data)
	d := msg.DocumentMessage
	d.FileName, d.Caption, d.Mimetype = proto.String("Example.apk"), proto.String("Sample attachment"), proto.String(binaryMIME)
	d.DirectPath, d.URL = nil, proto.String("https://mmg.whatsapp.net/v/sample.enc?fixture=1")
	wrapper := &e2e.Message{DocumentWithCaptionMessage: &e2e.FutureProofMessage{Message: msg}}
	raw, _ := proto.Marshal(wrapper)
	r := request{Op: "document", JID: j.String(), ID: "sample", Before: thumbnailRevision(raw)}
	if err := s.save(r.JID, r.ID, 1, false, "", d.GetCaption(), "file", raw, false); err != nil {
		t.Fatal(err)
	}
	row := messagesByID(t, s, j)[r.ID]
	if row["filename"] != "Example.apk" || row["mime"] != apkMIME || row["size"] != uint64(len(data)) || row["canSave"] != true || row["canRead"] != false || row["canForward"] != false || row["caption"] != d.GetCaption() || row["thumbRev"] != r.Before {
		t.Fatal(row)
	}
	if _, err := s.reviewedSource(s.ctx, &mediaReview{to: j, from: r.JID, id: r.ID, revision: r.Before}, true); err == nil {
		t.Fatal("package could be forwarded")
	}
	m, err := s.storedMedia(s.ctx, r)
	if err != nil || m.GetDocumentMessage().GetDirectPath() != "/v/sample.enc?fixture=1" {
		t.Fatal("missing path from encrypted descriptor", err)
	}
	result, err := s.openNote(e.dir, r, &documentFixture{data: data})
	if err != nil {
		t.Fatal(err)
	}
	token := result["token"].(string)
	until := time.Now().Add(4 * time.Second)
	var meta object
	for time.Now().Before(until) {
		meta = s.mediaStatus(&s.documents, token)
		if meta["status"] != "loading" {
			break
		}
		time.Sleep(time.Millisecond)
	}
	if meta["status"] != "ready" || meta["mime"] != apkMIME || meta["size"] != int64(len(data)) {
		t.Fatal(meta)
	}
	if stream, _ := e.NoteStream(token); stream != nil {
		t.Fatal("inline package")
	}
	stream, name, size, close := e.DocumentStream(token)
	if stream == nil || name != "Example.apk" || size != int64(len(data)) {
		t.Fatal(name, size)
	}
	defer close()
	if _, err := io.CopyN(io.Discard, stream, size-1); err != nil {
		t.Fatal(err)
	}
	s.replaceMediaPath(r, m, "/renewed")
	if _, _, err := s.checkedDocument(s.ctx, r); err == nil {
		t.Fatal("old revision after renewal")
	}
	if n, err := stream.Read(make([]byte, 1)); n != 0 || err != invalid {
		t.Fatal("stale lease")
	}
}

func TestDocumentNamesAndBoundaries(t *testing.T) {
	for _, tc := range []struct{ name, typ, want, mime string }{
		{"Example.APK", apkMIME, "Example.APK", apkMIME},
		{"../unsafe.apk", apkMIME, "document.apk", apkMIME},
		{"photo.png", binaryMIME, "photo.png", "image/png"},
		{"archive.zip", "application/zip", "archive.zip", binaryMIME},
		{"clip.mp4", "", "clip.mp4", "video/mp4"},
		{"song.mp3", "", "song.mp3", "audio/mpeg"},
		{"evil.html", "text/html", "evil.html.bin", binaryMIME},
		{"a\u202eb.exe", binaryMIME, "document.bin", binaryMIME},
	} {
		d := fixtureDocument([]byte("sample")).DocumentMessage
		d.FileName, d.Mimetype = proto.String(tc.name), proto.String(tc.typ)
		row := object{}
		if !documentFields(d, row) || row["filename"] != tc.want || row["mime"] != tc.mime || row["canRead"] != false || row["canForward"] != false {
			t.Fatal(tc, row)
		}
	}
	if validDocumentDownload(t.Context(), "bad.apk", apkMIME, bytes.NewReader([]byte("text")), 4) {
		t.Fatal("non-ZIP package")
	}
}

func TestDocumentThumbnailAndHistoryUpgrade(t *testing.T) {
	m := fixtureDocument([]byte("content"))
	d := m.DocumentMessage
	d.ThumbnailDirectPath = proto.String("/thumbnail")
	d.ThumbnailSHA256, d.ThumbnailEncSHA256 = make([]byte, 32), make([]byte, 32)
	provider := &previewFixture{thumbnail: syntheticAvatar(t, 64)}
	if out := makePreview(t.Context(), provider, m); out["docThumb"] != true || out["source"] != "thumbnail" || len(provider.trace) != 1 || provider.trace[0] != "thumbnail-document" {
		t.Fatal("wrong thumbnail fetch", provider.trace)
	}
	full, _ := proto.Marshal(m)
	d.FileEncSHA256 = nil
	thin, _ := proto.Marshal(m)
	if !improvesPreview(thin, full) || improvesPreview(full, thin) {
		t.Fatal("lost complete download descriptor")
	}
	for _, u := range []string{"http://mmg.whatsapp.net/x.enc", "https://mmg.whatsapp.net.invalid/x.enc", "https://a@mmg.whatsapp.net/x.enc", "https://mmg.whatsapp.net//other/x.enc", "https://mmg.whatsapp.net/x.txt"} {
		doc := fixtureDocument([]byte("x"))
		doc.DocumentMessage.DirectPath = nil
		doc.DocumentMessage.URL = &u
		restoreMediaPath(doc)
		if doc.DocumentMessage.GetDirectPath() != "" {
			t.Fatal("accepted invalid URL", u)
		}
	}
}
