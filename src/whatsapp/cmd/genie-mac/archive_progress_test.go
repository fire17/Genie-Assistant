package main

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"testing"
)

// Time the receiving side of a raw page plus the two visible Mac reads.
// Use synthetic rows, a disposable encrypted store and no network or accounts.
func BenchmarkArchiveVisibleBackfill(b *testing.B) {
	token := make([]byte, 32)
	peer := newMember(hash(token), "Fixture", 0)
	m := &mailbox{file: filepath.Join(b.TempDir(), "phone.json")}
	if !m.guardLink(token) {
		b.Fatal("guard")
	}
	m.state = pairing{DeviceHash: peer.Digest, Members: []member{peer}}
	if !m.allowSnapshot(true, true) {
		b.Fatal("grant")
	}
	defer m.stop()
	a, err := m.openArchive()
	if err != nil {
		b.Fatal(err)
	}
	g, rev := m.state.SnapshotGrant, snapshotID()
	fill := func(rows ...archiveChat) {
		raw, _ := json.Marshal(dict{"v": 1, "revision": rev, "grant": g, "page": a.state.Next, "last": false, "reset": a.state.Next == 0, "chats": rows})
		page, ok := parseArchive(raw)
		if !ok || a.ingest(page, raw) != 204 {
			b.Fatal("ingest")
		}
	}
	for i := 0; i < 6; i++ {
		rows := make([]archiveChat, 200)
		for j := range rows {
			rows[j] = fixtureChat(fmt.Sprintf("room-%05d", i*200+j), i*200+j+10, 1)
		}
		fill(rows...)
	}
	const open = "active"
	for i := 0; i < 40; i++ {
		fill(fixtureChat(open, 1000000-100*i, 100))
	}
	read := func() {
		for _, in := range []input{{Op: "phone.archiveList", ID: g}, {Op: "phone.archiveThread", JID: open, ID: g}} {
			if m.archiveRead(in)["error"] != nil {
				b.Fatal("read")
			}
		}
	}
	read()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		fill(fixtureChat(open, 996000-100*i, 100))
		read()
	}
}

func TestArchivePriorityDuringBackfill(t *testing.T) {
	f := newArchiveFixture(t)
	rev := snapshotID()
	apply := func(page int, last bool, rows ...archiveChat) {
		mode := ""
		if page == 0 {
			mode = "reset"
		}
		f.frame(f.phone, "archive", f.packet(rev, page, last, mode, rows...), "204")
	}
	status := func() dict { return f.m.command("phone.status", "", nil) }
	list := input{Op: "phone.archiveList"}
	thread := input{Op: "phone.archiveThread", JID: "focus"}
	apply(0, false, fixtureChat("focus", 101, 100), fixtureChat("other", 20, 2))
	first := status()
	if first["archiveListRev"] == nil || f.read(list).Chats[0].ID != "focus" || len(f.read(thread).Chats[0].Messages) != 100 {
		t.Fatal("first page")
	}
	apply(1, false, fixtureChat("focus", 1, 100))
	next := status()
	if first["archiveListRev"] != next["archiveListRev"] || first["archiveRev"] == next["archiveRev"] ||
		len(f.m.archive.headers) != 2 || len(f.m.archive.order.posts) != 200 {
		t.Fatal("older messages interrupted visible list or reloaded indexes")
	}
	// Newly arrived rows interleave and overlap the previous page. Keep
	// both the latest preview and the existing scroll cursor live.
	prev := f.read(thread)
	apply(2, false, fixtureChat("other", 400, 1), fixtureChat("focus", 200, 2))
	if status()["archiveListRev"] == next["archiveListRev"] || status()["archiveComplete"] != false || status()["archiveMessages"] != int64(204) {
		t.Fatal("priority delivery missing or duplicate counted")
	}
	head := f.read(list).Chats
	if head[0].ID != "other" || head[0].Messages[0].At != 400 || head[1].Messages[0].At != 201 {
		t.Fatal("new messages not visible until completion")
	}
	older := f.read(input{Op: thread.Op, JID: thread.JID, Before: prev.Next}).Chats[0].Messages
	if len(older) != 100 || older[0].At != 1 || older[99].At != 100 {
		t.Fatal("history cursor moved")
	}
	focus := f.read(thread).Chats[0].Messages
	if len(focus) != 100 || focus[99].At != 201 || focus[98].At != 200 || focus[97].At != 199 {
		t.Fatal("active index duplicate")
	}
	meta := fixtureChat("focus", 0, 0)
	meta.Name = "Renamed"
	meta.Pinned = true
	meta.Unread = 7
	apply(3, false, meta)
	current := f.read(list).Chats[0]
	if current.Name != "Renamed" || !current.Pinned || current.Unread != 7 || current.Messages[0].At != 201 {
		t.Fatal("stale timestamp or pin metadata")
	}
	last := fixtureChat("focus", 201, 1)
	last.Messages[0].Text = "updated"
	last.Name, last.Pinned, last.Unread = meta.Name, true, 7
	state := status()
	apply(4, true, last)
	if status()["archiveListRev"] == state["archiveListRev"] || f.read(list).Chats[0].Messages[0].Text != "updated" {
		t.Fatal("top preview did not refresh")
	}
	a, b := status(), f.restart()
	if a["archiveListRev"] != b["archiveListRev"] || a["archiveRev"] != b["archiveRev"] || a["archiveMessages"] != b["archiveMessages"] || b["archiveComplete"] != true {
		t.Fatal("lost list revision")
	}
	if f.read(list).Chats[0].Messages[0].Text != "updated" || f.read(thread).Chats[0].Messages[99].At != 201 {
		t.Fatal("cold restore changed newest row")
	}
	rev = snapshotID()
	apply(0, true)
	if page := f.read(list); len(page.Chats) != 0 || len(f.read(thread).Chats) != 0 || status()["archiveListRev"] == b["archiveListRev"] {
		t.Fatal("privacy reset retained index")
	}
}

func TestArchiveRollbackLeavesVisibleStateAlone(t *testing.T) {
	f := newArchiveFixture(t)
	rev := snapshotID()
	f.frame(f.phone, "archive", f.packet(rev, 0, false, "reset", fixtureChat("room", 20, 10)), "204")
	list := input{Op: "phone.archiveList"}
	room := input{Op: "phone.archiveThread", JID: "room"}
	f.read(list)
	f.read(room)
	a := f.m.archive
	before := a.state
	if _, err := a.db.Exec("CREATE TRIGGER disk_full BEFORE INSERT ON pages BEGIN SELECT RAISE(ABORT,'full'); END"); err != nil {
		t.Fatal(err)
	}
	update := f.packet(rev, 1, true, "", fixtureChat("room", 30, 3), fixtureChat("new", 90, 2))
	f.frame(f.phone, "archive", update, "503")
	if a.state != before || len(f.read(list).Chats) != 1 || len(f.read(room).Chats[0].Messages) != 10 {
		t.Fatal("uncommitted data became visible")
	}
	if _, err := a.db.Exec("DROP TRIGGER disk_full"); err != nil {
		t.Fatal(err)
	}
	f.frame(f.phone, "archive", update, "204")
	if len(f.read(list).Chats) != 2 || len(f.read(room).Chats[0].Messages) != 13 {
		t.Fatal("retry failed")
	}
}
