package whatsapp

import (
	"bytes"
	"encoding/json"
	"testing"
	"time"

	mc "github.com/purpshell/meowcaller"
)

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
