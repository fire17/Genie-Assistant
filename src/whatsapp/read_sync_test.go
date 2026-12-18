package whatsapp

import (
	"strconv"
	"testing"
	"time"

	"github.com/polymorfa/hypermeow/proto/waCommon"
	"github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/proto/waHistorySync"
	"github.com/polymorfa/hypermeow/proto/waSyncAction"
	"github.com/polymorfa/hypermeow/proto/waWeb"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

func assertReadState(t *testing.T, s *session, j types.JID, unread, alerts int) {
	t.Helper()
	var n, a int
	if e := s.db.QueryRow(`SELECT unread,(SELECT count(*) FROM chat_alerts WHERE jid=?1)
        FROM conversations WHERE jid=?1`, j.String()).Scan(&n, &a); e != nil || n != unread || a != alerts {
		t.Fatalf("unread %d (want %d), active alerts %d (want %d), err %v", n, unread, a, alerts, e)
	}
}

func selfReceipt(j types.JID, kind types.ReceiptType, at int64, ids ...string) *events.Receipt {
	return &events.Receipt{MessageSource: types.MessageSource{Chat: j, IsFromMe: true},
		Type: kind, Timestamp: time.Unix(at, 0), MessageIDs: ids}
}

func TestPeerReadBatchRoutesToAliasWithoutEcho(t *testing.T) {
	_, s := local(t)
	s.alerts.enabled.Store(true)
	pn := types.NewJID("101", types.DefaultUserServer)
	lid := types.NewJID("201", types.HiddenUserServer)
	other := types.NewJID("102", types.DefaultUserServer)
	save := func(j types.JID, id string, at int64) {
		s.handle(sample(j, id, at, &waE2E.Message{Conversation: proto.String("sample")}))
	}
	save(pn, "first", 10)
	save(pn, "z", 11)
	save(pn, "a", 11) // newer but lexically smaller
	save(other, "z", 11)
	r := selfReceipt(lid, types.ReceiptTypeReadSelf, 12, "z", "first", "missing")
	r.RecipientAlt = pn
	s.handle(r)
	assertReadState(t, s, pn, 1, 1)
	assertReadState(t, s, other, 1, 1)
	rev := s.rev.Load()
	s.handle(r)
	if rev != s.rev.Load() {
		t.Fatal("replay invalidated the chat")
	}
	rows := messagesByID(t, s, pn)
	if rows["a"]["readEdge"] != true || rows["z"]["readEdge"] != nil {
		t.Fatal("receipt frontier does not follow arrival order")
	}
	s.handle(selfReceipt(pn, types.ReceiptTypeRead, 14, "a"))
	assertReadState(t, s, pn, 0, 0)
	save(pn, "late", 9)
	save(pn, "missing", 11)
	assertReadState(t, s, pn, 0, 0)
	save(pn, "just arrived", 11)
	assertReadState(t, s, pn, 1, 1)
	var pending int
	if e := s.db.QueryRow("SELECT count(*) FROM read_out").Scan(&pending); e != nil || pending != 0 {
		t.Fatal("inbound read produced a reply", pending, e)
	}
}

func TestGroupedSelfPlayUsesParticipantAndKeepsNewerUnread(t *testing.T) {
	_, s := local(t)
	s.alerts.enabled.Store(true)
	g := types.NewJID("100", types.GroupServer)
	lid := types.NewJID("200", types.HiddenUserServer)
	s.client.Store.LID = lid
	ptt := &waE2E.Message{AudioMessage: &waE2E.AudioMessage{PTT: proto.Bool(true), Seconds: proto.Uint32(2)}}
	s.handle(sample(g, "voice", 10, ptt))
	s.handle(sample(g, "next", 11, &waE2E.Message{Conversation: proto.String("sample")}))
	r := selfReceipt(g, types.ReceiptTypePlayed, 12, "voice")
	r.IsFromMe = false
	r.IsGroup = true
	r.Sender = types.NewJID("201", types.HiddenUserServer)
	s.handle(r)
	assertReadState(t, s, g, 2, 1)
	if messagesByID(t, s, g)["voice"]["incomingPlayed"] != nil {
		t.Fatal("another member's play applied to me")
	}
	r.Sender = lid
	r.Sender.Device = 5
	s.handle(r)
	assertReadState(t, s, g, 1, 1)
	voice := messagesByID(t, s, g)["voice"]
	if voice["incomingPlayed"] != true || voice["receipt"] != nil {
		t.Fatal("incoming note did not retain independent played state")
	}
	s.handle(selfReceipt(g, types.ReceiptTypePlayedSelf, 14, "not-here"))
	s.handle(sample(g, "not-here", 13, ptt))
	assertReadState(t, s, g, 0, 0)
	if messagesByID(t, s, g)["not-here"]["incomingPlayed"] != true {
		t.Fatal("lost early play receipt")
	}
	history := sample(g, "history", 8, ptt)
	history.SourceWebMsg = &waWeb.WebMessageInfo{Status: waWeb.WebMessageInfo_PLAYED.Enum()}
	s.insert(g, history, false)
	if messagesByID(t, s, g)["history"]["incomingPlayed"] != true {
		t.Fatal("lost history play state")
	}
	s.handle(selfReceipt(g, types.ReceiptTypeRead, 20, "absent"))
	s.handle(&events.LoggedOut{})
	var n int
	if e := s.db.QueryRow("SELECT (SELECT count(*) FROM incoming_played)+(SELECT count(*) FROM pending_self_reads)").Scan(&n); e != nil || n != 0 {
		t.Fatal("retained another account's receipts", n, e)
	}
}

func TestPeerRangeAndExplicitUnreadOrdering(t *testing.T) {
	_, s := local(t)
	s.alerts.enabled.Store(true)
	j := types.NewJID("110", types.DefaultUserServer)
	save := func(id string) { s.handle(sample(j, id, 20, &waE2E.Message{Conversation: proto.String("sample")})) }
	rangeEvent := func(read bool, at int64, id string) {
		r := &waSyncAction.SyncActionMessageRange{LastMessageTimestamp: proto.Int64(20)}
		if id != "" {
			r.Messages = []*waSyncAction.SyncActionMessage{{Key: &waCommon.MessageKey{ID: proto.String(id)}, Timestamp: proto.Int64(20)}}
		}
		s.handle(&events.MarkChatAsRead{JID: j, Timestamp: time.Unix(at, 0), Action: &waSyncAction.MarkChatAsReadAction{Read: proto.Bool(read), MessageRange: r}})
	}
	save("old")
	save("later")
	rangeEvent(true, 25, "old")
	assertReadState(t, s, j, 1, 1)
	rangeEvent(true, 26, "later")
	assertReadState(t, s, j, 0, 0)
	rangeEvent(false, 30, "later")
	s.handle(selfReceipt(j, types.ReceiptTypeReadSelf, 29, "later"))
	rangeEvent(true, 28, "later")
	assertReadState(t, s, j, 1, 0)
	rangeEvent(true, 31, "")
	save("new")
	rangeEvent(true, 31, "") // full-sync replay for a prior view
	assertReadState(t, s, j, 1, 1)
	rangeEvent(true, 32, "early")
	save("early")
	assertReadState(t, s, j, 0, 0)
}

func TestSelfReadBacklogStaysBounded(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("110", types.DefaultUserServer)
	ids := make([]string, 3000)
	for i := range ids {
		ids[i] = strconv.Itoa(i)
	}
	s.handle(selfReceipt(j, types.ReceiptTypeReadSelf, 15, ids...))
	var n int
	if e := s.db.QueryRow("SELECT count(*) FROM pending_self_reads").Scan(&n); e != nil || n != 2048 {
		t.Fatal("unmatched receipt backlog", n, e)
	}
}

func TestPeerReadBeforeOldestFirstHistory(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("310", types.DefaultUserServer)
	other := types.NewJID("311", types.DefaultUserServer)
	s.handle(selfReceipt(j, types.ReceiptTypePlayedSelf, 12, "older"))
	voice := &waE2E.Message{AudioMessage: &waE2E.AudioMessage{PTT: proto.Bool(true), Seconds: proto.Uint32(1)}}
	text := &waE2E.Message{Conversation: proto.String("newer unread")}
	history := &events.HistorySync{Data: &waHistorySync.HistorySync{Conversations: []*waHistorySync.Conversation{
		{ID: proto.String(j.String()), ConversationTimestamp: proto.Uint64(11), UnreadCount: proto.Uint32(2),
			Messages: []*waHistorySync.HistorySyncMsg{
				{Message: &waWeb.WebMessageInfo{Key: &waCommon.MessageKey{ID: proto.String("older")}, MessageTimestamp: proto.Uint64(10), Message: voice}},
				{Message: &waWeb.WebMessageInfo{Key: &waCommon.MessageKey{ID: proto.String("newer")}, MessageTimestamp: proto.Uint64(11), Message: text}},
			}},
		{ID: proto.String(other.String()), ConversationTimestamp: proto.Uint64(11), MarkedAsUnread: proto.Bool(true)},
	}}}
	s.handle(history)
	s.handle(history)
	assertReadState(t, s, j, 1, 0)
	assertReadState(t, s, other, 1, 0)
	if messagesByID(t, s, j)["older"]["incomingPlayed"] != true {
		t.Fatal("pending play lost during history import")
	}
}
