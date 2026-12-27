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

const testMessage = `{"id":"m1","at":1000,"mine":false,"text":"hello\nשלום 🌤️","sender":"אמא"}`
const testChat = `{"id":"c1","source":"whatsapp","name":"בית 👩‍👧","at":1111,"unread":3,"pinned":true,"archived":false,"fav":false,"messages":[` + testMessage + `]}`

func testSnapshot(grant string, chats ...string) string {
	return fmt.Sprintf(`{"v":1,"grant":"%s","chats":[%s]}`, grant, strings.Join(chats, ","))
}

func TestSnapshotSchema(t *testing.T) {
	g := snapshotID()
	check := func(data string, want bool) {
		t.Helper()
		got, ok := parseSnapshot([]byte(data))
		if ok != want || ok && got != g {
			t.Errorf("unexpected validation %v for %q", ok, data[:min(100, len(data))])
		}
	}
	raw := testSnapshot(g, testChat)
	check(raw, true)
	check(testSnapshot(g), true)
	check(strings.Replace(raw, "hello", `\ud83d\ude03`, 1), true)
	check(strings.Replace(raw, "hello", `\\ud800`, 1), true)
	check(strings.Replace(raw, "hello", `\uFFFD`, 1), true)
	check(strings.Replace(raw, "hello", `\ud800`, 1), false)
	check(strings.Replace(raw, "hello", `\udfff`, 1), false)
	check(strings.Replace(raw, "hello", `\ud800X\udfff`, 1), false)
	check(strings.Replace(raw, `hello\nשלום 🌤️`, "", 1), false)
	check(strings.Replace(raw, `,"sender":"אמא"`, "", 1), true)
	check(raw+strings.Repeat(" ", maxSnapshot-len(raw)), true)
	check(raw+strings.Repeat(" ", maxSnapshot+1-len(raw)), false)
	check(raw+"{}", false)
	check(testSnapshot(g, testChat, testChat), false)
	check(strings.Replace(raw, testMessage, testMessage+","+testMessage, 1), false)
	for _, pair := range [][2]string{
		{`"v":1`, `"v":1,"v":2`}, {`"v":1`, `"v":1,"V":1`}, {`"v":1`, `"v":1,"\u0076":1`},
		{`"v":1`, `"v":1.0`}, {`"v":1`, `"v":null`}, {`"v":1`, `"v":2`}, {`"v":1,`, ""},
		{`"id":"c1"`, `"ID":"c1"`}, {"c1", strings.Repeat("a", 161)}, {"m1", ""}, {"whatsapp", "other"},
		{"בית 👩‍👧", " "}, {"אמא", `\u0000`}, {"hello", `\u0001`}, {"hello", string([]byte{0xff})},
		{"אמא", strings.Repeat("א", 513)}, {"hello", strings.Repeat("a", 16385)}, {"1111", "-1"}, {"1000", "253402300800000"},
		{`"unread":3`, `"unread":2147483648`}, {`"mine":false`, `"mine":0`}, {`"mine":false`, `"mine":null`},
		{`"fav":false`, `"fav":false,"token":"unknown"`}, {`"sender":"אמא"`, `"raw":"extra"`},
		{`"chats"`, `"chats":null,"other"`}, {`"messages":`, `"messages":null,"other":`},
		{`"messages":[` + testMessage + `]`, `"messages":null`}, {`"at":1000,`, ""}, {g, strings.Repeat("A", 32)},
	} {
		check(strings.Replace(raw, pair[0], pair[1], 1), false)
	}
	var messages, chats []string
	for i := 0; i <= 200; i++ {
		chats = append(chats, strings.Replace(testChat, "c1", fmt.Sprintf("c%d", i), 1))
		if i <= 100 {
			messages = append(messages, strings.Replace(testMessage, "m1", fmt.Sprintf("m%d", i), 1))
		}
	}
	check(testSnapshot(g, chats[:200]...), true)
	check(testSnapshot(g, chats...), false)
	check(strings.Replace(raw, testMessage, strings.Join(messages[:100], ","), 1), true)
	check(strings.Replace(raw, testMessage, strings.Join(messages, ","), 1), false)
}

