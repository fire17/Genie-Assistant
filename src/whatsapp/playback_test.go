package whatsapp

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

const sampleSize = 9<<20 + 73

type sampleProvider struct {
	started chan context.Context
	release chan struct{}
	fail    error
}

func (p sampleProvider) DownloadToFile(ctx context.Context, _ wa.DownloadableMessage, file wa.File) error {
	// Staged bytes must remain inaccessible until the library authenticates them.
	b := bytes.Repeat([]byte{'A'}, 32<<10)
	for remaining := sampleSize; remaining > 0; remaining -= len(b) {
		if _, err := file.Write(b[:min(len(b), remaining)]); err != nil {
			return err
		}
	}
	p.started <- ctx
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-p.release:
		return p.fail
	}
}
func sampleAudio() *e2e.Message {
	return &e2e.Message{AudioMessage: &e2e.AudioMessage{DirectPath: proto.String("/synthetic"), FileLength: proto.Uint64(sampleSize), MediaKey: make([]byte, 32), FileSHA256: make([]byte, 32), FileEncSHA256: make([]byte, 32), Mimetype: proto.String("audio/ogg; codecs=opus"), Seconds: proto.Uint32(20000), PTT: proto.Bool(true)}}
}
func sampleNote(t *testing.T, e *Engine, s *session, err error) (string, context.Context, chan struct{}) {
	t.Helper()
	j := types.NewJID("123", types.DefaultUserServer)
	s.handle(sample(j, "note", 3, sampleAudio()))
	p := sampleProvider{make(chan context.Context, 1), make(chan struct{}), err}
	res, err := s.openNote(e.dir, request{JID: j.String(), ID: "note"}, p)
	if err != nil {
		t.Fatal(err)
	}
	select {
	case ctx := <-p.started:
		if _, deadline := ctx.Deadline(); deadline {
			t.Fatal("fixed time limit on voice note")
		}
		return res["token"].(string), ctx, p.release
	case <-time.After(3 * time.Second):
		t.Fatal("provider did not start")
	}
	return "", nil, nil
}
func waitNote(t *testing.T, s *session, token, want string) {
	t.Helper()
	expiry := time.Now().Add(2 * time.Second)
	for time.Now().Before(expiry) {
		if s.noteStatus(token)["status"] == want {
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatal("unexpected player state", s.noteStatus(token))
}
func TestLongNotePlayback(t *testing.T) {
	e, s := local(t)
	token, _, release := sampleNote(t, e, s, nil)
	read := func(offset int64, count int) []byte {
		return e.NoteBytes([]byte(fmt.Sprintf(`{"token":"%s","offset":%d,"count":%d}`, token, offset, count)))
	}
	if stream, _ := e.NoteStream(token); stream != nil || read(0, 1) != nil {
		t.Fatal("unauthenticated playback")
	}
	close(release)
	waitNote(t, s, token, "ready")
	var meta object
	if json.Unmarshal(read(0, 0), &meta) != nil || meta["mime"] != "audio/ogg" || meta["size"] != float64(sampleSize) {
		t.Fatal("bad JNI metadata", meta)
	}
	if read(-1, 10) != nil || read(0, audioChunk+1) != nil || len(read(8<<20, audioChunk)) != audioChunk || !bytes.Equal(read(sampleSize-3, 128), []byte("AAA")) {
		t.Fatal("JNI range error")
	}
	if stream, _ := e.NoteStream(token + "X"); stream != nil {
		t.Fatal("unrecognized token accepted")
	}
	stream, mime := e.NoteStream(token)
	if stream == nil || mime != "audio/ogg" {
		t.Fatal("missing desktop playback")
	}
	req := httptest.NewRequest("GET", "/clip", nil)
	req.Header.Set("Range", "bytes=9437184-")
	res := httptest.NewRecorder()
	http.ServeContent(res, req, "note", time.Time{}, stream)
	if res.Code != 206 || !bytes.Equal(res.Body.Bytes(), bytes.Repeat([]byte{'A'}, 73)) {
		t.Fatal("desktop seek failed", res.Code, res.Body.Len())
	}
	if _, err := s.db.Exec("UPDATE messages SET kind='deleted' WHERE id='note'"); err != nil {
		t.Fatal(err)
	}
	stream.Seek(0, io.SeekStart)
	if n, _ := stream.Read(make([]byte, 8)); n != 0 || read(0, 32) != nil {
		t.Fatal("access after revocation")
	}
	if files, _ := filepath.Glob(filepath.Join(e.dir, "genie-listen-*")); len(files) != 0 {
		t.Fatal("orphaned audio file")
	}
}
func TestNotePlaybackFailureAndCancellation(t *testing.T) {
	e, s := local(t)
	token, ctx, release := sampleNote(t, e, s, wa.ErrMediaDownloadFailedWith403)
	close(release)
	waitNote(t, s, token, "expired")
	if stream, _ := e.NoteStream(token); stream != nil {
		t.Fatal("failed bytes exposed")
	}
	next, nextCtx, _ := sampleNote(t, e, s, nil)
	s.playing.stop(token)
	if ctx.Err() == nil || nextCtx.Err() != nil {
		t.Fatal("stale close affected current note")
	}
	s.playing.stop(next)
	if nextCtx.Err() == nil {
		t.Fatal("download not canceled")
	}
}
func TestNeverPlayPrivateNote(t *testing.T) {
	e, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	once := sampleAudio()
	once.AudioMessage.ViewOnce = proto.Bool(true)
	for id, msg := range map[string]*e2e.Message{
		"private": once,
		"wrapped": {ViewOnceMessageV2Extension: &e2e.FutureProofMessage{Message: sampleAudio()}},
		"masked":  {EphemeralMessage: &e2e.FutureProofMessage{Message: sampleAudio()}},
		"bad":     {AudioMessage: &e2e.AudioMessage{DirectPath: proto.String("/clip")}},
	} {
		s.handle(sample(j, id, 3, msg))
		if _, err := s.openNote(e.dir, request{JID: j.String(), ID: id}, nil); err == nil {
			t.Fatal("opened", id)
		}
	}
}
