package main

import (
	"bufio"
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/jpeg"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	wa "genie/whatsapp"
)

func (m *mailbox) command(op, id string, data []byte) dict {
	return m.workerCommand(input{Op: op, ID: id, Bytes: data})
}

func TestNativeRoutes(t *testing.T) {
	e := wa.OpenMac(t.TempDir())
	defer e.Close()
	for _, op := range []string{"state", "phone.status", "dial", "sendReadReceipt", "photo", "eval", "qr"} {
		v := provider(e, input{Op: op})
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		var r dict
		if json.Unmarshal(b, &r) != nil {
			t.Fatal("invalid response")
		}
		if op == "state" {
			if r["phase"] != "idle" || r["linked"] != false {
				t.Fatal("initial state")
			}
		} else if r["error"] == nil {
			t.Fatal("unexpected success", op)
		}
	}
}
func TestExpiration(t *testing.T) {
	m := &mailbox{file: filepath.Join(t.TempDir(), "phone.json")}
	if !m.guardLink(make([]byte, 32)) || m.start("127.0.0.1")["qr"] == nil {
		t.Fatal("failed to start")
	}
	defer m.stop()
	m.until = time.Now().Add(-time.Second)
	m.pending = "stale"
	m.code = "111111"
	if m.command("phone.approve", m.code, nil)["error"] == nil {
		t.Fatal("expired link")
	}
	m.outgoing = photo{data: []byte{1}, expires: m.until, id: "stale"}
	if m.command("phone.status", "", nil)["queued"] != false || m.outgoing.data != nil {
		t.Fatal("expired bytes")
	}
}
func TestPhoneTransport(t *testing.T) {
	if os.Getenv("GENIE_MAC_INTEROP") != "1" {
		t.Skip("set GENIE_MAC_INTEROP=1 for JDK 17 test")
	}
	temp := t.TempDir()
	// Use exactly one loopback address in the test copy. The shipped client
	// accepts only private LAN addresses. The test never exposes a LAN port.
	source, err := os.ReadFile("../../../../android/app/MacWire.java")
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(temp, "MacWire.java")
	source = bytes.Replace(source, []byte("!InetAddress.getByAddress(raw).isSiteLocalAddress()"), []byte("!host.equals(\"127.0.0.1\")"), 1)
	if os.WriteFile(file, source, 0600) != nil {
		t.Fatal("write test")
	}
	if out, e := exec.Command("javac", "--release", "8", "-encoding", "UTF-8", "-d", temp, file, "../../../../macos/Genie/tests/MacWireTest.java").CombinedOutput(); e != nil {
		t.Fatalf("javac %v %s", e, out)
	}
	m := &mailbox{file: filepath.Join(temp, "phone.json")}
	if !m.guardLink(make([]byte, 32)) || m.start("127.0.0.1")["qr"] == nil {
		t.Fatal("start")
	}
	defer func() { m.mu.Lock(); m.stop(); m.mu.Unlock() }()
	c := exec.Command("java", "-cp", temp, "io.akeyo.genie.qa.MacWireTest")
	writer, _ := c.StdinPipe()
	reader, _ := c.StdoutPipe()
	c.Stderr = os.Stderr
	if e := c.Start(); e != nil {
		t.Fatal(e)
	}
	defer c.Process.Kill()
	lines := bufio.NewScanner(reader)
	fmt.Fprintln(writer, "genie-mac://connect/v1/"+strings.ReplaceAll(m.state.Address, ":", "/")+"/"+hash(m.state.Cert))
	if !lines.Scan() {
		t.Fatal("challenge")
	}
	code := lines.Text()
	if len(code) != 6 || m.command("phone.approve", "wrong", nil)["error"] == nil || m.command("phone.approve", code, nil)["approved"] != true {
		t.Fatal("approval")
	}
	fmt.Fprintln(writer, "approve")
	if !lines.Scan() || lines.Text() != "linked" {
		t.Fatal("confirmation")
	}
	if !lines.Scan() || lines.Text() != "private" {
		t.Fatal("pairing alone grants no access")
	}
	host := []byte(`{"id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","kind":"mac","name":"Mac","services":[]}`)
	if m.command("phone.directory", "", host)["error"] != nil || m.command("phone.add", "", nil)["qr"] == nil {
		t.Fatal("additional LAN code")
	}
	fmt.Fprintln(writer, "add")
	if !lines.Scan() || m.command("phone.approve", lines.Text(), nil)["approved"] != true {
		t.Fatal("second challenge")
	}
	fmt.Fprintln(writer, "approve")
	if !lines.Scan() || lines.Text() != "directory" {
		t.Fatal("second phone directory")
	}
	if m.command("phone.unlock", "", make([]byte, 32))["error"] != nil || m.command("phone.create", "", []byte("sample"))["error"] != nil {
		t.Fatal("create")
	}
	if m.command("phone.share", m.user.ID, nil)["sharing"] != true {
		t.Fatal("grant")
	}
	fmt.Fprintln(writer, m.user.ID)
	if !lines.Scan() || lines.Text() != "updated" {
		t.Fatal("account exchange")
	}
	if m.command("phone.status", "", nil)["genieProfile"].(*account).Fields["main.sms"] != "1" {
		t.Fatal("phone write")
	}
	if m.command("phone.pause", "", nil)["sharing"] != false {
		t.Fatal("pause")
	}
	var b bytes.Buffer
	jpeg.Encode(&b, image.NewRGBA(image.Rect(0, 0, 24, 22)), nil)
	status := m.command("phone.send", "", b.Bytes())
	if status["queued"] != true || status["profile"] != "דוגמה" {
		t.Fatal("profile and push")
	}
	fmt.Fprintln(writer, base64.StdEncoding.EncodeToString(b.Bytes()))
	if !lines.Scan() || lines.Text() != "received" {
		t.Fatal("duplicate and ack checks")
	}
	status = m.command("phone.status", "", nil)
	id := status["incoming"].(string)
	if id == "" || status["queued"] != false || !bytes.Equal(m.command("phone.receive", id, nil)["bytes"].([]byte), b.Bytes()) || m.command("phone.receive", id, nil)["error"] == nil {
		t.Fatal("single consume")
	}
	m.mu.Lock()
	m.stop()
	m.linkKey = nil
	blob, err := os.ReadFile(m.file)
	if err != nil || bytes.Contains(blob, []byte("דוגמה")) || m.guardLink(bytes.Repeat([]byte{71}, 32)) || !m.guardLink(make([]byte, 32)) {
		m.mu.Unlock()
		t.Fatal("device vault")
	}
	m.mu.Unlock()
	fmt.Fprintln(writer, "resume")
	if err := c.Wait(); err != nil {
		t.Fatal(err)
	}
	if m.command("phone.status", "", nil)["paired"] != false {
		t.Fatal("revoke")
	}
}

