package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

type relayFixture struct {
	*archiveFixture
	proof, room string
}

func openRelay(t *testing.T) *relayFixture {
	f := newArchiveFixture(t)
	r := &relayFixture{f, f.grant + "\n" + strings.Repeat("e", 64), strings.Repeat("1", 64)}
	f.frame(f.phone, "archive", f.packet(snapshotID(), 0, true, "reset", fixtureChat(r.room, 1, 2)), "204")
	return r
}

func (f *relayFixture) status() dict { return f.m.command("phone.status", "", nil) }

func (f *relayFixture) offer() input {
	f.Helper()
	f.frame(f.phone, "relay-pull", f.proof, "204")
	r := f.status()
	nonce, _ := r["relayNonce"].(string)
	if r["relayReady"] != true || !deviceID.MatchString(nonce) {
		f.Fatal("not ready")
	}
	return input{Op: "phone.relaySend", ID: f.room, Transfer: nonce, Phase: f.grant, Text: "שלום\nHello 🐈 & <test>"}
}

func (f *relayFixture) queue() input {
	f.Helper()
	cmd := f.offer()
	s := f.m.workerCommand(cmd)
	out, _ := json.Marshal(s)
	if s["relayReady"] != false || s["relayID"] != cmd.Transfer || s["relayChat"] != f.room || s["relayState"] != "queued" || s["relayNonce"] != nil || bytes.Contains(out, []byte("Hello")) {
		f.Fatal("queued status or content disclosure")
	}
	return cmd
}

func (f *relayFixture) consume(cmd input) {
	f.Helper()
	raw := f.frame(f.phone, "relay-pull", f.proof, "200")
	var data dict
	if json.Unmarshal([]byte(raw), &data) != nil || len(data) != 5 || data["v"] != float64(1) ||
		data["id"] != cmd.Transfer || data["chat"] != cmd.ID || data["text"] != cmd.Text ||
		data["ttlMs"].(float64) <= 0 || data["ttlMs"].(float64) > 10000 {
		f.Fatal("invalid handoff envelope")
	}
	if f.status()["relayState"] != "handed" || f.m.relay.text != "" || f.m.relay.timer != nil {
		f.Fatal("retained text")
	}
}

func TestRelayOnce(t *testing.T) {
	f := openRelay(t)
	if f.status()["relayReady"] != false || f.status()["relayNonce"] != nil {
		t.Fatal("read permission became write")
	}
	f.frame(f.browser, "relay-pull", f.proof, "403")
	f.frame(f.other, "relay-pull", f.proof, "412")
	f.frame(f.phone, "phone.relaySend", "", "403")
	f.frame(f.phone, "relay-pull", snapshotID()+f.proof[32:], "412")
	f.frame(f.phone, "relay-pull", f.proof+"\n", "400")
	cmd := f.queue()
	result := f.proof + "\n" + cmd.Transfer + "\nsent"
	f.frame(f.phone, "relay-result", result, "412")
	f.frame(f.other, "relay-pull", f.proof, "412")
	f.frame(f.browser, "relay-pull", f.proof, "403")
	f.frame(f.other, "relay-stop", "", "412")
	if f.m.workerCommand(cmd)["error"] == nil {
		t.Fatal("double click")
	}
	f.consume(cmd)
	f.frame(f.phone, "relay-pull", f.proof, "204")
	f.frame(f.phone, "relay-result", f.proof+"\n"+snapshotID()+"\nsent", "412")
	f.frame(f.phone, "relay-result", result+"!", "400")
	f.frame(f.other, "relay-result", result, "412")
	f.frame(f.phone, "relay-result", result, "204")
	f.frame(f.phone, "relay-result", result, "204")
	f.frame(f.phone, "relay-result", f.proof+"\n"+cmd.Transfer+"\nfailed", "412")
	s := f.status()
	if s["relayState"] != "sent" || s["relayNonce"] == cmd.Transfer || s["relayReady"] != true || f.m.workerCommand(cmd)["error"] == nil {
		t.Fatal("stale action reusable")
	}
	next := f.queue()
	f.frame(f.phone, "relay-result", result, "412")
	f.consume(next)
	f.frame(f.phone, "relay-result", f.proof+"\n"+next.Transfer+"\nfailed", "204")
	if f.status()["relayState"] != "failed" {
		t.Fatal("failure not reflected")
	}
	if f.m.workerCommand(cmd)["error"] == nil {
		t.Fatal("late stale send")
	}
}

func TestRelayInput(t *testing.T) {
	f := openRelay(t)
	cmd := f.offer()
	for _, mutate := range []func(*input){
		func(c *input) { c.ID = "chat" }, func(c *input) { c.ID = strings.Repeat("3", 64) }, func(c *input) { c.JID = "override" },
		func(c *input) { c.Transfer = snapshotID() }, func(c *input) { c.Phase = snapshotID() }, func(c *input) { c.Transfer = "" },
		func(c *input) { c.Text = " " }, func(c *input) { c.Text = "\xff" }, func(c *input) { c.Text = "test\x00" },
		func(c *input) { c.Text = strings.Repeat("א", 2049) },
	} {
		bad := cmd
		mutate(&bad)
		if f.m.workerCommand(bad)["error"] == nil {
			t.Fatal("invalid local command")
		}
	}
	f.frame(f.phone, "relay-pull", f.proof, "204")
	cmd.Text = strings.Repeat("<", 4096)
	if f.m.workerCommand(cmd)["relayState"] != "queued" {
		t.Fatal("valid text rejected")
	}
	f.consume(cmd)
}

