package whatsapp

import (
	"fmt"
	"github.com/polymorfa/hypermeow/types"
	"testing"
)

func TestUndoHiddenReadsCurrentRowOnly(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("220", types.DefaultUserServer)
	if err := s.upsert(j, "Example", 1, 7, false); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 93; i++ {
		if err := s.save(j.String(), fmt.Sprint(i), int64(i+1), false, "", "previous text", "text", nil, false); err != nil {
			t.Fatal(err)
		}
	}
	req := request{Op: "hide", JID: j.String(), ID: "0", Flag: true}
	if _, err := s.selectionAction(s.ctx, req); err != nil {
		t.Fatal(err)
	}
	if _, err := s.selectionAction(s.ctx, req); err == nil {
		t.Fatal("duplicate accepted")
	}
	if _, err := s.db.Exec("UPDATE messages SET body='edited remotely' WHERE id='0'"); err != nil {
		t.Fatal(err)
	}
	req.Flag = false
	got, err := s.selectionAction(s.ctx, req)
	if err != nil {
		t.Fatal(err)
	}
	post := got["restored"].(object)
	if post["text"] != "edited remotely" || post["id"] != "0" || len(got) != 1 {
		t.Fatal("stale or wrong restored post")
	}
	if _, err = s.selectionAction(s.ctx, req); err == nil {
		t.Fatal("stale undo accepted")
	}
	req.Flag = true
	if _, err = s.selectionAction(s.ctx, req); err != nil {
		t.Fatal(err)
	}
	s.revoke(req.JID, req.ID, 112)
	req.Flag = false
	got, err = s.selectionAction(s.ctx, req)
	if err != nil {
		t.Fatal(err)
	}
	post = got["restored"].(object)
	if post["kind"] != "deleted" || post["text"] == "edited remotely" {
		t.Fatal("reintroduced a revoked message")
	}
	var unread int
	if err = s.db.QueryRow("SELECT unread FROM conversations WHERE jid=?", req.JID).Scan(&unread); err != nil || unread != 7 {
		t.Fatal("undo marked unrelated messages read", unread, err)
	}
	req.Flag = true
	req.ID = "unknown"
	if _, err = s.selectionAction(s.ctx, req); err == nil {
		t.Fatal("unknown hide accepted")
	}
	req.Flag = false
	if _, err = s.selectionAction(s.ctx, req); err == nil {
		t.Fatal("unknown undo accepted")
	}
}
