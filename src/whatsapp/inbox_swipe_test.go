package whatsapp

import (
	"github.com/polymorfa/hypermeow/types"
	"testing"
)

func TestSwipeReadGuard(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("412", types.DefaultUserServer)
	if err := s.upsert(j, "Sample", 17, 6, false); err != nil {
		t.Fatal(err)
	}
	count := func() int {
		var got int
		if err := s.db.QueryRow("SELECT unread FROM conversations WHERE jid=?", j.String()).Scan(&got); err != nil {
			t.Fatal(err)
		}
		return got
	}
	mark := func(at int64, was, to int) (object, error) {
		return s.swipeRead(s.ctx, request{Op: "seen", JID: j.String(), Flag: to > 0, Swipe: &swipeMark{At: at, Was: was, To: to}})
	}
	if out, err := mark(17000, 6, 0); err != nil || out["error"] != nil || count() != 0 {
		t.Fatal("mark read")
	}
	if out, err := mark(17000, 0, 6); err != nil || out["error"] != nil || count() != 6 {
		t.Fatal("undo did not restore exact count")
	}
	for _, x := range []struct {
		at  int64
		was int
	}{{16000, 6}, {17000, 5}} {
		if out, err := mark(x.at, x.was, 0); err != nil || out["error"] != "changed" || count() != 6 {
			t.Fatal("stale counter overwritten")
		}
	}
	for _, next := range []int{-1, 6, 4} {
		if _, err := mark(17000, 6, next); err == nil || count() != 6 {
			t.Fatal("invalid transition")
		}
	}
	if _, err := mark(17000, 6, 0); err != nil {
		t.Fatal(err)
	}
	if _, err := mark(17000, 0, 1); err != nil || count() != 1 {
		t.Fatal("mark unread")
	}
	if _, err := s.db.Exec("UPDATE conversations SET ts=18,unread=2 WHERE jid=?", j.String()); err != nil {
		t.Fatal(err)
	}
	if out, err := mark(17000, 1, 0); err != nil || out["error"] != "changed" || count() != 2 {
		t.Fatal("undo consumed newer message")
	}
}
