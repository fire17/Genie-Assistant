package main

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type archiveFixture struct {
	*testing.T
	m                                        *mailbox
	file, host, phone, other, browser, grant string
}

func newArchiveFixture(t *testing.T) *archiveFixture {
	f := &archiveFixture{T: t, file: filepath.Join(t.TempDir(), "phone.json"), host: strings.Repeat("a", 64), phone: strings.Repeat("b", 64), other: strings.Repeat("c", 64), browser: strings.Repeat("d", 64)}
	f.restart()
	t.Cleanup(func() { f.m.stop() })
	if f.m.command("phone.internet", f.host, make([]byte, 32))["qr"] == nil {
		t.Fatal("internet")
	}
	for _, id := range []string{f.phone, f.other, f.browser} {
		if id != f.phone {
			f.m.command("phone.add", "", nil)
		}
		f.m.command("phone.approve", f.frame(id, "request", "", "200"), nil)
		f.frame(id, "confirm", "Fixture", "200")
	}
	f.frame(f.phone, "archive", "", "412")
	f.frame(f.phone, "archive-progress", "", "412")
	f.m.command("phone.snapshotOn", f.m.state.androidID(), nil)
	f.frame(f.phone, "archive", "", "412")
	f.grant = f.frame(f.phone, "snapshot-enable", "", "200")
	if f.frame(f.phone, "archive", "", "200") != f.grant {
		t.Fatal("archive grant")
	}
	return f
}
func (f *archiveFixture) restart() dict {
	f.Helper()
	if f.m != nil {
		f.m.stop()
	}
	f.m = &mailbox{file: f.file}
	out := f.m.command("phone.guard", "", make([]byte, 32))
	if out["error"] != nil {
		f.Fatal("restore")
	}
	return out
}
func (f *archiveFixture) frame(peer, path, body, want string) string {
	f.Helper()
	op := "phone.frame"
	if peer == f.browser {
		op = "phone.browserFrame"
	}
	r := f.m.remote(input{Op: op, JID: peer, ID: f.host, Text: path, Bytes: []byte(body)})
	code, text, ok := strings.Cut(string(r["bytes"].([]byte)), "\n")
	if !ok || code != want || code != "200" && text != "" {
		f.Fatalf("%s: got %q want %q", path, code, want)
	}
	return text
}
func (f *archiveFixture) packet(rev string, n int, last bool, mode string, chats ...archiveChat) string {
	if chats == nil {
		chats = []archiveChat{}
	}
	v := dict{"v": 1, "grant": f.grant, "revision": rev, "page": n, "last": last, "chats": chats}
	if mode != "" {
		v[mode] = true
	}
	b, _ := json.Marshal(v)
	return string(b)
}
func (f *archiveFixture) read(query input) archiveResult {
	f.Helper()
	query.ID = f.grant
	out := f.m.archiveRead(query)
	var page archiveResult
	raw, _ := out["bytes"].([]byte)
	if out["error"] != nil || out["archiveRev"] == nil || out["archiveEpoch"] == nil || out["snapshotGrant"] != f.grant || out["archiveAt"] == nil || len(raw) > maxSnapshot || json.Unmarshal(raw, &page) != nil || page.Version != 1 || page.Grant != f.grant || page.Chats == nil {
		f.Fatal("invalid local page")
	}
	return page
}
func fixtureChat(id string, start, n int) archiveChat {
	row := archiveChat{Source: "whatsapp", ID: id, At: int64(start + n), Name: "Fixture שלום", Messages: []archiveMessage{}}
	for i := start; i < start+n; i++ {
		row.Messages = append(row.Messages, archiveMessage{ID: fmt.Sprintf("msg-%06d", i), Text: "private fixture text", At: int64(i), Sender: "Unit test sender"})
	}
	return row
}