// Keep the original listener bound to model a saved LAN address temporarily
// unavailable at boot. A retry must reopen the same identity without a QR.
func TestRetrySavedLAN(t *testing.T) {
	key := make([]byte, 32)
	original := &mailbox{file: filepath.Join(t.TempDir(), "phone.json")}
	if !original.guardLink(key) || original.start("127.0.0.1")["qr"] == nil {
		t.Fatal("start")
	}
	defer original.stop()
	p := original.state
	p.DeviceHash = strings.Repeat("b", 64)
	p.Members = []member{newMember(p.DeviceHash, "Phone", 0)}
	if err := original.save(p); err != nil {
		t.Fatal(err)
	}
	restored := &mailbox{file: original.file}
	defer restored.stop()
	state := restored.command("phone.guard", "", key)
	if state["paired"] != true || state["active"] != false {
		t.Fatal("expected dormant pair")
	}
	if restored.command("phone.retry", "", nil)["error"] == nil {
		t.Fatal("claimed busy listener")
	}
	original.stop()
	for i := 0; i < 2; i++ {
		v := restored.command("phone.retry", "", nil)
		if v["paired"] != true || v["active"] != true || v["adding"] != false || v["sharing"] != false ||
			restored.state.Address != p.Address || restored.state.DeviceHash != p.DeviceHash || !bytes.Equal(restored.state.Cert, p.Cert) {
			t.Fatal("retry did not preserve the exact link")
		}
	}
}

func TestMacSessionRoutes(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "empty")
	e := wa.OpenMac(dir)
	defer e.Close()
	for _, phase := range []string{"up", "down", "wake"} {
		v := provider(e, input{Op: "network", Phase: phase})
		if b, _ := json.Marshal(v); string(b) != "{}" {
			t.Fatal("invalid network response")
		}
	}
	for _, bad := range []input{{Op: "network", Phase: "other"}, {Op: "self"}, {Op: "sendSelf", Text: "unpaired"}, {Op: "self", JID: "15550100001@s.whatsapp.net"}, {Op: "sendSelf", Phone: "+15550100001"}} {
		b, _ := json.Marshal(provider(e, bad))
		var reply dict
		if json.Unmarshal(b, &reply) != nil || reply["error"] == nil {
			t.Fatal("unavailable command succeeded")
		}
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatal("signal or lookup created a store")
	}
}
