package whatsapp

import (
	"bytes"
	"encoding/json"
	"testing"
	"time"

	mc "github.com/purpshell/meowcaller"
)

func TestScreenControlsAreCallScoped(t *testing.T) {
	e, s := local(t)
	s.mu.Lock()
	s.linked = true
	s.mu.Unlock()
	s.offerID, s.mode, s.sound = "second", "ringing", newAudio()
	press := func(op, id string, flag bool) object {
		t.Helper()
		r, err := e.action(request{Op: op, ID: id, Flag: flag})
		if err != nil {
			t.Fatal(err)
		}
		voice, _ := r["call"].(object)
		return voice
	}
	for _, op := range []string{"mute", "hangup"} {
		if live := press(op, "first", true); live["id"] != "second" || live["muted"] != false {
			t.Fatal("stale tap changed the next call")
		}
	}
	if press("mute", "second", true)["muted"] != true || press("mute", "second", false)["muted"] != false {
		t.Fatal("ringing call mute")
	}
	if press("hangup", "second", false) != nil {
		t.Fatal("could not end matching call")
	}
	s.offerID, s.mode = "third", "incoming"
	press("mute", "third", true)
	press("hangup", "third", false)
	press("hangup", "", false)
	if s.mode != "incoming" || s.muted {
		t.Fatal("unanswered offer changed")
	}
}

func TestNotificationActionsAndMediaAreCallScoped(t *testing.T) {
	e, s := local(t)
	do := func(id, op string) object {
		data, _ := json.Marshal(object{"op": op, "id": id})
		result := e.CallControl(data)
		var o object
		if json.Unmarshal(result, &o) != nil || o["jid"] != nil || o["name"] != nil || o["id"] != nil {
			t.Fatal("bad native packet")
		}
		return o
	}
	send := func(token string) []byte {
		return e.CallFrame(append([]byte(token+"\x00"), bytes.Repeat([]byte{23}, mc.FrameSamples*2)...))
	}
	s.offerID = "first"
	s.mode = "incoming"
	if len(do("first", "hangup")) != 0 || s.mode != "incoming" || send("first") != nil {
		t.Fatal("unanswered call affected")
	}
	s.sound = newAudio()
	s.mode = "active"
	s.since = time.Now().UnixMilli()
	if do("first", "state")["active"] != true || do("first", "mute")["muted"] != true {
		t.Fatal("missing active controls")
	}
	send("first")
	if len(s.sound.in) != 0 {
		t.Fatal("muted audio forwarded")
	}
	if do("first", "unmute")["muted"] != false {
		t.Fatal("unmute")
	}
	send("first")
	if len(s.sound.in) != 1 {
		t.Fatal("missing microphone frame")
	}
	do("first", "mute")
	if len(s.sound.in) != 0 {
		t.Fatal("queued audio survived mute")
	}
	do("first", "hangup")
	if s.status() != nil {
		t.Fatal("hangup ignored")
	}
	s.offerID = "second"
	s.mode = "active"
	s.sound = newAudio()
	s.sound.out <- []byte("new")
	for _, op := range []string{"mute", "unmute", "state", "hangup"} {
		if len(do("first", op)) != 0 {
			t.Fatal("old notification controlled another call")
		}
	}
	if send("first") != nil || send("") != nil || len(s.sound.in) != 0 || s.mode != "active" || s.muted {
		t.Fatal("cross-call audio")
	}
	if string(send("second")) != "new" {
		t.Fatal("wrong media owner")
	}
}

func TestRecordingUsesActualCallAndMute(t *testing.T) {
	e, s := local(t)
	s.offerID, s.mode, s.sound = "selected", "active", newAudio()
	packet := append([]byte("selected\x00"), bytes.Repeat([]byte{8}, mc.FrameSamples*2)...)
	if e.RecordingFrame(packet[:len(packet)-1]) != nil {
		t.Fatal("short frame")
	}
	s.sound.out <- []byte{10, 21}
	if got := e.RecordingFrame(packet); !bytes.Equal(got, []byte{10, 21, 2}) || len(s.sound.in) != 1 {
		t.Fatal("live audio")
	}
	e.CallControl([]byte(`{"op":"mute","id":"selected"}`))
	s.sound.out <- []byte{23, 55}
	if got := e.RecordingFrame(packet); !bytes.Equal(got, []byte{23, 55, 1}) || len(s.sound.in) != 0 {
		t.Fatal("notification mute")
	}
	if got := e.RecordingFrame(packet); !bytes.Equal(got, []byte{1}) {
		t.Fatal("silent downlink")
	}
	s.offerID = "another"
	if e.RecordingFrame(packet) != nil {
		t.Fatal("wrong session")
	}
}
