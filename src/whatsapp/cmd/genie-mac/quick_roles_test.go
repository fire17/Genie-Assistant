package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"rsc.io/qr"
)

func TestQuickBrowserDirectoryOnly(t *testing.T) {
	p := personalSetup(t, true)
	m := p.m
	if m.workerCommand(input{Op: "phone.internetBrowserQuick", ID: p.host, Bytes: make([]byte, 32), Text: "personal"})["error"] == nil {
		t.Fatal("browser profile")
	}
	launch := m.command("phone.internetBrowserQuick", p.host, make([]byte, 32))
	if launch["qr"] == nil || m.quick == nil || !m.quick.browser || m.quick.personal || m.quick.extra {
		t.Fatal("browser invitation")
	}
	m.cancelInvitation()
	var token [32]byte
	token[7] = 1
	secret := hex.EncodeToString(token[:])
	image, err := qr.Encode("GENIE-MAC-V3 "+p.host+" "+secret, qr.M)
	if err != nil || !bytes.Equal(m.quickCode(token, false, true, false)["qr"].([]byte), image.PNG()) {
		t.Fatal("browser must scan local text")
	}
	until := m.until
	frame := func(phone, path, body, want string) string {
		t.Helper()
		out := p.m.remote(input{Op: "phone.browserFrame", ID: p.host, JID: phone, Text: path, Bytes: []byte(body)})
		status, text, ok := strings.Cut(string(out["bytes"].([]byte)), "\n")
		if !ok || status != want || status != "200" && text != "" {
			t.Fatalf("%s got %s", path, status)
		}
		return text
	}
	p.call("request", "", "403")
	code := frame(p.phone, "request", "", "200")
	if len(code) != 6 || m.until != until {
		t.Fatal("probe changed deadline")
	}
	body := secret + "\n" + code + "\n0\niPhone"
	p.call("confirm-v3", body, "403")
	frame(strings.Repeat("b", 64), "confirm-v3", body, "403")
	frame(p.phone, "confirm", "iPhone", "403")
	frame(p.phone, "confirm-v3", strings.Replace(body, "\n0\n", "\n1\n", 1), "403")
	frame(p.phone, "confirm-v3", strings.Replace(body, "\n0\n", "\n2\n", 1), "403")
	if m.command("phone.approve", code, nil)["error"] == nil {
		t.Fatal("approval downgrade")
	}
	if frame(p.phone, "confirm-v3", body, "200") != "linked" {
		t.Fatal("browser receipt")
	}
	frame(p.phone, "confirm-v3", body, "403")
	if m.state.DeviceHash != "" || m.state.Account != "" || !m.state.linked() || m.personal.digest != "" {
		t.Fatal("browser inherited primary privileges")
	}
	for _, path := range []string{"personal", "sync", "snapshot", "snapshot-enable", "archive", "relay-pull", "push", "pull", "options", "reset-ack"} {
		frame(p.phone, path, "", "403")
	}
	if m.command("phone.directory", "", []byte(`{"id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","kind":"mac","name":"Mac","services":[]}`))["error"] != nil {
		t.Fatal("host")
	}
	frame(p.phone, "directory", `{"id":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","kind":"android","name":"Forged","services":[]}`, "400")
	frame(p.phone, "directory", `{"id":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","kind":"iphone","name":"iPhone","services":[]}`, "200")
	if m.command("phone.primary", m.state.Members[0].Summary.ID, nil)["error"] == nil {
		t.Fatal("promoted browser")
	}
	status := m.command("phone.status", "", nil)
	raw, _ := json.Marshal(status)
	if status["quickRemainingMs"] != nil || status["quickActive"] != false || bytes.Contains(raw, []byte(secret)) {
		t.Fatal("leaked invitation")
	}
	p.restart()
	if len(p.m.state.Members) != 1 || !p.m.state.Members[0].Browser || !p.m.state.Members[0].DirectoryOnly {
		t.Fatal("role lost on restart")
	}
	p.call("directory", "", "403")
	frame(p.phone, "archive", "", "403")
	if p.m.command("phone.addBrowserQuick", "", nil)["qr"] == nil {
		t.Fatal("missing additional browser QR")
	}
	peer := strings.Repeat("c", 64)
	token[0] = 2
	other := hex.EncodeToString(token[:])
	p.m.quick.verifier = sha256.Sum256([]byte(other))
	digits := frame(peer, "request", "", "200")
	frame(peer, "confirm-v3", secret+"\n"+digits+"\n0\nOther", "403")
	frame(peer, "confirm-v3", other+"\n"+digits+"\n0\nOther", "200")
	if len(p.m.state.Members) != 2 || p.m.state.DeviceHash != "" {
		t.Fatal("browser secondary")
	}
	if p.m.command("phone.addQuick", "", nil)["qr"] == nil {
		t.Fatal("missing native QR")
	}
	alt := *p
	alt.phone = strings.Repeat("f", 64)
	alt.m.quick.verifier = sha256.Sum256([]byte(secret))
	d := alt.call("request", "", "200")
	alt.call("confirm-v3", secret+"\n"+d+"\n1\nExtra", "403")
	alt.call("confirm-v3", secret+"\n"+d+"\n0\nExtra", "200")
	if alt.m.state.DeviceHash != "" || alt.m.changeMember(alt.m.state.Members[2].Summary.ID, true) {
		t.Fatal("secondary promoted without consent")
	}
	alt.call("snapshot-enable", "", "412")
}

