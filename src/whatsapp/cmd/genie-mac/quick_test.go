package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"rsc.io/qr"
)

func (p *personalPair) quickStart(personal bool) string {
	p.Helper()
	cmd := input{Op: "phone.internetQuick", ID: p.host, Bytes: make([]byte, 32)}
	if personal {
		cmd.Text = "personal"
	}
	reply := p.m.workerCommand(cmd)
	if len(reply) != 2 || reply["quickRemainingMs"].(int64) <= 0 || reply["qr"] == nil || p.m.quick == nil || p.m.command("phone.status", "", nil)["quickActive"] != true {
		p.Fatal("quick invitation unavailable")
	}
	// Substitute a deterministic synthetic QR secret for wire tests.
	token := strings.Repeat("ca", 32)
	p.m.quick.verifier = sha256.Sum256([]byte(token))
	return token
}

func TestQuickCode(t *testing.T) {
	p := personalSetup(t, true)
	p.m.cancelInvitation()
	var raw [32]byte
	for i := range raw {
		raw[i] = byte(i)
	}
	token := hex.EncodeToString(raw[:])
	qrCode, err := qr.Encode("genie-mac://connect/v3/"+p.host+"/"+token, qr.M)
	if err != nil || !bytes.Equal(p.m.quickCode(raw, true, false, false)["qr"].([]byte), qrCode.PNG()) {
		t.Fatal("incorrect QR payload")
	}
	if p.m.quick.verifier != sha256.Sum256([]byte(token)) {
		t.Fatal("wrong QR verifier")
	}
	first := p.m.quick.verifier
	for range 2 {
		if p.m.command("phone.internetQuick", p.host, make([]byte, 32))["qr"] == nil || p.m.quick.verifier == first {
			t.Fatal("QR retry did not rotate the secret")
		}
		first = p.m.quick.verifier
	}
}

func TestQuickReceiver(t *testing.T) {
	p := personalSetup(t, true)
	token := p.quickStart(true)
	alt := *p
	alt.phone = strings.Repeat("b", 64)
	browser := input{Op: "phone.browserFrame", ID: p.host, JID: p.phone, Text: "request"}
	if string(p.m.remote(browser)["bytes"].([]byte)) != "403\n" || p.m.pending != "" {
		t.Fatal("browser seized native challenge")
	}
	p.call("request", token, "403")
	p.call("confirm-v3", token+"\n123456\n1\nTest", "403")
	code := p.call("request", "", "200")
	if len(code) != 6 || code != p.call("request", "", "200") {
		t.Fatal("unstable digits")
	}
	alt.call("request", "", "403")
	body := token + "\n" + code + "\n1\nטלפון"
	alt.call("confirm-v3", body, "403")
	browser.Text, browser.Bytes = "confirm-v3", []byte(body)
	if string(p.m.remote(browser)["bytes"].([]byte)) != "403\n" {
		t.Fatal("browser confirmation")
	}
	for _, op := range []string{"phone.approve", "phone.approvePersonal", "phone.add"} {
		if p.m.command(op, code, nil)["error"] == nil {
			t.Fatal("local approval bypass")
		}
	}
	p.call("confirm", "Test", "403")
	for _, bad := range []string{"", strings.ToUpper(token) + body[len(token):], strings.Repeat("c", 64) + body[len(token):],
		token + "\ninvalid\n1\nTest", token + "\n" + code + "\nTest", token + "\n" + code + "\n3\nTest", token + "\n" + code + "\n1\n",
		token + "\n" + code + "\n1\n\xff", body + "\n", body + "\u202e", body + strings.Repeat("a", 49), body + strings.Repeat("a", 240)} {
		p.call("confirm-v3", bad, "403")
	}
	before := p.m.command("phone.status", "", nil)
	if before["personalReady"] != false || before["paired"] != false || before["pairElapsedMs"] != nil {
		t.Fatal("premature state")
	}
	if p.call("confirm-v3", body, "200") != "linked" {
		t.Fatal("missing receipt")
	}
	p.call("confirm-v3", body, "403")
	p.call("request", "", "412")
	if p.m.command("phone.internetQuick", p.host, make([]byte, 32))["qr"] != nil {
		t.Fatal("replaced a linked Mac")
	}
	r := p.m.command("phone.status", "", nil)
	if r["quickActive"] != false || r["paired"] != true || r["personalPending"] != true || r["profile"] != "טלפון" ||
		r["pairElapsedMs"].(int64) < 0 || p.m.quick != nil || p.m.pending != "" {
		t.Fatal("bad state after commit")
	}
	p.call("personal", p.id+"\n"+p.name, "204")
	p.call("snapshot", "", "412")
	data, err := os.ReadFile(p.m.file)
	status, _ := json.Marshal(r)
	if err != nil || bytes.Contains(data, []byte(token)) || bytes.Contains(status, []byte(token)) {
		t.Fatal("secret exposure")
	}
	p.restart()
	if r := p.m.command("phone.status", "", nil); r["paired"] != true || r["pairElapsedMs"] != nil || r["quickActive"] != false || r["sharing"] != true {
		t.Fatal("restore")
	}
	p.call("confirm-v3", body, "403")
	if p.m.command("phone.add", "", nil)["qr"] == nil || p.m.quick != nil {
		t.Fatal("missing secondary invitation")
	}
	alt.m = p.m
	digits := alt.call("request", "", "200")
	alt.call("confirm-v3", token+"\n"+digits+"\n1\nTest", "403")
	p.m.command("phone.approve", digits, nil)
	alt.call("confirm", "Test", "200")
}

