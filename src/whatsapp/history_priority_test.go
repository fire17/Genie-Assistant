package whatsapp

import (
	"fmt"
	"testing"
	"time"

	"github.com/polymorfa/hypermeow/proto/waHistorySync"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

func TestChatHistoryPriorityAndWake(t *testing.T) {
	e, s := local(t)
	now := time.Now()
	s.mu.Lock()
	s.transitionLocked("online", "", true)
	s.mu.Unlock()
	a := types.NewJID("1", types.DefaultUserServer)
	b := types.NewJID("2", types.DefaultUserServer)
	raw := func(id string) *string { return proto.String(id + "@s.whatsapp.net") }
	s.activitiesFor(a.String(), []string{b.String()}, now)
	rows := []*waHistorySync.Conversation{
		{ID: raw("3"), Archived: proto.Bool(true), UnreadCount: proto.Uint32(20)},
		{ID: raw("4"), LastMsgTimestamp: proto.Uint64(500)},
		{ID: raw("5"), UnreadCount: proto.Uint32(1), LastMsgTimestamp: proto.Uint64(300)},
		{ID: raw("6"), Pinned: proto.Uint32(7)},
		{ID: raw("2")},
		{ID: proto.String("77@lid"), PnJID: raw("1")},
		{ID: raw("7"), MarkedAsUnread: proto.Bool(true), ConversationTimestamp: proto.Uint64(400)},
	}
	ordered := s.historyPriority(rows, now)
	for i, id := range []string{"1", "2", "6", "7", "5", "4", "3"} {
		if first(ordered[i].GetPnJID(), ordered[i].GetID()) != *raw(id) {
			t.Fatalf("priority %d", i)
		}
	}
	if rows[0].GetID() != *raw("3") || s.historyPriority(rows, now.Add(2*activityTTL))[0] != rows[3] {
		t.Fatal("input changed or retained expired focus")
	}
	s.wakeVisible(types.NewJID("3", types.DefaultUserServer))
	if len(s.activityChanged) != 0 {
		t.Fatal("unrelated room woke reader")
	}
	for range 100 {
		s.wakeVisible(a)
	}
	if len(s.activityChanged) != 1 || e.ActivityWake(false) != 1 || len(s.activityChanged) != 0 {
		t.Fatal("one coalesced wake")
	}
	s.activitiesFor("", nil, now)
	s.wakeVisible(a)
	if len(s.activityChanged) != 0 {
		t.Fatal("wake without a foreground reader")
	}
}

func TestContiguousCatchUp(t *testing.T) {
	_, s := local(t)
	jid := "1@g.us"
	j := types.NewJID("1", types.GroupServer)
	if err := s.upsert(j, "Chat", 1000, 352, false); err != nil {
		t.Fatal(err)
	}
	var expected []string
	for i := 0; i < 353; i++ {
		id := fmt.Sprintf("m%04d", i)
		if err := s.save(jid, id, int64(i/7), false, "Sender", "Text", "text", nil, false); err != nil {
			t.Fatal(err)
		}
		if i == 139 {
			if _, err := s.db.Exec("INSERT INTO post_flags(jid,id,hidden) VALUES(?,?,1)", jid, id); err != nil {
				t.Fatal(err)
			}
			continue
		}
		expected = append(expected, id)
	}
	empty, err := s.thread(request{Op: "thread", JID: jid, Phase: "sync", Tail: proto.String("")})
	if err != nil || empty["follow"] != true || empty["messages"].([]object)[79]["id"] != expected[0] {
		t.Fatal("empty thread skipped older arrivals", err)
	}
	last := 15
	for step := 0; last < len(expected)-1; step++ {
		if step > 5 {
			t.Fatal("infinite continuation")
		}
		result, err := s.thread(request{Op: "thread", JID: jid, Phase: "sync", Tail: &expected[last], ID: expected[0]})
		if err != nil {
			t.Fatal(err)
		}
		messages := result["messages"].([]object)
		if len(messages) > 80 || len(messages) == 0 {
			t.Fatal("unbounded or empty page")
		}
		if (result["follow"] == true) != (len(expected)-1-last > 80) {
			t.Fatal("continuation")
		}
		for i := len(messages) - 1; i >= 0; i-- {
			id := messages[i]["id"].(string)
			if id <= expected[last] {
				continue
			}
			last++
			if id != expected[last] {
				t.Fatalf("gap at %s, got %s", expected[last], id)
			}
		}
	}
	var unread int
	if err := s.db.QueryRow("SELECT unread FROM conversations WHERE jid=?", jid).Scan(&unread); err != nil || unread != 352 {
		t.Fatal("reading pages acknowledged messages", err, unread)
	}
}