func TestQuickNativeSecondary(t *testing.T) {
	p := personalSetup(t, true)
	token := p.quickStart(false)
	p.call("confirm-v3", token+"\n"+p.call("request", "", "200")+"\n0\nFirst", "200")
	primary := p.m.state.DeviceHash
	if p.m.command("phone.addQuick", "", nil)["qr"] == nil {
		t.Fatal("add")
	}
	p.m.cancelInvitation()
	var raw [32]byte
	secret := hex.EncodeToString(raw[:])
	image, err := qr.Encode("genie-mac://connect/v3/"+p.host+"/"+secret+"/extra", qr.M)
	if err != nil || !bytes.Equal(p.m.quickCode(raw, false, false, true)["qr"].([]byte), image.PNG()) {
		t.Fatal("secondary QR")
	}
	p.phone = strings.Repeat("b", 64)
	d := p.call("request", "", "200")
	p.call("confirm-v3", secret+"\n"+d+"\n2\nExtra", "403")
	p.call("confirm-v3", secret+"\n"+d+"\n0\nExtra", "200")
	p.call("personal", "", "412")
	if p.m.state.DeviceHash != primary || len(p.m.state.Members) != 2 {
		t.Fatal("replaced primary")
	}
	if !p.m.changeMember(p.m.state.Members[0].Summary.ID, false) {
		t.Fatal("remove primary")
	}
	p.restart()
	if p.m.changeMember(p.m.state.Members[0].Summary.ID, true) {
		t.Fatal("status-only now primary")
	}
}

func TestQuickLAN(t *testing.T) {
	p := personalSetup(t, true)
	m := p.m
	if m.startLAN("127.0.0.1", true, true)["qr"] == nil || m.state.Internet {
		t.Fatal("LAN")
	}
	m.cancelInvitation()
	var raw [32]byte
	secret := hex.EncodeToString(raw[:])
	image, err := qr.Encode("genie-mac://connect/v3/"+strings.ReplaceAll(m.state.Address, ":", "/")+"/"+hash(m.state.Cert)+"/"+secret, qr.M)
	if err != nil || !bytes.Equal(m.quickCode(raw, true, false, false)["qr"].([]byte), image.PNG()) {
		t.Fatal("LAN QR")
	}
	send := func(path, body string, want int) string {
		t.Helper()
		req := httptest.NewRequest("POST", "https://"+m.state.Address+"/"+path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+p.phone)
		out := httptest.NewRecorder()
		m.ServeHTTP(out, req)
		if out.Code != want {
			t.Fatalf("%s got %d", path, out.Code)
		}
		return out.Body.String()
	}
	d := send("request", "", 200)
	body := secret + "\n" + d + "\n2\nTemporary"
	send("confirm-v3", body+"\n", 403)
	send("confirm-v3", body, 200)
	send("confirm-v3", body, 403)
	if m.state.DeviceHash != "" || !m.state.Members[0].DirectoryOnly || m.command("phone.addBrowserQuick", "", nil)["error"] == nil {
		t.Fatal("wrong LAN role")
	}
}

func TestQuickClock(t *testing.T) {
	p := personalSetup(t, true)
	m := p.m
	launch := m.command("phone.internetBrowserQuick", p.host, make([]byte, 32))
	left := launch["quickRemainingMs"].(int64)
	if left <= 0 || left > 120000 {
		t.Fatal("invalid expiry")
	}
	if n := m.remaining(m.until.Add(-1501 * time.Microsecond)); n != 2 {
		t.Fatalf("%d", n)
	}
	if m.remaining(m.until) != 0 || m.remaining(m.until.Add(time.Second)) != 0 {
		t.Fatal("expired")
	}
	if n := m.command("phone.status", "", nil)["quickRemainingMs"].(int64); n > left || n <= 0 {
		t.Fatal("timer extended")
	}
	m.until = time.Now().Add(-time.Second)
	if m.command("phone.status", "", nil)["quickRemainingMs"] != nil {
		t.Fatal("expired timer")
	}
}
