package whatsapp

import (
	"bytes"
	"encoding/json"
	"fmt"
	"testing"
)

func TestMacArchiveRecentRepairOnce(t *testing.T) {
	f := photoSetup(t)
	const mode = "/total/tail"
	for i := 101; i < 121; i++ {
		if err := f.s.save(photoTestJID, fmt.Sprint(i), int64(i), i%2 == 0, "", fmt.Sprint(i), "text", nil, false); err != nil {
			t.Fatal(err)
		}
	}
	f.change("INSERT INTO messages(jid,id,ts,mine,sender,body,kind) VALUES(?,'secret',121,0,'','Private','ephemeral')", photoTestJID)
	c, _ := f.tail("- 0 0", mode)
	var raw []byte
	if e := f.s.db.QueryRow("SELECT state FROM mac_archive_cursor").Scan(&raw); e != nil {
		t.Fatal(e)
	}
	var a archiveState
	if e := json.Unmarshal(raw, &a); e != nil {
		t.Fatal(e)
	}
	a.CheckedHeads = false
	payload, err := json.Marshal(a)
	if err != nil {
		t.Fatal(err)
	}
	f.change("UPDATE mac_archive_cursor SET state=?", payload)
	next, p := f.tail(c, mode)
	if !p.Append || !p.Last || len(p.Chats) != 1 || len(p.Chats[0].Messages) != 8 || !bytes.Contains(p.Chats[0].Messages[7], []byte("120")) {
		t.Fatal("upgrade missed the newest window")
	}
	if again, repeat := f.tail(c, mode); again != next || len(repeat.Chats) != 1 || len(repeat.Chats[0].Messages) != 8 {
		t.Fatal("lost acknowledgement did not replay")
	}
	if status, _ := f.tail(next, mode); status != "current" {
		t.Fatal("unbounded recheck")
	}
}

func TestMacArchiveDirtyHeadBelowWatermark(t *testing.T) {
	f := photoSetup(t)
	const mode = "/total/tail"
	f.change("INSERT INTO messages(rowid,jid,id,ts,mine,sender,body,kind) VALUES(901,?,'other',101,0,'','Private','notice')", photoTestJID)
	c, _ := f.tail("- 0 0", mode)
	// A recovered old range can contain newer timestamps than the copied
	// header, even when the database's highest row ID has not moved.
	f.change("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<145) INSERT INTO messages(rowid,jid,id,ts,mine,sender,body,kind) SELECT 10+i,?, 'missing-'||i, 101+i,0,'','new','text' FROM n", photoTestJID)
	f.change("UPDATE conversations SET ts=246,unread=145 WHERE jid=?", photoTestJID)
	n := 0
	for i := 0; i < 3; i++ {
		next, p := f.tail(c, mode)
		if next == "current" || len(p.Chats) != 1 || p.Reset {
			t.Fatal("latest texts missing")
		}
		n += len(p.Chats[0].Messages)
		c = next
		if p.Last {
			break
		}
	}
	if n != 145 {
		t.Fatalf("caught up %d of 145", n)
	}
	if status, _ := f.tail(c, mode); status != "current" {
		t.Fatal("not settled")
	}
}
