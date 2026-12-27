//go:build !android && !ios && !js

package whatsapp

import (
	"strings"
	"testing"

	"github.com/polymorfa/hypermeow/types"
)

func copyRoom(owner string, j types.JID) string {
	return "phone.whatsapp." + snapshotID("wa:"+owner+":"+j.String())
}

func TestMacCopyExactAccount(t *testing.T) {
	m, s, id := macLinked(t)
	mock := &relayFixture{}
	owner := friendHash(id.pn)
	peer := types.NewJID("15550100001", types.DefaultUserServer)
	group := types.NewJID("123-456", types.GroupServer)
	for _, j := range []types.JID{peer, group} {
		if err := s.upsert(j, "Same label", 10, 0, false); err != nil {
			t.Fatal(err)
		}
	}
	room := copyRoom(owner, peer)
	if m.Copy(false, owner, room, "")["error"] == nil {
		t.Fatal("phase is insufficient without login")
	}
	resolve := func(j types.JID) {
		t.Helper()
		out := m.copyMessage(s, mock, false, owner, copyRoom(owner, j), "")
		rows, _ := out["chats"].([]object)
		if out["account"] != owner || len(rows) != 1 || rows[0]["jid"] != j.String() || mock.sent != nil {
			t.Fatal("incorrect or active resolve", out)
		}
	}
	fail := func(send bool, account, room, text string) {
		t.Helper()
		if got := m.copyMessage(s, mock, send, account, room, text); got["error"] != "unavailable" || mock.sent != nil {
			t.Fatal("unexpected send or route", got)
		}
	}
	for _, bad := range []string{"", peer.String(), strings.TrimPrefix(room, "phone.whatsapp."), strings.ToUpper(room), room + "0", copyRoom(owner, types.NewJID("999", types.GroupServer))} {
		fail(false, owner, bad, "")
	}
	fail(false, friendHash(peer), room, "")
	fail(false, owner, room, "side effect")
	fail(true, owner, room, "unprepared")
	resolve(peer)
	fail(true, owner, copyRoom(owner, group), "wrong thread")
	fail(true, owner, room, "replayed")
	resolve(peer)
	fail(true, friendHash(peer), room, "wrong account")
	resolve(peer)
	fail(true, owner, room, "  ")
	resolve(peer)
	fail(true, owner, room, strings.Repeat("a", 65537))
	resolve(peer)
	s.transitionLocked("offline", "", true)
	s.transitionLocked("online", "", true)
	fail(true, owner, room, "stale session")
	resolve(peer)
	other := peer
	s.client.Store.ID = &other
	fail(true, owner, room, "switched")
	s.client.Store.ID = &id.pn
	for _, j := range []types.JID{peer, group, id.pn} {
		resolve(j)
		room := copyRoom(owner, j)
		out := m.copyMessage(s, mock, true, owner, room, "שלום")
		wire := j
		if j == id.pn {
			wire = id.lid
		}
		if out["id"] != "sent" || out["cached"] != true || out["account"] != owner || mock.to != wire || mock.sent.GetConversation() != "שלום" {
			t.Fatal("wrong destination or ack", out)
		}
		mock.sent = nil
		fail(true, owner, room, "duplicate")
	}
	resolve(peer)
	mock.uncertain = true
	if got := m.copyMessage(s, mock, true, owner, room, "uncertain"); got["error"] != "unknown" || mock.sent == nil {
		t.Fatal("lost acknowledgement treated as retryable")
	}
	mock.sent = nil
	fail(true, owner, room, "replay after unknown")
	for _, op := range []string{"resolveCopy", "sendCopy"} {
		if _, err := m.action(request{Op: op, JID: room, ID: owner, Text: "no"}); err == nil {
			t.Fatal("generic dispatcher exposed native copy operation")
		}
	}
}

func TestMacCopySavedContact(t *testing.T) {
	m, s, id := macLinked(t)
	owner := friendHash(id.pn)
	peer := types.NewJID("15550100001", types.DefaultUserServer)
	other := types.NewJID("15550100002", types.DefaultUserServer)
	unknown := types.NewJID("15550100003", types.DefaultUserServer)
	room := copyRoom(owner, peer)
	mock := &relayFixture{}
	book := &testBook{contacts: map[types.JID]types.ContactInfo{peer: {FullName: "Same name"}, other: {FullName: "Same name"}, unknown: {PushName: "Same name"}}}
	s.client.Store.Contacts = book
	if out := m.copyMessage(s, mock, false, owner, copyRoom(owner, unknown), ""); out["error"] == nil {
		t.Fatal("unsigned contact")
	}
	for range 2 {
		out := m.copyMessage(s, mock, false, owner, room, "")
		chats, _ := out["chats"].([]object)
		var rows int
		if len(chats) != 1 || chats[0]["jid"] != peer.String() || mock.sent != nil || book.lookups != 0 || s.db.QueryRow("SELECT count(*) FROM conversations").Scan(&rows) != nil || rows != 0 {
			t.Fatal("lookup changed local or remote state")
		}
	}
	delete(book.contacts, peer)
	if out := m.copyMessage(s, mock, true, owner, room, "removed"); out["error"] == nil || mock.sent != nil {
		t.Fatal("stale saved contact")
	}
	book.contacts[peer] = types.ContactInfo{FirstName: "Saved"}
	m.copyMessage(s, mock, false, owner, room, "")
	out := m.copyMessage(s, mock, true, owner, room, "ok")
	if out["cached"] != true || out["id"] != "sent" || mock.to != peer || book.lookups != 0 {
		t.Fatal("exact local contact send", out)
	}
	var jid, text string
	if s.db.QueryRow("SELECT c.jid,m.body FROM conversations c JOIN messages m USING(jid)").Scan(&jid, &text) != nil || jid != peer.String() || text != "ok" {
		t.Fatal("wrong local cache")
	}
}