func TestQuickNoImplicitProfile(t *testing.T) {
	for _, mode := range []string{"phone-declined", "mac-declined", "locked", "existing", "created-after-scan"} {
		t.Run(mode, func(t *testing.T) {
			p := personalSetup(t, mode != "locked")
			create := func() {
				if !p.m.commit(account{p.id, 1, map[string]string{"name": "Previous"}, map[string]uint64{"name": 1}}) {
					t.Fatal("existing profile fixture")
				}
			}
			if mode == "existing" {
				create()
			}
			token := p.quickStart(mode != "mac-declined")
			code := p.call("request", "", "200")
			if mode == "created-after-scan" {
				create()
			}
			flag := "1"
			if mode == "phone-declined" {
				flag = "0"
			}
			p.call("confirm-v3", token+"\n"+code+"\n"+flag+"\nLabel", "200")
			p.call("personal", "", "412")
			if p.m.shared() || p.m.user != nil && p.m.user.Fields["name"] != "Previous" {
				t.Fatal("unapproved enrollment")
			}
		})
	}
}

func TestQuickInvalidation(t *testing.T) {
	for _, mode := range []string{"cancel", "rotate", "v2", "expired"} {
		t.Run(mode, func(t *testing.T) {
			p := personalSetup(t, true)
			token := p.quickStart(true)
			digits := p.call("request", "", "200")
			switch mode {
			case "cancel":
				p.m.command("phone.cancel", "", nil)
			case "rotate", "v2":
				op := "phone.internetQuick"
				if mode == "v2" {
					op = "phone.internet"
				}
				p.m.command(op, p.host, make([]byte, 32))
				if p.m.pending != "" || p.m.code != "" {
					t.Fatal("stale candidate")
				}
				digits = p.call("request", "", "200")
			case "expired":
				p.m.until = time.Now().Add(-time.Second)
			}
			p.call("confirm-v3", token+"\n"+digits+"\n1\nPhone", "403")
			if p.m.state.linked() || p.m.command("phone.status", "", nil)["quickActive"] != (mode == "rotate") {
				t.Fatal("wrong invitation state")
			}
		})
	}
}

func TestQuickSingleUse(t *testing.T) {
	p := personalSetup(t, true)
	token := p.quickStart(false)
	in := input{Op: "phone.frame", ID: p.host, JID: p.phone, Text: "confirm-v3", Bytes: []byte(token + "\n" + p.call("request", "", "200") + "\n0\nPhone")}
	var group sync.WaitGroup
	results := make(chan string, 8)
	for range cap(results) {
		group.Go(func() { results <- string(p.m.remote(in)["bytes"].([]byte)) })
	}
	group.Wait()
	close(results)
	successes := 0
	for status := range results {
		if status == "200\nlinked" {
			successes++
		} else if status != "403\n" {
			t.Fatal("unexpected replay status")
		}
	}
	if successes != 1 || len(p.m.state.Members) != 1 {
		t.Fatal("not single use")
	}
}
