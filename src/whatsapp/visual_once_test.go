package whatsapp

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/jpeg"
	"testing"

	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

func stageVisualOnce(t *testing.T, s *session, f *fakeUpload, photo bool) request {
	t.Helper()
	j := types.NewJID("222", types.DefaultUserServer)
	if err := s.upsert(j, "Fixture", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	var small bytes.Buffer
	if err := jpeg.Encode(&small, image.NewRGBA(image.Rect(0, 0, 5, 4)), nil); err != nil {
		t.Fatal(err)
	}
	payload := []byte("\x00\x00\x00\x18ftypmp42fixture")
	r := request{Op: "uploadVisualPart", JID: j.String(), Flag: true}
	r.Transfer = "00000000-0000-0000-0000-000000000123"
	r.MIME, r.Filename, r.Seconds = "video/mp4", "video.mp4", 2
	if photo {
		payload = small.Bytes()
		r.MIME, r.Filename, r.Seconds = "image/jpeg", "photo.jpg", 0
	}
	r.Size = int64(len(payload))
	r.Text = base64.StdEncoding.EncodeToString(payload)
	result, err := s.uploadWith(s.ctx, r, f)
	if err != nil || result["staged"] != true || f.kind != "" || f.message != nil {
		t.Fatal("unexpected staging", result, err)
	}
	r.Op, r.Phase, r.Text = "uploadVisualOnce", "confirmed", "private caption"
	r.Width, r.Height = 5, 4
	return r
}

func TestVisualOnceTransportAndPrivacy(t *testing.T) {
	for _, photo := range []bool{true, false} {
		_, s := local(t)
		f := &fakeUpload{}
		r := stageVisualOnce(t, s, f, photo)
		out, err := s.uploadWith(s.ctx, r, f)
		if err != nil || out["cached"] != true {
			t.Fatal(out, err)
		}
		m := f.message.GetViewOnceMessageV2().GetMessage()
		if m == nil || f.message.GetImageMessage() != nil || f.message.GetVideoMessage() != nil || unwrap(f.message).private != "once" {
			t.Fatal("missing private wrapper")
		}
		if photo {
			img := m.GetImageMessage()
			if !img.GetViewOnce() || img.GetCaption() != r.Text || len(img.GetJPEGThumbnail()) > 0 {
				t.Fatal("unprotected image")
			}
		} else {
			v := m.GetVideoMessage()
			if !v.GetViewOnce() || v.GetCaption() != r.Text || v.GetSeconds() != 2 || len(v.GetJPEGThumbnail()) > 0 {
				t.Fatal("unprotected video")
			}
		}
		var n int
		if err = s.db.QueryRow("SELECT count(*) FROM messages WHERE kind='once' AND body=? AND media IS NULL", privateLabel("once")).Scan(&n); err != nil || n != 1 {
			t.Fatal("media or private caption retained", err)
		}
		if _, err = s.storedMedia(s.ctx, request{JID: r.JID, ID: "ack"}); err == nil {
			t.Fatal("one-time media recoverable")
		}
		if _, err = s.uploadWith(s.ctx, r, f); err == nil {
			t.Fatal("replay accepted")
		}
	}
}

func TestVisualOnceCannotDowngrade(t *testing.T) {
	_, s := local(t)
	f := &fakeUpload{}
	r := stageVisualOnce(t, s, f, true)
	for _, change := range []func(*request){
		func(x *request) { x.Op = "upload"; x.Flag = false },
		func(x *request) { x.Flag = false },
		func(x *request) { x.Phase = "" },
		func(x *request) { x.PTV = true },
		func(x *request) { x.LocalAlbum = &localAlbum{} },
		func(x *request) { x.JID = "333@s.whatsapp.net" },
		func(x *request) { x.MIME = "application/pdf" },
	} {
		bad := r
		change(&bad)
		if _, err := s.uploadWith(s.ctx, bad, f); err == nil || f.message != nil || f.data != nil {
			t.Fatal("unsafe upload")
		}
	}
	f.sendError = true
	out, err := s.uploadWith(s.ctx, r, f)
	if err != nil || out["error"] != "uncertain" || !f.message.GetViewOnceMessageV2().GetMessage().GetImageMessage().GetViewOnce() {
		t.Fatal(out, err)
	}
	sent := proto.Clone(f.message)
	if _, err = s.uploadWith(s.ctx, r, f); err == nil || !proto.Equal(sent, f.message) {
		t.Fatal("retry accepted")
	}
	var n int
	if err = s.db.QueryRow("SELECT count(*) FROM messages").Scan(&n); err != nil || n != 0 {
		t.Fatal("uncertain send saved")
	}
}
func TestVisualOnceExactConfirmation(t *testing.T) {
	input := `{"op":"uploadVisualOnce","flag":true,"phase":"confirmed","jid":"111@s.whatsapp.net","name":"Example","filename":"photo.jpg","width":5,"height":4,"mime":"image/jpeg","transfer":"00000000-0000-0000-0000-000000000123","size":200,"text":"caption"`
	for _, extra := range []string{"", `,"Op":"uploadVisualOnce"`, `,"Flag":false`, `,"Phase":"confirmed"`, `,"thumbnail":"AA=="`, `,"localAlbum":{}`} {
		wire := []byte(input + extra + "}")
		var r request
		if json.Unmarshal(wire, &r) != nil || exactVisualApproval(wire, r) != (extra == "") {
			t.Fatal("invalid confirmation", extra)
		}
	}
}