func TestRelayExpiryAndRevocation(t *testing.T) {
	for _, mode := range []string{"stop", "stale", "clock", "expired", "owner", "reset", "revoke", "replace", "restart", "unlink", "lost", "stopAfterPull"} {
		t.Run(mode, func(t *testing.T) {
			f := openRelay(t)
			cmd := f.queue()
			switch mode {
			case "stop":
				f.frame(f.phone, "relay-stop", "", "204")
			case "stale":
				f.m.relay.lastPull = time.Now().Add(-relayPresence)
			case "clock":
				f.m.relay.lastPull = time.Now().Add(time.Second)
			case "expired":
				f.m.relay.since = time.Now().Add(-relayLifetime)
			case "owner":
				f.frame(f.phone, "relay-pull", f.grant+"\n"+strings.Repeat("b", 64), "412")
			case "reset":
				f.m.resetLease = snapshotID()
				if !f.m.resetPrimary(f.m.state.androidID(), f.m.resetLease) {
					t.Fatal("reset")
				}
			case "revoke":
				f.frame(f.phone, "snapshot-stop", "", "204")
			case "replace":
				f.frame(f.phone, "archive", f.packet(snapshotID(), 0, true, "reset", fixtureChat(f.room, 1, 2)), "204")
			case "restart":
				f.restart()
			case "unlink":
				f.m.command("phone.unlink", "", nil)
			case "lost", "stopAfterPull":
				f.consume(cmd)
				if mode == "lost" {
					f.m.relay.since = time.Now().Add(-relayResultWait)
				} else {
					f.frame(f.phone, "relay-stop", "", "204")
				}
				if f.status()["relayState"] != "unknown" {
					t.Fatal("claimed outcome without result")
				}
			}
			outcome := "204"
			if mode == "revoke" || mode == "reset" {
				outcome = "412"
			}
			if mode == "unlink" {
				outcome = "403"
			}
			f.frame(f.phone, "relay-pull", f.proof, outcome)
			if f.m.workerCommand(cmd)["error"] == nil || f.m.relay.text != "" || f.m.relay.timer != nil {
				t.Fatal("stale send or retained content")
			}
			data, _ := os.ReadFile(f.file)
			if bytes.Contains(data, []byte("Hello")) {
				t.Fatal("persisted text")
			}
		})
	}
}

func TestRelayStopWhileReading(t *testing.T) {
	f := openRelay(t)
	cmd := f.queue()
	read, write := io.Pipe()
	defer read.Close()
	req := httptest.NewRequest("POST", "https://device.invalid/relay-pull", read)
	req.ContentLength = int64(len(f.proof))
	res := httptest.NewRecorder()
	var wg sync.WaitGroup
	wg.Go(func() {
		f.m.mu.Lock()
		defer f.m.mu.Unlock()
		f.m.exchange(res, req, hash([]byte(f.phone)), false)
	})
	_, _ = io.WriteString(write, f.proof[:1])
	f.frame(f.phone, "relay-stop", "", "204")
	_, _ = io.WriteString(write, f.proof[1:])
	write.Close()
	wg.Wait()
	// Android permanently clears a rejected (412) grant. A stale poll of
	// the same active grant is a conflict and must leave no send available.
	if res.Code != 409 || res.Body.Len() != 0 || f.status()["relayReady"] != false ||
		f.status()["relayState"] != "failed" || f.m.relay.text != "" || f.m.relay.nonce != "" {
		t.Fatal("stale poll revived consent or revoked pairing")
	}
	f.frame(f.phone, "relay-pull", f.proof, "204")
	if f.status()["relayReady"] != true || f.m.workerCommand(cmd)["error"] == nil {
		t.Fatal("could not resume safely or old send replayed")
	}
}

func TestRelayConcurrentPull(t *testing.T) {
	f := openRelay(t)
	f.queue()
	var wg sync.WaitGroup
	out := make(chan string, 8)
	for range cap(out) {
		wg.Go(func() {
			v := f.m.remote(input{Op: "phone.frame", ID: f.host, JID: f.phone, Text: "relay-pull", Bytes: []byte(f.proof)})
			out <- string(v["bytes"].([]byte))
		})
	}
	wg.Wait()
	close(out)
	handed := 0
	for status := range out {
		if strings.HasPrefix(status, "200\n") {
			handed++
		} else if status != "204\n" {
			t.Fatal("unexpected concurrent result")
		}
	}
	if handed != 1 {
		t.Fatal("concurrent duplicate")
	}
}
