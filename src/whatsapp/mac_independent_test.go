//go:build !android && !ios && !js

package whatsapp

import (
	"strings"
	"testing"
	"time"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

func TestMacIndependentSavedSession(t *testing.T) {
	// The fixture has a synthetic registered device in SQLite. No mailbox,
	// browser wake, network request, or live account is involved.
	db, _ := wakeFixture(t)
	open := func() (*MacEngine, *session) {
		m := OpenMac(db.dir)
		t.Cleanup(m.Close)
		m.NetworkAvailable(false)
		if m.current.Load() != nil {
			t.Fatal("path update initialized a store")
		}
		s, err := m.start()
		if err != nil {
			t.Fatal(err)
		}
		s.mu.Lock()
		change := s.pairChanged
		offline := s.phase == "offline"
		s.mu.Unlock()
		if !offline {
			select {
			case <-change:
			case <-time.After(3 * time.Second):
				t.Fatal("offline initialization stalled")
			}
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		if !s.linked || s.phase != "offline" || s.recovery == nil || !s.recovery.waiting || s.recovery.timer != nil || s.client.InitialAutoReconnect {
			t.Fatal("saved session failed to park its connection")
		}
		return m, s
	}
	m, s := open()
	before := s.state()
	peer := types.NewJID("15550100001", types.DefaultUserServer)
	post := sample(peer, "offline-copy", 1600, &e2e.Message{Conversation: proto.String("הודעה")})
	post.Info.Sender = peer
	s.handle(post)
	s.handle(post)
	if before["rev"] == s.state()["rev"] {
		t.Fatal("incoming message did not invalidate the inbox")
	}
	m.Close()
	m, s = open()
	if owner := s.state()["account"]; owner == nil || before["account"] != owner {
		t.Fatal("saved identity changed")
	}
	page, err := m.action(request{Op: "list", Phase: "cached"})
	if err != nil {
		t.Fatal(err)
	}
	rows := page["chats"].([]object)
	if len(rows) != 1 || rows[0]["jid"] != peer.String() || rows[0]["text"] != "הודעה" || rows[0]["unread"] != int64(1) {
		t.Fatal("missing or duplicate message after restart")
	}
	if got := messagesByID(t, s, peer); len(got) != 1 || got["offline-copy"]["mine"] != false {
		t.Fatal("incoming route after restart")
	}
	woke := make(chan struct{}, 2)
	s.mu.Lock()
	s.recovery.dial = func() error { woke <- struct{}{}; return nil }
	s.mu.Unlock()
	for range 10 {
		m.NetworkAvailable(true)
	}
	select {
	case <-woke:
	case <-time.After(2 * time.Second):
		t.Fatal("network restoration didn't wake the session")
	}
	s.handle(&events.StreamReplaced{})
	m.NetworkAvailable(true)
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(woke) > 0 || !s.recovery.blocked || s.recovery.waiting {
		t.Fatal("multiple retries or a replaced session resumed")
	}
}

func macLinked(t *testing.T) (*MacEngine, *session, macSelf) {
	t.Helper()
	m := OpenMac(t.TempDir())
	t.Cleanup(m.Close)
	s, err := m.start()
	if err != nil {
		t.Fatal(err)
	}
	pn := types.NewJID("15550100000", types.DefaultUserServer)
	lid := types.NewJID("991122", types.HiddenUserServer)
	pn.Device, lid.Device = 3, 3
	s.client.Store.ID = &pn
	s.client.Store.LID = lid
	s.transitionLocked("online", "", true)
	return m, s, macSelf{s.pairChanged, pn.ToNonAD(), lid.ToNonAD()}
}

func TestMacSelfRouting(t *testing.T) {
	m, s, id := macLinked(t)
	owner := friendHash(id.pn)
	mock := &relayFixture{}
	if m.Self(false, "", "")["error"] == nil {
		t.Fatal("online phase without actual login used live route")
	}
	reject := func(account, msg string) {
		t.Helper()
		if _, err := m.self(s, mock, true, account, msg); err == nil || mock.sent != nil {
			t.Fatal("unexpected send")
		}
	}
	lookup := func() {
		t.Helper()
		out, err := m.self(s, mock, false, "", "")
		if err != nil || out["account"] != owner {
			t.Fatal("lookup failed")
		}
		items := out["chats"].([]object)
		if len(items) != 1 || items[0]["jid"] != id.pn.String() || mock.sent != nil {
			t.Fatal("unsafe lookup")
		}
	}
	reject(owner, "hello")
	lookup()
	reject(strings.Repeat("0", 64), "hello")
	reject(owner, "hello")
	lookup()
	s.set("offline", "")
	s.set("online", "")
	reject(owner, "hello")
	lookup()
	s.client.Store.LID = types.NewJID("884411", types.HiddenUserServer)
	reject(owner, "hello")
	s.client.Store.LID = id.lid
	lookup()
	if _, err := s.db.Exec("INSERT INTO conversations(jid,name) VALUES('15550100001@s.whatsapp.net','You')"); err != nil {
		t.Fatal(err)
	}
	out, err := m.self(s, mock, true, owner, "hello")
	if err != nil || mock.to != id.lid || mock.sent.GetConversation() != "hello" || out["id"] != "sent" || out["at"] != int64(1234000) || out["account"] != owner || out["cached"] != true {
		t.Fatal("send or acknowledgement mismatch")
	}
	if got := messagesByID(t, s, id.pn); len(got) != 1 || got["sent"]["mine"] != true || got["sent"]["text"] != "hello" {
		t.Fatal("message saved outside canonical self thread")
	}
	mock.sent = nil
	reject(owner, "hello")
	lookup()
	mock.uncertain = true
	if _, err := m.self(s, mock, true, owner, "new"); err == nil {
		t.Fatal("unconfirmed send acknowledged")
	}
	mock.sent = nil
	mock.uncertain = false
	reject(owner, "new")
	lookup()
	if _, err := s.db.Exec("CREATE TRIGGER fail_cache BEFORE INSERT ON messages BEGIN SELECT RAISE(ABORT,'full'); END"); err != nil {
		t.Fatal(err)
	}
	out, err = m.self(s, mock, true, owner, "cache failed")
	if err != nil || out["id"] != "sent" || out["cached"] != false {
		t.Fatal("cache error discarded acknowledgement")
	}
	mock.sent = nil
	reject(owner, "cache failed")
}

func TestMacSelfIdentityRequired(t *testing.T) {
	m, s, _ := macLinked(t)
	mock := &relayFixture{}
	for _, lid := range []types.JID{types.EmptyJID, types.NewJID("111", types.DefaultUserServer), types.NewJID("111", types.GroupServer), types.NewJID("abc", types.HiddenUserServer)} {
		s.client.Store.LID = lid
		if _, err := m.self(s, mock, false, "", ""); err == nil {
			t.Fatal("substitute destination allowed")
		}
	}
	s.client.Store.LID = types.NewJID("111", types.HiddenUserServer)
	s.client.Store.ID = nil
	if _, err := m.self(s, mock, false, "", ""); err == nil {
		t.Fatal("missing owner")
	}
	for _, op := range []string{"self", "sendSelf", "network"} {
		if _, err := m.action(request{Op: op}); err == nil {
			t.Fatal("native route exposed on generic dispatcher")
		}
	}
}