func TestArchiveResumeAndReplace(t *testing.T) {
	f := newArchiveFixture(t)
	f.frame(f.phone, "archive-progress", "", "204")
	f.frame(f.browser, "archive", "", "403")
	f.frame(f.other, "archive", "", "412")
	f.frame(f.other, "archive-progress", "", "412")
	f.frame(f.phone, "phone.archiveList", "", "403")
	id := "opaque-room"
	rev := snapshotID()
	first := f.packet(rev, 0, false, "reset", fixtureChat(id, 151, 100))
	second := f.packet(rev, 1, false, "", fixtureChat(id, 51, 100))
	last := f.packet(rev, 2, true, "", fixtureChat(id, 1, 50))
	f.frame(f.other, "archive", first, "412")
	f.frame(f.phone, "archive", second, "409")
	f.frame(f.phone, "archive", strings.Replace(first, f.grant, snapshotID(), 1), "412")
	f.frame(f.phone, "archive", first, "204")
	one := f.m.command("phone.status", "", nil)
	if one["archiveCount"] != int64(1) || one["archiveMessages"] != int64(100) || one["archiveComplete"] != false || one["bytes"] != nil {
		t.Fatal("progress")
	}
	epoch := one["archiveEpoch"]
	if epoch == nil || f.m.archiveRead(input{Op: "phone.archiveList", ID: snapshotID()})["error"] == nil {
		t.Fatal("stale grant")
	}
	list := f.read(input{Op: "phone.archiveList"})
	if len(list.Chats) != 1 || len(list.Chats[0].Messages) != 1 || list.Chats[0].Messages[0].At != 250 {
		t.Fatal("first page")
	}
	f.frame(f.phone, "archive", strings.Replace(first, "private", "changed", 1), "409")
	f.frame(f.phone, "archive", last, "409")
	if state := f.restart(); state["archiveRev"] != one["archiveRev"] || state["archiveEpoch"] != epoch {
		t.Fatal("lost cursor")
	}
	if f.frame(f.phone, "archive-progress", "", "200") != rev+" 1 0" {
		t.Fatal("partial")
	}
	f.frame(f.phone, "archive", first, "204")
	if f.m.command("phone.status", "", nil)["archiveRev"] != one["archiveRev"] {
		t.Fatal("duplicate")
	}
	f.frame(f.phone, "archive", second, "204")
	f.frame(f.phone, "archive", last, "204")
	f.frame(f.phone, "archive", first, "204")
	if f.frame(f.phone, "archive-progress", "", "200") != rev+" 3 1" {
		t.Fatal("completion")
	}
	if state := f.restart(); state["archiveComplete"] != true || state["archiveMessages"] != int64(250) || state["archiveRev"] == one["archiveRev"] || state["archiveEpoch"] != epoch {
		t.Fatal("offline restore")
	}
	query := input{Op: "phone.archiveThread", JID: id}
	expected := 250
	for {
		batch := f.read(query)
		msg := batch.Chats[0].Messages
		for i := len(msg) - 1; i >= 0; i-- {
			if msg[i].At != int64(expected) {
				t.Fatal("missing or duplicate")
			}
			expected--
		}
		if !batch.More {
			break
		}
		if batch.Next != msg[0].ID {
			t.Fatal("cursor")
		}
		query.Before = batch.Next
	}
	if expected != 0 {
		t.Fatal("short history")
	}
	file := f.m.archiveFile()
	for _, suffix := range []string{"", "-wal", "-shm"} {
		raw, _ := os.ReadFile(file + suffix)
		for _, secret := range []string{"private fixture text", "Unit test sender", "Fixture שלום", "msg-000103", id, f.grant, rev} {
			if bytes.Contains(raw, []byte(secret)) {
				t.Fatal("cleartext persisted")
			}
		}
	}
	next := snapshotID()
	f.frame(f.phone, "archive", f.packet(next, 0, true, "append", fixtureChat(id, 250, 4), fixtureChat("another", 0, 1)), "204")
	if v := f.m.command("phone.status", "", nil); v["archiveMessages"] != int64(254) || v["archiveCount"] != int64(2) || v["archiveEpoch"] != epoch {
		t.Fatal("append")
	}
	meta := fixtureChat(id, 253, 0)
	meta.Name, meta.Unread, meta.Pinned = "Updated", 12, true
	f.frame(f.phone, "archive", f.packet(snapshotID(), 0, true, "append", meta), "204")
	updated := f.read(input{Op: "phone.archiveList"}).Chats[0]
	if updated.Name != "Updated" || updated.Unread != 12 || !updated.Pinned || len(updated.Messages) != 1 || updated.Messages[0].At != 253 {
		t.Fatal("metadata delta replaced history")
	}
	f.frame(f.phone, "archive", first, "409")
	f.frame(f.phone, "archive", f.packet(snapshotID(), 0, true, "", fixtureChat(id, 0, 3)), "204")
	if v := f.m.command("phone.status", "", nil); v["archiveMessages"] != int64(3) || v["archiveCount"] != int64(1) || v["archiveEpoch"] == epoch {
		t.Fatal("replacement")
	}
	empty := snapshotID()
	f.frame(f.phone, "archive", f.packet(empty, 0, false, "reset"), "204")
	if result := f.read(input{Op: "phone.archiveThread", JID: id}); len(result.Chats) != 0 || result.More {
		t.Fatal("privacy reset retained data")
	}
	f.frame(f.phone, "archive", f.packet(snapshotID(), 0, true, "append"), "409")
	f.frame(f.phone, "archive", f.packet(empty, 1, true, ""), "204")
	f.frame(f.phone, "snapshot-stop", "", "204")
	if _, err := os.Stat(file); !os.IsNotExist(err) || f.m.archive != nil {
		t.Fatal("archive retained")
	}
	if state := f.restart(); state["archiveRev"] != nil || state["snapshotGrant"] != nil {
		t.Fatal("restored stopped archive")
	}
	f.frame(f.phone, "archive-progress", "", "412")
}

