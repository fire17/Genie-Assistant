package whatsapp

import (
	"fmt"
	"testing"

	"github.com/polymorfa/hypermeow/types"
)

func TestFindHistoryAndJump(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	if err := s.upsert(j, "Fixture", 1, 3, false); err != nil {
		t.Fatal(err)
	}
	for n := 0; n < 95; n++ {
		kind := "text"
		if n == 0 {
			kind = "photo"
		}
		if n == 1 {
			kind = "once"
		}
		if err := s.save(j.String(), fmt.Sprintf("%02d", n), 100+int64(n), n%2 == 0, "Other", "Beach שלום", kind, nil, false); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.db.Exec("insert into post_flags(jid,id,hidden) values(?,?,1)", j.String(), "02"); err != nil {
		t.Fatal(err)
	}
	find := func(r request, want int, more bool) {
		t.Helper()
		res, err := s.findPosts(s.ctx, r)
		if err != nil || len(res["matches"].([]object)) != want || (res["more"] == true) != more {
			t.Fatalf("matches or paging mismatch %v", err)
		}
	}
	find(request{Text: "beACh"}, 40, true)
	find(request{Text: "שלום", Offset: 80}, 13, false)
	find(request{JID: j.String(), findOptions: findOptions{Category: "media"}}, 1, false)
	find(request{findOptions: findOptions{FromMS: 100000, UntilMS: 105000, Author: "@me"}}, 2, false)
	find(request{findOptions: findOptions{FromMS: 100000, UntilMS: 105000, Author: "othe"}}, 1, false)
	find(request{Text: "%_'"}, 0, false)
	const draft = "  body\nשורה נוספת  "
	if _, err := s.saveDraft(s.ctx, request{JID: j.String(), Text: draft}); err != nil {
		t.Fatal(err)
	}
	if page, err := s.thread(request{JID: j.String(), Before: "94"}); err != nil || page["draft"] != nil {
		t.Fatal("ordinary pagination should omit drafts", err)
	}
	for _, id := range []string{"00", "50", "94"} {
		res, err := s.around(s.ctx, request{ID: id, JID: j.String(), Flag: true})
		if err != nil || res["historical"] != (id != "94") || res["draft"] != draft {
			t.Fatalf("around %v %v", id, err)
		}
	}
	if _, err := s.around(s.ctx, request{ID: "02", JID: j.String()}); err == nil {
		t.Fatal("found hidden row")
	}
	var unread int
	if err := s.db.QueryRow("SELECT unread FROM conversations WHERE jid=?", j.String()).Scan(&unread); err != nil || unread != 3 {
		t.Fatal("search changed unread count", unread)
	}
}
