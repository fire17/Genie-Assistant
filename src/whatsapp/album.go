package whatsapp

import (
	"regexp"
	"strings"

	"github.com/polymorfa/hypermeow/proto/waCommon"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"google.golang.org/protobuf/proto"
)

type localAlbum struct {
	ID    string
	Index int32
}

var galleryID = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)

// Each attachment has its own host approval. Annotate only the cache copy
// after an acknowledgement. Never send an extra parent or alter the wire
// message, since another item from the review sheet might be cancelled.
func cachedGalleryItem(m *e2e.Message, album *localAlbum) *e2e.Message {
	if album == nil || album.Index < 0 || !galleryID.MatchString(album.ID) {
		return m
	}
	return withAlbum(m, &e2e.MessageAssociation{
		ParentMessageKey: &waCommon.MessageKey{ID: proto.String("genie-gallery:" + album.ID)},
		MessageIndex:     proto.Int32(album.Index),
	})
}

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
