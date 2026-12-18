package whatsapp

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image"
	"image/jpeg"
	"io"
	"testing"
	"time"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
)

type fakeUpload struct {
	uploadError, sendError bool
	kind                   wa.MediaType
	data                   []byte
	message                *e2e.Message
}

func (*fakeUpload) IsLoggedIn() bool { return true }
func (c *fakeUpload) Upload(_ context.Context, data []byte, kind wa.MediaType) (wa.UploadResponse, error) {
	c.kind = kind
	c.data = bytes.Clone(data)
	if c.uploadError {
		return wa.UploadResponse{}, errors.New("transfer")
	}
	return wa.UploadResponse{URL: "fixture", DirectPath: "/sample", FileLength: uint64(len(data)), MediaKey: make([]byte, 32)}, nil
}
func (c *fakeUpload) UploadReader(ctx context.Context, src io.Reader, _ io.ReadWriteSeeker, kind wa.MediaType) (wa.UploadResponse, error) {
	b, err := io.ReadAll(src)
	if err != nil {
		return wa.UploadResponse{}, err
	}
	return c.Upload(ctx, b, kind)
}
func (c *fakeUpload) SendMessage(_ context.Context, j types.JID, m *e2e.Message, _ ...wa.SendRequestExtra) (wa.SendResponse, error) {
	c.message = m
	if c.sendError {
		return wa.SendResponse{}, errors.New("unknown")
	}
	return wa.SendResponse{ID: "ack", Timestamp: time.Unix(40, 0)}, nil
}

