package whatsapp

import (
	"testing"
	"time"

	"github.com/polymorfa/hypermeow/proto/waSyncAction"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

func TestPeerSettingsAcrossHistory(t *testing.T) {
	e, s := local(t)
	j := types.NewJID("101", types.DefaultUserServer)
	now := time.Now()
	archive := func(flag bool, stamp time.Time) {
		s.handle(&events.Archive{JID: j, Timestamp: stamp, Action: &waSyncAction.ArchiveChatAction{Archived: proto.Bool(flag)}})
	}
	pin := func(flag bool, stamp time.Time) {
		s.handle(&events.Pin{JID: j, Timestamp: stamp, Action: &waSyncAction.PinAction{Pinned: proto.Bool(flag)}})
	}
	mark := func(flag bool, stamp time.Time, limit int64) {
		s.handle(&events.MarkChatAsRead{JID: j, Timestamp: stamp, Action: &waSyncAction.MarkChatAsReadAction{Read: proto.Bool(flag), MessageRange: &waSyncAction.SyncActionMessageRange{LastMessageTimestamp: proto.Int64(limit)}}})
	}
	chat := func() object {
		t.Helper()
		result, err := s.list(request{})
		if err != nil {
			t.Fatal(err)
		}
		return result["chats"].([]object)[0]
	}
	pin(true, now.Add(-time.Minute))
	archive(true, now)
	mark(true, now, now.Unix())
	if err := s.upsert(j, "Example", now.Unix(), 7, false); err != nil {
		t.Fatal(err)
	}
	if row := chat(); row["archived"] != true || row["pinned"] != false || row["unread"] != int64(0) {
		t.Fatal("history clobbered peer state", row)
	}
	pin(true, now.Add(-time.Second))
	archive(false, now.Add(-time.Second))
	if row := chat(); row["archived"] != true || row["pinned"] != false {
		t.Fatal("stale replays", row)
	}
	archive(false, now.Add(time.Second))
	pin(true, now.Add(time.Second))
	if err := s.save(j.String(), "sample", now.Unix()+2, false, "", "text", "text", nil, true); err != nil {
		t.Fatal(err)
	}
	mark(true, now.Add(time.Second), now.Unix())
	if row := chat(); row["archived"] != false || row["pinned"] != true || row["unread"] != int64(1) {
		t.Fatal("marker cleared newer item", row)
	}
	mark(true, now.Add(2*time.Second), now.Unix()+2)
	if row := chat(); row["unread"] != int64(0) {
		t.Fatal("latest read", row)
	}
	mark(false, now.Add(3*time.Second), now.Unix()+2)
	if row := chat(); row["unread"] != int64(1) {
		t.Fatal("mark unread", row)
	}
	patch, err := s.archivePatch(s.ctx, j, true)
	if err != nil || len(patch.Mutations) != 2 || patch.Mutations[0].Value.GetArchiveChatAction().GetMessageRange().GetMessages()[0].GetKey().GetID() != "sample" || patch.Mutations[1].Value.GetPinAction().GetPinned() {
		t.Fatal("archive patch missing target or unpin")
	}
	s.handle(&events.PairSuccess{})
	if out, err := e.action(request{Op: "archive", JID: j.String(), Flag: true}); err != nil || out["error"] != "offline" || chat()["archived"] != false {
		t.Fatal("false success when offline", err, out)
	}
}

func TestPeerStarMaintainsPrivacy(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("202", types.DefaultUserServer)
	if err := s.upsert(j, "Test", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	s.save(j.String(), "m", 1, true, "", "Text", "text", nil, false)
	if _, err := s.db.Exec("INSERT INTO post_flags VALUES(?,?,0,1,'quote')", j.String(), "m"); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	for _, flag := range []bool{true, false} {
		v := &events.Star{ChatJID: j, MessageID: "m", IsFromMe: true, Timestamp: now, Action: &waSyncAction.StarAction{Starred: proto.Bool(flag)}}
		s.handle(v)
		rev := s.rev.Load()
		s.handle(v)
		if s.rev.Load() != rev {
			t.Fatal("redundant refresh")
		}
		var star, hidden bool
		var reply string
		if err := s.db.QueryRow("SELECT star,hidden,reply FROM post_flags WHERE jid=? AND id='m'", j.String()).Scan(&star, &hidden, &reply); err != nil || star != flag || !hidden || reply != "quote" {
			t.Fatal("star changed quote or privacy", err)
		}
		now = now.Add(time.Second)
	}
}

func TestMuteExpiryAndStaleReplay(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("303", types.DefaultUserServer)
	if err := s.upsert(j, "Test", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	s.muteUntil(j, now, true, now.Add(time.Hour).UnixMilli())
	check := func(want bool) {
		var muted bool
		if err := s.db.QueryRow("SELECT muted FROM chat_flags WHERE jid=?", j.String()).Scan(&muted); err != nil || muted != want {
			t.Fatal(err, muted, want)
		}
	}
	check(true)
	if _, err := s.db.Exec("UPDATE chat_setting SET until=1 WHERE kind='mute'"); err != nil {
		t.Fatal(err)
	}
	s.nextMuteCheck(1)
	s.expireMutes()
	check(false)
	s.muteUntil(j, now.Add(-time.Second), true, -1)
	check(false)
	s.muteUntil(j, now.Add(time.Second), true, -1)
	s.expireMutes()
	check(true)
}
