package main

import (
	"strings"
	"testing"
	"time"
)

func TestLocalRequestOnly(t *testing.T) {
	f := openRelay(t)
	f.frame(f.phone, "reply-setup", "", "204")
	// A local request can wait for a brief interruption of the same link.
	f.m.lastSeen = time.Time{}
	cmd := input{Op: "phone.requestReplies", ID: f.grant, Phase: f.m.archive.state.Epoch}
	for _, alter := range []func(*input){
		func(i *input) { i.ID = snapshotID() },
		func(i *input) { i.Phase = snapshotID() },
		func(i *input) { i.Text = "unrequested" },
		func(i *input) { i.JID = "unexpected" },
		func(i *input) { i.Transfer = "unexpected" },
	} {
		bad := cmd
		alter(&bad)
		if f.m.workerCommand(bad)["error"] == nil {
			t.Fatal("stale request")
		}
	}
	if f.m.workerCommand(cmd)["replySetup"] != "requested" {
		t.Fatal("no setup")
	}
	if f.m.workerCommand(cmd)["error"] == nil {
		t.Fatal("duplicate")
	}
	f.frame(f.other, "reply-setup", "", "412")
	f.frame(f.browser, "reply-setup", "", "403")
	f.frame(f.phone, "reply-setup", "text", "403")
	x := f.frame(f.phone, "reply-setup", "", "200")
	if len(x) != 65 || !strings.HasPrefix(x, f.grant+"\n") || !deviceID.MatchString(x[33:]) {
		t.Fatal("bad offer")
	}
	f.frame(f.phone, "reply-setup", "", "204")
	if s := f.status(); s["relayReady"] != false || s["replySetup"] != "phone" || s["relayNonce"] != nil {
		t.Fatal("request escalated")
	}
	f.m.setup.started = time.Now().Add(-2 * time.Minute)
	if f.status()["replySetup"] != nil {
		t.Fatal("expired")
	}
	f.m.workerCommand(cmd)
	f.m.state.SnapshotGrant = snapshotID()
	f.frame(f.phone, "reply-setup", "", "204")
	if f.status()["replySetup"] != nil {
		t.Fatal("stale")
	}
}
