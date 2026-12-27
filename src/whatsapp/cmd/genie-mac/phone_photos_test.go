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

type photoFixture struct {
	*relayFixture
	key, index string
}

func openPhotos(t *testing.T) *photoFixture {
	f := openRelay(t)
	key := strings.Repeat("a", 64)
	f.frame(f.phone, "photo-pull", f.proof, "204")
	s := f.status()
	if s["photoReady"] != true || s["relayReady"] != false {
		t.Fatal("permissions crossed")
	}
	return &photoFixture{f, key, `[{"id":"` + key + `","at":1734829213000,"mine":false}]`}
}
func (f *photoFixture) query(photo string) input {
	f.Helper()
	cmd := input{Op: "phone.photoQuery", ID: f.room, Phase: f.grant, Transfer: snapshotID(), Before: photo}
	s := f.m.workerCommand(cmd)
	if s["photoState"] != "queued" || s["photoChat"] != cmd.ID || s["photoRequest"] != cmd.Transfer {
		f.Fatal("not queued")
	}
	if f.m.workerCommand(cmd)["error"] == nil {
		f.Fatal("duplicate query")
	}
	var v dict
	payload := f.frame(f.phone, "photo-pull", f.proof, "200")
	if json.Unmarshal([]byte(payload), &v) != nil || len(v) != 5 || v["v"] != float64(1) || v["chat"] != cmd.ID || v["photo"] != cmd.Before || v["id"] != cmd.Transfer ||
		v["ttlMs"].(float64) <= 0 || v["ttlMs"].(float64) > 30000 {
		f.Fatal("unexpected query")
	}
	f.frame(f.phone, "photo-pull", f.proof, "204")
	if f.status()["photoState"] != "handed" {
		f.Fatal("missing status")
	}
	return cmd
}
func (f *photoFixture) result(cmd input, kind, body string) string {
	return f.proof + "\n" + cmd.Transfer + "\n" + kind + "\n" + body
}
func (f *photoFixture) receive(cmd input, kind, data string) {
	f.Helper()
	raw := f.result(cmd, kind, data)
	f.frame(f.phone, "photo-result", raw, "204")
	f.frame(f.phone, "photo-result", raw, "412")
	if s := f.status(); s["photoState"] != "ready" || s["bytes"] != nil {
		f.Fatal("unscoped response")
	}
	cmd.Op = "phone.photoRead"
	invalid := cmd
	invalid.Before = strings.Repeat("e", 64)
	if f.m.workerCommand(invalid)["error"] == nil {
		f.Fatal("different image")
	}
	r := f.m.workerCommand(cmd)
	if r["photoChat"] != cmd.ID || r["photoRequest"] != cmd.Transfer || r["snapshotGrant"] != cmd.Phase || string(r["bytes"].([]byte)) != data {
		f.Fatal("bad result")
	}
	if f.m.workerCommand(cmd)["error"] == nil || f.m.photos.data != nil || f.m.photos.timer != nil {
		f.Fatal("replay or memory retention")
	}
}
func TestPhonePhotoPreview(t *testing.T) {
	f := openPhotos(t)
	cmd := input{Op: "phone.photoQuery", ID: f.room, Phase: f.grant, Transfer: snapshotID(), Before: f.key}
	if f.m.workerCommand(cmd)["error"] == nil {
		t.Fatal("no index")
	}
	f.frame(f.other, "photo-pull", f.proof, "412")
	f.frame(f.browser, "photo-pull", f.proof, "403")
	f.frame(f.other, "photo-stop", "", "412")
	index := f.query("")
	f.frame(f.other, "photo-result", f.result(index, "index", f.index), "412")
	f.frame(f.browser, "photo-result", f.result(index, "index", f.index), "403")
	f.receive(index, "index", f.index)
	cmd.Before = strings.Repeat("c", 64)
	if f.m.workerCommand(cmd)["error"] == nil {
		t.Fatal("foreign photo")
	}
	var imageBytes bytes.Buffer
	if jpeg.Encode(&imageBytes, image.NewRGBA(image.Rect(0, 0, 3, 2)), nil) != nil {
		t.Fatal("test image")
	}
	selected := f.query(f.key)
	f.receive(selected, "image", imageBytes.String())
	selected.Op = "phone.photoCancel"
	if f.m.workerCommand(selected)["error"] != nil || f.m.photos.ids != nil {
		t.Fatal("cancel")
	}
	f.receive(f.query(""), "index", "[]")
	if f.m.photos.ids == nil || len(f.m.photos.ids) > 0 {
		t.Fatal("empty result")
	}
}

