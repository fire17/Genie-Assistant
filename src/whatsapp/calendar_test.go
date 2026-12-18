package whatsapp

import (
	"github.com/polymorfa/hypermeow/types"
	"testing"
)

func TestCalendarNeighbors(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	other := types.NewJID("456", types.DefaultUserServer)
	for _, x := range []types.JID{j, other} {
		if err := s.upsert(x, "Synthetic", 1, 3, false); err != nil {
			t.Fatal(err)
		}
	}
	for _, x := range []struct {
		id, kind string
		at       int64
	}{
		{"earlier", "photo", 90}, {"before", "text", 91}, {"hidden", "text", 98}, {"once", "once", 99}, {"expired", "ephemeral", 100}, {"deleted", "deleted", 101}, {"masked", "masked", 102}, {"notice", "notice", 103}, {"missing", "unavailable", 104}, {"same-second-b", "text", 105}, {"same-second-a", "text", 105},
	} {
		if err := s.save(j.String(), x.id, x.at, false, "", "Body", x.kind, nil, false); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.save(other.String(), "elsewhere", 100, false, "", "Other", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec("insert into post_flags(jid,id,hidden) values(?,?,1)", j.String(), "hidden"); err != nil {
		t.Fatal(err)
	}
	r := request{JID: j.String(), findOptions: findOptions{Category: "calendar", FromMS: 100000}}
	data, err := s.findPosts(s.ctx, r)
	if err != nil {
		t.Fatal(err)
	}
	matches := data["matches"].([]object)
	if len(matches) != 2 || matches[0]["id"] != "same-second-a" || matches[1]["id"] != "before" || matches[0]["at"] != int64(105000) || len(matches[0]) != 3 {
		t.Fatal(matches)
	}
	var unread int
	if err := s.db.QueryRow("SELECT unread FROM conversations WHERE jid=?", r.JID).Scan(&unread); err != nil || unread != 3 {
		t.Fatal(err, unread)
	}
	r.JID = ""
	if _, err = s.findPosts(s.ctx, r); err == nil {
		t.Fatal("unscoped calendar search")
	}
}
