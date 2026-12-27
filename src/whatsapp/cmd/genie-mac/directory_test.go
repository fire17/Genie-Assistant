package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestDirectoryEnrollment(t *testing.T) {
	key := make([]byte, 32)
	file := filepath.Join(t.TempDir(), "phone.json")
	m := &mailbox{file: file}
	defer func() { m.stop() }()
	mac, a, b, other := strings.Repeat("f", 64), strings.Repeat("1", 64), strings.Repeat("2", 64), strings.Repeat("3", 64)
	packet := func(peer, op, body string, want string) string {
		t.Helper()
		reply := string(m.remote(input{ID: mac, JID: peer, Text: op, Bytes: []byte(body)})["bytes"].([]byte))
		code, result, ok := strings.Cut(reply, "\n")
		if !ok || code != want {
			t.Fatalf("%s expected %s got %q", op, want, code)
		}
		return result
	}
	pair := func(peer string) {
		t.Helper()
		digits := packet(peer, "request", "", "200")
		if len(digits) != 6 {
			t.Fatal("missing code")
		}
		packet(peer, "confirm", "Phone", "403")
		packet(other, "request", "", "403")
		if m.command("phone.approve", digits, nil)["approved"] != true {
			t.Fatal("approval")
		}
		if packet(peer, "confirm", "Phone", "200") != "linked" {
			t.Fatal("not linked")
		}
	}
	body := func(id, kind, name string) string {
		r := report{id[:32], kind, name, []service{{"whatsapp", "active", "Work"}, {"sms", "dependent", ""}}, false}
		raw, _ := json.Marshal(r)
		return string(raw)
	}
	local := body(mac, "mac", "Mac")
	first := body(a, "android", "First")
	second := body(b, "android", "Second")
	register := func() {
		if m.command("phone.directory", "", []byte(local))["error"] != nil {
			t.Fatal("host")
		}
	}
	list := func(id, data string, want int) []directoryRow {
		t.Helper()
		raw := packet(id, "directory", data, "200")
		var reply struct{ Devices []directoryRow }
		if json.Unmarshal([]byte(raw), &reply) != nil || len(reply.Devices) != want ||
			strings.Contains(raw, "Digest") || strings.Contains(raw, "Private") || strings.Contains(raw, "DeviceHash") {
			t.Fatal("bad roster or transport data exposed")
		}
		return reply.Devices
	}
	if !m.guardLink(key) || m.command("phone.internet", mac, key)["qr"] == nil {
		t.Fatal("start")
	}
	packet(other, "directory", first, "403")
	pair(a)
	packet(a, "directory", first, "412")
	register()
	if rows := list(a, first, 2); rows[0].Kind != "mac" || rows[1].ID != a[:32] || !rows[1].Primary {
		t.Fatal("primary")
	}
	packet(a, "directory", second, "409")
	if m.command("phone.add", "", nil)["qr"] == nil {
		t.Fatal("additional QR")
	}
	packet(b, "request", "", "200")
	if m.command("phone.cancel", "", nil)["paired"] != true {
		t.Fatal("cancel removed primary")
	}
	packet(b, "confirm", "Phone", "403")
	m.command("phone.add", "", nil)
	if m.command("phone.status", "", nil)["adding"] != true {
		t.Fatal("adding")
	}
	list(a, first, 2)
	pair(b)
	if m.command("phone.status", "", nil)["adding"] != false {
		t.Fatal("adding flag")
	}
	list(a, first, 2) // New device has not consented to publishing.
	packet(b, "directory", first, "409")
	packet(b, "directory", local, "409")
	packet(b, "directory", strings.Replace(second, "Work", "test@example.invalid", 1), "400")
	packet(b, "directory", strings.Replace(second, "Work", "1234567890", 1), "400")
	packet(b, "directory", strings.Replace(second, "Work", "unapproved label", 1), "400")
	packet(b, "directory", strings.Replace(second, "Work", "חשבון 2", 1), "200")
	packet(b, "directory", strings.Replace(second, "active", "unknown", 1), "400")
	if rows := list(b, second, 3); !rows[1].Primary || rows[2].Primary || rows[2].LastSeen <= 0 {
		t.Fatal("role")
	}
	if rows := list(a, first, 3); rows[2].Name != "Second" {
		t.Fatal("visibility")
	}
	if !m.unlock(key) || !m.create([]byte("Owner")) || !m.grant(m.user.ID) {
		t.Fatal("grant")
	}
	packet(a, "sync", "", "200")
	packet(b, "sync", "", "412")
	packet(b, "options", "", "412")
	packet(other, "directory", first, "403")
	m.stop()
	if data, err := os.ReadFile(file); err != nil || bytes.Contains(data, []byte("Second")) {
		t.Fatal("plaintext")
	}
	m = &mailbox{file: file}
	if !m.guardLink(key) || !m.unlock(key) || !m.shared() {
		t.Fatal("restore")
	}
	register()
	list(b, second, 3)
	m.outgoing = photo{id: "blocked", expires: time.Now().Add(time.Minute)}
	packet(b, "pull", "", "204")
	if m.command("phone.revoke", a[:32], nil)["hasPrimary"] != false || m.shared() || m.outgoing.id != "" {
		t.Fatal("promoted without permission")
	}
	packet(a, "directory", first, "403")
	m.stop()
	m = &mailbox{file: file}
	if !m.guardLink(key) || !m.unlock(key) || m.shared() {
		t.Fatal("unintended grant on restart")
	}
	register()
	if rows := list(b, second, 2); rows[1].Primary {
		t.Fatal("not primary")
	}
	if m.command("phone.primary", b[:32], nil)["hasPrimary"] != true || m.shared() {
		t.Fatal("role escalation")
	}
	packet(b, "sync", "", "412")
	packet(b, "unlink", "", "204")
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Fatal("not removed")
	}
	packet(b, "directory", second, "403")
}
func TestDirectoryMigration(t *testing.T) {
	file := filepath.Join(t.TempDir(), "phone.json")
	m := &mailbox{file: file}
	key := make([]byte, 32)
	before := pairing{Internet: true, DeviceHash: strings.Repeat("1", 64), Name: "Legacy", Account: strings.Repeat("a", 32), Organize: true, Address: strings.Repeat("f", 64), Private: key}
	if !m.guardLink(key) || m.save(before) != nil {
		t.Fatal("initial link")
	}
	id := ""
	for i := 0; i < 2; i++ {
		m = &mailbox{file: file}
		if !m.guardLink(key) || len(m.state.Members) != 1 || m.state.Account != before.Account || !m.state.Organize || len(m.roster(false)) != 0 {
			t.Fatal("migration")
		}
		if i == 1 && m.state.Members[0].Summary.ID != id {
			t.Fatal("unstable migration")
		}
		id = m.state.Members[0].Summary.ID
	}
}

