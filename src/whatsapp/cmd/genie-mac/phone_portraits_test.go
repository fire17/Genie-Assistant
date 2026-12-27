package main

import (
	"bytes"
	"encoding/json"
	"image"
	"image/jpeg"
	"strings"
	"testing"
	"time"
)

func TestPortraitDelivery(t *testing.T) {
	f := openPhotos(t)
	f.frame(f.phone, "archive", archivePortraitProbe, "200")
	cmd := input{Op: "phone.portraitQuery", ID: f.m.archive.state.Epoch, Phase: f.grant, Transfer: snapshotID(), Text: f.room}
	reject := func(c input) {
		t.Helper()
		if f.m.workerCommand(c)["error"] == nil {
			t.Fatal("unexpected access")
		}
	}
	reject(cmd)
	f.frame(f.phone, "media-pull", f.proof+"\n2", "204")
	reject(cmd)
	for _, flag := range []string{"1", "3"} {
		lease := f.proof + "\n" + flag
		f.frame(f.phone, "media-pull", lease, "204")
		if f.status()["portraitsReady"] != true || f.m.photos.chunks != (flag == "3") {
			t.Fatal("negotiation widened a clip grant")
		}
		for _, rooms := range []string{"", f.room + "," + f.room, strings.Repeat("8", 64), strings.Repeat(f.room+",", 11)} {
			bad := cmd
			bad.Text = rooms
			reject(bad)
		}
		bad := cmd
		bad.ID = snapshotID()
		reject(bad)
		if f.m.workerCommand(cmd)["portraitState"] != "queued" {
			t.Fatal("query")
		}
		reject(cmd)
		msg := input{Op: "phone.photoQuery", ID: f.room, Phase: f.grant, Transfer: snapshotID()}
		if f.m.workerCommand(msg)["photoState"] != "queued" {
			t.Fatal("media blocked")
		}
		if !strings.Contains(f.frame(f.phone, "media-pull", lease, "200"), msg.Transfer) {
			t.Fatal("media must take priority")
		}
		f.frame(f.phone, "media-result", f.result(msg, "index", "[]"), "204")
		msg.Op = "phone.photoRead"
		if f.m.workerCommand(msg)["error"] != nil {
			t.Fatal("index disappeared")
		}
		msg.Op = "phone.photoCancel"
		if f.m.workerCommand(msg)["error"] != nil || f.m.photos.batch == nil || f.status()["portraitsReady"] != true {
			t.Fatal("closing the conversation also closed the sidebar")
		}
		f.frame(f.other, "media-pull", lease, "412")
		f.frame(f.browser, "media-pull", lease, "403")
		raw := f.frame(f.phone, "media-pull", lease, "200")
		var q struct {
			V, TTLMS int
			Rooms    []string
			ID       string
		}
		if json.Unmarshal([]byte(raw), &q) != nil || q.V != 3 || q.ID != cmd.Transfer || q.TTLMS <= 0 || q.TTLMS > 15000 || len(q.Rooms) != 1 || q.Rooms[0] != f.room {
			t.Fatal("bad frame")
		}
		f.frame(f.phone, "media-pull", lease, "204")
		var jpegBytes bytes.Buffer
		if jpeg.Encode(&jpegBytes, image.NewRGBA(image.Rect(0, 0, 4, 3)), nil) != nil {
			t.Fatal("jpeg")
		}
		data, _ := json.Marshal([]portrait{{Chat: f.room, Bytes: jpegBytes.Bytes()}})
		packet := f.result(cmd, "portraits", string(data))
		f.frame(f.phone, "media-result", packet, "204")
		if f.status()["portraits"] != nil {
			t.Fatal("preview in status")
		}
		read := cmd
		read.Op = "phone.portraitRead"
		read.Text = ""
		got := f.m.workerCommand(read)
		if got["portraitState"] != "ready" || got["portraitID"] != cmd.Transfer || len(got["portraits"].([]portrait)) != 1 {
			t.Fatal("no image")
		}
		reject(read)
		f.frame(f.phone, "media-result", packet, "412")
		cmd.Transfer = snapshotID()
		if f.m.workerCommand(cmd)["portraitState"] != "queued" {
			t.Fatal("second request")
		}
		f.frame(f.phone, "media-pull", lease, "200")
		f.frame(f.phone, "media-result", f.result(cmd, "portraits", strings.Replace(string(data), f.room, strings.Repeat("c", 64), 1)), "400")
		if f.m.photos.batch != nil {
			t.Fatal("unexpected room accepted")
		}
		if f.m.workerCommand(cmd)["portraitState"] != "queued" {
			t.Fatal("third request")
		}
		f.m.photos.batch.start = time.Now().Add(-time.Minute)
		f.frame(f.phone, "media-pull", lease, "204")
		if f.m.photos.batch != nil {
			t.Fatal("expired")
		}
		if f.m.workerCommand(cmd)["portraitState"] != "queued" {
			t.Fatal("fourth request")
		}
		f.frame(f.phone, "media-stop", "", "204")
		if f.status()["portraitsReady"] == true || f.m.photos.batch != nil {
			t.Fatal("revocation")
		}
	}
}
