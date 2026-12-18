package whatsapp

import (
	"bytes"
	"context"
	"crypto/sha256"
	"testing"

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
	r.Op = "document"
	result, err := s.downloadDocument(s.ctx, r, f)
	if err != nil || result["filename"] != "document.txt" || !bytes.Equal(result["bytes"].([]byte), data) {
		t.Fatal(result, err)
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
		"huge":        func(m *e2e.Message) { m.DocumentMessage.FileLength = proto.Uint64(fullMediaLimit + 1) },
		"unsupported": func(m *e2e.Message) { m.DocumentMessage.Mimetype = proto.String("text/html") },
		"private":     func(m *e2e.Message) { m.DocumentMessage.ContextInfo = &e2e.ContextInfo{Expiration: proto.Uint32(120)} },
		"badref":      func(m *e2e.Message) { m.DocumentMessage.DirectPath = proto.String("//invalid") },
		"restricted":  func(m *e2e.Message) { m.ViewOnceMessage = &e2e.FutureProofMessage{Message: fixtureDocument(data)} },
		"incomplete":  func(m *e2e.Message) { m.DocumentMessage.FileSHA256 = nil },
	} {
		m := fixtureDocument(data)
		mutate(m)
		raw, _ := proto.Marshal(m)
		r := request{JID: "222@s.whatsapp.net", ID: name, Op: "document", Before: thumbnailRevision(raw)}
		if err := s.save(r.JID, r.ID, 3, false, "", "file", "file", raw, false); err != nil {
			t.Fatal(err)
		}
		f := &documentFixture{before: func() { t.Fatal("download should not start") }}
		if _, err := s.downloadDocument(s.ctx, r, f); err == nil {
			t.Fatal(name)
		}
	}
}
