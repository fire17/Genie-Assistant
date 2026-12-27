package whatsapp

import (
	"bytes"
	"context"
	"encoding/json"
	"image/jpeg"
	"strings"
	"testing"
	"time"

	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

func portraitBody(id string, rooms []string) []byte {
	body, _ := json.Marshal(object{"v": 3, "ttlMs": 15000, "id": id, "rooms": rooms})
	return body
}

func TestMacPortraitEnvelope(t *testing.T) {
	id := strings.Repeat("a", 32)
	var rooms []string
	for i := 0; i < 11; i++ {
		rooms = append(rooms, snapshotID(string(rune(i))))
	}
	valid := string(portraitBody(id, rooms[:10]))
	for _, s := range []string{valid, strings.Replace(valid, "15000", "1", 1)} {
		if _, got, ok := parseMacPortraitQuery([]byte(s)); !ok || len(got) != 10 {
			t.Fatal("valid set")
		}
	}
	for _, s := range []string{
		valid + "{}", valid + strings.Repeat(" ", 1024), strings.Replace(valid, "15000", "15001", 1),
		strings.Replace(valid, "15000", "0", 1), strings.Replace(valid, "15000", "null", 1),
		strings.Replace(valid, `"v":3`, `"v":1`, 1), strings.Replace(valid, `"v":3`, `"v":3,"v":3`, 1),
		strings.Replace(valid, `"v":3`, `"v":3,"chat":""`, 1),
		string(portraitBody(id, rooms)), string(portraitBody(id, []string{})), string(portraitBody(id, nil)),
		string(portraitBody(id, []string{rooms[0], rooms[0]})), string(portraitBody(id, []string{photoTestJID})),
		string(portraitBody(strings.ToUpper(id), rooms[:1])),
	} {
		if _, _, ok := parseMacPortraitQuery([]byte(s)); ok {
			t.Fatal("malformed input accepted")
		}
	}
	if macPortraitJPEG(syntheticAvatar(t, 513)) != nil || macPortraitJPEG([]byte("invalid")) != nil {
		t.Fatal("invalid image")
	}
}

func TestMacPortraitMediaOnly(t *testing.T) {
	f := photoSetup(t)
	const contact = "3588@s.whatsapp.net"
	if _, err := f.s.db.Exec("INSERT INTO conversations(jid,name,ts) VALUES(?,'Contact',102)", contact); err != nil {
		t.Fatal(err)
	}
	if err := f.s.save(contact, "m", 102, false, "", "text", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	scope := strings.Repeat("f", 64)
	f.binding = snapshotID(f.owner + ":" + scope + ":" + snapshotTestGrant)
	f.e.MacSnapshot([]byte("archive/" + f.owner + "/" + scope + "/" + snapshotTestGrant + "/- 0 0"))
	f.s.pictures.bind(t.Context(), f.s.db, f.s.client.Store.GetJID())
	for _, address := range []string{photoTestJID, contact} {
		j, _ := types.ParseJID(address)
		data := append(syntheticAvatar(t, 320), []byte("private trailer")...)
		f.s.pictures.get(t.Context(), j, func(context.Context, types.JID, bool) ([]byte, error) { return data, nil })
	}
	direct := snapshotID("wa:" + f.owner + ":" + contact)
	body := portraitBody(f.nonce, []string{direct, strings.Repeat("c", 64), f.chat})
	input := append([]byte(f.owner+"/"+f.binding+"/115\n"), body...)
	if len(f.e.macPhoto(f.s, f, input)) != 0 {
		t.Fatal("old photo grant accepted")
	}
	query := func(in []byte, want ...string) {
		t.Helper()
		response := f.e.macPreview(f.s, f, in, true)
		if len(want) == 1 && want[0] == "failed" {
			if string(response) != f.nonce+"\nfailed\n" {
				t.Fatal("fail closed")
			}
			return
		}
		raw, ok := bytes.CutPrefix(response, []byte(f.nonce+"\nportraits\n"))
		var rows []macPortrait
		if !ok || len(raw) > 491520 || json.Unmarshal(raw, &rows) != nil || rows == nil || len(rows) != len(want) || bytes.Contains(raw, []byte("@")) {
			t.Fatalf("portrait list %d, want %d", len(rows), len(want))
		}
		for i, row := range rows {
			cfg, err := jpeg.DecodeConfig(bytes.NewReader(row.Bytes))
			if row.Chat != want[i] || err != nil || cfg.Width != 160 || cfg.Height != 160 || len(row.Bytes) > 32768 || bytes.Contains(row.Bytes, []byte("private trailer")) {
				t.Fatal("unsanitized or unrelated thumbnail")
			}
		}
	}
	query(input, direct, f.chat)
	for _, bad := range [][]byte{
		bytes.Replace(input, []byte(f.owner), []byte(strings.Repeat("b", 64)), 1),
		bytes.Replace(input, []byte(f.binding), []byte(strings.Repeat("f", 64)), 1),
		bytes.Replace(input, []byte("/115"), []byte("/15000"), 1),
	} {
		query(bad, "failed")
	}
	if _, err := f.s.db.Exec("UPDATE conversations SET archived=1 WHERE jid=?", photoTestJID); err != nil {
		t.Fatal(err)
	}
	query(input, direct)
	j, _ := types.ParseJID(contact)
	f.s.clearPictures(events.BlocklistChange{JID: j, Action: events.BlocklistChangeActionBlock})
	query(input)
	if _, err := f.s.db.Exec("UPDATE mac_archive_cursor SET stale=1"); err != nil {
		t.Fatal(err)
	}
	query(input, "failed")
}

func TestMacPortraitRecheck(t *testing.T) {
	f := photoSetup(t)
	f.archive()
	f.s.pictures.bind(t.Context(), f.s.db, f.s.client.Store.GetJID())
	picture := syntheticAvatar(t, 80)
	fetched := false
	raw := f.s.macPortraits(t.Context(), f.owner, f.binding, []string{f.chat}, func() bool { return true }, func(ctx context.Context, j types.JID, community, preview bool) ([]byte, error) {
		deadline, ok := ctx.Deadline()
		if !preview || j.String() != photoTestJID || !ok || time.Until(deadline) > 5*time.Second {
			t.Error("not a bounded preview")
		}
		fetched = true
		if _, err := f.s.db.Exec("UPDATE conversations SET archived=1"); err != nil {
			t.Error(err)
		}
		return picture, nil
	})
	if !fetched || raw != nil {
		t.Fatal("post-fetch removal did not prevent release")
	}
}