func TestPhotoRequiresSeparateActiveGrant(t *testing.T) {
	f := openRelay(t)
	f.offer()
	cmd := input{Op: "phone.photoQuery", ID: f.room, Phase: f.grant, Transfer: snapshotID()}
	if f.status()["photoReady"] != false || f.m.workerCommand(cmd)["error"] == nil {
		t.Fatal("text consent leaked")
	}
	f.frame(f.phone, "photo-pull", snapshotID()+f.proof[32:], "412")
	rev := snapshotID()
	f.frame(f.phone, "archive", f.packet(rev, 0, false, "reset", fixtureChat(f.room, 1, 2)), "204")
	f.frame(f.phone, "photo-pull", f.proof, "204")
	if f.status()["photoReady"] != false || f.m.workerCommand(cmd)["error"] == nil {
		t.Fatal("history incomplete")
	}
	row := fixtureChat(f.room, 3, 1)
	row.Archived = true
	f.frame(f.phone, "archive", f.packet(rev, 1, true, "", row), "204")
	f.frame(f.phone, "photo-pull", f.proof, "204")
	if f.status()["photoReady"] != true || f.m.workerCommand(cmd)["error"] == nil {
		t.Fatal("archived chat")
	}
	cmd.ID = strings.Repeat("c", 64)
	if f.m.workerCommand(cmd)["error"] == nil {
		t.Fatal("unknown chat")
	}
}

func TestPhonePhotoStop(t *testing.T) {
	for _, scenario := range []string{"cancel", "owner", "expired", "stop", "archive", "unlink", "restart", "reset", "revoke", "failed"} {
		t.Run(scenario, func(t *testing.T) {
			f := openPhotos(t)
			cmd := f.query("")
			raw := f.result(cmd, "index", f.index)
			want := "412"
			switch scenario {
			case "cancel":
				cmd.Op = "phone.photoCancel"
				f.m.workerCommand(cmd)
			case "owner":
				f.frame(f.phone, "photo-pull", f.grant+"\n"+strings.Repeat("c", 64), "412")
			case "expired":
				f.m.photos.start = time.Now().Add(-previewDeadline)
			case "stop":
				f.frame(f.phone, "photo-stop", "", "204")
			case "archive":
				f.frame(f.phone, "archive", f.packet(snapshotID(), 0, true, "reset", fixtureChat(f.room, 1, 2)), "204")
			case "unlink":
				f.m.command("phone.unlink", "", nil)
				want = "403"
			case "restart":
				f.restart()
			case "reset":
				f.m.resetLease = snapshotID()
				if !f.m.resetPrimary(f.m.state.androidID(), f.m.resetLease) {
					t.Fatal("reset")
				}
			case "revoke":
				f.frame(f.phone, "snapshot-stop", "", "204")
			case "failed":
				f.frame(f.phone, "photo-result", f.result(cmd, "failed", ""), "204")
			}
			f.frame(f.phone, "photo-result", raw, want)
			cmd.Op = "phone.photoRead"
			if f.m.workerCommand(cmd)["error"] == nil || f.m.photos.data != nil || f.m.photos.timer != nil {
				t.Fatal("stale response")
			}
		})
	}
}

func TestPhonePhotoValidation(t *testing.T) {
	f := openPhotos(t)
	for _, bad := range []string{"null", "[{}]", f.index + f.index, strings.Replace(f.index, "false", "1", 1),
		strings.Replace(f.index, "false", "false,\"mine\":true", 1), strings.Replace(f.index, f.key, "chat", 1), strings.Replace(f.index, "false", "false,\"sender\":1", 1),
		f.index[:len(f.index)-1] + "," + f.index[1:]} {
		if photoIndex([]byte(bad)) != nil {
			t.Fatal("accepted invalid index")
		}
	}
	cmd := f.query("")
	f.frame(f.phone, "photo-result", f.result(cmd, "image", "JPEG"), "400")
	f.receive(f.query(""), "index", f.index)
	selected := f.query(f.key)
	f.frame(f.phone, "photo-result", f.result(selected, "image", "bogus"), "400")
	if f.status()["photoState"] != "failed" {
		t.Fatal("corrupt photo")
	}
}
