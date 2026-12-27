package main

import (
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestAndroidFirst(t *testing.T) {
	m := &mailbox{file: filepath.Join(t.TempDir(), "phone.json")}
	mac, phone, id := strings.Repeat("a", 64), strings.Repeat("b", 64), strings.Repeat("e", 32)
	key := make([]byte, 32)
	if !m.unlock(key) || !m.guardLink(key) || m.command("phone.internet", mac, key)["qr"] == nil {
		t.Fatal("empty profile cannot start pairing")
	}
	defer m.stop()
	send := func(body string) string {
		return string(m.remote(input{ID: mac, JID: phone, Text: "offer", Bytes: []byte(body)})["bytes"].([]byte))
	}
	body := id + "\nמבחן"
	if send(body) != "403\n" {
		t.Fatal("not paired")
	}
	m.state.DeviceHash = hash([]byte(phone))
	for _, bad := range []string{"bad", id + "\n", id + "\nfoo\nbar", id + "\n\u202eunsafe", strings.ToUpper(id) + "\nfoo"} {
		if s := send(bad); s != "400\n" && s != "412\n" {
			t.Fatal("invalid offer", s)
		}
	}
	if send(body) != "204\n" || m.user != nil {
		t.Fatal("offer alone")
	}
	ticket := m.offer.ticket
	m.offer.expires = time.Now().Add(-time.Second)
	if m.adopt(ticket) || send(body) != "204\n" || m.adopt(ticket) {
		t.Fatal("expired or superseded")
	}
	if !m.adopt(m.offer.ticket) || m.user.ID != id || m.shared() || send(body) != "412\n" {
		t.Fatal("local approval")
	}
	if fmt.Sprint(m.user.Fields) != "map[name:מבחן]" {
		t.Fatal("scope escalation")
	}
	m.stop()
	next := &mailbox{file: m.file}
	if !next.unlock(key) || next.user.ID != id || next.vacant() {
		t.Fatal("identity did not survive unlink")
	}
}
