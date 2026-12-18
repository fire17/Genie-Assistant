package whatsapp

import (
	"encoding/json"
	"io"
	"strings"
	"testing"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

func TestVisualExport(t *testing.T) {
	e, s := local(t)
	j := types.NewJID("321", types.DefaultUserServer)
	if err := s.upsert(j, "Fixture", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	a := sampleAudio().GetAudioMessage()
	photo := &e2e.ImageMessage{DirectPath: a.DirectPath, FileLength: a.FileLength, MediaKey: a.MediaKey, FileSHA256: a.FileSHA256, FileEncSHA256: a.FileEncSHA256, Mimetype: proto.String("image/jpeg")}
	video := &e2e.VideoMessage{DirectPath: a.DirectPath, FileLength: a.FileLength, MediaKey: a.MediaKey, FileSHA256: a.FileSHA256, FileEncSHA256: a.FileEncSHA256, Mimetype: proto.String("video/mp4")}
	for _, v := range []struct {
		id, ext string
		msg     *e2e.Message
		header  visualFile
	}{
		{"photo", ".jpg", &e2e.Message{ImageMessage: photo}, syntheticAvatar(t, 512)},
		{"video", ".mp4", &e2e.Message{VideoMessage: video}, []byte("\000\000\000\030ftypmp42")},
	} {
		raw, _ := proto.Marshal(v.msg)
		if err := s.save(j.String(), v.id, 1, false, "", "test", v.id, raw, false); err != nil {
			t.Fatal(err)
		}
		r := request{JID: j.String(), ID: v.id, Op: "openVisual", Before: thumbnailRevision(raw)}
		view, err := s.openNote(e.dir, r, v.header)
		if err != nil {
			t.Fatal(err)
		}
		token := view["token"].(string)
		waitNote(t, s, token, "ready")
		r.Op, r.Phase, r.Transfer = "document", "visual", token
		for _, bad := range []func(*request){
			func(x *request) { x.ID = "elsewhere" }, func(x *request) { x.JID = statusFeed },
			func(x *request) { x.Before = "old" }, func(x *request) { x.Transfer += "A" },
		} {
			wrong := r
			bad(&wrong)
			if _, err = s.exportVisual(wrong); err == nil {
				t.Fatal("accepted wrong viewer")
			}
		}
		review, err := s.exportVisual(r)
		if err != nil || !strings.HasSuffix(review["filename"].(string), v.ext) {
			t.Fatal("missing export", err)
		}
		handle := review["token"].(string)
		if handle == token {
			t.Fatal("viewer handle reused")
		}
		if again, err := s.exportVisual(r); err != nil || again["status"] != "busy" {
			t.Fatal("parallel save")
		}
		s.documents.stop(handle)
		if s.noteStatus(token)["status"] != "ready" {
			t.Fatal("cancel closed the viewer")
		}
		review, err = s.exportVisual(r)
		if err != nil {
			t.Fatal(err)
		}
		handle = review["token"].(string)
		s.playing.stop(token) // Android backgrounded while choosing the destination.
		if v.id == "video" {
			query, _ := json.Marshal(object{"token": handle, "document": true, "count": 4, "offset": sampleSize - 4})
			if string(e.NoteBytes(query)) != "tail" {
				t.Fatal("JNI lost large visual")
			}
			s.revoke(j.String(), v.id, 5)
			if len(e.NoteBytes(query)) != 0 {
				t.Fatal("read after revoke")
			}
		} else {
			reader, _, size, closeStream := e.DocumentStream(handle)
			if reader == nil || size != sampleSize {
				t.Fatal("missing desktop export")
			}
			if dup, _, _, _ := e.DocumentStream(handle); dup != nil {
				t.Fatal("replayed handle")
			}
			if n, err := io.CopyN(io.Discard, reader, 128<<10); err != nil || n != 128<<10 {
				t.Fatal(err)
			}
			if _, err = s.selectionAction(s.ctx, request{JID: r.JID, ID: r.ID, Op: "hide", Flag: true}); err != nil {
				t.Fatal(err)
			}
			if n, _ := reader.Read(make([]byte, 4)); n != 0 {
				t.Fatal("read after hide")
			}
			closeStream()
		}
	}
	photo.ContextInfo = &e2e.ContextInfo{Expiration: proto.Uint32(12)}
	raw, _ := proto.Marshal(&e2e.Message{ImageMessage: photo})
	if err := s.save(j.String(), "old", 1, false, "", "private", "photo", raw, false); err != nil {
		t.Fatal(err)
	}
	if s.exportAllowed(&noteClip{ctx: s.ctx, jid: j.String(), id: "old", revision: thumbnailRevision(raw), digest: photo.FileSHA256, size: sampleSize, mime: "image/jpeg"}) {
		t.Fatal("expiring photo")
	}
}