func TestArchivePagingAndBoundaries(t *testing.T) {
	f := newArchiveFixture(t)
	rev := snapshotID()
	rows := make([]archiveChat, 0, 200)
	for i := 0; i < 200; i++ {
		rows = append(rows, fixtureChat(fmt.Sprintf("chat%d", i), i+1, 1))
	}
	rows[0].Pinned = true
	rows[4].Name = "Mixed CASE"
	f.frame(f.phone, "archive", f.packet(rev, 0, false, "reset", rows...), "204")
	long := fixtureChat("large", 800, 22)
	for i := range long.Messages {
		long.Messages[i].Text = strings.Repeat("a", 14000)
	}
	f.frame(f.phone, "archive", f.packet(rev, 1, false, "", long), "204")
	for i := range long.Messages {
		long.Messages[i].ID = "older" + long.Messages[i].ID
		long.Messages[i].At -= 300
	}
	f.frame(f.phone, "archive", f.packet(rev, 2, true, "", long), "204")
	list := f.read(input{Op: "phone.archiveList"})
	if len(list.Chats) != 100 || !list.More || list.Next != "100" || !list.Chats[0].Pinned || list.Chats[1].ID != "large" {
		t.Fatal("sort")
	}
	list = f.read(input{Op: "phone.archiveList", Offset: 200})
	if len(list.Chats) != 1 || list.More {
		t.Fatal("final page")
	}
	if result := f.read(input{Op: "phone.archiveList", Text: "case"}); len(result.Chats) != 1 || result.Chats[0].ID != "chat4" {
		t.Fatal("search")
	}
	one := f.read(input{Op: "phone.archiveThread", JID: "large"})
	two := f.read(input{Op: "phone.archiveThread", JID: "large", Before: one.Next})
	if !one.More || two.More || len(one.Chats[0].Messages)+len(two.Chats[0].Messages) != 44 {
		t.Fatal("bounded text pages")
	}
	f.frame(f.phone, "archive", f.packet(snapshotID(), 0, true, "unexpected"), "400")
	if _, err := f.m.archive.db.Exec("UPDATE messages SET body=zeroblob(80)"); err != nil {
		t.Fatal(err)
	}
	if out := f.m.archiveRead(input{Op: "phone.archiveThread", ID: f.grant, JID: "large"}); out["error"] == nil || out["bytes"] != nil {
		t.Fatal("tampering not detected")
	}
	path := f.m.archiveFile()
	f.m.command("phone.revoke", f.m.state.androidID(), nil)
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("revoked data retained")
	}
}

func TestArchiveLANInFlight(t *testing.T) {
	token := make([]byte, 32)
	peer := newMember(hash(token), "Fixture", 0)
	m := &mailbox{file: filepath.Join(t.TempDir(), "phone.json"), server: &http.Server{}}
	if !m.guardLink(token) {
		t.Fatal("guard")
	}
	m.state = pairing{Address: "127.0.0.1:1234", DeviceHash: peer.Digest, Members: []member{peer}}
	if !m.allowSnapshot(true, true) {
		t.Fatal("grant")
	}
	f := archiveFixture{T: t, m: m, grant: m.state.SnapshotGrant}
	path := m.archiveFile()
	post := func(body io.Reader, size int) int {
		r := httptest.NewRequest("POST", "https://127.0.0.1:1234/archive", body)
		r.ContentLength = int64(size)
		r.Header.Set("Authorization", "Bearer "+hex.EncodeToString(token))
		w := httptest.NewRecorder()
		m.ServeHTTP(w, r)
		return w.Code
	}
	raw := f.packet(snapshotID(), 0, true, "reset", fixtureChat("primary", 2, 2))
	reader, writer := io.Pipe()
	defer reader.Close()
	defer writer.Close()
	done := make(chan int, 1)
	go func() { done <- post(reader, len(raw)) }()
	if _, err := io.WriteString(writer, raw[:1]); err != nil {
		t.Fatal(err)
	}
	if post(strings.NewReader(raw), len(raw)) != 409 {
		t.Fatal("concurrent upload")
	}
	m.command("phone.unlink", "", nil)
	io.WriteString(writer, raw[1:])
	writer.Close()
	if <-done != 412 || m.archive != nil {
		t.Fatal("revoked in-flight write")
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("archive retained")
	}
}
