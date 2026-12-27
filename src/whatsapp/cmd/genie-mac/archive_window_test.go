package main

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

// Switch away and back with no in-memory timestamp order. The timed scope
// excludes the original transfer and the chat list.
func BenchmarkArchiveDeepOpen(b *testing.B) {
	key := make([]byte, 32)
	peer := newMember(hash(key), "Fixture", 0)
	m := &mailbox{file: filepath.Join(b.TempDir(), "phone.json")}
	if !m.guardLink(key) {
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
	rev := snapshotID()
	for i := 0; i < 200; i++ {
		page := &archivePage{Revision: rev, Grant: m.state.SnapshotGrant, Reset: i == 0, Last: i == 199, Page: int64(i),
			Chats: []archiveChat{fixtureChat("focus", 20000-100*i, 100)}}
		raw, _ := json.Marshal(page)
		if a.ingest(page, raw) != 204 {
			b.Fatal("ingest")
		}
	}
	cmd := input{Op: "phone.archiveThread", ID: m.state.SnapshotGrant, JID: "focus"}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		a.order = threadOrder{}
		if m.archiveRead(cmd)["error"] != nil {
			b.Fatal("open")
		}
	}
}

func TestArchiveColdHeadAndMigration(t *testing.T) {
	f := newArchiveFixture(t)
	rev := snapshotID()
	id := "room"
	cmd := input{Op: "phone.archiveThread", JID: id}
	for i := 0; i < 4; i++ {
		mode := ""
		if i == 0 {
			mode = "reset"
		}
		f.frame(f.phone, "archive", f.packet(rev, i, i == 3, mode, fixtureChat(id, 301-i*100, 100)), "204")
	}
	assertFirst := func(newest int64, indexed bool) {
		t.Helper()
		page := f.read(cmd)
		if !page.More || len(page.Chats) != 1 || len(page.Chats[0].Messages) != 100 || page.Chats[0].Messages[99].At != newest {
			t.Fatal("wrong first window")
		}
		if indexed && f.m.archive.order.id != "" {
			t.Fatal("cold read scanned the whole thread")
		}
	}
	f.restart()
	assertFirst(400, true)
	f.frame(f.phone, "archive", f.packet(snapshotID(), 0, true, "append", fixtureChat(id, 397, 8)), "204")
	f.restart()
	assertFirst(404, true)
	n := 404
	cursor := cmd
	for {
		page := f.read(cursor)
		messages := page.Chats[0].Messages
		for i := len(messages) - 1; i >= 0; i-- {
			if messages[i].At != int64(n) {
				t.Fatal("gap or duplicate across cold page")
			}
			n--
		}
		if !page.More {
			break
		}
		cursor.Before = page.Next
	}
	if n != 0 {
		t.Fatal("missing earlier history")
	}
	f.restart()
	a := f.m.archive
	if _, err := a.db.Exec("UPDATE heads SET body=zeroblob(32)"); err != nil {
		t.Fatal(err)
	}
	assertFirst(404, false)
	f.restart()
	assertFirst(404, true)
	// Simulate an older archive with no hint table or header reference.
	a = f.m.archive
	c := a.tag("chat", []byte(id))
	var payload []byte
	var h archiveHeader
	if a.db.QueryRow("SELECT body FROM chats WHERE c=?", c).Scan(&payload) != nil || a.decode("chat"+string(c), payload, &h) != nil {
		t.Fatal("header")
	}
	h.Head = nil
	if _, err := a.db.Exec("UPDATE chats SET body=? WHERE c=?", a.encode("chat"+string(c), h), c); err != nil {
		t.Fatal(err)
	}
	if _, err := a.db.Exec("DROP TABLE heads"); err != nil {
		t.Fatal(err)
	}
	before := a.state
	f.restart()
	assertFirst(404, false)
	f.restart()
	assertFirst(404, true)
	if before != f.m.archive.state {
		t.Fatal("derived hint changed the transfer state")
	}
	f.frame(f.phone, "archive", f.packet(snapshotID(), 0, true, "reset"), "204")
	var count int
	if f.m.archive.db.QueryRow("SELECT count(*) FROM heads").Scan(&count) != nil || count != 0 {
		t.Fatal("reset retained an index")
	}
}

func TestArchiveColdOrdering(t *testing.T) {
	f := newArchiveFixture(t)
	rev := snapshotID()
	id := "ties"
	for i := 0; i < 6; i++ {
		chat := fixtureChat(id, 1+i*60, 60)
		for j := range chat.Messages {
			chat.Messages[j].At = int64(j % 9)
		}
		mode := ""
		if i == 0 {
			mode = "reset"
		}
		f.frame(f.phone, "archive", f.packet(rev, i, i == 5, mode, chat), "204")
	}
	f.restart()
	query := input{Op: "phone.archiveThread", JID: id}
	first := f.read(query)
	if f.m.archive.order.id != "" {
		t.Fatal("missing fast path")
	}
	cursor := query
	cursor.Before = first.Next
	f.read(cursor)
	ref := f.read(query)
	if len(first.Chats[0].Messages) != 100 || first.Next != ref.Next {
		t.Fatal("window size")
	}
	for i, p := range first.Chats[0].Messages {
		if p != ref.Chats[0].Messages[i] {
			t.Fatal("tie ordering disagrees with full index")
		}
	}
}
