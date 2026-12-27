package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAccountIsolation(t *testing.T) {
	root := t.TempDir()
	m := &mailbox{file: filepath.Join(root, "phone.json")}
	key := bytes.Repeat([]byte{41}, 32)
	name := "סנכרון בדיקה"
	if m.create([]byte(name)) || !m.unlock(key) || m.create([]byte("bad\nuser")) || !m.create([]byte(name)) || m.create([]byte("replaced")) {
		t.Fatal("key and creation")
	}
	id := m.user.ID
	apply := func(id string, base uint64, set map[string]string) dict {
		b, _ := json.Marshal(edit{ID: id, Base: base, Set: set})
		return m.command("phone.edit", "", b)
	}
	if m.grant(id) || m.shared() {
		t.Fatal("unpaired grant")
	}
	for _, bad := range []map[string]string{{"token": "example"}, {"order": "gmail,sms"}, {"dot.spoof": "1"}, {"name": "\x00"}, {"unified": "yes"}, {"name": "test", "path": "/"}} {
		if apply(id, 1, bad)["error"] == nil {
			t.Fatal("invalid edit")
		}
	}
	if apply("other", 1, nil)["error"] == nil || apply(id, 100, nil)["error"] == nil || m.user.Revision != 1 {
		t.Fatal("wrong account or future revision")
	}
	apply(id, 1, map[string]string{"dot.main": "1", "order": strings.Join(channels, ",")})
	apply(id, 1, map[string]string{"unified": "0"})
	conflict := apply(id, 1, map[string]string{"dot.main": "0", "unified": "0", "main.sms": "1"})
	if fmt.Sprint(conflict["conflicts"]) != "[dot.main]" || m.user.Revision != 4 || m.user.Fields["main.sms"] != "1" || m.user.Fields["dot.main"] != "1" {
		t.Fatal("merge")
	}
	apply(id, 1, map[string]string{"main.sms": "1"})
	if m.user.Revision != 4 {
		t.Fatal("duplicate")
	}
	b, err := os.ReadFile(m.accountFile())
	info, _ := os.Stat(m.accountFile())
	if err != nil || info.Mode().Perm() != 0600 || bytes.Contains(b, []byte(name)) || bytes.Contains(b, []byte(id)) {
		t.Fatal("storage")
	}
	n := &mailbox{file: m.file}
	if n.unlock(make([]byte, 32)) || n.create([]byte("oops")) || !n.unlock(key) || n.user.ID != id || n.user.Revision != 4 {
		t.Fatal("restart")
	}
	b[len(b)-1] ^= 1
	os.WriteFile(m.accountFile(), b, 0600)
	broken := &mailbox{file: m.file}
	if broken.unlock(key) || broken.create([]byte("replace")) {
		t.Fatal("damaged database")
	}
}

func TestRecovery(t *testing.T) {
	key := bytes.Repeat([]byte{73}, 32)
	source := &mailbox{file: filepath.Join(t.TempDir(), "phone.json")}
	target := &mailbox{file: filepath.Join(t.TempDir(), "phone.json")}
	if !source.unlock(key) || !source.create([]byte("Demo")) || !target.unlock(make([]byte, 32)) {
		t.Fatal("setup")
	}
	b, _ := json.Marshal(source.user)
	if target.recoverAccount(bytes.Replace(b, []byte("name"), []byte("token"), 1)) {
		t.Fatal("invalid fields")
	}
	target.state.DeviceHash = "paired"
	if target.recoverAccount(b) {
		t.Fatal("paired")
	}
	target.state = pairing{}
	if !target.recoverAccount(b) || target.shared() || target.user.ID != source.user.ID || target.recoverAccount(b) || target.unlock(key) {
		t.Fatal("unsafe restore")
	}
}
