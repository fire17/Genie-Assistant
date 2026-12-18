package whatsapp

import (
	"bytes"
	"context"
	"io"
	"testing"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

type visualFile []byte

func (p visualFile) DownloadToFile(ctx context.Context, m wa.DownloadableMessage, f wa.File) error {
	if ctx.Value(mediaBudget{}) != int64(sampleSize+32) {
		return invalid
	}
	if _, err := f.Write(p); err != nil {
		return err
	}
	if _, err := f.Seek(sampleSize-4, io.SeekStart); err != nil {
		return err
	}
	_, err := f.Write([]byte("tail"))
	return err
}
func TestLargeVisuals(t *testing.T) {
	e, s := local(t)
	j := types.NewJID("211", types.DefaultUserServer)
	a := sampleAudio().GetAudioMessage()
	photo := &e2e.ImageMessage{DirectPath: a.DirectPath, FileLength: a.FileLength, MediaKey: a.MediaKey, FileSHA256: a.FileSHA256, FileEncSHA256: a.FileEncSHA256, Mimetype: proto.String("image/jpeg")}
	video := &e2e.VideoMessage{DirectPath: a.DirectPath, FileLength: a.FileLength, MediaKey: a.MediaKey, FileSHA256: a.FileSHA256, FileEncSHA256: a.FileEncSHA256, Mimetype: proto.String("video/mp4")}
	for _, v := range []struct {
		id     string
		msg    *e2e.Message
		header visualFile
		mime   string
	}{
		{"photo", &e2e.Message{ImageMessage: photo}, syntheticAvatar(t, 512), "image/jpeg"},
		{"video", &e2e.Message{VideoMessage: video}, []byte("\000\000\000\030ftypmp42"), "video/mp4"},
	} {
		s.handle(sample(j, v.id, 2, v.msg))
		r := request{JID: j.String(), ID: v.id, Op: "openVisual"}
		if f, err := s.openNote(e.dir, r, v.header); err != nil {
			t.Fatal(err)
		} else {
			token := f["token"].(string)
			waitNote(t, s, token, "ready")
			stream, mime := e.NoteStream(token)
			if stream == nil || mime != v.mime {
				t.Fatal("missing stream", mime)
			}
			if _, err = stream.Seek(-4, io.SeekEnd); err != nil {
				t.Fatal(err)
			}
			b := make([]byte, 4)
			if n, err := stream.Read(b); n != 4 || err != nil || !bytes.Equal(b, []byte("tail")) {
				t.Fatal("seek beyond bridge limit failed")
			}
			if _, err = s.selectionAction(s.ctx, request{Op: "hide", JID: r.JID, ID: r.ID, Flag: true}); err != nil {
				t.Fatal(err)
			}
			stream.Seek(0, io.SeekStart)
			if n, _ := stream.Read(b); n != 0 {
				t.Fatal("hidden source remained readable")
			}
		}
	}
	for id, m := range map[string]*e2e.Message{
		"voice":   sampleAudio(),
		"once":    {ViewOnceMessage: &e2e.FutureProofMessage{Message: &e2e.Message{VideoMessage: video}}},
		"wrapped": {EphemeralMessage: &e2e.FutureProofMessage{Message: &e2e.Message{ImageMessage: photo}}},
	} {
		s.handle(sample(j, id, 3, m))
		if _, err := s.openNote(e.dir, request{JID: j.String(), ID: id, Op: "openVisual"}, nil); err == nil {
			t.Fatal("accepted", id)
		}
	}
	s.handle(sample(j, "bad", 3, &e2e.Message{VideoMessage: video}))
	r := request{JID: j.String(), ID: "bad", Op: "openVisual"}
	f, err := s.openNote(e.dir, r, visualFile("not video"))
	if err != nil {
		t.Fatal(err)
	}
	waitNote(t, s, f["token"].(string), "retry")
	r.Before = "stale"
	if _, err = s.openNote(e.dir, r, nil); err == nil {
		t.Fatal("accepted stale revision")
	}
}
