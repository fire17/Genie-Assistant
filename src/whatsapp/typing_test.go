package whatsapp

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/polymorfa/hypermeow/store"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

type typingContactBook struct{ store.ContactStore }

func (typingContactBook) GetContact(_ context.Context, j types.JID) (types.ContactInfo, error) {
	if j.User == "111" {
		return types.ContactInfo{FullName: "Ada"}, nil
	}
	return types.ContactInfo{}, nil
}

func TestActivityVisibleInbox(t *testing.T) {
	e, s := local(t)
	s.client.Store.Contacts = typingContactBook{}
	s.mu.Lock()
	s.transitionLocked("online", "", true)
	s.mu.Unlock()
	group := types.NewJID("444", types.GroupServer)
	peer := types.NewJID("111", types.DefaultUserServer)
	alias := types.NewJID("333", types.HiddenUserServer)
	s.client.Store.LIDs = &linkedTestMapping{lid: alias, pn: peer}
	rev := s.rev.Load()
	inbox := []byte(`{"op":"state","phase":"chat","jid":"","activityJids":["444@g.us","111@s.whatsapp.net"]}`)
	e.Request(inbox)
	signal := &events.ChatPresence{MessageSource: types.MessageSource{Chat: group, Sender: peer, IsGroup: true}, State: types.ChatPresenceComposing}
	s.handle(signal)
	s.handle(&events.ChatPresence{MessageSource: types.MessageSource{Chat: alias, Sender: alias}, State: types.ChatPresenceComposing, Media: types.ChatPresenceMediaAudio})
	var response struct {
		Activities map[string]struct {
			Typing, Recording         int64
			TypingName, RecordingName string
		}
	}
	if err := json.Unmarshal(e.Request(inbox), &response); err != nil {
		t.Fatal(err)
	}
	a, b := response.Activities[group.String()], response.Activities[peer.String()]
	if len(response.Activities) != 2 || a.Typing <= 0 || a.TypingName != "Ada" || b.Recording <= 0 || b.RecordingName != "" || s.rev.Load() != rev {
		t.Fatal("expected named group and direct activity without data changes")
	}
	generic, _ := e.action(request{Op: "state"})
	if generic["activity"] != nil || generic["activities"] != nil {
		t.Fatal("background poll included foreground hints")
	}
	legacy := s.activityFor(group.String(), time.Now())
	if len(legacy) != 2 || legacy["typingName"] != nil {
		t.Fatal("legacy state changed")
	}
	current, rows := s.activitiesFor(group.String(), []string{peer.String()}, time.Now())
	if current["typingName"] != "Ada" || len(rows) != 0 {
		t.Fatal("resurrected an offscreen hint or lost group identity")
	}
	signal.Media = types.ChatPresenceMediaAudio
	signal.Sender = alias
	s.handle(signal)
	current, _ = s.activitiesFor(group.String(), []string{}, time.Now())
	if current["recordingName"] != "Ada" || current["typingName"] != nil {
		t.Fatal("recording did not replace typing")
	}
	s.handle(&events.Message{Info: types.MessageInfo{MessageSource: signal.MessageSource}})
	if s.activityFor(group.String(), time.Now()) != nil {
		t.Fatal("message did not stop recording")
	}
	rowsInput := make([]string, maxActivityRows+1)
	rowsInput[maxActivityRows] = peer.String()
	s.activitiesFor("", rowsInput, time.Now())
	if len(s.activity.watch) != 0 {
		t.Fatal("observed rows outside the viewport limit")
	}
}

type testTypingSender func(context.Context, types.JID, types.ChatPresence, types.ChatPresenceMedia) error

func (f testTypingSender) SendChatPresence(ctx context.Context, j types.JID, state types.ChatPresence, media types.ChatPresenceMedia) error {
	return f(ctx, j, state, media)
}

func typingSession(t *testing.T) (*Engine, *session, request) {
	t.Helper()
	e, s := local(t)
	self := types.NewJID("111", types.DefaultUserServer)
	s.client.Store.ID = &self
	s.client.Store.LID = types.NewJID("222", types.HiddenUserServer)
	s.mu.Lock()
	s.transitionLocked("online", "", true)
	s.mu.Unlock()
	return e, s, request{Op: "typing", Account: s.state()["account"].(string), JID: "333@s.whatsapp.net", Phase: "composing"}
}

