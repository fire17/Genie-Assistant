package whatsapp

import (
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"strings"
	"testing"
)

func TestLocalDraftIsolation(t *testing.T) {
	_, s := local(t)
	a := types.NewJID("111", types.DefaultUserServer)
	b := types.NewJID("222", types.DefaultUserServer)
	for _, j := range []types.JID{a, b} {
		if err := s.upsert(j, "", 1, 4, false); err != nil {
			t.Fatal(err)
		}
	}
	text := "  hello שלום  " + strings.Repeat("x", 125)
	r := request{JID: a.String(), Text: text}
	if _, err := s.saveDraft(s.ctx, r); err != nil {
		t.Fatal(err)
	}
	if _, err := s.saveDraft(s.ctx, request{JID: "333@s.whatsapp.net", Text: "wrong chat"}); err == nil {
		t.Fatal("orphan")
	}
	out, err := s.list(request{})
	if err != nil {
		t.Fatal(err)
	}
	for _, v := range out["chats"].([]object) {
		if v["jid"] == r.JID {
			if len([]rune(v["draftPreview"].(string))) != 96 || v["unread"] != int64(4) {
				t.Fatal("preview")
			}
		} else if v["draftPreview"] != "" {
			t.Fatal("cross-thread preview")
		}
	}
	if out, err := s.thread(r); err != nil || out["draft"] != text {
		t.Fatal("full text", err)
	}
	if out, err := s.thread(request{JID: b.String()}); err != nil || out["draft"] != nil {
		t.Fatal("other draft")
	}
	r.Text = ""
	if _, err := s.saveDraft(s.ctx, r); err != nil {
		t.Fatal(err)
	}
	if out, err := s.thread(r); err != nil || out["draft"] != nil {
		t.Fatal("clear")
	}
	r.Text = "private"
	if _, err := s.saveDraft(s.ctx, r); err != nil {
		t.Fatal(err)
	}
	s.handle(&events.LoggedOut{})
	var count int
	if s.db.QueryRow("SELECT count(*) FROM chat_drafts").Scan(&count) != nil || count != 0 {
		t.Fatal("account logout")
	}
}

func TestDraftRanksBeforePagingAndDropsOnClear(t *testing.T) {
	_, s := local(t)
	_, err := s.db.Exec(`
 WITH RECURSIVE series(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM series WHERE i<205)
 INSERT INTO conversations(jid,name,ts) SELECT printf('%d@s.whatsapp.net',i),'Example',i FROM series;
 INSERT INTO chat_flags(jid,pinned) SELECT jid,1 FROM conversations WHERE ts=2;`)
	if err != nil {
		t.Fatal(err)
	}
	jid := "1@s.whatsapp.net"
	top := func() []object {
		t.Helper()
		out, err := s.list(request{})
		if err != nil {
			t.Fatal(err)
		}
		return out["chats"].([]object)
	}
	if _, err = s.saveDraft(s.ctx, request{JID: jid, Text: "local"}); err != nil {
		t.Fatal(err)
	}
	if rows := top(); rows[0]["pinned"] != true || rows[1]["jid"] != jid || rows[1]["draftAt"].(int64) <= 1 || rows[1]["at"] != int64(1000) {
		t.Fatal(rows[:2])
	}
	if _, err = s.saveDraft(s.ctx, request{JID: jid}); err != nil {
		t.Fatal(err)
	}
	if rows := top(); rows[1]["jid"] != "205@s.whatsapp.net" {
		t.Fatal(rows[:2])
	}
	var count int
	if err = s.db.QueryRow("SELECT count(*) FROM draft_activity").Scan(&count); err != nil || count != 0 {
		t.Fatal(count, err)
	}
}
