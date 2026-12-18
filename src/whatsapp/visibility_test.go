package whatsapp

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/polymorfa/hypermeow/types"
)

func TestLoadedMessageRestrictions(t *testing.T) {
	e, s := local(t)
	a := types.NewJID("111", types.DefaultUserServer)
	b := types.NewJID("222", types.DefaultUserServer)
	for _, j := range []types.JID{a, b} {
		if err := s.upsert(j, "", 1, 9, false); err != nil {
			t.Fatal(err)
		}
		for _, id := range []string{"old", "visible", "secret", "hidden"} {
			if err := s.save(j.String(), id, 1, false, "", "private content", "text", nil, false); err != nil {
				t.Fatal(err)
			}
		}
	}
	if s.privacyRev.Load() != 0 {
		t.Fatal("ordinary chat traffic should not recheck loaded content")
	}
	s.revoke(a.String(), "old", 10)
	s.revoke(a.String(), "hidden", 10)
	s.revoke(b.String(), "visible", 10)
	if _, err := s.db.Exec("INSERT INTO post_flags(jid,id,hidden) VALUES(?,?,1)", a.String(), "hidden"); err != nil {
		t.Fatal(err)
	}
	if err := s.save(a.String(), "secret", 1, false, "", "private content", "once", nil, false); err != nil {
		t.Fatal(err)
	}
	s.mu.Lock()
	s.linked = true
	s.mu.Unlock()
	if s.state()["privacyRev"] != uint64(4) {
		t.Fatal("missing linked privacy update")
	}
	r := request{Op: "thread", JID: a.String(), CheckIDs: []string{"old", "visible", "secret", "hidden", "unknown"}}
	result, err := e.action(r)
	if err != nil {
		t.Fatal(err)
	}
	blocked := result["blocked"].([]object)
	if len(blocked) != 2 || blocked[0]["id"] != "old" || blocked[0]["kind"] != "deleted" || blocked[1]["id"] != "secret" || blocked[1]["kind"] != "once" {
		t.Fatal("wrong lookup scope")
	}
	body, _ := json.Marshal(result)
	if strings.Contains(string(body), "private content") {
		t.Fatal("returned a stored body")
	}
	var unread int
	if err = s.db.QueryRow("SELECT unread FROM conversations WHERE jid=?", r.JID).Scan(&unread); err != nil || unread != 9 {
		t.Fatal("privacy check marked history read")
	}
	r.Flag = true
	if _, err = e.action(r); err == nil {
		t.Fatal("accepted a read side effect")
	}
	r.Flag = false
	r.CheckIDs = make([]string, 129)
	if _, err = e.action(r); err == nil {
		t.Fatal("accepted unbounded query")
	}
}
