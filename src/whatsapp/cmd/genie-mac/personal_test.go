package main

import (
	"bytes"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type personalPair struct {
	*testing.T
	m                     *mailbox
	host, phone, id, name string
}

func personalSetup(t *testing.T, unlock bool) *personalPair {
	m := &mailbox{file: filepath.Join(t.TempDir(), "phone.json")}
	p := &personalPair{t, m, strings.Repeat("d", 64), strings.Repeat("a", 64), strings.Repeat("e", 32), "שם"}
	t.Cleanup(func() { p.m.stop() })
	key := make([]byte, 32)
	if !m.guardLink(key) || unlock && !m.unlock(key) || m.command("phone.internet", p.host, key)["qr"] == nil {
		t.Fatal("setup")
	}
	return p
}
func (p *personalPair) call(path, body, want string) string {
	p.Helper()
	result := p.m.remote(input{ID: p.host, JID: p.phone, Text: path, Op: "phone.frame", Bytes: []byte(body)})
	status, text, ok := strings.Cut(string(result["bytes"].([]byte)), "\n")
	if !ok || status != want || status != "200" && text != "" {
		p.Fatalf("%s got %s, want %s", path, status, want)
	}
	return text
}
func (p *personalPair) pair(action string, ready, pending bool) {
	p.Helper()
	digits := p.call("request", "", "200")
	if r := p.m.command("phone.status", "", nil); r["personalReady"] != ready || r["personalPending"] != false {
		p.Fatal("eligibility before confirmation")
	}
	if p.m.command(action, "bad-code", nil)["error"] == nil {
		p.Fatal("invalid approval")
	}
	if r := p.m.command(action, digits, nil); r["approved"] != true || r["personalPending"] != pending {
		p.Fatal("approval")
	}
	for _, replay := range []string{"phone.approve", "phone.approvePersonal"} {
		if r := p.m.command(replay, digits, nil); r["personalPending"] != pending {
			p.Fatal("approval changed on replay")
		}
	}
	p.call("confirm", "Test", "200")
	if r := p.m.command("phone.status", "", nil); r["personalReady"] != false || r["personalPending"] != pending || r["sharing"] != false {
		p.Fatal("eligibility after confirmation")
	}
}
func (p *personalPair) restart() {
	p.Helper()
	p.m.stop()
	p.m = &mailbox{file: p.m.file}
	key := make([]byte, 32)
	if !p.m.guardLink(key) || !p.m.unlock(key) {
		p.Fatal("restore")
	}
}

func TestPersonalPairing(t *testing.T) {
	p := personalSetup(t, true)
	body := p.id + "\n" + p.name
	p.call("personal", body, "403")
	p.pair("phone.approvePersonal", true, true)
	p.call("personal", "", "204")
	p.call("sync", "", "412")
	p.call("snapshot", "", "412")
	p.call("personal", p.id+"\n\u202ehidden", "400")
	p.call("personal", body, "204")
	p.call("personal", "", "412")
	p.call("personal", strings.Repeat("f", 32)+"\nOther", "412")
	p.call("snapshot", "", "412")
	state := p.m.command("phone.status", "", nil)
	if state["sharing"] != true || state["organize"] != false || state["personalPending"] != false || p.m.user.ID != p.id || p.m.user.Fields["name"] != p.name {
		t.Fatal("profile")
	}
	if p.call("options", "", "200") != "basic" {
		t.Fatal("unapproved per-chat authorization")
	}
	edit := fmt.Sprintf(`{"id":"%s","base":0,"set":{"main.sms":"1","unified":"0"},"owners":"|"}`, p.id)
	p.call("inbox", edit, "412")
	p.call("sync", strings.Replace(edit, "main.sms", "row:archive:telegram:1:tg.1.-4", 1), "412")
	p.call("sync", strings.Replace(edit, p.id, strings.Repeat("c", 32), 1), "400")
	p.call("sync", edit, "200")
	if p.m.user.Fields["main.sms"] != "1" {
		t.Fatal("first layout")
	}
	for _, path := range []string{p.m.accountFile(), p.m.file} {
		b, err := os.ReadFile(path)
		if err != nil || bytes.Contains(b, []byte(p.id)) || bytes.Contains(b, []byte("main.sms")) {
			t.Fatal("profile data in clear")
		}
	}
	p.restart()
	if !p.m.shared() || p.m.state.Organize || p.m.user.ID != p.id {
		t.Fatal("restart")
	}
	p.m.command("phone.organize", p.id, nil)
	p.call("inbox", edit, "200")
	p.m.command("phone.basic", p.id, nil)
	p.call("personal", body, "412")
	p.call("inbox", edit, "412")
	p.m.command("phone.pause", "", nil)
	p.restart()
	p.call("personal", body, "412")
	p.call("sync", "", "412")
	p.m.command("phone.unlink", "", nil)
	if p.m.command("phone.internet", p.host, make([]byte, 32))["qr"] == nil {
		t.Fatal("new QR")
	}
	p.pair("phone.approvePersonal", false, false)
	p.call("personal", body, "412")
	if p.m.user.Fields["main.sms"] != "1" || p.m.shared() {
		t.Fatal("overrode paused account")
	}
}
func TestPersonalIsolation(t *testing.T) {
	for _, mode := range []string{"ordinary", "key unavailable", "restart", "pause", "expiry", "text only", "other account", "conflict", "cancel", "additional"} {
		t.Run(mode, func(t *testing.T) {
			p := personalSetup(t, mode != "key unavailable")
			body := p.id + "\n" + p.name
			ready := mode != "other account"
			if !ready && !p.m.create([]byte("Local")) {
				t.Fatal("create")
			}
			ordinary := mode == "ordinary" || mode == "text only"
			if ordinary {
				p.pair("phone.approve", true, false)
			} else {
				p.pair("phone.approvePersonal", ready, mode != "key unavailable" && ready)
			}
			switch mode {
			case "other account":
				if p.m.user.ID == p.id {
					t.Fatal("fixture collision")
				}
			case "restart":
				p.restart()
			case "pause":
				p.m.command("phone.pause", "", nil)
			case "expiry":
				p.m.personal.until = time.Now().Add(-time.Minute)
			case "text only":
				p.call("snapshot-enable", "", "200")
			case "conflict":
				p.call("offer", strings.Repeat("c", 32)+"\nAnother", "204")
				p.call("personal", body, "409")
				if p.m.user != nil {
					t.Fatal("unrelated offer accepted")
				}
				return
			case "additional":
				p.m.command("phone.add", "", nil)
				p.phone = strings.Repeat("f", 64)
				p.pair("phone.approvePersonal", false, false)
			case "cancel":
				p.m.command("phone.cancel", "", nil)
			}
			p.call("personal", "", "412")
			p.call("personal", body, "412")
			if p.m.shared() || p.m.state.Organize || ready && p.m.user != nil {
				t.Fatal("unexpected grant")
			}
		})
	}
}

func TestPersonalBrowserBlocked(t *testing.T) {
	p := personalSetup(t, true)
	packet := func(path string) string {
		result := p.m.remote(input{Op: "phone.browserFrame", ID: p.host, JID: p.phone, Text: path})
		return string(result["bytes"].([]byte))
	}
	code := strings.TrimPrefix(packet("request"), "200\n")
	if p.m.command("phone.status", "", nil)["personalReady"] != false || p.m.command("phone.approvePersonal", code, nil)["personalPending"] != false || packet("personal") != "403\n" {
		t.Fatal("browser elevation")
	}
}

func TestPersonalCancelDuringLANUpload(t *testing.T) {
	device := make([]byte, 32)
	m := &mailbox{file: filepath.Join(t.TempDir(), "phone.json"), server: &http.Server{}}
	defer m.stop()
	if !m.guardLink(device) || !m.unlock(device) {
		t.Fatal("guard")
	}
	m.state = pairing{Address: "127.0.0.1:1234"}
	m.until = time.Now().Add(time.Minute)
	post := func(path string, body io.Reader, n int) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "https://127.0.0.1:1234/"+path, body)
		r.Header.Set("Authorization", "Bearer "+hex.EncodeToString(device))
		r.ContentLength = int64(n)
		w := httptest.NewRecorder()
		m.ServeHTTP(w, r)
		return w
	}
	code := post("request", nil, 0).Body.String()
	m.command("phone.approvePersonal", code, nil)
	if post("confirm", strings.NewReader("Test"), 4).Code != 200 || post("personal", nil, 0).Code != 204 {
		t.Fatal("confirm")
	}
	reader, writer := io.Pipe()
	defer reader.Close()
	defer writer.Close()
	raw := strings.Repeat("a", 32) + "\nLocal"
	done := make(chan int, 1)
	go func() { done <- post("personal", reader, len(raw)).Code }()
	if _, err := io.WriteString(writer, raw[:1]); err != nil {
		t.Fatal(err)
	}
	m.command("phone.pause", "", nil)
	io.WriteString(writer, raw[1:])
	writer.Close()
	if <-done != 412 || m.shared() || m.user != nil {
		t.Fatal("inflight cancel")
	}
}
