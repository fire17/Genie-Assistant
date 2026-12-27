package whatsapp

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"github.com/polymorfa/hypermeow/types"
)

func TestMacArchiveExactTotals(t *testing.T) {
	e, s := local(t)
	self := types.NewJID("222", types.DefaultUserServer)
	s.client.Store.ID = &self
	s.linked = true
	owner, _ := s.friendAccount()
	prefix := "archive/" + owner + "/" + strings.Repeat("a", 64) + "/" + snapshotTestGrant + "/"
	exec := func(q string) {
		t.Helper()
		if _, err := s.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO conversations(jid,name,ts,unread) VALUES('1@g.us','Synthetic',15000,2),('other@invalid','OMIT',200,1);
 WITH RECURSIVE t(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM t WHERE n<9400)
 INSERT INTO messages(jid,id,ts,mine,sender,body,kind)
 SELECT '1@g.us','n'||n,n,0,'','שלום','text' FROM t;
 INSERT INTO messages(jid,id,ts,mine,sender,body,kind) VALUES
 ('1@g.us','hidden',100,0,'','OMIT','text'),
 ('1@g.us','ephemeral',101,0,'','OMIT','ephemeral'),
 ('1@g.us','masked',101,0,'','OMIT','masked'),
 ('1@g.us','empty',102,0,'','  ','text'),
 ('1@g.us','',102,0,'','OMIT','text'),
 ('1@g.us','ctrl',102,0,'',char(7)||'OMIT','text'),
 ('1@g.us','big',103,0,'',printf('%020000d',0),'text'),
 ('1@g.us','invite',104,0,'','OMIT GCF1.','text'),
 ('1@g.us','invalid',0,0,'','OMIT','text'),
 ('other@invalid','invalid',101,0,'','OMIT','text'),
 ('3@g.us','orphan',101,0,'','OMIT','text');
 INSERT INTO post_flags(jid,id,hidden) VALUES('1@g.us','hidden',1);`)
	cursor := "- 0 0"
	type page struct {
		historyPage
		Total *int64
	}
	read := func() page {
		t.Helper()
		request := []byte(prefix + cursor + "/total")
		data := e.MacSnapshot(request)
		header, packet, ok := bytes.Cut(data, []byte("\n"))
		var p page
		if !ok || len(packet) > snapshotLimit || json.Unmarshal(packet, &p) != nil || bytes.Contains(packet, []byte("OMIT")) {
			t.Fatal("invalid page")
		}
		if p.Page == 1 || p.Page == 2 {
			if !bytes.Equal(data, e.MacSnapshot(request)) {
				t.Fatal("an interrupted acknowledgement changed the count")
			}
			if bytes.Contains(e.MacSnapshot([]byte(prefix+cursor)), []byte(`"total"`)) {
				t.Fatal("legacy export included an unsupported field")
			}
		}
		cursor = string(header)
		return p
	}
	got, want := 0, 9400
	known, sent := false, false
	for i := 0; i < 110; i++ {
		p := read()
		if p.Page != i || i < 2 && p.Total != nil {
			t.Fatal("unbounded or premature count", i)
		}
		for _, c := range p.Chats {
			got += len(c.Messages)
		}
		if p.Total != nil {
			if *p.Total != int64(want) {
				t.Fatal("count included filtered rows or stale range", *p.Total, want)
			}
			known = true
			if !sent && !p.Last {
				if err := s.save("1@g.us", "new", 16000, true, "", "latest", "text", nil, false); err != nil {
					t.Fatal(err)
				}
				sent = true
				want++
			}
		}
		if p.Last {
			break
		}
	}
	if !known || !sent || got != want {
		t.Fatal("transfer did not converge", got, want)
	}
	exec(`UPDATE conversations SET unread=1 WHERE jid='1@g.us'`)
	if p := read(); !p.Last || !p.Append || p.Total == nil || *p.Total != int64(want) {
		t.Fatal("metadata-only count")
	}
	exec(`WITH RECURSIVE t(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM t WHERE n<220)
 INSERT INTO messages(jid,id,ts,mine,sender,body,kind) SELECT '1@g.us','new'||n,20000+n,1,'','late','text' FROM t;`)
	for i := 0; i < 3; i++ {
		p := read()
		if (i == 0 && !p.Append) || i > 0 && (p.Total == nil || *p.Total != int64(want+220)) {
			t.Fatal("append counted old rows twice")
		}
	}
	exec(`INSERT INTO post_flags(jid,id,hidden) VALUES('1@g.us','new',1)`)
	if p := read(); !p.Reset || p.Total != nil {
		t.Fatal("privacy reset retained a total")
	}
	for i := 0; i < 90; i++ {
		if p := read(); p.Total != nil {
			if *p.Total != int64(want+219) {
				t.Fatal("hidden text included in next total")
			}
			return
		}
	}
	t.Fatal("missing refreshed count")
}
