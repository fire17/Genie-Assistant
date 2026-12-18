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
