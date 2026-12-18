package whatsapp

import (
	"encoding/json"
	"github.com/polymorfa/hypermeow/proto/waCommon"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/proto/waHistorySync"
	"github.com/polymorfa/hypermeow/proto/waWeb"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
	"strings"
	"testing"
	"time"
)

func TestLinkedStatusLifetime(t *testing.T) {
	_, s := local(t)
	who := types.NewJID("220", types.DefaultUserServer)
	now := time.Now()
	sample := func(id string) *events.Message {
		return &events.Message{Info: types.MessageInfo{ID: id, Timestamp: now, MessageSource: types.MessageSource{Chat: types.StatusBroadcastJID, Sender: who}}, Message: &e2e.Message{Conversation: proto.String("hello")}}
	}
	sync := func() {
		key := &waCommon.MessageKey{RemoteJID: proto.String(statusFeed), Participant: proto.String(who.String()), ID: proto.String("story")}
		st := &waWeb.WebMessageInfo{Key: key, Message: sample("story").Message, MessageTimestamp: proto.Uint64(uint64(now.Unix()))}
		s.history(&events.HistorySync{Data: &waHistorySync.HistorySync{StatusV3Messages: []*waWeb.WebMessageInfo{st}}})
	}
	list := func() []object { return s.statusList()["updates"].([]object) }
	sync()
	sync()
	private := sample("hidden")
	private.IsViewOnce = true
	s.incoming(private)
	old := sample("old")
	old.Info.Timestamp = now.Add(-25 * time.Hour)
	s.incoming(old)
	if len(list()) != 1 || list()[0]["text"] != "hello" {
		t.Fatal(list())
	}
	var n int
	if err := s.db.QueryRow("SELECT COUNT(*) FROM conversations").Scan(&n); err != nil || n != 0 {
		t.Fatal("status leaked to inbox")
	}
	photo := sample("picture")
	photo.Message = &e2e.Message{ImageMessage: &e2e.ImageMessage{DirectPath: proto.String("private-locator")}}
	s.incoming(photo)
	if len(list()) != 2 {
		t.Fatal(list())
	}
	rows := list()
	payload, _ := json.Marshal(rows)
	if strings.Contains(string(payload), "private-locator") {
		t.Fatal("private media descriptor")
	}
	id := rows[1]["id"].(string)
	req := request{JID: statusFeed, ID: id}
	if _, e := s.playbackMessage(s.ctx, req); e != nil {
		t.Fatal(e)
	}
	revoke := sample("delete")
	revoke.Message = &e2e.Message{ProtocolMessage: &e2e.ProtocolMessage{Type: e2e.ProtocolMessage_REVOKE.Enum(), Key: &waCommon.MessageKey{ID: proto.String("picture")}}}
	s.incoming(revoke)
	s.incoming(photo)
	if _, e := s.playbackMessage(s.ctx, req); e == nil || len(list()) != 1 {
		t.Fatal("replayed deletion")
	}
	s.broadcasts.clear()
	s.restoreStatuses()
	if len(list()) != 1 || list()[0]["text"] != "hello" {
		t.Fatal("status restore or revoked media replay", list())
	}
	s.incoming(photo)
	if len(list()) != 1 {
		t.Fatal("revoked restored")
	}
	s.broadcasts.clear()
	if len(list()) != 0 {
		t.Fatal("logout retained updates")
	}
	photo.Info.ID = "expires"
	photo.Info.Timestamp = time.Now().Add(-updateLifetime + 300*time.Millisecond)
	s.incoming(photo)
	if len(list()) != 1 {
		t.Fatal("before expiry")
	}
	req.ID = list()[0]["id"].(string)
	time.Sleep(340 * time.Millisecond)
	if _, e := s.playbackMessage(s.ctx, req); e == nil || len(list()) != 0 {
		t.Fatal("expired")
	}
}