func TestTypingScopeAndWire(t *testing.T) {
	empty := Open(t.TempDir())
	if _, err := empty.action(request{Op: "typing"}); err == nil || empty.current.Load() != nil {
		t.Fatal("woke a session")
	}
	e, s, r := typingSession(t)
	now := time.Now()
	s.activitiesFor("", []string{r.JID}, now)
	packet := object{"op": "typing", "phase": r.Phase, "account": r.Account, "jid": r.JID}
	raw, _ := json.Marshal(packet)
	if string(e.Request(raw)) != `{"error":"focus"}` {
		t.Fatal("inbox row granted typing")
	}
	packet["text"] = "draft"
	raw, _ = json.Marshal(packet)
	if string(e.Request(raw)) != `{"error":"request"}` {
		t.Fatal("unexpected wire fields allowed")
	}
	noSend := testTypingSender(func(context.Context, types.JID, types.ChatPresence, types.ChatPresenceMedia) error {
		t.Fatal("unexpected send")
		return nil
	})
	for _, jid := range []string{"111@s.whatsapp.net", "222@lid", "777:5@lid", "bad@lid", "111@broadcast", "444@newsletter", ""} {
		p := r
		p.JID = jid
		s.activityFor(jid, now)
		if _, err := s.sendTyping(p, noSend, now); err == nil {
			t.Fatal("self or invalid target")
		}
	}
	s.activityFor(r.JID, now)
	for _, account := range []string{"", "other", s.state()["accountLid"].(string)} {
		p := r
		p.Account = account
		if _, err := s.sendTyping(p, noSend, now); err == nil {
			t.Fatal("wrong account")
		}
	}
	p := r
	p.Phase = "read"
	if _, err := s.sendTyping(p, noSend, now); err == nil {
		t.Fatal("unknown state")
	}
	if out, _ := s.sendTyping(r, noSend, now.Add(activityTTL)); out["error"] != "focus" {
		t.Fatal("stale focus")
	}
	s.handle(&events.Disconnected{})
	if _, err := s.sendTyping(r, noSend, now); err == nil {
		t.Fatal("disconnected")
	}
}

func TestTypingOutgoingLifetime(t *testing.T) {
	_, s, r := typingSession(t)
	if err := s.upsert(activityJID(r.JID), "", 1, 7, false); err != nil {
		t.Fatal(err)
	}
	rev := s.rev.Load()
	now := time.Now()
	s.activityFor(r.JID, now)
	var calls []string
	client := testTypingSender(func(ctx context.Context, j types.JID, state types.ChatPresence, media types.ChatPresenceMedia) error {
		if deadline, ok := ctx.Deadline(); !ok || time.Until(deadline) > time.Second {
			t.Fatal("missing bound")
		}
		calls = append(calls, j.String()+"/"+string(state)+"/"+string(media))
		return nil
	})
	send := func(phase string, seconds int) {
		t.Helper()
		r.Phase = phase
		if result, err := s.sendTyping(r, client, now.Add(time.Duration(seconds)*time.Second)); err != nil || len(result) != 0 {
			t.Fatalf("send %q: %v %v", phase, err, result)
		}
	}
	send("paused", 0)
	send("composing", 0)
	send("composing", 1)
	send("composing", 3)
	send("recording", 3)
	s.activityFor("444-555@g.us", now.Add(4*time.Second))
	send("paused", 4)
	send("paused", 4)
	r.JID = "444-555@g.us"
	send("recording", 4)
	send("paused", 11)
	want := []string{"333@s.whatsapp.net/composing/", "333@s.whatsapp.net/composing/", "333@s.whatsapp.net/composing/audio", "333@s.whatsapp.net/paused/", "444-555@g.us/composing/audio"}
	if len(calls) != len(want) {
		t.Fatal(calls)
	}
	for i := range calls {
		if calls[i] != want[i] {
			t.Fatal(calls)
		}
	}
	var unread int
	if err := s.db.QueryRow("SELECT unread FROM conversations").Scan(&unread); err != nil || unread != 7 || rev != s.rev.Load() {
		t.Fatal("typing changed unread/history")
	}
}

