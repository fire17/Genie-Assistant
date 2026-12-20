package whatsapp

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/polymorfa/hypermeow/store/sqlstore"
	"github.com/polymorfa/hypermeow/types"
)

func TestInboxLIDIdentityUsesOnlyLocalMapping(t *testing.T) {
	_, s := local(t)
	// A historical chat, a similarly named group, and a numeric-looking
	// unmapped LID. Keep a full first page with one look-ahead row.
	if _, err := s.db.Exec(`
 INSERT INTO conversations(jid,name,ts) VALUES
 ('9001@lid','Example',4),('15550100001@lid','Example',3),
 ('9001@g.us','Example',2),('9002@lid','Example',1);
 WITH RECURSIVE series(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM series WHERE i<197)
 INSERT INTO conversations(jid,name,ts)
 SELECT printf('%04d@s.whatsapp.net',i),'Example',0 FROM series;`); err != nil {
		t.Fatal(err)
	}
	page := func() []object {
		t.Helper()
		v, err := s.list(request{})
		if err != nil || v["more"] != true || len(v["chats"].([]object)) != 200 {
			t.Fatalf("missing full page: %v", err)
		}
		return v["chats"].([]object)
	}
	s.client.Store.LIDs = sqlstore.NewWithDB(s.db, "sqlite3", nil).LIDMap
	if page()[0]["identityPhone"] != nil {
		t.Fatal("unexpected identity before mapping")
	}
	for lid, phone := range map[string]string{"9001": "15550100001", "9002": "123"} {
		if err := s.client.Store.LIDs.PutLIDMapping(s.ctx, types.NewJID(lid, types.HiddenUserServer), types.NewJID(phone, types.DefaultUserServer)); err != nil {
			t.Fatal(err)
		}
	}
	// Force a cold local lookup against the same one-connection database.
	s.client.Store.LIDs = sqlstore.NewWithDB(s.db, "sqlite3", nil).LIDMap
	rows := page()
	if rows[0]["jid"] != "9001@lid" || rows[0]["identityPhone"] != "+15550100001" {
		t.Fatal("missing match or changed delivery address")
	}
	for _, r := range rows[1:] {
		if _, ok := r["identityPhone"]; ok {
			t.Fatal("unrelated, incomplete or group identity projected")
		}
	}
}

// Keep ranking and privacy ahead of pagination, including timestamp ties.
// A hidden last item can neither supply a preview nor cause a search hit.
func TestRankedInboxPages(t *testing.T) {
	_, s := local(t)
	_, err := s.db.Exec(`
 WITH RECURSIVE series(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM series WHERE i<403)
 INSERT INTO conversations(jid,name,ts)
 SELECT printf('%04d@s.whatsapp.net',i),'Example '||i,42 FROM series;
 INSERT INTO messages(jid,id,ts,mine,body,kind)
 SELECT jid,'a',41,1,'Visible '||name,'text' FROM conversations;
 INSERT INTO messages(jid,id,ts,mine,body,kind)
 SELECT jid,'b',41,1,'Hidden','text' FROM conversations;
 INSERT INTO post_flags(jid,id,hidden) SELECT jid,'b',1 FROM conversations;
 INSERT INTO chat_flags(jid,pinned,muted) SELECT jid,1,1 FROM conversations WHERE name IN ('Example 402','Example 403');
 INSERT INTO chat_setting(jid,kind,id,stamp,flag,until) SELECT jid,'pin','',CASE WHEN name='Example 403' THEN 12 ELSE 0 END,1,11 FROM chat_flags JOIN conversations USING(jid);
 INSERT INTO chat_drafts SELECT jid,'Draft' FROM conversations WHERE name='Example 403';
 INSERT INTO chat_receipts(jid,id,actor,status) SELECT jid,'a','',4 FROM conversations WHERE name='Example 403';`)
	if err != nil {
		t.Fatal(err)
	}
	list := func(query string, offset int, more bool) []object {
		t.Helper()
		data, err := s.list(request{Text: query, Offset: offset})
		if err != nil {
			t.Fatal(err)
		}
		if hasMore, _ := data["more"].(bool); hasMore != more {
			t.Fatalf("more=%v at offset %d for %q", hasMore, offset, query)
		}
		return data["chats"].([]object)
	}
	rows := list("", 0, true)
	if len(rows) != 200 {
		t.Fatalf("page length %d", len(rows))
	}
	if rows[0]["draftPreview"] != "Draft" || rows[0]["muted"] != true || !strings.Contains(string(rows[0]["receipt"].(json.RawMessage)), `"status":4`) {
		t.Fatalf("top preview lost metadata: %v", rows[0])
	}
	rows = append(rows, list("", 200, true)...)
	rows = append(rows, list("", 400, false)...)
	if len(rows) != 404 {
		t.Fatalf("got %d rows", len(rows))
	}
	for i, r := range rows {
		n := i - 2
		if i < 2 {
			n = 403 - i
		}
		if r["text"] != fmt.Sprintf("Visible Example %d", n) {
			t.Fatalf("preview %d = %v", i, r["text"])
		}
	}
	if len(list("hidden", 0, false)) != 0 {
		t.Fatal("hidden search match")
	}
	if hits := list("VISiBLE Example 401", 0, false); len(hits) != 1 || hits[0]["name"] != "Example 401" {
		t.Fatal("search ran after pagination")
	}
	if len(list("Example", 404, false)) > 0 {
		t.Fatal("nonempty past end")
	}
}
