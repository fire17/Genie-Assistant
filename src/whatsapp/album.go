package whatsapp

import (
	"strings"

	"github.com/polymorfa/hypermeow/proto/waCommon"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"google.golang.org/protobuf/proto"
)

func mediaAlbum(m *e2e.Message) *e2e.MessageAssociation {
	a := m.GetMessageContextInfo().GetMessageAssociation()
	id := a.GetParentMessageKey().GetID()
	if a.GetAssociationType() != e2e.MessageAssociation_MEDIA_ALBUM || len(id) == 0 || len(id) > 256 || strings.ContainsAny(id, "\n\r\x00") {
		return nil
	}
	return a
}

// Keep only the album reference from a discarded outer wrapper. The SDK can
// also deliver a pre-unwrapped child alongside a separate raw envelope.
func withAlbum(m *e2e.Message, a *e2e.MessageAssociation) *e2e.Message {
	if a == nil || (m.GetImageMessage() == nil && m.GetVideoMessage() == nil) || mediaAlbum(m) != nil {
		return m
	}
	out := proto.Clone(m).(*e2e.Message)
	if out.MessageContextInfo == nil {
		out.MessageContextInfo = &e2e.MessageContextInfo{}
	}
	out.MessageContextInfo.MessageAssociation = &e2e.MessageAssociation{
		AssociationType:  e2e.MessageAssociation_MEDIA_ALBUM.Enum(),
		ParentMessageKey: &waCommon.MessageKey{ID: proto.String(a.GetParentMessageKey().GetID())},
		MessageIndex:     a.MessageIndex,
	}
	return out
}