func stageTestFile(t *testing.T, s *session, f *fakeUpload, data []byte, mime ...string) request {
	t.Helper()
	j := types.NewJID("222", types.DefaultUserServer)
	if err := s.upsert(j, "Fixture", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	var r request
	if err := json.Unmarshal([]byte("{\"op\":\"uploadPart\",\"transfer\":\"00000000-0000-0000-0000-000000000000\",\"mime\":\"text/plain\",\"filename\":\"a.txt\"}"), &r); err != nil {
		t.Fatal(err)
	}
	r.JID = j.String()
	if len(mime) > 0 {
		r.MIME = mime[0]
	}
	r.Size = int64(len(data))
	for r.Offset = 0; r.Offset < len(data); r.Offset += uploadPartBytes {
		r.Text = base64.StdEncoding.EncodeToString(data[r.Offset:min(r.Offset+uploadPartBytes, len(data))])
		if _, err := s.uploadWith(s.ctx, r, f); err != nil {
			t.Fatal(err)
		}
		if f.kind != "" || f.message != nil {
			t.Fatal("network invoked before final request")
		}
	}
	r.Op = "upload"
	r.Text = ""
	return r
}
func TestConfirmedDocumentUpload(t *testing.T) {
	_, s := local(t)
	file := bytes.Repeat([]byte("a"), 2*uploadPartBytes+1)
	f := &fakeUpload{}
	r := stageTestFile(t, s, f, file)
	wrong := r
	wrong.JID = "333@s.whatsapp.net"
	if _, err := s.uploadWith(s.ctx, wrong, f); err == nil {
		t.Fatal("recipient changed mid-transfer")
	}
	if err := s.save(r.JID, "source", 1, false, "", "hello", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	r.ID = "source"
	r.Text = "שלום"
	result, err := s.uploadWith(s.ctx, r, f)
	m := f.message.GetDocumentMessage()
	if err != nil || result["cached"] != true || f.kind != wa.MediaDocument || !bytes.Equal(file, f.data) || m.GetFileName() != "a.txt" || m.GetCaption() != r.Text || m.GetContextInfo().GetStanzaID() != "source" {
		t.Fatal("document upload or quote", result, err)
	}
	if _, err = s.uploadWith(s.ctx, r, f); err == nil {
		t.Fatal("replayed transfer accepted")
	}
}

func TestAbortAndTransferErrors(t *testing.T) {
	_, s := local(t)
	f := &fakeUpload{}
	r := stageTestFile(t, s, f, []byte("text"))
	r.Op = "uploadCancel"
	if _, err := s.uploadWith(s.ctx, r, f); err != nil {
		t.Fatal(err)
	}
	r.Op = "upload"
	if _, err := s.uploadWith(s.ctx, r, f); err == nil || f.kind != "" || f.message != nil {
		t.Fatal("canceled upload sent")
	}
	r.Op = "uploadPart"
	r.Offset = 0
	r.Size = -1
	if _, err := s.uploadWith(s.ctx, r, f); err == nil {
		t.Fatal("invalid transfer size")
	}
	for _, issue := range []string{"format", "transfer", "uncertain"} {
		f = &fakeUpload{uploadError: issue == "transfer", sendError: issue == "uncertain"}
		r = stageTestFile(t, s, f, []byte("sample"))
		if issue == "format" {
			r.Filename = "../a.txt"
		}
		v, err := s.uploadWith(s.ctx, r, f)
		if err != nil || v["error"] != issue || (f.message != nil) != (issue == "uncertain") {
			t.Fatal(v, err)
		}
	}
	var n int
	if err := s.db.QueryRow("SELECT count(*) FROM messages").Scan(&n); err != nil || n != 0 {
		t.Fatal("failed upload cached")
	}
}

func TestPhotoVideoUpload(t *testing.T) {
	for _, photo := range []bool{true, false} {
		_, s := local(t)
		f := &fakeUpload{}
		var small bytes.Buffer
		if err := jpeg.Encode(&small, image.NewRGBA(image.Rect(0, 0, 5, 4)), nil); err != nil {
			t.Fatal(err)
		}
		data := []byte("\x00\x00\x00\x18ftypmp42fixture")
		if photo {
			data = small.Bytes()
		}
		mime := "video/mp4"
		if photo {
			mime = "image/jpeg"
		}
		r := stageTestFile(t, s, f, data, mime)
		r.Thumbnail = small.Bytes()
		r.Width, r.Height = 5, 4
		r.Filename, r.MIME = "video.mp4", "video/mp4"
		r.Seconds = 17
		if photo {
			r.Filename, r.MIME = "photo.jpg", "image/jpeg"
		}
		v, err := s.uploadWith(s.ctx, r, f)
		if err != nil || v["cached"] != true {
			t.Fatal(v, err)
		}
		preview, err := s.storedMedia(s.ctx, request{JID: r.JID, ID: "ack"})
		if err != nil || !bytes.Equal(mediaFields(preview, object{}), small.Bytes()) {
			t.Fatal("missing local preview", err)
		}
		if photo && f.kind != wa.MediaImage || !photo && (f.kind != wa.MediaVideo || f.message.GetVideoMessage().GetSeconds() != 17) {
			t.Fatal("bad media type")
		}
	}
}

func TestOpusVoiceNote(t *testing.T) {
	// One synthetic mono Opus silence frame in a minimal MediaRecorder stream.
	webm := []byte("\x1a\x45\xdf\xa3\x80\x18\x53\x80\x67\xff\x86\x86A_OPUS\x63\xa2\x93OpusHead\x01\x01\x38\x01\x80\xbb\x00\x00\x00\x00\x00\x1f\x43\xb6\x75\xff\xa3\x87\x81\x00\x00\x80\xf8\xff\xfe")
	for _, b := range [][]byte{nil, webm[:len(webm)-1], append(bytes.Clone(webm), 0)} {
		if err := remuxVoice(context.Background(), bytes.NewReader(b), io.Discard, "audio/webm"); err == nil {
			t.Fatal("accepted invalid audio")
		}
	}
	_, s := local(t)
	f := &fakeUpload{}
	r := stageTestFile(t, s, f, webm, "audio/webm")
	r.MIME, r.Filename, r.Seconds, r.Flag = "audio/webm", "voice-note.ogg", 1, true
	result, err := s.uploadWith(s.ctx, r, f)
	a := f.message.GetViewOnceMessageV2Extension().GetMessage().GetAudioMessage()
	if err != nil || result["cached"] != true || !a.GetPTT() || !a.GetViewOnce() || a.GetSeconds() != 1 || !bytes.HasPrefix(f.data, []byte("OggS")) || !bytes.HasSuffix(f.data, []byte("\xf8\xff\xfe")) {
		t.Fatal(result, err)
	}
	var n int
	if err = s.db.QueryRow("SELECT count(*) FROM messages WHERE kind='once' AND media IS NULL").Scan(&n); err != nil || n != 1 {
		t.Fatal("listen-once audio must not be persisted")
	}
}

func TestLongVoiceUpload(t *testing.T) {
	_, s := local(t)
	head := []byte("\x1a\x45\xdf\xa3\x80\x18\x53\x80\x67\xff\x86\x86A_OPUS\x63\xa2\x93OpusHead\x01\x01\x38\x01\x80\xbb\x00\x00\x00\x00\x00\x1f\x43\xb6\x75\xff")
	packet := append([]byte("\xa3\xd0\x81\x00\x00\x80\xf8"), make([]byte, 75)...)
	data := append(head, bytes.Repeat(packet, 125000)...)
	if len(data) <= fullMediaLimit {
		t.Fatal("short test data")
	}
	f := &fakeUpload{}
	r := stageTestFile(t, s, f, data, "audio/webm")
	if s.uploads.active.spool == nil {
		t.Fatal("whole note buffered")
	}
	spool := s.uploads.active.spool
	r.Filename, r.Seconds = "voice-note.ogg", 2500
	r.Waveform = make([]byte, 64)
	r.Waveform[0], r.Waveform[63] = 51, 96
	res, err := s.uploadWith(s.ctx, r, f)
	if err != nil || res["cached"] != true || f.kind != wa.MediaAudio || len(f.data) <= fullMediaLimit || f.message.GetAudioMessage().GetSeconds() != 2500 {
		t.Fatal("voice was truncated or refused", res, err, len(f.data))
	}
	if !bytes.Equal(f.message.GetAudioMessage().GetWaveform(), r.Waveform) {
		t.Fatal("lost outgoing voice envelope")
	}
	cached, err := s.storedMedia(s.ctx, request{JID: r.JID, ID: "ack"})
	if err != nil {
		t.Fatal(err)
	}
	row := object{}
	mediaFields(cached, row)
	peaks, _ := row["waveform"].([]byte)
	if !bytes.Equal(peaks, r.Waveform) {
		t.Fatal("did not restore voice peaks from local cache")
	}
	if _, err = spool.Stat(); err == nil {
		t.Fatal("voice spool still open")
	}
}

func TestLargeFileUpload(t *testing.T) {
	for _, mime := range []string{"video/mp4", "image/jpeg", "text/plain", "application/pdf"} {
		t.Run(mime, func(t *testing.T) {
			_, s := local(t)
			data := bytes.Repeat([]byte("A"), (9<<20)+3)
			name := "example.txt"
			switch mime {
			case "video/mp4":
				name = "movie.mp4"
				copy(data, []byte("\x00\x00\x00\x18ftypmp42fixture"))
			case "image/jpeg":
				name = "photo.jpg"
				var raw bytes.Buffer
				if err := jpeg.Encode(&raw, image.NewRGBA(image.Rect(0, 0, 3, 2)), nil); err != nil {
					t.Fatal(err)
				}
				copy(data, raw.Bytes())
			case "application/pdf":
				name = "sample.pdf"
				copy(data, []byte("%PDF-"))
			case "text/plain":
				copy(data[65535:], []byte("א😀ב"))
			}
			sender := &fakeUpload{}
			r := stageTestFile(t, s, sender, data, mime)
			r.Filename = name
			r.Seconds = 100000
			r.Width = 3
			r.Height = 2
			spool := s.uploads.active.spool
			if info, err := spool.Stat(); err != nil || info.Size() != int64(len(data)) {
				t.Fatal("wrong staged size")
			}
			invalidMIME := r
			invalidMIME.MIME = "other"
			if _, err := s.uploadWith(s.ctx, invalidMIME, sender); err == nil {
				t.Fatal("MIME changed mid-transfer")
			}
			res, err := s.uploadWith(s.ctx, r, sender)
			if err != nil || res["cached"] != true || !bytes.Equal(sender.data, data) {
				t.Fatal("large upload failed", res, err)
			}
			if _, err = spool.Stat(); err == nil {
				t.Fatal("file still open")
			}
		})
	}
}

func TestTextWindow(t *testing.T) {
	for _, n := range []int{65533, 65534, 65535, 65536, 65537} {
		for _, v := range []struct {
			s  string
			ok bool
		}{{"א😀ב", true}, {"\x00", false}, {"\xf0\x9f", false}, {"\xc0\x80", false}} {
			data := append(bytes.Repeat([]byte("a"), n), v.s...)
			if validText(context.Background(), bytes.NewReader(data)) != v.ok {
				t.Fatal("text boundary", n)
			}
		}
	}
}

func TestAudioAttachmentsStayFiles(t *testing.T) {
	for mime, v := range map[string][2]string{
		"audio/wav":  {"clip.wav", "RIFF0000WAVE..."},
		"audio/mpeg": {"clip.mp3", "ID3........."},
		"audio/mp4":  {"clip.m4a", "0000ftypM4A "},
		"audio/aac":  {"clip.aac", "\xff\xf1.........."},
	} {
		t.Run(mime, func(t *testing.T) {
			_, s := local(t)
			sender := &fakeUpload{}
			r := stageTestFile(t, s, sender, []byte(v[1]), mime)
			r.Filename = v[0]
			r.Seconds = 8
			res, err := s.uploadWith(s.ctx, r, sender)
			msg := sender.message.GetAudioMessage()
			if err != nil || res["cached"] != true || string(sender.data) != v[1] || msg.GetPTT() || msg.GetMimetype() != mime || msg.GetSeconds() != 8 {
				t.Fatal("wrong file audio", err, res)
			}
			if _, err = uploadKind(r, []byte("<html>fake music</html>")); err == nil {
				t.Fatal("fake audio accepted")
			}
			r.Flag = true
			if _, err = uploadKind(r, []byte(v[1])); err == nil {
				t.Fatal("audio attachment tagged as a private voice note")
			}
		})
	}
}

func TestRecordedVideoNote(t *testing.T) {
	r := request{uploadSpec: uploadSpec{MIME: "video/mp4", Filename: "video.mp4", Seconds: 2, Width: 480, Height: 480, PTV: true}}
	sample := []byte("0000ftypisom00")
	if _, err := readerKind(context.Background(), r, bytes.NewReader(sample)); err != nil {
		t.Fatal(err)
	}
	msg := uploadedMessage(wa.MediaVideo, r, wa.UploadResponse{}, nil)
	if msg.GetPtvMessage().GetWidth() != 480 || msg.GetVideoMessage() != nil {
		t.Fatal("video note lost its PTV envelope")
	}
	r.Height = 360
	if _, err := readerKind(context.Background(), r, bytes.NewReader(sample)); err == nil {
		t.Fatal("non-square PTV")
	}
	r.PTV = false
	if uploadedMessage(wa.MediaVideo, r, wa.UploadResponse{}, nil).GetVideoMessage() == nil {
		t.Fatal("ordinary video")
	}
}
