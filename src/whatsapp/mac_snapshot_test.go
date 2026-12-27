package whatsapp

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/polymorfa/hypermeow/types"
)

const snapshotTestGrant = "0123456789abcdef0123456789abcdef"

func snapshotTestRead(t *testing.T, e *Engine) []snapshotChat {
	t.Helper()
	packet := e.MacSnapshot([]byte(string(e.MacSnapshot(nil)) + "/" + snapshotTestGrant))
	if len(packet) > snapshotLimit || len(packet) == 0 || strings.Contains(string(packet), "@") || strings.Contains(string(packet), "OMIT") {
		t.Fatal("packet size or data boundary")
	}
	var result struct {
		V     int
		Grant string
		Chats []snapshotChat
	}
	if json.Unmarshal(packet, &result) != nil || result.Chats == nil || result.V != 1 || result.Grant != snapshotTestGrant {
		t.Fatal("missing replacement envelope")
	}
	return result.Chats
}

func TestMacSnapshot(t *testing.T) {
	unopened := Open(t.TempDir())
	if len(unopened.MacSnapshot(nil)) != 0 || unopened.current.Load() != nil {
		t.Fatal("started a session")
	}
	e, s := local(t)
	me := types.NewJID("222", types.DefaultUserServer)
	s.client.Store.ID = &me
	if len(e.MacSnapshot(nil)) != 0 {
		t.Fatal("unlinked account")
	}
	s.linked = true
	if len(snapshotTestRead(t, e)) != 0 {
		t.Fatal("must permit clearing")
	}
	if _, err := s.db.Exec(`INSERT INTO conversations(jid,name,ts,unread) VALUES ('333@g.us','חברים',123,7),('555@s.whatsapp.net','Friend',567,0),('111@newsletter','OMIT',888,0);
 INSERT INTO chat_flags(jid,pinned) VALUES('333@g.us',1);
 INSERT INTO chat_drafts VALUES('333@g.us','OMIT');
 INSERT INTO post_flags(jid,id,hidden) VALUES('333@g.us','hidden',1);`); err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{"photo", "masked", "once", "ephemeral", "unavailable", "deleted", "notice"} {
		if err := s.save("333@g.us", kind, 135, false, "OMIT", "OMIT", kind, nil, false); err != nil {
			t.Fatal(err)
		}
	}
	for _, row := range []struct {
		jid, id, body string
		ts            int64
		mine          bool
	}{
		{"333@g.us", "hidden", "OMIT", 132, false},
		{"333@g.us", "other", "Hey\nthere 🌸", 121, false},
		{"333@g.us", "mine", "היי", 122, true},
		{"333@g.us", "code", "GENIE-ASSISTANT OMIT", 133, true},
		{"555@s.whatsapp.net", "only", "ok", 567, false},
		{"111@newsletter", "ignored", "OMIT", 888, false},
	} {
		if err := s.save(row.jid, row.id, row.ts, row.mine, "Alice", row.body, "text", nil, false); err != nil {
			t.Fatal(err)
		}
	}
	chats := snapshotTestRead(t, e)
	owner, _ := s.friendAccount()
	id := fmt.Sprintf("%x", sha256.Sum256([]byte("wa:"+owner+":333@g.us")))
	if len(chats) != 2 || chats[0].ID != id || chats[0].Name != "חברים" || !chats[0].Pinned || chats[0].Unread != 7 || len(chats[0].Messages) != 2 || chats[0].At != 122000 {
		t.Fatal("priority, identity, privacy or order")
	}
	var item struct {
		ID, Text, Sender string
		Mine             bool
	}
	if json.Unmarshal(chats[0].Messages[0], &item) != nil || item.Sender != "Alice" || item.Mine || item.Text != "Hey\nthere 🌸" {
		t.Fatal("group author or text")
	}
	old := string(e.MacSnapshot(nil))
	if len(e.MacSnapshot([]byte(old+"/bad"))) != 0 || len(e.MacSnapshot([]byte("wrong/"+snapshotTestGrant))) != 0 {
		t.Fatal("bad grant or account")
	}
	if again := snapshotTestRead(t, e); again[0].Unread != 7 || string(again[0].Messages[0]) != string(chats[0].Messages[0]) || string(e.MacSnapshot(nil)) != old {
		t.Fatal("read had side effects")
	}
	s.rev.Add(1)
	if len(e.MacSnapshot([]byte(old+"/"+snapshotTestGrant))) != 0 {
		t.Fatal("stale read")
	}
	if _, err := s.db.Exec("UPDATE messages SET kind='masked' WHERE jid='333@g.us'"); err != nil {
		t.Fatal(err)
	}
	if len(snapshotTestRead(t, e)) != 1 {
		t.Fatal("did not remove protected chat")
	}
	old = string(e.MacSnapshot(nil))
	other := types.NewJID("999", types.DefaultUserServer)
	s.client.Store.ID = &other
	if len(e.MacSnapshot([]byte(old+"/"+snapshotTestGrant))) != 0 {
		t.Fatal("account switched")
	}
}

func TestMacSnapshotBudget(t *testing.T) {
	e, s := local(t)
	self := types.NewJID("222", types.DefaultUserServer)
	s.client.Store.ID = &self
	s.linked = true
	if _, err := s.db.Exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<230)
 INSERT INTO conversations(jid,name,ts) SELECT i||'@g.us','Group',i FROM n;
 WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<120)
 INSERT INTO messages(jid,id,ts,mine,sender,body,kind)
 SELECT jid,i,i,0,'',printf('%0180d',i),'text' FROM conversations CROSS JOIN n;`); err != nil {
		t.Fatal(err)
	}
	chats := snapshotTestRead(t, e)
	if len(chats) != 200 || len(chats[0].Messages) != 100 || len(chats[len(chats)-1].Messages) != 1 {
		t.Fatal("unfair snapshot budget")
	}
}