func TestTypingRapidPause(t *testing.T) {
	_, s, r := typingSession(t)
	now := time.Now()
	s.activityFor(r.JID, now)
	started := make(chan struct{})
	release := make(chan struct{})
	client := testTypingSender(func(ctx context.Context, j types.JID, state types.ChatPresence, media types.ChatPresenceMedia) error {
		if state == types.ChatPresenceComposing {
			close(started)
			select {
			case <-release:
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		return nil
	})
	start := make(chan error, 1)
	go func() { _, err := s.sendTyping(r, client, now); start <- err }()
	<-started
	if s.state()["phase"] != "online" {
		t.Fatal("presence blocked normal state")
	}
	stop := make(chan error, 1)
	pause := r
	pause.Phase = "paused"
	go func() { _, err := s.sendTyping(pause, client, now); stop <- err }()
	close(release)
	if <-start != nil || <-stop != nil || s.typing != (typingSignal{}) {
		t.Fatal("quick pause dropped")
	}
	failed := testTypingSender(func(context.Context, types.JID, types.ChatPresence, types.ChatPresenceMedia) error {
		return errors.New("offline")
	})
	if _, err := s.sendTyping(r, failed, now); err == nil || s.typing != (typingSignal{}) {
		t.Fatal("failed compose persisted")
	}
}

func TestActivityWake(t *testing.T) {
	e, s, r := typingSession(t)
	if e.ActivityWake(false) != 2 {
		t.Fatal("waited without foreground scope")
	}
	now := time.Now()
	s.activityFor(r.JID, now)
	rev := s.rev.Load()
	peer := activityJID(r.JID)
	signal := events.ChatPresence{MessageSource: types.MessageSource{Chat: peer, Sender: peer}, State: types.ChatPresenceComposing}
	check := func(n int) {
		t.Helper()
		if len(s.activityChanged) != n || rev != s.rev.Load() {
			t.Fatal("unexpected wake count or history revision")
		}
		if n > 0 && e.ActivityWake(false) != 1 {
			t.Fatal("missing wake")
		}
	}
	other := types.NewJID("555", types.DefaultUserServer)
	s.handle(&events.ChatPresence{MessageSource: types.MessageSource{Chat: other, Sender: other}, State: types.ChatPresenceComposing})
	check(0)
	s.handle(&signal)
	signal.Media = types.ChatPresenceMediaAudio
	s.handle(&signal)
	check(1) // burst coalesced
	s.handle(&signal)
	check(0) // a TTL refresh alone does not require another request
	signal.Media = types.ChatPresenceMediaText
	s.handle(&signal)
	check(1)
	signal.State = types.ChatPresencePaused
	s.handle(&signal)
	check(1)
	s.handle(&signal)
	check(0)
	signal.State = types.ChatPresenceComposing
	s.handle(&signal)
	if s.activityFor(r.JID, time.Now()) == nil {
		t.Fatal("snapshot lost activity")
	}
	check(0) // regular polling already consumed the event
	wait := make(chan byte, 1)
	go func() { wait <- e.ActivityWake(false) }()
	e.ActivityWake(true)
	select {
	case <-wait:
	case <-time.After(time.Second):
		t.Fatal("host teardown blocked")
	}
	s.activityFor(r.JID, time.Now().Add(-activityTTL+25*time.Millisecond))
	if code := e.ActivityWake(false); code == 1 {
		t.Fatal("idle wait announced activity")
	}
	if e.ActivityWake(false) != 2 {
		t.Fatal("expired watch kept listening")
	}
	s.activityFor(r.JID, time.Now())
	go func() { wait <- e.ActivityWake(false) }()
	e.Close()
	select {
	case code := <-wait:
		if code != 2 {
			t.Fatal("closed engine retained waiter")
		}
	case <-time.After(time.Second):
		t.Fatal("close did not release waiter")
	}
	if e.ActivityWake(false) != 2 || e.current.Load() != nil {
		t.Fatal("waiter restarted a session")
	}
}
