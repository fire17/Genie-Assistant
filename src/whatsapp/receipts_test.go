package whatsapp

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/polymorfa/hypermeow/proto/waWeb"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

func fetchReceipt(t *testing.T, s *session, j types.JID, id string) map[string]int64 {
	t.Helper()
	v := messagesByID(t, s, j)[id]["receipt"]
	if v == nil {
		return nil
	}
	b, ok := v.(json.RawMessage)
	if !ok {
		t.Fatal(v)
	}
	var obj map[string]int64
	if err := json.Unmarshal(b, &obj); err != nil {
		t.Fatal(err)
	}
	return obj
}
func TestReceiptsDoNotGuessTimeOrRegress(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	if err := s.upsert(j, "test", 0, 0, false); err != nil {
		t.Fatal(err)
	}
	emit := func(kind types.ReceiptType, stamp int64, self bool) {
		s.handle(&events.Receipt{MessageSource: types.MessageSource{Chat: j, Sender: j, IsFromMe: self}, Type: kind, Timestamp: time.Unix(stamp, 0), MessageIDs: []string{"1", "2", "in"}})
	}
	if e := s.save(j.String(), "in", 9, false, "", "x", "text", nil, false); e != nil {
		t.Fatal(e)
	}
	emit(types.ReceiptTypeRead, 70, false) // read can race with a send returning
	for _, id := range []string{"1", "2"} {
		if e := s.save(j.String(), id, 10, true, "", "x", "text", nil, false); e != nil {
			t.Fatal(e)
		}
	}
	v := fetchReceipt(t, s, j, "1")
	if v["status"] != 4 || v["readAt"] != 70000 || v["deliveredAt"] != 0 {
		t.Fatal(v)
	}
	emit(types.ReceiptTypeDelivered, 32, false)
	emit(types.ReceiptTypeDelivered, 29, false)
	rev := s.rev.Load()
	emit(types.ReceiptTypeRead, 71, false)
	emit(types.ReceiptTypeReadSelf, 14, true)
	emit(types.ReceiptTypePlayed, 15, true)
	emit(types.ReceiptTypeSender, 12, false)
	if s.rev.Load() != rev {
		t.Fatal("replayed or unrelated receipt caused a change")
	}
	v = fetchReceipt(t, s, j, "2")
	if v["status"] != 4 || v["readAt"] != 70000 || v["deliveredAt"] != 29000 {
		t.Fatal(v)
	}
	if v = fetchReceipt(t, s, j, "in"); v != nil {
		t.Fatal(v)
	}
	emit(types.ReceiptTypePlayed, 90, false)
	out, e := s.list(request{})
	if e != nil {
		t.Fatal(e)
	}
	if e = json.Unmarshal(out["chats"].([]object)[0]["receipt"].(json.RawMessage), &v); e != nil || v["status"] != 5 || v["playedAt"] != 90000 {
		t.Fatal(v, e)
	}
	s.handle(&events.LoggedOut{})
	var count int
	if err := s.db.QueryRow("SELECT count(*) FROM chat_receipts").Scan(&count); err != nil || count != 0 {
		t.Fatal(err, count)
	}
}

func TestGroupHistoryPartialAndAggregateReceipts(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.GroupServer)
	if err := s.upsert(j, "test", 0, 0, false); err != nil {
		t.Fatal(err)
	}
	if e := s.save(j.String(), "1", 2, true, "", "x", "text", nil, false); e != nil {
		t.Fatal(e)
	}
	peer := types.NewJID("321", types.DefaultUserServer)
	item := &waWeb.WebMessageInfo{Status: waWeb.WebMessageInfo_SERVER_ACK.Enum(), UserReceipt: []*waWeb.UserReceipt{
		{UserJID: proto.String(peer.String()), ReceiptTimestamp: proto.Int64(44), ReadTimestamp: proto.Int64(58)},
	}}
	s.historyReceipts(j, "1", item)
	for _, who := range []string{"321", "321", "322"} {
		peer.User = who
		peer.Device++
		s.handle(&events.Receipt{MessageSource: types.MessageSource{Chat: j, Sender: peer, IsGroup: true}, Type: types.ReceiptTypeRead, Timestamp: time.Unix(66, 0), MessageIDs: []string{"1"}})
	}
	v := fetchReceipt(t, s, j, "1")
	if v["status"] != 2 || v["read"] != 2 || v["delivered"] != 2 || v["readAt"] != 58000 || v["deliveredAt"] != 44000 {
		t.Fatal(v)
	}
	item.Status = waWeb.WebMessageInfo_READ.Enum()
	s.historyReceipts(j, "1", item)
	if v = fetchReceipt(t, s, j, "1"); v["status"] != 4 || v["read"] != 2 {
		t.Fatal(v)
	}
}
