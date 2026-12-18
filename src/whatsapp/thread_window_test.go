package whatsapp

import (
	"fmt"
	"testing"

	"github.com/polymorfa/hypermeow/types"
)

func TestThreadRecentAndIncrementalPages(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("100", types.GroupServer)
	if err := s.upsert(j, "Group", 200, 3, false); err != nil {
		t.Fatal(err)
	}
	save := func(n int) {
		t.Helper()
		if err := s.save(j.String(), fmt.Sprintf("%03d", n), int64(n/5), false, "Sender", "Text", "text", nil, false); err != nil {
			t.Fatal(err)
		}
	}
	for n := range 130 {
		save(n)
	}
	if _, err := s.db.Exec("INSERT INTO chat_drafts(jid,body) VALUES(?,?)", j.String(), "draft"); err != nil {
		t.Fatal(err)
	}
	check := func(phase, before, id string, last, count int, more bool) string {
		t.Helper()
		result, err := s.thread(request{Op: "thread", JID: j.String(), Phase: phase, Before: before, ID: id, Flag: phase != "page"})
		if err != nil {
			t.Fatal(err)
		}
		messages := result["messages"].([]object)
		if len(messages) != count || (result["more"] == true) != more {
			t.Fatal(phase, "window", len(messages), result["more"])
		}
		if (phase == "recent") != (result["draft"] == "draft") {
			t.Fatal("draft outside initial page")
		}
		for i, m := range messages {
			if m["id"] != fmt.Sprintf("%03d", last-i) {
				t.Fatal(phase, "gap at", i, m["id"])
			}
		}
		return messages[count-1]["id"].(string)
	}
	cursor := check("recent", "", "", 129, 24, true)
	save(130)
	check("sync", "", cursor, 130, 25, false)
	cursor = check("page", cursor, "", 105, 32, true)
	check("sync", "", cursor, 130, 57, false)
	cursor = check("page", cursor, "", 73, 32, true)
	check("sync", "", cursor, 130, 80, true)
	cursor = check("page", cursor, "", 41, 32, true)
	check("page", cursor, "", 9, 10, false)
}
