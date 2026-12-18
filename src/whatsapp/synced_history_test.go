package whatsapp

import (
	"fmt"
	"testing"
	"time"

	"github.com/polymorfa/hypermeow/proto/waHistorySync"
	"github.com/polymorfa/hypermeow/proto/waSyncAction"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

func TestSyncedCallsAndPins(t *testing.T) {
	_, s := local(t)
	a, b := "111@s.whatsapp.net", "222@s.whatsapp.net"
	h := &events.HistorySync{Data: &waHistorySync.HistorySync{Conversations: []*waHistorySync.Conversation{
		{ID: &a, Pinned: proto.Uint32(1), ConversationTimestamp: proto.Uint64(12)},
		{ID: &b, Pinned: proto.Uint32(2), ConversationTimestamp: proto.Uint64(34)},
	}}}
	for i := 0; i <= 100; i++ {
		h.Data.CallLogRecords = append(h.Data.CallLogRecords, &waSyncAction.CallLogRecord{
			CallID: proto.String(fmt.Sprint(i)), CallCreatorJID: &a, StartTime: proto.Int64(1760000000 + int64(i)), IsIncoming: proto.Bool(true), IsVideo: proto.Bool(true), CallResult: waSyncAction.CallLogRecord_MISSED.Enum()})
	}
	s.history(h)
	s.history(h)
	rows, err := s.list(request{})
	if err != nil || rows["chats"].([]object)[0]["jid"] != a {
		t.Fatal(rows, err)
	}
	j, _ := types.ParseJID(b)
	s.handle(&events.Pin{JID: j, Timestamp: time.Now(), Action: &waSyncAction.PinAction{Pinned: proto.Bool(true)}})
	s.history(h)
	rows, err = s.list(request{})
	if err != nil || rows["chats"].([]object)[0]["jid"] != b {
		t.Fatal(rows, err)
	}
	page, err := s.recentCalls()
	if err != nil || page["more"] != true || len(page["calls"].([]object)) != 100 {
		t.Fatal(err)
	}
	page, err = s.callPage(request{Offset: 100})
	if err != nil || len(page["calls"].([]object)) != 1 {
		t.Fatal(err)
	}
	e := page["calls"].([]object)[0]
	if e["video"] != true || e["direction"] != "missed" || e["at"] != int64(1760000000000) {
		t.Fatal(e)
	}
}

func TestCallHistoryBeforeContactMapping(t *testing.T) {
	_, s := local(t)
	lid := types.NewJID("777", types.HiddenUserServer)
	pn := types.NewJID("12345", types.DefaultUserServer)
	log := &waSyncAction.CallLogRecord{CallID: proto.String("call-test"), CallCreatorJID: proto.String(lid.String()), StartTime: proto.Int64(1760000000), IsIncoming: proto.Bool(true), CallResult: waSyncAction.CallLogRecord_MISSED.Enum()}
	s.syncCall(log, 100)
	// Mapping arrives on a later history page, without replaying the call.
	s.client.Store.LIDs = &linkedTestMapping{lid: lid, pn: pn}
	h := &events.HistorySync{Data: &waHistorySync.HistorySync{Conversations: []*waHistorySync.Conversation{{ID: proto.String(pn.String()), DisplayName: proto.String("Caller")}}}}
	s.history(h)
	s.history(h)
	page, err := s.callPage(request{JID: pn.String()})
	if err != nil || len(page["calls"].([]object)) != 1 {
		t.Fatal("missing linked call", page, err)
	}
	c := page["calls"].([]object)[0]
	if c["known"] != true || c["name"] != "Caller" || c["direction"] != "missed" {
		t.Fatal(c)
	}
}