func TestSnapshotInternetScope(t *testing.T) {
	file := filepath.Join(t.TempDir(), "phone.json")
	m := &mailbox{file: file}
	defer func() { m.stop() }()
	key := make([]byte, 32)
	host, phone, second, browser := strings.Repeat("a", 64), strings.Repeat("b", 64), strings.Repeat("c", 64), strings.Repeat("d", 64)
	profile := func(id, kind string) []byte {
		b, _ := json.Marshal(report{ID: id[:32], Kind: kind, Name: "Fixture", Services: []service{}})
		return b
	}
	frame := func(id, path, body, expected string) string {
		t.Helper()
		op := "phone.frame"
		if id == browser {
			op = "phone.browserFrame"
		}
		result := m.remote(input{Op: op, ID: host, JID: id, Text: path, Bytes: []byte(body)})
		code, payload, ok := strings.Cut(string(result["bytes"].([]byte)), "\n")
		if !ok || code != expected || code != "200" && payload != "" {
			t.Fatalf("bad %s response: status %s, want %s", path, code, expected)
		}
		return payload
	}
	if !m.guardLink(key) || m.command("phone.internet", host, key)["qr"] == nil {
		t.Fatal("setup")
	}
	for _, id := range []string{phone, second, browser} {
		if id != phone {
			m.command("phone.add", "", nil)
		}
		code := frame(id, "request", "", "200")
		m.command("phone.approve", code, nil)
		frame(id, "confirm", "Fixture", "200")
	}
	frame(phone, "snapshot", "", "412")
	frame(host, "snapshot", "", "403")
	frame(browser, "snapshot", "", "403")
	frame(second, "snapshot", "", "412")
	frame(second, "snapshot-enable", "", "412")
	frame(browser, "snapshot-enable", "", "403")
	roster := m.command("phone.directory", "", profile(host, "mac"))["devices"].([]directoryRow)
	for _, id := range []string{"", host[:32], roster[2].ID, roster[3].ID} {
		if m.command("phone.snapshotOn", id, nil)["error"] == nil {
			t.Fatal("accepted wrong ID")
		}
	}
	grant := m.command("phone.snapshotOn", roster[1].ID, nil)["snapshotGrant"].(string)
	if !deviceID.MatchString(grant) || frame(phone, "snapshot", "", "200") != grant || m.command("phone.snapshotRead", grant, nil)["error"] == nil {
		t.Fatal("invalid empty snapshot")
	}
	frame(phone, "directory", string(profile(phone, "mac")), "409")
	frame(phone, "directory", string(profile(phone, "android")), "200")
	if m.command("phone.snapshotOn", phone[:32], nil)["snapshotGrant"] != grant {
		t.Fatal("same phone lost its grant")
	}
	raw := testSnapshot(grant, testChat)
	if m.command("phone.snapshotOff", roster[2].ID, nil)["error"] == nil {
		t.Fatal("wrong member disabled a new grant")
	}
	frame(second, "snapshot", raw, "412")
	frame(second, "snapshot-stop", "", "412")
	frame(browser, "snapshot", raw, "403")
	frame(browser, "snapshot-stop", "", "403")
	frame(phone, "phone.snapshotRead", "", "403")
	frame(phone, "snapshot", raw, "204")
	status := m.command("phone.status", "", nil)
	rev := status["snapshotRev"].(string)
	if !deviceID.MatchString(rev) || status["snapshotGrant"] != grant || status["bytes"] != nil {
		t.Fatal("bad status")
	}
	frame(phone, "snapshot", raw, "204")
	frame(phone, "snapshot", raw+"junk", "400")
	frame(phone, "snapshot", testSnapshot(snapshotID()), "412")
	if m.command("phone.snapshotRead", snapshotID(), nil)["error"] == nil {
		t.Fatal("stale command")
	}
	read := m.command("phone.snapshotRead", grant, nil)
	if read["snapshotGrant"] != grant || read["snapshotRev"] != rev || string(read["bytes"].([]byte)) != raw {
		t.Fatal("inconsistent view")
	}
	for _, id := range []string{second, browser} {
		kind := "android"
		if id == browser {
			kind = "iphone"
		}
		data := frame(id, "directory", string(profile(id, kind)), "200")
		if strings.Contains(data, grant) || strings.Contains(data, rev) || strings.Contains(data, "hello") {
			t.Fatal("directory leak")
		}
	}
	persisted, e := os.ReadFile(file)
	if e != nil || bytes.Contains(persisted, []byte(grant)) {
		t.Fatal("pairing persisted in clear")
	}
	n := 3 + m.linkKey.NonceSize()
	plain, e := m.linkKey.Open(nil, persisted[3:n], persisted[n:], linkAAD)
	if e != nil || !bytes.Contains(plain, []byte(grant)) || bytes.Contains(plain, []byte("hello")) || bytes.Contains(plain, []byte(rev)) {
		t.Fatal("snapshot persisted with pairing")
	}
	m.stop()
	m = &mailbox{file: file}
	state := m.command("phone.guard", "", key)
	if state["snapshotGrant"] != grant || state["snapshotRev"] != nil || m.command("phone.snapshotRead", grant, nil)["error"] == nil {
		t.Fatal("unexpected restore")
	}
	frame(phone, "snapshot", raw, "204")
	updated := m.command("phone.directory", "", profile(host, "mac"))
	if updated["snapshotRev"] == rev || updated["snapshotGrant"] != grant || updated["bytes"] != nil {
		t.Fatal("worker revision")
	}
	frame(phone, "snapshot", testSnapshot(grant), "204")
	read = m.command("phone.snapshotRead", grant, nil)
	if read["snapshotRev"] == updated["snapshotRev"] || string(read["bytes"].([]byte)) != testSnapshot(grant) {
		t.Fatal("empty replacement")
	}
	frame(phone, "snapshot-stop", "", "204")
	frame(phone, "snapshot-stop", "", "204")
	frame(phone, "snapshot", "", "412")
	if m.command("phone.status", "", nil)["snapshotGrant"] != nil || m.snapshot.raw != nil {
		t.Fatal("stop retained data")
	}
	if m.command("phone.snapshotOn", phone[:32], nil)["error"] == nil {
		t.Fatal("stale Mac activation after explicit stop")
	}
	next := frame(phone, "snapshot-enable", "", "200")
	if grant == next {
		t.Fatal("grant reused")
	}
	frame(phone, "snapshot", raw, "412")
	frame(phone, "snapshot", testSnapshot(next, testChat), "204")
	frame(phone, "unlink", "", "204")
	if m.command("phone.primary", second[:32], nil)["hasPrimary"] != true || m.snapshot.raw != nil {
		t.Fatal("promotion")
	}
	frame(second, "snapshot", "", "412")
	frame(browser, "snapshot-enable", "", "403")
	frame(phone, "snapshot", "", "403")
	if m.command("phone.snapshotRead", next, nil)["error"] == nil {
		t.Fatal("old grant after promotion")
	}
	m.stop()
	m = &mailbox{file: file}
	if !m.guardLink(key) || m.state.SnapshotGrant != "" {
		t.Fatal("revocation not saved")
	}
}

