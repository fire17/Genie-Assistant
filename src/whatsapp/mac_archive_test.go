package whatsapp

import (
	"bytes"
	"encoding/json"
	"fmt"
	"github.com/polymorfa/hypermeow/types"
	"strings"
	"testing"
)

type historyPage struct {
	Revision, Grant     string
	Page                int
	Last, Reset, Append bool
	Chats               []snapshotChat
}

func TestMacArchive(t *testing.T) {
	e, s := local(t)
	self := types.NewJID("222", types.DefaultUserServer)
	s.client.Store.ID = &self
	s.linked = true
	owner, _ := s.friendAccount()
	prefix := "archive/" + owner + "/" + strings.Repeat("a", 64) + "/" + snapshotTestGrant + "/"
	first := "- 0 0"
	if _, err := s.db.Exec(`WITH RECURSIVE t(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM t WHERE n<235)
 INSERT INTO conversations(jid,name,ts,unread) SELECT n||'@g.us','Room'||n,10*n,2 FROM t;
 INSERT INTO chat_flags(jid,pinned) VALUES('1@g.us',1);
 INSERT INTO messages(jid,id,ts,mine,sender,body,kind) SELECT jid,'a',ts,0,'','hello','text' FROM conversations;
 WITH RECURSIVE t(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM t WHERE n<253)
 INSERT INTO messages(jid,id,ts,mine,sender,body,kind) SELECT '1@g.us','z'||n,100000,0,'','hello','text' FROM t;
 INSERT INTO messages(jid,id,ts,mine,sender,body,kind) VALUES('1@g.us','private',210000,0,'','OMIT','ephemeral'),('1@g.us','masked',210001,0,'','OMIT','masked'),('1@g.us','hidden',210002,0,'','OMIT','text');
 INSERT INTO post_flags(jid,id,hidden) VALUES('1@g.us','hidden',1);`); err != nil {
		t.Fatal(err)
	}
	read := func(cursor string) (string, historyPage) {
		t.Helper()
		header, packet, ok := bytes.Cut(e.MacSnapshot([]byte(prefix+cursor)), []byte("\n"))
		var p historyPage
		if !ok || len(packet) > snapshotLimit || json.Unmarshal(packet, &p) != nil || len(p.Chats) > 200 || bytes.Contains(packet, []byte("OMIT")) || p.Grant != snapshotTestGrant {
			t.Fatal("invalid archive packet", cursor)
		}
		return string(header), p
	}
	cursor, p := read(first)
	if !p.Reset || p.Page != 0 || p.Last || p.Chats[0].Name != "Room1" || len(p.Chats[0].Messages) != 100 {
		t.Fatal("first priority")
	}
	previous := cursor
	cursor, p = read(cursor)
	reread, repeated := read(previous)
	if cursor != reread || p.Page != 1 || p.Revision != repeated.Revision || len(repeated.Chats[0].Messages) != 100 {
		t.Fatal("lost ack resume")
	}
	for i := 2; !p.Last && i < 9; i++ {
		cursor, p = read(cursor)
		if p.Page != i {
			t.Fatal("order")
		}
	}
	if !p.Last || !strings.HasSuffix(cursor, " 1") || string(e.MacSnapshot([]byte(prefix+cursor))) != "current" {
		t.Fatal("resume after final ack")
	}
	if err := s.save("2@g.us", "late", 5, false, "", "late", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	cursor, p = read(cursor)
	if !p.Append || p.Reset || !p.Last || len(p.Chats) != 1 || len(p.Chats[0].Messages) != 1 {
		t.Fatal("incremental older incoming")
	}
	if _, err := s.db.Exec("INSERT INTO post_flags(jid,id,hidden) VALUES('2@g.us','late',1)"); err != nil {
		t.Fatal(err)
	}
	cursor, p = read(cursor)
	if !p.Reset || p.Append || p.Page != 0 {
		t.Fatal("hidden content did not reset")
	}
	if _, err := s.db.Exec("UPDATE messages SET body='OMIT',kind='deleted' WHERE id='z9'"); err != nil {
		t.Fatal(err)
	}
	cursor, p = read(cursor)
	if !p.Reset || p.Page != 0 {
		t.Fatal("deletion did not reset")
	}
	if _, err := s.db.Exec("UPDATE messages SET body='edit' WHERE id='z8'"); err != nil {
		t.Fatal(err)
	}
	_, p = read(cursor)
	if !p.Reset || p.Page != 0 {
		t.Fatal("edit did not reset")
	}
	if _, err := s.db.Exec(clearChatData); err != nil {
		t.Fatal(err)
	}
	_, p = read(cursor)
	if !p.Reset || !p.Last || len(p.Chats) != 0 {
		t.Fatal("empty reset")
	}
}

func TestMacArchiveLargeRows(t *testing.T) {
	e, s := local(t)
	self := types.NewJID("222", types.DefaultUserServer)
	s.client.Store.ID = &self
	s.linked = true
	owner, _ := s.friendAccount()
	prefix := "archive/" + owner + "/" + strings.Repeat("a", 64) + "/" + snapshotTestGrant + "/"
	if err := s.upsert(types.NewJID("999", types.GroupServer), "Room", 300, 0, false); err != nil {
		t.Fatal(err)
	}
	for i := 1; i <= 60; i++ {
		if err := s.save("999@g.us", fmt.Sprint(i), int64(i), false, "", strings.Repeat("<", 4096), "text", nil, false); err != nil {
			t.Fatal(err)
		}
	}
	ids := map[string]bool{}
	cursor := "- 0 0"
	for i := 0; i < 10; i++ {
		header, packet, ok := bytes.Cut(e.MacSnapshot([]byte(prefix+cursor)), []byte("\n"))
		var p historyPage
		if !ok || len(packet) > snapshotLimit || json.Unmarshal(packet, &p) != nil {
			t.Fatal("invalid escaped page")
		}
		for _, c := range p.Chats {
			for _, m := range c.Messages {
				var item struct{ ID string }
				if json.Unmarshal(m, &item) != nil || ids[item.ID] {
					t.Fatal("duplicate message")
				}
				ids[item.ID] = true
			}
		}
		if p.Last {
			break
		}
		cursor = string(header)
	}
	if len(ids) != 60 {
		t.Fatal("expected all escaped messages")
	}
}

func TestMacArchiveMetadata(t *testing.T) {
	e, s := local(t)
	self := types.NewJID("222", types.DefaultUserServer)
	s.client.Store.ID = &self
	s.linked = true
	owner, _ := s.friendAccount()
	prefix := "archive/" + owner + "/" + strings.Repeat("a", 64) + "/" + snapshotTestGrant + "/"
	cursor := "- 0 0"
	run := func(sql string, args ...any) {
		t.Helper()
		if _, err := s.db.Exec(sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	run(`INSERT INTO whatsmeow_device(jid,registration_id,noise_key,identity_key,signed_pre_key,signed_pre_key_id,signed_pre_key_sig,adv_key,adv_details,adv_account_sig,adv_account_sig_key,adv_device_sig)
 VALUES(?,1,zeroblob(32),zeroblob(32),zeroblob(32),1,zeroblob(64),zeroblob(32),zeroblob(32),zeroblob(64),zeroblob(32),zeroblob(64))`, self.String())
	run(`INSERT INTO conversations(jid,name,ts,unread) VALUES('77@lid','Sample',100,2),('111@g.us','OMIT',200,4);
 INSERT INTO messages(jid,id,ts,mine,sender,body,kind) VALUES('77@lid','a',100,0,'','one','text'),('111@g.us','b',200,0,'','OMIT','masked');`)
	read := func(initial bool) snapshotChat {
		t.Helper()
		h, b, ok := bytes.Cut(e.MacSnapshot([]byte(prefix+cursor)), []byte("\n"))
		var p historyPage
		if !ok || json.Unmarshal(b, &p) != nil || !p.Last || p.Append == initial || p.Reset != initial || len(p.Chats) != 1 || bytes.Contains(b, []byte("OMIT")) {
			t.Fatal("metadata packet")
		}
		c := p.Chats[0]
		if c.At != 100000 || (!initial && (c.Messages == nil || len(c.Messages) != 0)) {
			t.Fatal("metadata retransmitted text or reset timestamp")
		}
		cursor = string(h)
		return c
	}
	current := func() {
		t.Helper()
		if string(e.MacSnapshot([]byte(prefix+cursor))) != "current" {
			t.Fatal("unexpected change")
		}
	}
	if read(true).Unread != 2 {
		t.Fatal("initial unread")
	}
	run("UPDATE conversations SET unread=1,name='OMIT CHANGED' WHERE jid='111@g.us'")
	current()
	run("UPDATE conversations SET unread=0,archived=1,fav=1 WHERE jid='77@lid'")
	updated := read(false)
	if updated.Unread != 0 || !updated.Archived || !updated.Fav {
		t.Fatal("inbox flags")
	}
	current()
	run("INSERT INTO chat_flags(jid,pinned) VALUES('77@lid',1)")
	if !read(false).Pinned {
		t.Fatal("pin")
	}
	run("UPDATE chat_flags SET pinned=0")
	if read(false).Pinned {
		t.Fatal("unpin")
	}
	run("INSERT INTO whatsmeow_contacts(our_jid,their_jid,full_name) VALUES(?,'77@lid','משפחה 🪴')", self.String())
	s.contactRev.Add(1)
	if read(false).Name != "משפחה 🪴" {
		t.Fatal("late name")
	}
	current()
}
