package whatsapp

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image/jpeg"
	"strings"
	"testing"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

const photoTestJID = "123@g.us"

type phonePhotoFixture struct {
	*testing.T
	e                           *Engine
	s                           *session
	owner, chat, binding, nonce string
	previewFixture
	during func()
}

func (f *phonePhotoFixture) Download(ctx context.Context, m wa.DownloadableMessage) ([]byte, error) {
	if f.during != nil {
		f.during()
	}
	return f.previewFixture.Download(ctx, m)
}
func photoSetup(t *testing.T) *phonePhotoFixture {
	t.Helper()
	e, s := local(t)
	self := types.NewJID("222", types.DefaultUserServer)
	s.client.Store.ID = &self
	s.transitionLocked("online", "", true)
	owner, _ := s.friendAccount()
	f := &phonePhotoFixture{T: t, e: e, s: s, owner: owner, chat: snapshotID("wa:" + owner + ":" + photoTestJID), nonce: strings.Repeat("a", 32)}
	if _, err := s.db.Exec("INSERT INTO conversations(jid,name,ts) VALUES(?,'Fixture',100)", photoTestJID); err != nil {
		t.Fatal(err)
	}
	if err := s.save(photoTestJID, "a", 100, false, "", "hello", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	return f
}
func (f *phonePhotoFixture) archive() {
	f.Helper()
	scope := strings.Repeat("a", 64)
	f.binding = snapshotID(f.owner + ":" + scope + ":" + snapshotTestGrant)
	_, raw, ok := bytes.Cut(f.e.MacSnapshot([]byte("archive/"+f.owner+"/"+scope+"/"+snapshotTestGrant+"/- 0 0")), []byte("\n"))
	var page historyPage
	if !ok || json.Unmarshal(raw, &page) != nil || !page.Last || len(page.Chats) != 1 {
		f.Fatal("failed archive setup")
	}
}
func (f *phonePhotoFixture) add(id string, m *e2e.Message) {
	f.Helper()
	raw, err := proto.Marshal(m)
	if err != nil {
		f.Fatal(err)
	}
	if err = f.s.save(photoTestJID, id, 110, true, "", "Private caption", "photo", raw, false); err != nil {
		f.Fatal(err)
	}
}
func (f *phonePhotoFixture) query(photo, kind string) []byte {
	f.Helper()
	packet, _ := json.Marshal(object{"v": 1, "id": f.nonce, "photo": photo, "chat": f.chat, "ttlMs": 30000})
	raw := append([]byte(f.owner+"/"+f.binding+"/50\n"), packet...)
	out := f.e.macPhoto(f.s, f, raw)
	if !bytes.HasPrefix(out, []byte(f.nonce+"\n"+kind+"\n")) {
		f.Fatal("expected " + kind + " response")
	}
	return out[len(f.nonce)+len(kind)+2:]
}
func (f *phonePhotoFixture) index(n int) string {
	f.Helper()
	raw := f.query("", "index")
	var ids []map[string]any
	if json.Unmarshal(raw, &ids) != nil || len(ids) != n || bytes.Contains(raw, []byte("caption")) || bytes.Contains(raw, []byte(photoTestJID)) {
		f.Fatal("unexpected metadata")
	}
	for _, p := range ids {
		if len(p) != 3 || !archiveKey.MatchString(p["id"].(string)) || p["at"] != float64(110000) || p["mine"] != true {
			f.Fatal("unexpected index entry")
		}
	}
	if n == 0 {
		return ""
	}
	return ids[0]["id"].(string)
}

func TestMacPhotoPrivacy(t *testing.T) {
	e := Open(t.TempDir())
	if e.MacPhoto(nil) != nil || e.current.Load() != nil {
		t.Fatal("probe started session")
	}
	f := photoSetup(t)
	if len(f.e.MacPhoto(nil)) != 0 || string(f.e.macPhoto(f.s, f, nil)) != f.owner {
		t.Fatal("unauthenticated probe")
	}
	thumb := append(syntheticAvatar(t, 30), []byte("sensitive trailer")...)
	image := func() *e2e.Message { return &e2e.Message{ImageMessage: &e2e.ImageMessage{JPEGThumbnail: thumb}} }
	normal := image()
	f.add("valid", normal)
	once := image()
	once.ImageMessage.ViewOnce = proto.Bool(true)
	f.add("once", once)
	disappearing := image()
	disappearing.ImageMessage.ContextInfo = &e2e.ContextInfo{Expiration: proto.Uint32(60)}
	f.add("temporary", disappearing)
	f.add("wrapped", &e2e.Message{ViewOnceMessageV2: &e2e.FutureProofMessage{Message: image()}})
	f.add("ephemeral", &e2e.Message{EphemeralMessage: &e2e.FutureProofMessage{Message: image()}})
	f.add("broken", &e2e.Message{Conversation: proto.String("not an image")})
	f.add("hidden", image())
	if _, err := f.s.db.Exec("INSERT INTO post_flags(jid,id,hidden) VALUES(?,'hidden',1)", photoTestJID); err != nil {
		t.Fatal(err)
	}
	f.archive()
	id := f.index(1)
	raw := f.query(id, "image")
	if _, err := jpeg.Decode(bytes.NewReader(raw)); err != nil || bytes.Contains(raw, []byte("sensitive trailer")) || len(f.trace) > 0 {
		t.Fatal("metadata or unexpected media request")
	}
	f.query(strings.Repeat("3", 64), "failed")
	f.chat = strings.Repeat("b", 64)
	f.query("", "failed")
	f.chat = snapshotID("wa:" + f.owner + ":" + photoTestJID)
	if _, err := f.s.db.Exec("UPDATE conversations SET archived=1"); err != nil {
		t.Fatal(err)
	}
	f.query("", "failed")
	f.query(id, "failed")
	if _, err := f.s.db.Exec("UPDATE conversations SET archived=0"); err != nil {
		t.Fatal(err)
	}
	f.binding = strings.Repeat("8", 64)
	f.query("", "failed")
	f.owner = strings.Repeat("7", 64)
	f.query(id, "failed")
}
func TestMacPhotoBounded(t *testing.T) {
	f := photoSetup(t)
	for i := 0; i < 35; i++ {
		f.add(fmt.Sprint(i), &e2e.Message{ImageMessage: &e2e.ImageMessage{JPEGThumbnail: syntheticAvatar(t, 5)}})
	}
	f.archive()
	f.index(30)
	if len(f.trace) != 0 {
		t.Fatal("bulk request")
	}
}
func TestMacPhotoMediaRace(t *testing.T) {
	for _, mode := range []string{"open", "hide", "replace", "revoke", "stale", "reconnect", "privacy", "archive"} {
		t.Run(mode, func(t *testing.T) {
			f := photoSetup(t)
			f.photo = append(syntheticAvatar(t, 48), []byte("discard")...)
			i := &e2e.ImageMessage{Mimetype: proto.String("image/jpeg"), MediaKey: make([]byte, 32), FileSHA256: make([]byte, 32), FileEncSHA256: make([]byte, 32), FileLength: proto.Uint64(uint64(len(f.photo))), DirectPath: proto.String("/photo")}
			f.add("selected", &e2e.Message{ImageMessage: i})
			f.archive()
			id := f.index(1)
			if len(f.trace) != 0 {
				t.Fatal("metadata fetched image")
			}
			f.during = func() {
				var sql string
				switch mode {
				case "hide":
					sql = "INSERT INTO post_flags(jid,id,hidden) VALUES('123@g.us','selected',1)"
				case "replace":
					sql = "UPDATE messages SET media=NULL WHERE id='selected'"
				case "revoke":
					sql = "DELETE FROM messages WHERE id='selected'"
				case "stale":
					sql = "UPDATE mac_archive_cursor SET stale=1"
				case "archive":
					sql = "UPDATE conversations SET archived=1"
				case "reconnect":
					f.s.set("offline", "")
					f.s.set("online", "")
				case "privacy":
					f.s.privacyRev.Add(1)
				}
				if sql != "" {
					if _, err := f.s.db.Exec(sql); err != nil {
						t.Fatal(err)
					}
				}
			}
			if mode == "open" {
				raw := f.query(id, "image")
				if _, err := jpeg.Decode(bytes.NewReader(raw)); err != nil || bytes.Contains(raw, []byte("discard")) {
					t.Fatal("invalid image")
				}
			} else {
				f.query(id, "failed")
			}
			if len(f.trace) != 1 {
				t.Fatal("wrong download count")
			}
		})
	}
}

func TestMacPhotoStrictQuery(t *testing.T) {
	valid := fmt.Sprintf(`{"v":1,"id":"%s","chat":"%s","photo":"","ttlMs":30000}`, strings.Repeat("a", 32), strings.Repeat("b", 64))
	if _, ok := parseMacPhotoQuery([]byte(valid + "\n")); !ok {
		t.Fatal("valid")
	}
	for _, bad := range []string{valid + valid, valid[:len(valid)-1] + `,"v":1}`, valid[:len(valid)-1] + `,"extra":"raw"}`, strings.Replace(valid, "30000", "30001", 1), strings.Replace(valid, `""`, "null", 1), strings.Replace(valid, `""`, `"id"`, 1)} {
		if _, ok := parseMacPhotoQuery([]byte(bad)); ok {
			t.Fatal("malformed")
		}
	}
}