func TestSnapshotLANRevocation(t *testing.T) {
	token := make([]byte, 32)
	peer := newMember(hash(token), "Fixture", 0)
	m := &mailbox{file: filepath.Join(t.TempDir(), "phone.json"), server: &http.Server{}}
	if !m.guardLink(token) {
		t.Fatal("guard")
	}
	m.state = pairing{Address: "127.0.0.1:1234", DeviceHash: peer.Digest, Members: []member{peer}}
	post := func(body io.Reader, size int) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "https://127.0.0.1:1234/snapshot", body)
		r.ContentLength = int64(size)
		r.Header.Set("Authorization", "Bearer "+hex.EncodeToString(token))
		w := httptest.NewRecorder()
		m.ServeHTTP(w, r)
		return w
	}
	start := func() string { return m.command("phone.snapshotOn", peer.Summary.ID, nil)["snapshotGrant"].(string) }
	if post(nil, 0).Code != 412 {
		t.Fatal("default grant")
	}
	g := start()
	if post(nil, 0).Body.String() != g || post(nil, maxSnapshot+1).Code != 400 || post(nil, -1).Code != 400 {
		t.Fatal("probe or size")
	}
	raw := testSnapshot(g, testChat)
	reader, writer := io.Pipe()
	defer reader.Close()
	defer writer.Close()
	done := make(chan int, 1)
	go func() { done <- post(reader, len(raw)).Code }()
	if _, err := io.WriteString(writer, raw[:1]); err != nil {
		t.Fatal(err)
	}
	if post(strings.NewReader(raw), len(raw)).Code != 409 {
		t.Fatal("out-of-order upload")
	}
	m.command("phone.snapshotOff", "", nil)
	r := httptest.NewRequest("POST", "https://127.0.0.1:1234/snapshot-enable", nil)
	r.Header.Set("Authorization", "Bearer "+hex.EncodeToString(token))
	w := httptest.NewRecorder()
	m.ServeHTTP(w, r)
	next := w.Body.String()
	if w.Code != 200 || next == g || !deviceID.MatchString(next) {
		t.Fatal("reapproval")
	}
	fresh := testSnapshot(next)
	if post(strings.NewReader(fresh), len(fresh)).Code != 204 {
		t.Fatal("new grant blocked")
	}
	io.WriteString(writer, raw[1:])
	writer.Close()
	if <-done != 412 || string(m.command("phone.snapshotRead", next, nil)["bytes"].([]byte)) != fresh {
		t.Fatal("revoked in-flight write")
	}
	m.command("phone.unlink", "", nil)
	if m.snapshot.raw != nil || m.state.SnapshotGrant != "" || m.command("phone.snapshotRead", next, nil)["error"] == nil {
		t.Fatal("unlink")
	}
}

