package whatsapp

import (
	"cmp"
	"slices"
	"testing"
)

func TestMacArchivePhonePinOrder(t *testing.T) {
	f := photoSetup(t)
	f.change(`INSERT INTO conversations(jid,name,ts) VALUES
  ('1@g.us','First',101),('2@g.us','Second',300),('3@g.us','Clock',80),
  ('4@g.us','Unknown',90),('5@g.us','Last',301);
 INSERT INTO messages(jid,id,ts,mine,sender,body,kind)
   SELECT jid,'pin',ts,0,'','pin','text' FROM conversations WHERE jid!='123@g.us';
 INSERT INTO chat_flags(jid,pinned) SELECT jid,1 FROM conversations WHERE jid!='123@g.us';
 INSERT INTO chat_setting(jid,kind,id,stamp,flag,until) VALUES
   ('1@g.us','pin','',0,1,-1),('2@g.us','pin','',0,1,-2),('3@g.us','pin','',1700000000000,1,0),
   ('5@g.us','pin','',0,1,-999999)`)
	phone, err := f.s.list(request{})
	if err != nil {
		t.Fatal(err)
	}
	const mode = "/total/tail"
	c, p := f.tail("- 0 0", mode)
	rows := phone["chats"].([]object)
	if len(rows) != 6 || len(p.Chats) != 6 || !p.Last {
		t.Fatal("incomplete")
	}
	slices.SortFunc(p.Chats, func(a, b snapshotChat) int { return cmp.Compare(b.PinRank, a.PinRank) })
	for i, ch := range p.Chats {
		if rows[i]["name"] != ch.Name || ch.Pinned != (ch.PinRank > 0) {
			t.Fatalf("phone row %v, Mac row %s", rows[i]["name"], ch.Name)
		}
	}
	// Simulate the completed cursor of an older app before the pin migration.
	f.change("DELETE FROM chat_migrations WHERE version=3")
	f.change(macArchiveSchema)
	c, p = f.tail(c, mode)
	if !p.Append || !p.Last || len(p.Chats) != 5 {
		t.Fatal("pin upgrade did not send a bounded metadata update")
	}
	for _, ch := range p.Chats {
		if !ch.Pinned || len(ch.Messages) != 0 {
			t.Fatal("resent unrelated content")
		}
	}
	f.change(macArchiveSchema)
	if c, _ = f.tail(c, mode); c != "current" {
		t.Fatal("repeated pin repair")
	}
}
