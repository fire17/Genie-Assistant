package whatsapp

import (
	"context"
	"encoding/json"
	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"time"
)

type historyPeer interface {
	IsLoggedIn() bool
	SendPeerMessage(context.Context, *e2e.Message) (wa.SendResponse, error)
}

func approvedEarlier(data []byte, r request) bool {
	var wire map[string]any
	return json.Unmarshal(data, &wire) == nil && wire["op"] == r.Op && wire["phase"] == "confirmed" && r.Phase == "confirmed" && wire["jid"] == r.JID && wire["id"] == r.ID && r.ID != ""
}

// Request one page from the owner's primary device. The caller can identify
// the local boundary but cannot choose a destination or supply a timestamp.
func (s *session) earlier(ctx context.Context, r request, peer historyPeer) (object, error) {
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID || r.ID == "" || r.Phase != "confirmed" || r.Op != "earlier" {
		return nil, invalid
	}
	var oldest types.MessageInfo
	var sec int64
	err = s.db.QueryRowContext(ctx, `SELECT m.id,m.ts,m.mine FROM messages m WHERE m.jid=? AND NOT EXISTS(
 SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)
 ORDER BY m.ts,m.id LIMIT 1`, r.JID).Scan(&oldest.ID, &sec, &oldest.IsFromMe)
	if err != nil || oldest.ID != r.ID || sec <= 0 {
		return object{"status": "changed"}, nil
	}
	if !peer.IsLoggedIn() {
		return object{"status": "offline"}, nil
	}
	oldest.Chat, oldest.Timestamp = j, time.Unix(sec, 0)
	msg := s.client.BuildHistorySyncRequest(&oldest, 80)
	if _, err = peer.SendPeerMessage(ctx, msg); err != nil {
		return object{"status": "retry"}, nil
	}
	return object{"requested": true}, nil
}
