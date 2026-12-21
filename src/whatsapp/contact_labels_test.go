package whatsapp

import (
	"github.com/polymorfa/hypermeow/store/sqlstore"
	"github.com/polymorfa/hypermeow/types"
	"testing"
)

func TestLateDeviceContact(t *testing.T) {
	_, s := local(t)
	owner, _ := types.ParseJID("15550100101:2@s.whatsapp.net")
	s.client.Store.ID = &owner
	run := func(q string, args ...any) {
		t.Helper()
		if _, err := s.db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	run(`INSERT INTO whatsmeow_device(jid,registration_id,noise_key,identity_key,signed_pre_key,signed_pre_key_id,signed_pre_key_sig,adv_key,adv_details,adv_account_sig,adv_account_sig_key,adv_device_sig)
 VALUES(?,1,zeroblob(32),zeroblob(32),zeroblob(32),1,zeroblob(64),zeroblob(32),zeroblob(32),zeroblob(64),zeroblob(32),zeroblob(64))`, owner.String())
	run(`INSERT INTO conversations(jid,name,ts) VALUES('7001@lid','7001',5),('7001@g.us','Group',4),('15550100001@lid','',3);
 INSERT INTO messages VALUES('7001@g.us','g',3,0,'7001','word','text',NULL);
 INSERT INTO message_peers VALUES('7001@g.us','g','7001@lid')`)
	check := func(want string) {
		t.Helper()
		v, err := s.list(request{})
		if err != nil {
			t.Fatal(err)
		}
		rows := v["chats"].([]object)
		if len(rows) != 3 || rows[0]["name"] != want || rows[1]["name"] != "Group" || rows[2]["name"] != "15550100001" {
			t.Fatal(rows)
		}
	}
	check("7001")
	run("INSERT INTO whatsmeow_contacts(our_jid,their_jid,full_name) VALUES(?,'15550100001@s.whatsapp.net','Fixture 🌷')", owner.String())
	check("7001")
	run("INSERT INTO whatsmeow_lid_map VALUES('7001','15550100001')")
	check("Fixture 🌷")
	run("UPDATE whatsmeow_contacts SET full_name='בדיקה'")
	check("בדיקה")
	res, err := s.list(request{Text: "בדיקה"})
	if err != nil || len(res["chats"].([]object)) != 1 {
		t.Fatal(err, res)
	}
	posts, err := s.thread(request{JID: "7001@g.us"})
	if err != nil || posts["messages"].([]object)[0]["sender"] != "בדיקה" {
		t.Fatal(err, posts)
	}
	result, err := s.findPosts(s.ctx, request{findOptions: findOptions{Author: "בדיקה"}, Text: "word"})
	if err != nil || len(result["matches"].([]object)) != 1 {
		t.Fatal(err, result)
	}
	s.client.Store.ID = nil
	check("7001")
	s.client.Store.ID = &owner
	container := sqlstore.NewWithDB(s.db, "sqlite3", nil)
	s.client.Store.Contacts = sqlstore.NewSQLStore(container, owner)
	s.client.Store.LIDs = container.LIDMap
	run("UPDATE whatsmeow_contacts SET their_jid='7001@lid'")
	book, err := s.addressBook(s.ctx)
	if err != nil || len(book["contacts"].([]groupContact)) != 1 {
		t.Fatal(err, book)
	}
	contact := book["contacts"].([]groupContact)[0]
	if contact.JID != "15550100001@s.whatsapp.net" || contact.Name != "בדיקה" {
		t.Fatal(contact)
	}
	item, err := s.startContact(s.ctx, request{JID: contact.JID}, nil)
	if err != nil || item["name"] != "בדיקה" || item["jid"] != "7001@lid" {
		t.Fatal(err, item)
	}
	run("INSERT INTO whatsmeow_contacts(our_jid,their_jid,full_name) VALUES(?,'15550100001@s.whatsapp.net','Preferred')", owner.String())
	book, err = s.addressBook(s.ctx)
	if err != nil || len(book["contacts"].([]groupContact)) != 1 || book["contacts"].([]groupContact)[0].Name != "Preferred" {
		t.Fatal(err, book)
	}
}

func TestJoinMappedContact(t *testing.T) {
	_, s := local(t)
	run := func(q string) {
		t.Helper()
		if _, err := s.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	run(`INSERT INTO conversations(jid,name,ts,unread) VALUES('7001@lid','',2,2),('15550100001@s.whatsapp.net','Name',3,1);
 INSERT INTO messages VALUES('7001@lid','m',1,0,'','hello','text',NULL),('7001@lid','dup',2,0,'','hello','text',NULL),
 ('15550100001@s.whatsapp.net','dup',2,0,'','Deleted','deleted',NULL),('15550100001@s.whatsapp.net','latest',3,1,'','ok','text',NULL);
 INSERT INTO post_flags(jid,id,hidden) VALUES('7001@lid','m',1);
 INSERT INTO quote_targets VALUES('7001@lid','m','dup');
 INSERT INTO chat_drafts VALUES('7001@lid','Keep me');
 INSERT INTO draft_activity VALUES('7001@lid',12);`)
	check := func(n int) {
		t.Helper()
		if err := s.repairConversations(); err != nil {
			t.Fatal(err)
		}
		var count int
		if err := s.db.QueryRow("SELECT COUNT(*) FROM conversations").Scan(&count); err != nil || count != n {
			t.Fatal(err, count)
		}
	}
	check(2)
	run("INSERT INTO whatsmeow_lid_map VALUES('7001','15550100001'); INSERT INTO chat_drafts VALUES('15550100001@s.whatsapp.net','Other draft')")
	check(2)
	run("DELETE FROM chat_drafts WHERE body='Other draft'")
	check(1)
	check(1)
	var ok bool
	if err := s.db.QueryRow(`SELECT (SELECT count(*) FROM messages)=3 AND (SELECT count(*) FROM messages WHERE kind='deleted')=1
 AND (SELECT unread FROM conversations)=2 AND (SELECT body FROM chat_drafts)='Keep me'
 AND (SELECT count(*) FROM quote_targets JOIN messages USING(jid,id) JOIN post_flags USING(jid,id) WHERE hidden=1)=1`).Scan(&ok); err != nil || !ok {
		t.Fatal(err, ok)
	}
}
