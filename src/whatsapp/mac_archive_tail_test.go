package whatsapp

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"google.golang.org/protobuf/proto"
)

func (f *phonePhotoFixture) tail(cursor, mode string) (string, historyPage) {
	f.Helper()
	prefix := "archive/" + f.owner + "/" + strings.Repeat("a", 64) + "/" + snapshotTestGrant + "/"
	out := f.e.MacSnapshot([]byte(prefix + cursor + mode))
	if string(out) == "current" {
		return "current", historyPage{}
	}
	header, packet, ok := bytes.Cut(out, []byte("\n"))
	var page historyPage
	if !ok || json.Unmarshal(packet, &page) != nil || bytes.Contains(packet, []byte("Private")) || bytes.Contains(packet, []byte(photoTestJID)) {
		f.Fatal("invalid or leaking page")
	}
	return string(header), page
}
func (f *phonePhotoFixture) change(q string, args ...any) {
	f.Helper()
	if _, err := f.s.db.Exec(q, args...); err != nil {
		f.Fatal(err)
	}
}

func TestMacArchiveLiveTail(t *testing.T) {
	f := photoSetup(t)
	const mode = "/total/tail"
	f.change("INSERT INTO chat_flags(jid,pinned) VALUES(?,1)", photoTestJID)
	f.change("INSERT INTO chat_setting(jid,kind,id,stamp,flag,until) VALUES(?,'pin','',200,1,10)", photoTestJID)
	first, old := f.tail("- 0 0", "/total")
	if !old.Last || old.Chats[0].Group != nil || old.Chats[0].PinRank != 0 {
		t.Fatal("legacy fields")
	}
	c, p := f.tail(first, mode)
	if !p.Append || !p.Last || len(p.Chats) != 1 || p.Chats[0].Group == nil || !*p.Chats[0].Group || p.Chats[0].PinRank != 1000200 {
		t.Fatal("upgrade missing", p)
	}
	f.change("UPDATE chat_setting SET stamp=600 WHERE kind='pin'")
	c, p = f.tail(c, mode)
	if len(p.Chats) != 1 || p.Chats[0].PinRank != 1000600 {
		t.Fatal("pin order stale")
	}
	for _, id := range []string{"z", "f"} {
		if err := f.s.save(photoTestJID, id, 111, id == "z", "", id, "text", nil, false); err != nil {
			t.Fatal(err)
		}
		next, live := f.tail(c, mode)
		other, repeated := f.tail(c, mode)
		if other != next || !live.Append || !repeated.Append || !live.Last || len(live.Chats) != 1 || len(repeated.Chats) != 1 {
			t.Fatal("abandoned first append reset")
		}
		c, p = next, live
	}
	if len(p.Chats[0].Messages) != 2 {
		t.Fatal("did not replay both tied messages")
	}
	if !bytes.Contains(p.Chats[0].Messages[1], []byte(`"order":1`)) || !bytes.Contains(p.Chats[0].Messages[1], []byte(`"text":"z"`)) {
		t.Fatal("same second order", string(p.Chats[0].Messages[1]))
	}
	if cur, _ := f.tail(c, mode); cur != "current" {
		t.Fatal("didn't converge")
	}
}

func TestMacArchiveLatestMetadata(t *testing.T) {
	f := photoSetup(t)
	const mode = "/total/tail"
	c, _ := f.tail("- 0 0", mode)
	photo := &e2e.Message{ImageMessage: &e2e.ImageMessage{JPEGThumbnail: syntheticAvatar(t, 30), Caption: proto.String("Private")}}
	f.add("photo", photo)
	f.change("INSERT INTO conversations(jid,name,ts) VALUES('999@g.us','Private',200); INSERT INTO messages(jid,id,ts,mine,sender,body,kind,media) SELECT '999@g.us',id,ts,mine,sender,body,kind,media FROM messages WHERE id='photo'")
	c, p := f.tail(c, mode)
	if len(p.Chats) != 1 || p.Chats[0].Preview == nil || p.Chats[0].Preview.Kind != "other" || p.Chats[0].Preview.At != 110000 || len(p.Chats[0].Messages) != 0 {
		t.Fatal("generic latest", p)
	}
	c, p = f.tail(c, mode+"/photos")
	if len(p.Chats) != 1 || p.Chats[0].Preview == nil || p.Chats[0].Preview.Kind != "photo" {
		t.Fatal("photo grant", p)
	}
	c, p = f.tail(c, mode)
	if len(p.Chats) != 1 || p.Chats[0].Preview.Kind != "other" {
		t.Fatal("photo revocation")
	}
	photo.ImageMessage.ViewOnce = proto.Bool(true)
	f.add("z", photo)
	c, p = f.tail(c, mode)
	if len(p.Chats) != 1 || p.Chats[0].Preview != nil {
		t.Fatal("private media exposed", p)
	}
	if err := f.s.save(photoTestJID, "latest", 120, false, "", "next", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	_, p = f.tail(c, mode)
	if len(p.Chats) != 1 || len(p.Chats[0].Messages) != 1 || p.Chats[0].Preview != nil {
		t.Fatal("late text", p)
	}
}

func TestMacArchiveReclaimedRow(t *testing.T) {
	f := photoSetup(t)
	f.change("INSERT INTO messages(jid,id,ts,mine,sender,body,kind) VALUES(?,'ignored',130,1,'','ignored','notice')", photoTestJID)
	c, _ := f.tail("- 0 0", "")
	f.change("DELETE FROM messages WHERE id='ignored'")
	if err := f.s.save(photoTestJID, "new", 135, true, "", "live", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	_, p := f.tail(c, "")
	if len(p.Chats) != 1 || len(p.Chats[0].Messages) != 2 {
		t.Fatal("reused rowid hid latest text")
	}
}

func TestMacArchiveUpgradeRepairsTiedPreview(t *testing.T) {
	f := photoSetup(t)
	if err := f.s.save(photoTestJID, "higher", 100, true, "", "higher", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	c, _ := f.tail("- 0 0", "/total")
	c, p := f.tail(c, "/total/tail")
	if !p.Append || !p.Last || len(p.Chats) != 1 || len(p.Chats[0].Messages) != 2 || !bytes.Contains(p.Chats[0].Messages[1], []byte(`"order":1`)) {
		t.Fatal("legacy tie not repaired")
	}
	if cur, _ := f.tail(c, "/total/tail"); cur != "current" {
		t.Fatal("did not converge")
	}
}
