package whatsapp

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/proto/waCommon"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/proto/waHistorySync"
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

func TestGroupReceiptsOnLiveMirrors(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("111", types.GroupServer)
	self := types.NewJID("1", types.DefaultUserServer)
	s.client.Store.ID = &self
	a := types.NewJID("2", types.DefaultUserServer)
	b := types.NewJID("3", types.DefaultUserServer)
	g := &types.GroupInfo{JID: j, Participants: []types.GroupParticipant{{JID: self}, {JID: a}, {JID: b}}}
	if err := s.upsert(j, "group", 0, 0, false); err != nil {
		t.Fatal(err)
	}
	s.cacheReceiptGroups(s.receiptGroups.version(), []*types.GroupInfo{g})
	now := time.Now().Unix()
	s.receiptGroups.observed = time.Unix(now-30, 0)
	send := func(id string, at int64) {
		m := sample(j, id, at, &e2e.Message{AudioMessage: &e2e.AudioMessage{PTT: proto.Bool(true), Seconds: proto.Uint32(18)}})
		m.Info.Sender, m.Info.IsGroup, m.Info.IsFromMe = self, true, true
		s.handle(m)
	}
	emit := func(id string, peer types.JID, kind types.ReceiptType) {
		s.handle(&events.Receipt{MessageSource: types.MessageSource{Chat: j, Sender: peer, IsGroup: true}, Type: kind, Timestamp: time.Unix(now, 0), MessageIDs: []string{id}})
	}
	want := func(id string, status int64) {
		t.Helper()
		if r := fetchReceipt(t, s, j, id); r["status"] != status {
			t.Fatalf("%s got %v, want %d", id, r, status)
		}
	}
	emit("live", a, types.ReceiptTypePlayed)
	send("live", now-3)
	want("live", 2)
	emit("live", b, types.ReceiptTypeDelivered)
	want("live", 3)
	emit("live", b, types.ReceiptTypeRead)
	want("live", 4)
	send("backlog", now-60)
	s.handle(&events.GroupInfo{JID: j, Leave: []types.JID{a}})
	emit("live", b, types.ReceiptTypePlayed)
	want("live", 5)
	send("changed", now-1)
	for _, id := range []string{"backlog", "changed"} {
		emit(id, a, types.ReceiptTypeRead)
		emit(id, b, types.ReceiptTypeRead)
		want(id, 2)
	}
}

func TestHistoryReceiptOnlyOnExistingRows(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("111", types.GroupServer)
	if err := s.upsert(j, "group", 0, 0, false); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"out", "in", "other"} {
		if err := s.save(j.String(), id, 10, id != "in", "", "sample", "audio", nil, false); err != nil {
			t.Fatal(err)
		}
	}
	update := func(id, jid string, status waWeb.WebMessageInfo_Status) *waHistorySync.HistorySyncMsg {
		return &waHistorySync.HistorySyncMsg{Message: &waWeb.WebMessageInfo{Key: &waCommon.MessageKey{
			ID: proto.String(id), RemoteJID: proto.String(jid), FromMe: proto.Bool(id != "in"),
		}, Status: status.Enum()}}
	}
	history := &events.HistorySync{Data: &waHistorySync.HistorySync{Conversations: []*waHistorySync.Conversation{
		{ID: proto.String(j.String()), Messages: []*waHistorySync.HistorySyncMsg{
			update("out", j.String(), waWeb.WebMessageInfo_READ),
			update("in", j.String(), waWeb.WebMessageInfo_PLAYED),
			update("unknown", j.String(), waWeb.WebMessageInfo_PLAYED),
			update("other", "222@g.us", waWeb.WebMessageInfo_READ),
		}},
	}}}
	s.handle(history)
	if r := fetchReceipt(t, s, j, "out"); r["status"] != 4 || r["playedAt"] != 0 {
		t.Fatal(r)
	}
	history.Data.Conversations[0].Messages = []*waHistorySync.HistorySyncMsg{
		update("out", j.String(), waWeb.WebMessageInfo_PLAYED), update("out", j.String(), waWeb.WebMessageInfo_SERVER_ACK),
	}
	s.handle(history)
	if r := fetchReceipt(t, s, j, "out"); r["status"] != 5 {
		t.Fatal(r)
	}
	rows := messagesByID(t, s, j)
	if len(rows) != 3 || rows["in"]["incomingPlayed"] != true || rows["out"]["text"] != "sample" {
		t.Fatal(rows)
	}
	var count int
	if err := s.db.QueryRow("SELECT count(*) FROM chat_receipts").Scan(&count); err != nil || count != 1 {
		t.Fatal(err, count)
	}
}

type groupReceiptSend func() wa.SendResponse

func (f groupReceiptSend) SendMessage(context.Context, types.JID, *e2e.Message, ...wa.SendRequestExtra) (wa.SendResponse, error) {
	return f(), nil
}

