package whatsapp

import (
	"testing"

	"github.com/polymorfa/hypermeow/proto/waCommon"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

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