// The trusted endpoint, not an untrusted service report, supplies the transport.
// An approved browser never becomes a photo target, even as the first or only link.
func TestBrowserDirectory(t *testing.T) {
	file := filepath.Join(t.TempDir(), "phone.json")
	m := &mailbox{file: file}
	defer func() { m.stop() }()
	key := make([]byte, 32)
	host, web, phone, other := strings.Repeat("a", 64), strings.Repeat("b", 64), strings.Repeat("c", 64), strings.Repeat("d", 64)
	packet := func(peer, op, path, body, want string) string {
		t.Helper()
		reply := string(m.remote(input{ID: host, JID: peer, Op: op, Text: path, Bytes: []byte(body)})["bytes"].([]byte))
		status, payload, ok := strings.Cut(reply, "\n")
		if !ok || status != want {
			t.Fatalf("%s, %s: status %s, want %s", op, path, status, want)
		}
		return payload
	}
	const native = "phone.frame"
	const browser = "phone.browserFrame"
	profile := func(id, kind string) string {
		b, _ := json.Marshal(report{ID: id[:32], Kind: kind, Name: "Fixture", Services: []service{}})
		return string(b)
	}
	unlock := func() {
		if !m.guardLink(key) || m.command("phone.directory", "", []byte(profile(host, "mac")))["error"] != nil {
			t.Fatal("restore")
		}
	}
	join := func(id, op, wrong string) {
		t.Helper()
		digits := packet(id, op, "request", "", "200")
		if m.command("phone.approve", digits, nil)["approved"] != true {
			t.Fatal("approve")
		}
		packet(id, wrong, "confirm", "Fixture", "403")
		packet(id, op, "confirm", "Fixture", "200")
	}
	unlock()
	if m.command("phone.internet", host, key)["qr"] == nil {
		t.Fatal("QR")
	}
	join(web, browser, native)
	denyPrimary := func() {
		if m.state.DeviceHash != "" || m.command("phone.primary", web[:32], nil)["error"] == nil || m.command("phone.status", "", nil)["paired"] != true {
			t.Fatal("role escalation")
		}
	}
	denyPrimary()
	packet(web, browser, "directory", profile(web, "android"), "400")
	snapshot := packet(web, browser, "directory", profile(web, "iphone"), "200")
	if !strings.Contains(snapshot, `"browser":true`) || strings.Contains(snapshot, `"primary":true`) {
		t.Fatal("missing role")
	}
	denyPrimary()
	for _, op := range []string{"offer", "options", "sync", "inbox", "push", "pull", "ack " + web[:32], "directory extra"} {
		packet(web, browser, op, "", "403")
		packet(web, native, op, "", "403")
	}
	packet(web, native, "directory", profile(web, "iphone"), "403")
	packet(web, native, "unlink", "", "403")
	m.stop()
	m = &mailbox{file: file}
	unlock()
	denyPrimary()
	packet(web, native, "sync", "", "403")
	packet(web, browser, "directory", profile(web, "iphone"), "200")
	if m.command("phone.add", "", nil)["qr"] == nil {
		t.Fatal("additional QR")
	}
	join(phone, native, browser)
	packet(phone, browser, "directory", profile(phone, "web"), "403")
	packet(phone, native, "directory", profile(phone, "android"), "200")
	if m.state.DeviceHash != hash([]byte(phone)) {
		t.Fatal("missing native primary")
	}
	m.command("phone.add", "", nil)
	join(other, browser, native)
	packet(other, browser, "directory", profile(other, "web"), "200")
	packet(other, browser, "unlink", "", "204")
	packet(other, browser, "directory", profile(other, "web"), "403")
	if m.command("phone.revoke", web[:32], nil)["hasPrimary"] != true {
		t.Fatal("revoking browser removed native phone")
	}
	packet(web, browser, "directory", profile(web, "iphone"), "403")
	packet(phone, native, "pull", "", "204")
}
