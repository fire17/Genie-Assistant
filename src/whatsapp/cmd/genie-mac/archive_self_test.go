package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestArchiveSelfProof(t *testing.T) {
	f := openRelay(t)
	if f.frame(f.phone, "archive", archiveSelfProbe, "200") != f.grant {
		t.Fatal("self feature probe")
	}
	personal := false
	header := fixtureChat(f.room, 1, 0)
	header.IsSelf = true
	header.Group = &personal
	packet := f.packet(snapshotID(), 0, true, "append", header)
	for _, pair := range [][2]string{{`"group":false`, `"group":true`}, {`"isSelf":true`, `"isSelf":false`}, {`"isSelf":true`, `"isSelf":null`}, {f.room, "not-a-hash"}} {
		f.frame(f.phone, "archive", strings.Replace(packet, pair[0], pair[1], 1), "400")
	}
	cmd := f.offer()
	cmd.Before = "self"
	if f.m.workerCommand(cmd)["error"] == nil {
		t.Fatal("accepted forged self")
	}
	before := f.status()["archiveListRev"]
	f.frame(f.phone, "archive", packet, "204")
	if before == f.status()["archiveListRev"] || !f.read(input{Op: "phone.archiveList"}).Chats[0].IsSelf || !f.read(input{Op: "phone.archiveThread", JID: f.room}).Chats[0].IsSelf {
		t.Fatal("missing marker on existing thread")
	}
	for _, q := range []string{"Note to self", "פתק לעצמי", "You", "אני"} {
		result := f.read(input{Op: "phone.archiveList", Text: q})
		if len(result.Chats) != 1 || !result.Chats[0].IsSelf {
			t.Fatal("missing self search")
		}
	}
	cmd = f.offer()
	if f.m.workerCommand(cmd)["error"] == nil {
		t.Fatal("guard removed")
	}
	cmd.Before = "self"
	if f.m.workerCommand(cmd)["relayState"] != "queued" {
		t.Fatal("verified relay")
	}
	var body dict
	if json.Unmarshal([]byte(f.frame(f.phone, "relay-pull", f.proof, "200")), &body) != nil || body["selfOnly"] != true || body["chat"] != f.room {
		t.Fatal("recipient guard not delivered")
	}
	f.frame(f.phone, "relay-result", f.proof+"\n"+cmd.Transfer+"\nfailed", "204")
	cmd = f.offer()
	cmd.Before = "self"
	if f.m.workerCommand(cmd)["relayState"] != "queued" {
		t.Fatal("new explicit user gesture")
	}
	header.IsSelf = false
	f.frame(f.phone, "archive", f.packet(snapshotID(), 0, true, "append", header), "204")
	f.frame(f.phone, "relay-pull", f.proof, "204")
	if f.status()["relayState"] != "failed" {
		t.Fatal("changed self row")
	}
}
