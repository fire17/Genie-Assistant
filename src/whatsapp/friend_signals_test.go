package whatsapp

import (
	"crypto/sha256"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/polymorfa/hypermeow/types"
)

func TestFriendSignalsAccountScope(t *testing.T) {
	e := Open(t.TempDir())
	r := request{Op: "friendSignals", JID: "111@s.whatsapp.net"}
	if _, err := e.action(r); err == nil || e.current.Load() != nil {
		t.Fatal("signal lookup started an engine")
	}
	e, s := local(t)
	self := types.NewJID("222", types.DefaultUserServer)
	self.Device = 3
	s.client.Store.ID = &self
	if s.state()["account"] != nil {
		t.Fatal("unlinked account exposed")
	}
	s.linked = true
	expected := fmt.Sprintf("%x", sha256.Sum256([]byte("genie.chat.v1|222@s.whatsapp.net")))
	if state := s.state(); state["account"] != expected || state["accountLid"] != nil {
		t.Fatal("account identifier is not device-independent")
	}
	s.client.Store.LID = types.NewJID("333", types.HiddenUserServer)
	alias := fmt.Sprintf("%x", sha256.Sum256([]byte("genie.chat.v1|333@lid")))
	if s.state()["accountLid"] != alias {
		t.Fatal("missing account alias")
	}
	for _, revision := range []string{"", alias, strings.Repeat("0", 64)} {
		r.Revision = revision
		if _, err := e.action(r); err == nil {
			t.Fatal("accepted wrong account")
		}
	}
	r.Revision = expected
	for _, jid := range []string{"", "333@lid", "222@s.whatsapp.net", "111@g.us", "111@broadcast",
		"111:4@s.whatsapp.net", "111:1@lid", "contact@lid", "a@s.whatsapp.net", "111@newsletter",
		"0111@lid", "111111111111111111111@lid"} {
		r.JID = jid
		if _, err := e.action(r); err == nil {
			t.Fatal("accepted non-direct or self JID")
		}
	}
	r.JID = "111@lid"
	if _, err := e.action(r); err != nil {
		t.Fatal("direct LID was rejected", err)
	}
	r.Flag = true
	if _, err := e.action(r); err == nil {
		t.Fatal("accepted mark read")
	}
	r.Flag = false
	s.client.Store.ID = nil
	if _, err := e.action(r); err == nil || s.state()["accountLid"] != nil {
		t.Fatal("missing owner")
	}
	s.client.Store.ID = &self
	s.linked = false
	if _, err := e.action(r); err == nil {
		t.Fatal("account no longer linked")
	}
}

func TestFriendSignalsReadOnly(t *testing.T) {
	e, s := local(t)
	self := types.NewJID("222", types.DefaultUserServer)
	s.client.Store.ID = &self
	s.linked = true
	peer := types.NewJID("111", types.DefaultUserServer)
	const invite = "✦ Genie Chat · Invite\nGCF1.I.synthetic"
	const accept = "✦ Genie Chat · Accept\nGCF1.A.synthetic"
	now := time.Now().Unix()
	if err := s.upsert(peer, "", now, 17, false); err != nil {
		t.Fatal(err)
	}
	jid := peer.String()
	save := func(j, id, text, kind string, mine bool, ts int64) {
		t.Helper()
		if err := s.save(j, id, ts, mine, "", text, kind, nil, false); err != nil {
			t.Fatal(err)
		}
	}
	save(jid, "older", invite, "text", false, now-7*86400-1)
	save(jid, "in", invite, "text", false, now-6*86400)
	save(jid, "reply", accept, "text", false, now-20)
	save(jid, "future", invite, "text", false, now+3600)
	save("111@lid", "other", accept, "text", false, now)
	save(jid, "out", invite, "text", true, now)
	save(jid, "private", invite, "ephemeral", false, now)
	save(jid, "caption", invite, "photo", false, now)
	save(jid, "hidden", invite, "text", false, now)
	if _, err := s.db.Exec("INSERT INTO post_flags(jid,id,hidden) VALUES(?,?,1)", jid, "hidden"); err != nil {
		t.Fatal(err)
	}
	if err := s.edit(jid, "edited", now, now, false, "", invite, "text", nil); err != nil {
		t.Fatal(err)
	}
	for i, body := range []string{"plain", " " + invite, "quoted:\n" + accept, strings.ToLower(invite),
		strings.Replace(invite, "GCF1.I.", "GCF1.A.", 1), strings.Replace(accept, "\n", " ", 1),
		strings.TrimSuffix(accept, "synthetic"), accept + strings.Repeat("x", 2048)} {
		save(jid, fmt.Sprintf("bad%d", i), body, "text", false, now)
	}
	r := request{Op: "friendSignals", JID: jid, Revision: s.state()["account"].(string)}
	read := func() []object {
		t.Helper()
		got, err := e.action(r)
		if err != nil {
			t.Fatal(err)
		}
		return got["messages"].([]object)
	}
	rows := read()
	if len(rows) != 2 || rows[0]["id"] != "reply" || rows[0]["text"] != accept || rows[1]["id"] != "in" ||
		len(rows[0]) != 5 || rows[0]["at"] != (now-20)*1000 || rows[0]["mine"] != false || rows[0]["kind"] != "text" {
		t.Fatal("wrong signal order, fields or visibility")
	}
	for i := 0; i < 13; i++ {
		save(jid, fmt.Sprintf("id%02d", i), invite, "text", false, now-int64(i))
	}
	rev := s.rev.Load()
	rows = read()
	if len(rows) != 10 || rows[0]["id"] != "id00" || rows[9]["id"] != "id09" {
		t.Fatal("did not read just the latest ten")
	}
	var unread int
	if err := s.db.QueryRow("SELECT unread FROM conversations WHERE jid=?", jid).Scan(&unread); err != nil ||
		unread != 17 || rev != s.rev.Load() || s.client.IsConnected() {
		t.Fatal("reading signals mutated the chat or connected")
	}
}