func TestGroupReceiptFingerprint(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("633", types.GroupServer)
	self := types.NewJID("1", types.DefaultUserServer)
	s.client.Store.ID = &self
	a := types.NewJID("2", types.DefaultUserServer)
	b := types.NewJID("3", types.DefaultUserServer)
	other := types.NewJID("4", types.DefaultUserServer)
	g := &types.GroupInfo{JID: j, Participants: []types.GroupParticipant{{JID: b}, {JID: self}, {JID: a}}}
	if err := s.upsert(j, "group", 0, 0, false); err != nil {
		t.Fatal(err)
	}
	syncGroup := func() { s.cacheReceiptGroups(s.receiptGroups.version(), []*types.GroupInfo{g}) }
	syncGroup()
	emit := func(id string, peer types.JID, kind types.ReceiptType) {
		s.handle(&events.Receipt{MessageSource: types.MessageSource{Chat: j, Sender: peer, IsGroup: true}, Type: kind, Timestamp: time.Unix(100, 0), MessageIDs: []string{id}})
	}
	send := func(id string) {
		t.Helper()
		f := groupReceiptSend(func() wa.SendResponse {
			emit(id, a, types.ReceiptTypePlayed) // raced the send
			if id == "changed" {
				s.handle(&events.GroupInfo{JID: j, Join: []types.JID{other}})
			}
			return wa.SendResponse{ID: id, PHashMismatch: id == "mismatch"}
		})
		if _, err := s.sendWithReceipts(s.ctx, f, j, &e2e.Message{}); err != nil {
			t.Fatal(err)
		}
		if err := s.save(j.String(), id, 9, true, "", "x", "audio", nil, false); err != nil {
			t.Fatal(err)
		}
	}
	check := func(id string, status int64) {
		t.Helper()
		if r := fetchReceipt(t, s, j, id); r["status"] != status {
			t.Fatalf("%s: got %v, expected status %d", id, r, status)
		}
	}
	send("normal")
	check("normal", 2)
	a.Device = 4
	emit("normal", a, types.ReceiptTypeDelivered)
	check("normal", 2)
	emit("normal", b, types.ReceiptTypeInactive)
	check("normal", 3)
	emit("normal", b, types.ReceiptTypeRead)
	check("normal", 4)
	s.historyReceipts(j, "normal", &waWeb.WebMessageInfo{UserReceipt: []*waWeb.UserReceipt{{UserJID: proto.String(b.String()), PlayedTimestamp: proto.Int64(120)}}})
	check("normal", 5)
	s.historyReceipts(j, "normal", &waWeb.WebMessageInfo{Status: waWeb.WebMessageInfo_SERVER_ACK.Enum()})
	check("normal", 5)
	send("wrong")
	emit("wrong", other, types.ReceiptTypePlayed)
	check("wrong", 2)
	for _, id := range []string{"changed", "mismatch", "incomplete"} {
		if id == "incomplete" {
			g.ParticipantCount = 4
		}
		syncGroup()
		send(id)
		emit(id, b, types.ReceiptTypePlayed)
		check(id, 2)
	}
	s.handle(&events.LoggedOut{})
	var n int
	if err := s.db.QueryRow("SELECT count(*) FROM chat_receipt_audiences").Scan(&n); err != nil || n != 0 {
		t.Fatal(n, err)
	}
}

func TestReceiptCrossThreadAndOwnHistoryIgnored(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	self := types.NewJID("456", types.DefaultUserServer)
	s.client.Store.ID = &self
	if err := s.upsert(j, "test", 0, 0, false); err != nil {
		t.Fatal(err)
	}
	if err := s.save(j.String(), "1", 10, true, "", "x", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	s.historyReceipts(j, "1", &waWeb.WebMessageInfo{UserReceipt: []*waWeb.UserReceipt{{UserJID: proto.String(self.String()), ReadTimestamp: proto.Int64(50)}}})
	s.receipt(&events.Receipt{MessageSource: types.MessageSource{Chat: j, Sender: types.NewJID("999", types.DefaultUserServer)}, Type: types.ReceiptTypePlayed, Timestamp: time.Unix(45, 0), MessageIDs: []string{"1"}})
	if r := fetchReceipt(t, s, j, "1"); r["status"] != 2 || r["readAt"] != 0 || r["playedAt"] != 0 {
		t.Fatal(r)
	}
}

func TestReceiptMatchesOriginalAddressAndReconcilesHistory(t *testing.T) {
	_, s := local(t)
	pn := types.NewJID("123", types.DefaultUserServer)
	lid := types.NewJID("789", types.HiddenUserServer)
	for _, jid := range []types.JID{pn, lid} {
		if err := s.upsert(jid, "test", 0, 0, false); err != nil {
			t.Fatal(err)
		}
		id := jid.User
		if err := s.save(jid.String(), id, 10, true, "", "x", "text", nil, false); err != nil {
			t.Fatal(err)
		}
		s.historyReceipts(jid, id, &waWeb.WebMessageInfo{Status: waWeb.WebMessageInfo_PENDING.Enum()})
		if got := fetchReceipt(t, s, jid, id); got["status"] != 1 {
			t.Fatal(got)
		}
		s.historyReceipts(jid, id, &waWeb.WebMessageInfo{Status: waWeb.WebMessageInfo_SERVER_ACK.Enum()})
		if got := fetchReceipt(t, s, jid, id); got["status"] != 2 {
			t.Fatal(got)
		}
	}
	for _, j := range []types.JID{pn, lid} {
		alt := lid
		if j == lid {
			alt = pn
		}
		s.handle(&events.Receipt{MessageSource: types.MessageSource{Chat: j, Sender: j, SenderAlt: alt}, Type: types.ReceiptTypeRead, Timestamp: time.Unix(42, 0), MessageIDs: []string{alt.User}})
		if r := fetchReceipt(t, s, alt, alt.User); r["status"] != 4 || r["readAt"] != 42000 {
			t.Fatalf("JID alias did not advance receipt: %v", r)
		}
	}
	var n int
	if err := s.db.QueryRow("SELECT count(*) FROM chat_receipts").Scan(&n); err != nil || n != 2 {
		t.Fatal(n, err)
	}
}
