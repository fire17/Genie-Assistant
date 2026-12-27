package whatsapp

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/polymorfa/hypermeow/types"
)

// Synthetic rows only. All participants have the same name and outgoing
// messages. Only the account's exact linked identities are notes to self.
func TestMacArchiveSelf(t *testing.T) {
	e, s := local(t)
	pn, lid := types.NewJID("15550100000", types.DefaultUserServer), types.NewJID("991122", types.HiddenUserServer)
	pn.Device, lid.Device = 2, 2
	s.client.Store.ID = &pn
	s.client.Store.LID = lid
	s.transitionLocked("online", "", true)
	own, alias := pn.ToNonAD().String(), lid.ToNonAD().String()
	other := "15550100001@s.whatsapp.net"
	owner, _ := s.friendAccount()
	f := &phonePhotoFixture{T: t, e: e, s: s, owner: owner}
	for _, jid := range []string{own, alias, other, "991122@g.us", "991122@s.whatsapp.net", "15550100000@lid"} {
		f.change("INSERT INTO conversations(jid,name,ts) VALUES(?,'Note to self',100)", jid)
		if err := s.save(jid, "a", 100, true, "", "hello", "text", nil, false); err != nil {
			t.Fatal(err)
		}
	}
	route := func(jid string) string { return snapshotID("wa:" + owner + ":" + jid) }
	const mode = "/total/tail/self"
	legacy, page := f.tail("- 0 0", "/total/tail")
	if len(page.Chats) != 6 || !page.Last {
		t.Fatal("legacy rows")
	}
	for _, row := range page.Chats {
		if row.IsSelf {
			t.Fatal("unnegotiated marker")
		}
	}
	current, upgrade := f.tail(legacy, mode)
	if !upgrade.Append || !upgrade.Last || len(upgrade.Chats) != 2 {
		t.Fatal("expected two header-only corrections")
	}
	for _, row := range upgrade.Chats {
		if !row.IsSelf || row.ID != route(own) && row.ID != route(alias) || len(row.Messages) != 0 {
			t.Fatal("incorrect self header")
		}
	}
	if replay, again := f.tail(legacy, mode); replay != current || len(again.Chats) != 2 {
		t.Fatal("lost upgrade ACK")
	}
	if stable, _ := f.tail(current, mode); stable != "current" {
		t.Fatal("needless refresh")
	}
	if s.archiveIdentity(owner, "wrong").matches(own) || s.archiveIdentity("other", "").matches(alias) {
		t.Fatal("foreign proof")
	}

	binding := snapshotID(owner + ":" + strings.Repeat("a", 64) + ":" + snapshotTestGrant)
	mock := &relayFixture{}
	call := func(phase string, op int, jid string, guard bool) string {
		t.Helper()
		nonce := fmt.Sprintf("%032x", op)
		body := object{"v": 1, "id": nonce, "chat": route(jid), "text": "fixture", "ttlMs": 10000}
		if guard {
			body["selfOnly"] = true
		}
		data, _ := json.Marshal(body)
		frame := fmt.Sprintf("%s/%s/%s/0\n%s", phase, owner, binding, data)
		return strings.TrimPrefix(string(e.macReply(s, mock, []byte(frame))), nonce+"\n")
	}
	if call("prepare", 1, own, false) != "failed" || call("prepare", 2, other, true) != "failed" || call("prepare", 3, "991122@g.us", true) != "failed" {
		t.Fatal("dropped or forged guard")
	}
	if call("prepare", 4, own, true) != "ready" {
		t.Fatal("self preparation")
	}
	s.client.Store.LID = types.NewJID("888888", types.HiddenUserServer)
	if call("commit", 4, own, true) != "failed" || call("prepare", 5, own, true) != "failed" || mock.sent != nil {
		t.Fatal("stale alias dispatch")
	}
	s.client.Store.LID = lid
	for i, jid := range []string{own, alias} {
		if call("prepare", 6+i, jid, true) != "ready" || call("commit", 6+i, jid, true) != "sent" || mock.to != lid.ToNonAD() || mock.sent.GetConversation() != "fixture" {
			t.Fatal("not delivered to own authenticated LID")
		}
		mock.sent = nil
		if call("commit", 6+i, jid, true) != "failed" || mock.sent != nil {
			t.Fatal("replayed self note")
		}
	}
	current, _ = f.tail(current, mode)
	s.client.Store.LID = types.EmptyJID
	_, downgrade := f.tail(current, mode)
	if len(downgrade.Chats) != 2 || !downgrade.Last || !downgrade.Append {
		t.Fatal("missing identity downgrade")
	}
	for _, row := range downgrade.Chats {
		if row.IsSelf {
			t.Fatal("stale marker")
		}
	}
}

func TestMacReplySelfShape(t *testing.T) {
	base := `{"v":1,"id":"` + strings.Repeat("b", 32) + `","chat":"` + strings.Repeat("a", 64) + `","text":"hello","ttlMs":10000,`
	for _, suffix := range []string{`"selfOnly":null}`, `"selfOnly":false}`, `"selfOnly":"true"}`, `"selfOnly":true,"selfOnly":true}`} {
		if _, ok := decodeMacReply([]byte(base + suffix)); ok {
			t.Fatal("malformed self-only flag")
		}
	}
}

func TestMacSelfDuringBackfill(t *testing.T) {
	e, s := local(t)
	pn := types.NewJID("15550100000", types.DefaultUserServer)
	s.client.Store.ID = &pn
	s.client.Store.LID = types.NewJID("991122", types.HiddenUserServer)
	s.transitionLocked("online", "", true)
	owner, _ := s.friendAccount()
	f := &phonePhotoFixture{T: t, e: e, s: s, owner: owner}
	f.change("INSERT INTO conversations(jid,name,ts) VALUES(?,'Note',500)", pn.String())
	if err := s.save(pn.String(), "x", 500, true, "", "self", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	f.change(`WITH RECURSIVE t(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM t WHERE n<75)
 INSERT INTO conversations(jid,name,ts) SELECT n||'@g.us','Room',n FROM t;
 INSERT INTO messages(jid,id,ts,mine,sender,body,kind) SELECT jid,'a',ts,0,'','fixture','text' FROM conversations WHERE ts<500`)
	cursor, first := f.tail("- 0 0", "/total/tail")
	if first.Last || first.Chats[0].IsSelf {
		t.Fatal("expected partial legacy history")
	}
	_, next := f.tail(cursor, "/total/tail/self")
	if !next.Last || next.Reset || next.Page != 1 || next.Revision != first.Revision || !next.Chats[0].IsSelf || len(next.Chats[0].Messages) != 0 {
		t.Fatal("missing in-flight identity correction")
	}
}
