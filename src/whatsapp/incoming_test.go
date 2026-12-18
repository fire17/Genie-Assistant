package whatsapp

import (
	"errors"
	"testing"
	"time"

	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	mc "github.com/purpshell/meowcaller"
)

type offerFixture struct {
	phase                             mc.CallPhase
	answers, declines, players, sinks int
	ready                             func()
	end                               func(string)
	failure                           bool
}

func (o *offerFixture) State() mc.CallPhase { return o.phase }
func (o *offerFixture) Answer() error {
	o.answers++
	if o.failure {
		return errors.New("expired")
	}
	o.phase = mc.CallPhaseConnecting
	return nil
}
func (o *offerFixture) Reject() error                  { o.declines++; o.end("declined"); return nil }
func (o *offerFixture) Hangup() error                  { return nil }
func (o *offerFixture) OnReady(f func())               { o.ready = f }
func (o *offerFixture) OnEnd(f func(string))           { o.end = f }
func (o *offerFixture) Play(mc.AudioSource) *mc.Player { o.players++; return nil }
func (o *offerFixture) Receive(mc.AudioSink)           { o.sinks++ }

func TestRingingNeedsSpecificOwnerAction(t *testing.T) {
	e, s := local(t)
	peer := types.NewJID("123", types.DefaultUserServer)
	if !s.acceptOffer(mc.IncomingOffer{CallID: "valid", Creator: peer}) || s.acceptOffer(mc.IncomingOffer{CallID: "skip", Creator: peer, Video: true}) || !s.acceptOffer(mc.IncomingOffer{CallID: "group", Creator: peer, Group: true}) {
		t.Fatal("offer type gate")
	}
	if err := s.upsert(peer, "Example", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	first := &offerFixture{phase: mc.CallPhaseRinging}
	s.ring(first, peer, "Example", 0)
	if s.acceptOffer(mc.IncomingOffer{CallID: "busy", From: peer}) {
		t.Fatal("second call accepted")
	}
	s.stop(true)
	pending := s.status().(object)
	r := request{Op: "answer", ID: pending["id"].(string), JID: peer.String()}
	if _, err := s.answerOffer(r); err == nil {
		t.Fatal("no confirmation")
	}
	r.Phase = "confirmed"
	wrong := r
	wrong.JID = "345@example"
	if _, err := s.answerOffer(wrong); err == nil {
		t.Fatal("wrong peer")
	}
	if first.answers != 0 || first.players != 0 || first.sinks != 0 || s.sound != nil || e.PCM(make([]byte, mc.FrameSamples*2)) != nil {
		t.Fatal("microphone or playback available while ringing")
	}
	first.end("missed")
	if s.status() != nil {
		t.Fatal("offer lingered")
	}
	time.Sleep(2 * time.Millisecond)
	second := &offerFixture{phase: mc.CallPhaseRinging}
	s.ring(second, peer, "Example", 0)
	if _, err := s.answerOffer(r); err == nil {
		t.Fatal("stale user confirmation")
	}
	r.ID = s.status().(object)["id"].(string)
	if _, err := s.answerOffer(r); err != nil {
		t.Fatal(err)
	}
	if _, err := s.answerOffer(r); err == nil {
		t.Fatal("duplicate answer")
	}
	if second.players != 1 || second.sinks != 1 || second.answers != 1 || s.mode != "connecting" {
		t.Fatal("missing call bindings")
	}
	first.end("late")
	second.ready()
	if s.mode != "active" || s.since == 0 {
		t.Fatal("missing active timer")
	}
	second.end("done")
	if s.sound != nil || s.mode != "" {
		t.Fatal("audio leak on remote end")
	}
	time.Sleep(2 * time.Millisecond)
	third := &offerFixture{phase: mc.CallPhaseRinging}
	s.ring(third, peer, "Example", 0)
	r.ID = s.status().(object)["id"].(string)
	r.Op = "reject"
	if _, err := s.answerOffer(r); err != nil {
		t.Fatal(err)
	}
	if third.declines != 1 || third.answers != 0 || s.status() != nil {
		t.Fatal("decline did not clear offer")
	}
	history, err := s.recentCalls()
	if err != nil {
		t.Fatal(err)
	}
	entries := history["calls"].([]object)
	if len(entries) != 3 || entries[0]["direction"] != "declined" || entries[1]["direction"] != "incoming" || entries[2]["direction"] != "missed" {
		t.Fatal(history)
	}
}
func TestExpiredOfferCannotShareMedia(t *testing.T) {
	_, s := local(t)
	peer := types.NewJID("222", types.HiddenUserServer)
	expired := &offerFixture{phase: mc.CallPhaseRinging, failure: true}
	s.ring(expired, peer, "Unknown", 0)
	_, err := s.answerOffer(request{Op: "answer", JID: peer.String(), ID: s.status().(object)["id"].(string), Phase: "confirmed"})
	if err == nil || s.sound != nil || expired.players != 0 || s.status() != nil {
		t.Fatal("expired answer")
	}
}

func TestDisconnectExpiresOfferAndCallerLookup(t *testing.T) {
	_, s := local(t)
	peer := types.NewJID("222", types.HiddenUserServer)
	c := &offerFixture{phase: mc.CallPhaseRinging}
	s.ring(c, peer, "Example", 0)
	r := request{Op: "answer", JID: peer.String(), ID: s.status().(object)["id"].(string), Phase: "confirmed"}
	s.handle(&events.Disconnected{})
	s.ring(c, peer, "Late lookup", 0)
	if _, err := s.answerOffer(r); err == nil || s.status() != nil || c.answers != 0 || c.declines != 0 {
		t.Fatal("connection loss accepted, declined or resurrected a stale call")
	}
	replacement := &offerFixture{phase: mc.CallPhaseRinging}
	s.ring(replacement, peer, "Example", 1)
	if s.status() == nil {
		t.Fatal("fresh offer after reconnect failed")
	}
	replacement.end("end")
}
