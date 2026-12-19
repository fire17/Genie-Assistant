package whatsapp

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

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