func TestSnapshotEnableBeforeDirectory(t *testing.T) {
	file := filepath.Join(t.TempDir(), "phone.json")
	m := &mailbox{file: file}
	defer func() { m.stop() }()
	key := make([]byte, 32)
	host, phone := strings.Repeat("e", 64), strings.Repeat("1", 64)
	request := func(path, body, want string) string {
		t.Helper()
		raw := m.remote(input{Op: "phone.frame", ID: host, JID: phone, Text: path, Bytes: []byte(body)})["bytes"].([]byte)
		code, data, ok := strings.Cut(string(raw), "\n")
		if !ok || code != want {
			t.Fatalf("%s: got %q, want %q", path, code, want)
		}
		return data
	}
	restart := func() dict { m.stop(); m = &mailbox{file: file}; return m.command("phone.guard", "", key) }
	if !m.guardLink(key) || m.command("phone.internet", host, key)["qr"] == nil {
		t.Fatal("setup")
	}
	request("snapshot-enable", "", "403")
	m.command("phone.approve", request("request", "", "200"), nil)
	request("confirm", "Fixture", "200")
	request("snapshot", "", "412")
	g := request("snapshot-enable", "", "200")
	if !deviceID.MatchString(g) || request("snapshot", "", "200") != g || len(m.state.ArchiveKey) != 32 {
		t.Fatal("approval")
	}
	key1 := m.state.ArchiveKey
	if state := restart(); state["snapshotGrant"] != g || state["snapshotBlocked"] != false || request("snapshot-enable", "", "200") != g || !bytes.Equal(key1, m.state.ArchiveKey) {
		t.Fatal("idempotency")
	}
	m.command("phone.snapshotOff", m.state.androidID(), nil)
	if state := restart(); state["snapshotBlocked"] != true || state["snapshotGrant"] != nil || len(m.state.ArchiveKey) != 0 {
		t.Fatal("stop")
	}
	request("snapshot", "", "412")
	if request("snapshot-enable", "", "200") == g || bytes.Equal(m.state.ArchiveKey, key1) {
		t.Fatal("stale grant")
	}
	request("snapshot-stop", "", "204")
	if state := restart(); state["snapshotBlocked"] != true || state["snapshotGrant"] != nil || len(m.state.ArchiveKey) != 0 {
		t.Fatal("phone stop")
	}
}
