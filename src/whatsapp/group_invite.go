package whatsapp

import (
	"context"
	"encoding/json"
	"strings"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/types"
)

type groupInviteReader interface {
	GetGroupInviteLink(context.Context, types.JID, bool) (string, error)
}

var _ groupInviteReader = (*wa.Client)(nil)

// This is deliberately a read, never a rotation. No URL is written to the
// chat database or returned in an error. Only show the canonical invite.
func (s *session) readGroupInvite(ctx context.Context, group types.JID, reader groupInviteReader) (object, error) {
	link, err := reader.GetGroupInviteLink(ctx, group, false)
	if err != nil || ctx.Err() != nil || s.ctx.Err() != nil {
		return object{"error": "denied"}, nil
	}
	token, ok := strings.CutPrefix(link, wa.InviteLinkPrefix)
	if !ok || token == "" || strings.IndexFunc(token, func(c rune) bool {
		return !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '_' || c == '-')
	}) >= 0 {
		return object{"error": "denied"}, nil
	}
	return object{"invite": link}, nil
}

// Require the precise host-reviewed request. JSON aliases must never turn
// an ordinary group metadata request into permission to expose the link.
func exactInviteApproval(data []byte, r request) bool {
	var wire map[string]any
	return json.Unmarshal(data, &wire) == nil && len(wire) == 5 && wire["op"] == "groupInvite" && wire["phase"] == "confirmed" &&
		wire["jid"] == r.JID && wire["name"] == r.Name && wire["before"] == r.Before
}
