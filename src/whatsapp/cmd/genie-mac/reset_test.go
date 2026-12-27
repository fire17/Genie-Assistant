package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func resetReport(id, kind string, capable bool) string {
	b, _ := json.Marshal(report{ID: id[:32], Name: "Fixture", Kind: kind, Services: []service{}, ResetSupported: capable})
	return string(b)
}

func TestResetOnePrimary(t *testing.T) {
	f := newArchiveFixture(t)
	register := func() {
		if f.m.command("phone.directory", "", []byte(resetReport(f.host, "mac", false)))["error"] != nil {
			t.Fatal("host")
		}
	}
	register()
	profile := resetReport(f.phone, "android", true)
	secondary := resetReport(f.other, "android", true)
	current := func() dict { return f.m.command("phone.status", "", nil) }
	run := func(id, lease string) dict { return f.m.command("phone.resetLink", id, []byte(lease)) }
	f.frame(f.phone, "directory", resetReport(f.phone, "android", false), "200")
	f.frame(f.other, "directory", secondary, "200")
	if current()["resetSupported"] != false || run(f.phone[:32], snapshotID())["error"] == nil {
		t.Fatal("unsupported primary")
	}
	f.frame(f.phone, "directory", profile, "200")
	lease := current()["resetLease"].(string)
	if !deviceID.MatchString(lease) || run(f.other[:32], lease)["error"] == nil || run(f.phone[:32], snapshotID())["error"] == nil {
		t.Fatal("lease scope")
	}
	m := f.m
	if !m.unlock(make([]byte, 32)) || !m.create([]byte("Owner")) || !m.grant(m.user.ID) {
		t.Fatal("profile")
	}
	f.frame(f.phone, "snapshot", testSnapshot(f.grant, testChat), "204")
	f.frame(f.phone, "archive", f.packet(snapshotID(), 0, false, "reset", fixtureChat("id", 10, 2)), "204")
	path := m.archiveFile()
	m.incoming, m.outgoing = makePhoto([]byte("a")), makePhoto([]byte("b"))
	if state := run(f.phone[:32], lease); state["resetPending"] != true || state["snapshotGrant"] != nil || state["archiveRev"] != nil || state["sharing"] != false || state["paired"] != true || len(m.snapshot.raw) != 0 || m.incoming.id != "" || m.outgoing.id != "" {
		t.Fatal("reset left stale data")
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("archive survived")
	}
	nonce := m.state.ResetLink
	if !deviceID.MatchString(nonce) || run(f.phone[:32], lease)["resetPending"] != true || m.state.ResetLink != nonce {
		t.Fatal("non-idempotent reset")
	}
	if m.command("phone.share", m.user.ID, nil)["error"] == nil || m.command("phone.snapshotOn", f.phone[:32], nil)["error"] == nil {
		t.Fatal("re-enabled")
	}
	for _, op := range []string{"archive", "snapshot-enable", "sync", "push"} {
		f.frame(f.phone, op, "", "412")
	}
	f.frame(f.other, "reset-ack", nonce, "412")
	f.frame(f.phone, "reset-ack", snapshotID(), "412")
	f.frame(f.browser, "reset-ack", nonce, "403")
	if reply := f.frame(f.other, "directory", secondary, "200"); strings.Contains(reply, "reset") || strings.Contains(reply, lease) {
		t.Fatal("reset signal escaped")
	}
	if f.restart()["resetPending"] != true {
		t.Fatal("lost pending state")
	}
	register()
	var response struct {
		ResetLink string
		Devices   []directoryRow
	}
	reply := f.frame(f.phone, "directory", profile, "200")
	if json.Unmarshal([]byte(reply), &response) != nil || response.ResetLink != nonce || len(response.Devices) != 3 || !response.Devices[1].Primary || strings.Contains(reply, lease) {
		t.Fatal("missing reset signal")
	}
	f.frame(f.phone, "reset-ack", nonce, "204")
	if state := current(); state["hasPrimary"] != false || state["resetPending"] != false || state["paired"] != true || len(f.m.state.Members) != 2 {
		t.Fatal("unexpected member removal")
	}
	if !f.m.unlock(make([]byte, 32)) || f.m.user == nil || f.m.user.ID != m.user.ID {
		t.Fatal("independent account removed")
	}
	f.frame(f.phone, "reset-ack", nonce, "403")
	f.m.command("phone.add", "", nil)
	f.m.command("phone.approve", f.frame(f.phone, "request", "", "200"), nil)
	f.frame(f.phone, "confirm", "Phone", "200")
	f.frame(f.phone, "directory", profile, "200")
	f.frame(f.phone, "reset-ack", nonce, "412")
	if run(f.phone[:32], lease)["error"] == nil || current()["hasPrimary"] != true {
		t.Fatal("old confirmation removed replacement pairing")
	}
}

func TestUnlinkAfterInterruptedCleanup(t *testing.T) {
	dir := t.TempDir()
	m := &mailbox{file: filepath.Join(dir, "phone.json")}
	history := "phone-history-" + snapshotID() + ".db"
	for _, name := range []string{history, history + "-shm", history + "-wal", history + "-journal", ".save-1234"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("GL2test"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	keep := []string{"account.v1", "phone-history-other.db", history + ".bak", ".save-5678"}
	for _, name := range keep {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("unrelated"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if m.command("phone.unlink", "", nil)["error"] != nil {
		t.Fatal("unlink failed")
	}
	files, err := os.ReadDir(dir)
	if err != nil || len(files) != len(keep) {
		t.Fatal("stale files retained")
	}
	for _, name := range keep {
		if _, err := os.Stat(filepath.Join(dir, name)); err != nil {
			t.Fatal("unrelated file removed")
		}
	}
}

func TestResetLastPeer(t *testing.T) {
	f := newArchiveFixture(t)
	for _, peer := range []string{f.other, f.browser} {
		f.frame(peer, "unlink", "", "204")
	}
	f.m.command("phone.directory", "", []byte(resetReport(f.host, "mac", false)))
	f.frame(f.phone, "directory", resetReport(f.phone, "android", true), "200")
	lease := f.m.command("phone.status", "", nil)["resetLease"].(string)
	if f.m.command("phone.resetLink", f.phone[:32], []byte(lease))["resetPending"] != true {
		t.Fatal("pending")
	}
	f.frame(f.phone, "reset-ack", f.m.state.ResetLink, "204")
	if r := f.m.command("phone.status", "", nil); r["hasPrimary"] != false || r["paired"] != false || r["resetPending"] != false || r["active"] != false || r["resetLease"] != nil {
		t.Fatal("last peer still linked")
	}
	if _, err := os.Stat(f.file); !os.IsNotExist(err) {
		t.Fatal("pairing retained")
	}
}
