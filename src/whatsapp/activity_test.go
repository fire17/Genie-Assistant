package whatsapp

import (
	"testing"
	"time"

	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

func TestActivityFocusAndLifetime(t *testing.T) {
	e, s := local(t)
	j := types.NewJID("111", types.DefaultUserServer)
	other := types.NewJID("222", types.DefaultUserServer)
	alias := types.NewJID("333", types.HiddenUserServer)
	s.mu.Lock()
	s.transitionLocked("online", "", true)
	s.mu.Unlock()
	query := request{Op: "state", Phase: "chat", JID: j.String()}
	poll := func(r request) object {
		t.Helper()
		v, err := e.action(r)
		if err != nil {
			t.Fatal(err)
		}
		a, _ := v["activity"].(object)
		return a
	}
	signal := events.ChatPresence{MessageSource: types.MessageSource{Sender: j, Chat: j}, State: types.ChatPresenceComposing}
	rev := s.rev.Load()
	s.handle(&signal)
	if poll(query) != nil {
		t.Fatal("captured an unfocused participant")
	}
	signal.IsFromMe = true
	s.handle(&signal)
	signal.IsFromMe = false
	if poll(query) != nil {
		t.Fatal("echo")
	}
	s.handle(&signal)
	if poll(request{Op: "state"}) != nil {
		t.Fatal("activity leaked to generic state")
	}
	activity := poll(query)
	if len(activity) != 2 || activity["typing"].(int64) <= 0 || activity["recording"] != int64(0) || rev != s.rev.Load() {
		t.Fatal("typing or unrelated revision")
	}
	signal.Media = types.ChatPresenceMediaAudio
	s.handle(&signal)
	if a := poll(query); a["recording"].(int64) <= 0 || a["typing"] != int64(0) {
		t.Fatal("recording did not supersede typing")
	}
	signal.State = types.ChatPresencePaused
	s.handle(&signal)
	if poll(query) != nil {
		t.Fatal("pause")
	}
	signal.State = types.ChatPresenceComposing
	s.handle(&signal)
	s.handle(&events.Message{Info: types.MessageInfo{MessageSource: signal.MessageSource}})
	if poll(query) != nil {
		t.Fatal("incoming did not clear sender")
	}
	signal.Chat = alias
	signal.Sender = alias
	signal.SenderAlt = j
	s.handle(&signal)
	if a := poll(query); a == nil {
		t.Fatal("alternate direct address")
	}
	if poll(request{Op: "state", Phase: "chat", JID: other.String()}) != nil || poll(query) != nil {
		t.Fatal("crossed conversations")
	}
	s.handle(&signal)
	s.handle(&events.Disconnected{})
	if poll(query) != nil {
		t.Fatal("offline")
	}
}

func TestActivityGroup(t *testing.T) {
	_, s := local(t)
	s.mu.Lock()
	s.transitionLocked("online", "", true)
	s.mu.Unlock()
	j := types.NewJID("412", types.GroupServer)
	now := time.Now()
	read := func(seconds int) object {
		return s.activityFor(j.String(), now.Add(time.Duration(seconds)*time.Second))
	}
	signal := events.ChatPresence{MessageSource: types.MessageSource{Sender: types.NewJID("111", types.DefaultUserServer), Chat: j, IsGroup: true}, State: types.ChatPresenceComposing}
	read(0)
	s.activityEvent(&signal, now)
	second := signal
	second.Sender = types.NewJID("222", types.DefaultUserServer)
	second.Media = types.ChatPresenceMediaAudio
	s.activityEvent(&second, now.Add(time.Second))
	if a := read(3); a["typing"] != int64(3000) || a["recording"] != int64(4000) {
		t.Fatal("group aggregation")
	}
	signal.State = types.ChatPresencePaused
	s.activityEvent(&signal, now.Add(time.Second*4))
	if a := read(5); a["typing"] != int64(0) || a["recording"] != int64(2000) {
		t.Fatal("pause cleared unrelated sender")
	}
	if read(7) != nil {
		t.Fatal("expired")
	}
	s.activityEvent(&second, now.Add(time.Second*14))
	if read(15) != nil {
		t.Fatal("stale focus")
	}
	s.activityEvent(&second, now.Add(time.Second*16))
	if s.activityFor("", now.Add(time.Second*17)) != nil || read(18) != nil {
		t.Fatal("closed thread")
	}
}
