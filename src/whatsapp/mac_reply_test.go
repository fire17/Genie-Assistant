package whatsapp

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/polymorfa/hypermeow/types"
)

// No provider connection, Android grant, or real remote Mac.
func TestMacReply(t *testing.T) {
	dormant := Open(t.TempDir())
	if len(dormant.MacReply(nil)) != 0 || dormant.current.Load() != nil {
		t.Fatal("poll started a session")
	}
	e, s := local(t)
	self := types.NewJID("222", types.DefaultUserServer)
	s.client.Store.ID = &self
	s.transitionLocked("online", "", true)
	owner, _ := s.friendAccount()
	mock := &relayFixture{}
	if len(e.MacReply(nil)) != 0 || string(e.macReply(s, mock, nil)) != owner {
		t.Fatal("unverified session")
	}
	scope := strings.Repeat("a", 64)
	binding := snapshotID(owner + ":" + scope + ":" + snapshotTestGrant)
	for _, jid := range []string{"123@g.us", "456@s.whatsapp.net", "789@lid"} {
		if _, err := s.db.Exec("INSERT INTO conversations(jid,name,ts) VALUES(?,'Same',100)", jid); err != nil {
			t.Fatal(err)
		}
		if err := s.save(jid, "a", 100, false, "", "hello", "text", nil, false); err != nil {
			t.Fatal(err)
		}
	}
	_, packet, ok := bytes.Cut(e.MacSnapshot([]byte("archive/"+owner+"/"+scope+"/"+snapshotTestGrant+"/- 0 0")), []byte("\n"))
	var page historyPage
	if !ok || json.Unmarshal(packet, &page) != nil || len(page.Chats) != 3 {
		t.Fatal("missing exported chats")
	}
	chat := snapshotID("wa:" + owner + ":123@g.us")
	id := 1
	op := func(phase, key, target, text string, age int) string {
		nonce := fmt.Sprintf("%032x", id)
		body, _ := json.Marshal(object{"v": 1, "id": nonce, "chat": target, "text": text, "ttlMs": 10000})
		frame := fmt.Sprintf("%s/%s/%s/%d\n%s", phase, owner, key, age, body)
		return strings.TrimPrefix(string(e.macReply(s, mock, []byte(frame))), nonce+"\n")
	}
	call := func(phase string) string { return op(phase, binding, chat, "שלום", 0) }
	rejected := func() {
		if mock.sent != nil {
			t.Fatal("unauthorized provider send")
		}
	}
	if call("commit") != "failed" || op("prepare", scope, chat, "hello", 0) != "failed" || op("prepare", binding, scope, "hello", 0) != "failed" || op("prepare", binding, chat, "hello", 10000) != "failed" {
		t.Fatal("grant, recipient or expiry")
	}
	rejected()
	if call("prepare") != "ready" || op("commit", binding, chat, "tampered", 0) != "failed" || call("commit") != "failed" {
		t.Fatal("payload replacement")
	}
	id++
	if call("prepare") != "ready" {
		t.Fatal("prepare")
	}
	s.set("offline", "")
	s.set("online", "")
	if call("commit") != "failed" {
		t.Fatal("crossed reconnect")
	}
	rejected()
	id++
	if call("prepare") != "ready" {
		t.Fatal("prepare")
	}
	s.privacyRev.Add(1)
	if call("commit") != "failed" {
		t.Fatal("privacy changed")
	}
	rejected()
	id++
	if call("prepare") != "ready" || call("commit") != "sent" || mock.to.String() != "123@g.us" || mock.sent.GetConversation() != "שלום" {
		t.Fatal("matching group")
	}
	mock.sent = nil
	if call("prepare") != "unknown" || call("commit") != "failed" {
		t.Fatal("replayed acknowledged send")
	}
	rejected()
	id++
	mock.uncertain = true
	chat = snapshotID("wa:" + owner + ":789@lid")
	if call("prepare") != "ready" || call("commit") != "unknown" || mock.to.String() != "789@lid" {
		t.Fatal("ambiguous provider result")
	}
	mock.sent = nil
	if call("prepare") != "unknown" || call("commit") != "failed" {
		t.Fatal("retried ambiguous send")
	}
	rejected()
	id++
	if _, err := s.db.Exec("UPDATE mac_archive_cursor SET stale=1"); err != nil {
		t.Fatal(err)
	}
	if call("prepare") != "failed" {
		t.Fatal("stale export")
	}
	rejected()
}

func TestMacReplyShape(t *testing.T) {
	good := `{"v":1,"id":"` + strings.Repeat("b", 32) + `","chat":"` + strings.Repeat("a", 64) + `","text":"hello","ttlMs":10000}`
	if _, ok := decodeMacReply([]byte(good)); !ok {
		t.Fatal("rejected ordinary reply")
	}
	for _, bad := range []string{good + "{}", strings.Replace(good, `"v":1`, `"v":1,"v":1`, 1), strings.Replace(good, `"v":1`, `"v":1,"op":"send"`, 1), strings.Replace(good, "10000", "10001", 1), strings.Replace(good, "10000", "0", 1), strings.Replace(good, strings.Repeat("a", 64), "123@g.us", 1)} {
		if _, ok := decodeMacReply([]byte(bad)); ok {
			t.Fatal("accepted malformed request")
		}
	}
	for _, text := range []string{"", "   ", "GCF1.hidden", "GENIE-ASSISTANT", strings.Repeat("a", 4097), "\\u0000"} {
		if _, ok := decodeMacReply([]byte(strings.Replace(good, "hello", text, 1))); ok {
			t.Fatal("invalid text")
		}
	}
}
