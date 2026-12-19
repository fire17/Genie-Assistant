package whatsapp

import (
	"bytes"
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

type buttonTarget struct {
	sent int
	to   types.JID
	wire *e2e.Message
}

func (p *buttonTarget) SendMessage(_ context.Context, j types.JID, msg *e2e.Message, _ ...wa.SendRequestExtra) (wa.SendResponse, error) {
	p.sent++
	p.to = j
	p.wire = msg
	return wa.SendResponse{ID: "answer", Timestamp: time.Unix(12, 0)}, nil
}
func TestButtonReplayAndReply(t *testing.T) {
	_, s := local(t)
	room := types.NewJID("100-200", types.GroupServer)
	me := types.NewJID("123", types.DefaultUserServer)
	s.client.Store.ID = &me
	// An older installation received the text but discarded the options.
	s.handle(sample(room, "q", 10, &e2e.Message{Conversation: proto.String("Pick one")}))
	incoming := &olderPeer{on: true}
	requestOriginal := request{Op: "refreshButtons", JID: room.String(), ID: "q"}
	got, err := s.refreshButtons(s.ctx, requestOriginal, incoming)
	if err != nil || got["requested"] != true || len(incoming.sent) != 1 {
		t.Fatal("original request", err)
	}
	keys := incoming.sent[0].GetProtocolMessage().GetPeerDataOperationRequestMessage().GetPlaceholderMessageResendRequest()
	if len(keys) != 1 || keys[0].GetMessageKey().GetRemoteJID() != room.String() || keys[0].GetMessageKey().GetID() != "q" || keys[0].GetMessageKey().GetFromMe() || keys[0].GetMessageKey().GetParticipant() != "111@s.whatsapp.net" {
		t.Fatal("request must address only the selected group item")
	}
	flow := quickReplyFixtureFlow("quick_reply", `{"id":"private-a","display_text":"בוקר"}`)
	flow.GetNativeFlowMessage().Buttons = append(flow.GetNativeFlowMessage().Buttons, quickReplyFixtureFlow("quick_reply", `{"id":"private-b","display_text":"ערב"}`).GetNativeFlowMessage().Buttons...)
	event := sample(room, "q", 10, &e2e.Message{InteractiveMessage: flow})
	event.UnavailableRequestID = "request"
	other := *event
	other.Info.Sender = types.NewJID("999", types.DefaultUserServer)
	s.handle(&other)
	flow.Body.Text = proto.String("Different question")
	s.handle(event)
	if original := messagesByID(t, s, room)["q"]; original["text"] != "Pick one" || original["quickReplies"] != nil {
		t.Fatal("attached options to a different message", original)
	}
	flow.Body.Text = proto.String("Pick one")
	s.handle(event)
	s.handle(event)
	rows := messagesByID(t, s, room)
	view, _ := json.Marshal(rows)
	if len(rows) != 1 || bytes.Contains(view, []byte("private-")) || bytes.Contains(view, []byte("unrelated")) || !bytes.Contains(view, []byte(`"quickReplies":["בוקר","ערב"]`)) {
		t.Fatal("wrong public choices", string(view))
	}
	var unread int
	if err = s.db.QueryRow("select unread from conversations where jid=?", room.String()).Scan(&unread); err != nil || unread != 1 {
		t.Fatal("replayed message changed unread", unread, err)
	}
	if _, err = s.refreshButtons(s.ctx, requestOriginal, incoming); err == nil || len(incoming.sent) != 1 {
		t.Fatal("already has buttons")
	}
	r := request{Op: "quickReply", JID: room.String(), ID: "q", Revision: rows["q"]["quickReplyRevision"].(string), Offset: 1}
	target := &buttonTarget{}
	out, err := s.answerButton(s.ctx, r, target)
	if err != nil || out["cached"] != true || target.sent != 1 || target.to != room {
		t.Fatal("missing answer", err, out)
	}
	response := target.wire.GetInteractiveResponseMessage()
	if response.GetBody().GetText() != "ערב" || !strings.Contains(response.GetNativeFlowResponseMessage().GetParamsJSON(), "private-b") || response.GetContextInfo().GetParticipant() != "111@s.whatsapp.net" || response.GetContextInfo().GetStanzaID() != "q" {
		t.Fatal("wrong reply or author")
	}
	reply := messagesByID(t, s, room)["answer"]
	if reply["mine"] != true || reply["replyId"] != "q" || reply["text"] != "ערב" || reply["quickReplies"] != nil {
		t.Fatal("wrong local echo", reply)
	}
	single, err := s.thread(request{JID: room.String(), Phase: "buttons", ID: "q"})
	recovered, _ := single["messages"].([]object)
	if err != nil || len(recovered) != 1 || recovered[0]["quickReplyRevision"] != r.Revision {
		t.Fatal("single-message recovery returned the wrong selection", err, single)
	}
	for _, k := range []string{"q", "answer"} {
		bad := r
		bad.ID = k
		bad.Offset = 2
		s.answerButton(s.ctx, bad, target)
	}
	flow.GetNativeFlowMessage().Buttons[1].ButtonParamsJSON = proto.String(`{"id":"private-c","display_text":"ערב"}`)
	event.IsEdit = true
	event.UnavailableRequestID = ""
	s.handle(event)
	updated := messagesByID(t, s, room)["q"]["quickReplyRevision"]
	if updated == r.Revision || updated == nil {
		t.Fatal("changed option was not updated")
	}
	if x, _ := s.answerButton(s.ctx, r, target); x["error"] != "changed" {
		t.Fatal("stale tap")
	}
	r.Revision = updated.(string)
	s.revoke(room.String(), "q", 15)
	s.answerButton(s.ctx, r, target)
	if target.sent != 1 {
		t.Fatal("duplicate, invalid or stale answer sent")
	}
}

func TestButtonWireRequiresExactChoice(t *testing.T) {
	rev := strings.Repeat("c", 64)
	base := `{"op":"quickReply","jid":"123@s.whatsapp.net","id":"q","revision":"` + rev + `"`
	for i, tail := range []string{`,"offset":0}`, `}`, `,"offset":null}`, `,"offset":-1}`, `,"offset":0,"text":"custom"}`, `,"offset":1,"options":["other"]}`} {
		data := []byte(base + tail)
		var r request
		if err := json.Unmarshal(data, &r); err != nil || exactButtonRequest(data, r) != (i == 0) {
			t.Fatalf("wire case %d", i)
		}
	}
}
