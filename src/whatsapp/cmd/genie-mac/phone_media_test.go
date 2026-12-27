package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func TestPhonePreviewMedia(t *testing.T) {
	f := openRelay(t)
	if f.frame(f.phone, "archive", archiveMediaProbe, "200") != f.grant {
		t.Fatal("missing media negotiation")
	}
	f.frame(f.other, "media-pull", f.proof, "412")
	f.frame(f.browser, "media-pull", f.proof, "403")
	f.frame(f.phone, "photo-pull", f.proof, "204")
	if f.status()["mediaReady"] == true {
		t.Fatal("legacy grant became a media grant")
	}
	f.frame(f.phone, "media-pull", f.proof, "204")
	if s := f.status(); s["mediaReady"] != true || s["photoReady"] != true {
		t.Fatal("missing media grant")
	}
	query := func(id string) input {
		t.Helper()
		cmd := input{Op: "phone.photoQuery", ID: f.room, Phase: f.grant, Transfer: snapshotID(), Before: id}
		if f.m.workerCommand(cmd)["photoState"] != "queued" {
			t.Fatal("request rejected")
		}
		var q dict
		if json.Unmarshal([]byte(f.frame(f.phone, "media-pull", f.proof, "200")), &q) != nil || q["photo"] != id || q["id"] != cmd.Transfer || q["chat"] != f.room {
			t.Fatal("incorrect selected media")
		}
		return cmd
	}
	reply := func(cmd input, kind, data string, want string) {
		t.Helper()
		raw := f.proof + "\n" + cmd.Transfer + "\n" + kind + "\n" + data
		f.frame(f.phone, "photo-result", raw, "412")
		f.frame(f.phone, "media-result", raw, want)
	}
	read := func(cmd input) dict {
		t.Helper()
		cmd.Op = "phone.photoRead"
		r := f.m.workerCommand(cmd)
		if f.m.workerCommand(cmd)["error"] == nil {
			t.Fatal("replay")
		}
		return r
	}
	audio := make([]byte, 47)
	copy(audio, "OggS")
	audio[5], audio[26], audio[27] = 2, 1, 19
	copy(audio[28:], "OpusHead")
	audio[36], audio[37] = 1, 1
	key, large, post := strings.Repeat("1", 64), strings.Repeat("2", 64), strings.Repeat("3", 64)
	index := fmt.Sprintf(`[{"id":"%s","post":"%s","kind":"voice","seconds":1,"size":47,"mine":true,"at":3000},{"id":"%s","post":"%s","kind":"video","seconds":3,"size":2097153,"mine":false,"at":3000}]`, key, post, large, key)
	if photoIndex([]byte(index)) != nil || previewIndex([]byte(strings.Replace(index, "voice", "other", 1)), true) != nil {
		t.Fatal("invalid grants or types accepted")
	}
	head := query("")
	reply(head, "index", index, "204")
	if raw := read(head); string(raw["bytes"].([]byte)) != index {
		t.Fatal("index changed")
	}
	if f.m.workerCommand(input{Op: "phone.photoQuery", ID: f.room, Phase: f.grant, Transfer: snapshotID(), Before: large})["error"] == nil {
		t.Fatal("oversized clip requested")
	}
	reply(query(key), "video", string(audio), "400")
	reply(query(key), "voice", strings.Repeat("x", 47), "400")
	clip := query(key)
	reply(clip, "voice", string(audio), "204")
	if out := read(clip); out["mime"] != "audio/ogg" || string(out["bytes"].([]byte)) != string(audio) {
		t.Fatal("bad clip")
	}
	clip = query(key)
	f.frame(f.phone, "photo-pull", f.proof, "204")
	reply(clip, "voice", string(audio), "412")
	if f.status()["mediaReady"] == true || read(clip)["error"] == nil {
		t.Fatal("media survived a downgrade")
	}
	f.frame(f.phone, "media-pull", f.proof, "204")
	head = query("")
	f.frame(f.phone, "media-stop", "", "204")
	reply(head, "index", index, "412")
	if f.status()["mediaReady"] == true || f.status()["photoReady"] == true {
		t.Fatal("stop incomplete")
	}
}
