package whatsapp

import (
	"context"
	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
	"testing"
)

type olderPeer struct {
	sent []*e2e.Message
	on   bool
}

func (p *olderPeer) IsLoggedIn() bool { return p.on }
func (p *olderPeer) SendPeerMessage(ctx context.Context, m *e2e.Message) (wa.SendResponse, error) {
	p.sent = append(p.sent, m)
	return wa.SendResponse{}, nil
}
func TestEarlier(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	p := &olderPeer{}
	for _, v := range []struct {
		id  string
		sec int64
	}{{"b", 100}, {"c", 101}} {
		m := sample(j, v.id, v.sec, &e2e.Message{Conversation: proto.String("text")})
		m.Info.IsFromMe = v.id == "b"
		s.insert(j, m, true)
	}
	req := request{JID: j.String(), Op: "earlier", ID: "b"}
	if _, err := s.earlier(s.ctx, req, p); err == nil {
		t.Fatal("approval")
	}
	req.Phase = "confirmed"
	if out, _ := s.earlier(s.ctx, req, p); out["status"] != "offline" {
		t.Fatal("offline")
	}
	p.on = true
	if out, _ := s.earlier(s.ctx, req, p); out["requested"] != true || len(p.sent) != 1 {
		t.Fatal("request")
	}
	r := p.sent[0].GetProtocolMessage().GetPeerDataOperationRequestMessage().GetHistorySyncOnDemandRequest()
	if r.GetChatJID() != j.String() || r.GetOldestMsgID() != "b" || !r.GetOldestMsgFromMe() || r.GetOldestMsgTimestampMS() != 100 || r.GetOnDemandMsgCount() != 80 {
		t.Fatal("wrong cursor")
	}
	s.insert(j, sample(j, "a", 99, &e2e.Message{Conversation: proto.String("older")}), false)
	if out, _ := s.earlier(s.ctx, req, p); out["status"] != "changed" || len(p.sent) != 1 {
		t.Fatal("stale")
	}
	if approvedEarlier([]byte(`{"op":"earlier","phase":"confirmed","id":"b","jid":"456@s.whatsapp.net"}`), req) {
		t.Fatal("wrong chat")
	}
}
