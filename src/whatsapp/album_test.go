package whatsapp

import (
	"context"
	"encoding/json"
	"testing"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/proto/waCommon"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

type galleryUpload struct {
	fakeUpload
	id    string
	sends int
}

func (c *galleryUpload) SendMessage(ctx context.Context, jid types.JID, m *e2e.Message, extra ...wa.SendRequestExtra) (wa.SendResponse, error) {
	c.sends++
	result, err := c.fakeUpload.SendMessage(ctx, jid, m, extra...)
	result.ID = c.id
	return result, err
}

func TestConfirmedGalleryAlbum(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("222", types.DefaultUserServer)
	hint := `{"id":"11111111-1111-4111-8111-111111111111","index":0}`
	send := func(id, album string, fail bool) {
		t.Helper()
		sender := &galleryUpload{id: id}
		sender.sendError = fail
		r := stageTestFile(t, s, &sender.fakeUpload, []byte("\x00\x00\x00\x18ftypmp42fixture"), "video/mp4")
		r.Filename, r.Seconds, r.Width, r.Height = "movie.mp4", 20, 240, 480
		if err := json.Unmarshal([]byte(`{"localAlbum":`+album+`}`), &r); err != nil {
			t.Fatal(err)
		}
		res, err := s.uploadWith(s.ctx, r, sender)
		if err != nil || fail && res["error"] != "uncertain" || !fail && res["cached"] != true {
			t.Fatal(res, err)
		}
		if sender.sends != 1 || sender.message.GetVideoMessage() == nil || sender.message.MessageContextInfo != nil {
			t.Fatal("local grouping must never change a network message or send a parent")
		}
	}
	send("first", hint, false)
	send("next", `{"id":"11111111-1111-4111-8111-111111111111","index":1}`, false)
	send("another", `{"id":"22222222-2222-4222-8222-222222222222","index":0}`, false)
	send("invalid", `{"id":"arbitrary","index":1}`, false)
	send("failed", hint, true)
	// Linked history may supply the same video without a parent and with
	// a better thumbnail. Keep the confirmed selection across that replay.
	cached, err := s.storedMedia(s.ctx, request{JID: j.String(), ID: "first"})
	if err != nil {
		t.Fatal(err)
	}
	cached.MessageContextInfo = nil
	cached.VideoMessage.JPEGThumbnail = syntheticAvatar(t, 64)
	replay := sample(j, "first", 40, cached)
	replay.Info.IsFromMe = true
	s.insert(j, replay, false)
	rows := messagesByID(t, s, j)
	first, next := rows["first"], rows["next"]
	if first["album"] == nil || first["album"] != next["album"] || first["albumIndex"] != int32(0) || next["albumIndex"] != int32(1) {
		t.Fatal("approved same-selection videos lost their order or grouping")
	}
	if rows["another"]["album"] == first["album"] || rows["invalid"]["album"] != nil || rows["failed"] != nil {
		t.Fatal("an unrelated or unsuccessful upload changed the album")
	}
}

func albumContext() *e2e.MessageContextInfo {
	return &e2e.MessageContextInfo{MessageAssociation: &e2e.MessageAssociation{
		AssociationType:  e2e.MessageAssociation_MEDIA_ALBUM.Enum(),
		ParentMessageKey: &waCommon.MessageKey{ID: proto.String("batch")},
		MessageIndex:     proto.Int32(0),
	}}
}

func TestLiveAlbum(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	child := &e2e.Message{ImageMessage: &e2e.ImageMessage{JPEGThumbnail: syntheticAvatar(t, 64)}}
	e := sample(j, "photo", 1, child)
	s.handle(e)
	before := messagesByID(t, s, j)["photo"]
	if before["album"] != nil {
		t.Fatal("standalone image grouped")
	}
	child.ImageMessage.JPEGThumbnail = nil
	context := albumContext()
	e.RawMessage = &e2e.Message{DeviceSentMessage: &e2e.DeviceSentMessage{Message: &e2e.Message{
		MessageContextInfo: context, AssociatedChildMessage: &e2e.FutureProofMessage{Message: child},
	}}}
	s.handle(e)
	row := messagesByID(t, s, j)["photo"]
	if row["album"] != "batch" || row["albumIndex"] != int32(0) || child.MessageContextInfo != nil {
		t.Fatal(row)
	}
	if p, err := s.preview(s.ctx, request{JID: j.String(), ID: "photo"}); err != nil || p["mime"] != "image/jpeg" {
		t.Fatal("lost existing thumbnail")
	}
	context.MessageAssociation.AssociationType = e2e.MessageAssociation_HD_IMAGE_DUAL_UPLOAD.Enum()
	e.Info.ID = "dual"
	s.handle(e)
	if messagesByID(t, s, j)["dual"]["album"] != nil {
		t.Fatal("alternate media grouped")
	}
}
