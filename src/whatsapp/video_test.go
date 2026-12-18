package whatsapp

import (
	"bytes"
	"encoding/json"
	"testing"
	"time"

	mc "github.com/purpshell/meowcaller"
	"github.com/purpshell/meowcaller/signaling"
)

type fakeCamera struct {
	grouped bool
	offerFixture
	started, accepted, enabled, stopped, frames int
	key                                         func()
	event                                       func(mc.VideoState)
	group                                       func(mc.GroupCallState)
	sink                                        mc.VideoSink
}

func (f *fakeCamera) StartVideo() error  { f.started++; return nil }
func (f *fakeCamera) AcceptVideo() error { f.accepted++; return nil }
func (f *fakeCamera) StopVideo() error   { f.stopped++; return nil }
func (f *fakeCamera) SetVideoEnabled(b bool) error {
	if b {
		f.enabled++
	}
	return nil
}
func (f *fakeCamera) SetVideoOrientation(int) error                         { return nil }
func (f *fakeCamera) OnVideoState(cb func(mc.VideoState))                   { f.event = cb }
func (f *fakeCamera) OnVideoKeyframeRequest(cb func())                      { f.key = cb }
func (f *fakeCamera) OnGroupState(cb func(mc.GroupCallState))               { f.group = cb }
func (f *fakeCamera) ReceiveVideo(s mc.VideoSink)                           { f.sink = s }
func (f *fakeCamera) SendVideoWithDuration(_ []byte, _ time.Duration) error { f.frames++; return nil }
func (f *fakeCamera) GroupState() (mc.GroupCallState, bool)                 { return mc.GroupCallState{}, f.grouped }
func activeVideo(t *testing.T) (*Engine, *session, *fakeCamera) {
	e, s := local(t)
	f := &fakeCamera{offerFixture: offerFixture{phase: mc.CallPhaseActive}}
	s.peer = "123@s.whatsapp.net"
	s.offerID, s.sound, s.call = "owner", newAudio(), f
	s.attach(f, s.sound)
	return e, s, f
}
func cam(e *Engine, op, ticket, grant string) object {
	b, _ := json.Marshal(object{"id": "owner", "phase": "confirmed", "op": op, "ticket": ticket, "grant": grant})
	var r object
	_ = json.Unmarshal(e.VideoControl(b), &r)
	return r
}
func packet(grant string) []byte { return append([]byte(grant), 0, 0, 0, 0, 1, 0x65) }
func TestVideoUpgradeNeedsTwoVerdicts(t *testing.T) {
	e, s, f := activeVideo(t)
	if e.VideoControl([]byte(`{"id":"owner","op":"approve"}`)) != nil || e.VideoControl([]byte(`{"id":"old","op":"approve","phase":"confirmed"}`)) != nil || f.started != 0 {
		t.Fatal("owner gate")
	}
	ticket := cam(e, "review", "", "")["ticket"].(string)
	grant := cam(e, "approve", ticket, "")["grant"].(string)
	if f.started != 1 || e.VideoFrame(packet(grant)) != nil || f.frames != 0 || cam(e, "state", "", grant)["accepted"] != false {
		t.Fatal("media before peer")
	}
	f.event(mc.VideoState{Raw: signaling.VideoStateUpgradeAccept})
	if e.VideoFrame(packet(grant)) == nil || f.frames != 1 {
		t.Fatal("missing sender")
	}
	f.event(mc.VideoState{Raw: signaling.VideoStateEnabled, Orientation: 1})
	f.key()
	if cam(e, "state", "", grant)["key"] != true || cam(e, "state", "", grant)["key"] != false {
		t.Fatal("keyframe request not consumed once")
	}
	buf := []byte{0, 0, 0, 1, 0x65}
	_ = f.sink.WriteVideo(buf)
	buf[4] = 0
	if !bytes.Equal(e.VideoFrame(append([]byte(grant), 0)), []byte{0, 0, 0, 1, 0x65}) {
		t.Fatal("video buffer aliased")
	}
	if cam(e, "stop", "", "old") != nil || cam(e, "stop", "", grant) == nil || s.mode != "active" || s.sound == nil || f.stopped != 1 {
		t.Fatal("stop must preserve audio")
	}
	f.event(mc.VideoState{Raw: signaling.VideoStateEnabled})
	if e.VideoFrame(packet(grant)) != nil || f.frames != 1 {
		t.Fatal("late frame")
	}
	if cam(e, "approve", ticket, "") != nil {
		t.Fatal("replayed ticket")
	}
	second := cam(e, "approve", cam(e, "review", "", "")["ticket"].(string), "")["grant"].(string)
	if grant == second || cam(e, "stop", "", grant) != nil {
		t.Fatal("reused approval")
	}
	f.event(mc.VideoState{Raw: signaling.VideoStateUpgradeReject})
	if cam(e, "state", "", second) != nil || e.VideoFrame(packet(second)) != nil {
		t.Fatal("remote rejected")
	}
}
func TestVideoRemoteRequestIsNeitherApprovalNorGroupPermission(t *testing.T) {
	e, s, f := activeVideo(t)
	f.event(mc.VideoState{Raw: signaling.VideoStateUpgradeRequestV2})
	if s.status().(object)["videoRequest"] != true || f.accepted != 0 || f.enabled != 0 || cam(e, "approve", "", "") != nil {
		t.Fatal("automatic acceptance")
	}
	old := cam(e, "review", "", "")["ticket"].(string)
	f.event(mc.VideoState{Raw: signaling.VideoStateUpgradeCancel})
	f.event(mc.VideoState{Raw: signaling.VideoStateUpgradeRequestV2})
	if cam(e, "approve", old, "") != nil || f.accepted != 0 {
		t.Fatal("stale approval")
	}
	fresh := cam(e, "review", "", "")["ticket"].(string)
	approved := cam(e, "approve", fresh, "")["grant"].(string)
	if f.accepted != 1 || f.enabled != 1 || e.VideoFrame(packet(approved)) == nil {
		t.Fatal("approved inbound")
	}
	f.group(mc.GroupCallState{})
	if cam(e, "state", "", approved) != nil || cam(e, "approve", "", "") != nil || e.VideoFrame(packet(approved)) != nil || s.mode != "active" {
		t.Fatal("group takeover")
	}
}

func TestVideoApprovalBoundToOwnerDialogPeerAndCurrentSession(t *testing.T) {
	e, s, f := activeVideo(t)
	first := cam(e, "review", "", "")
	if first["phone"] != "+123" || first["incoming"] != false {
		t.Fatal("review identity")
	}
	token := first["ticket"].(string)
	if cam(e, "approve", "", "") != nil {
		t.Fatal("approval without review")
	}
	second := cam(e, "review", "", "")["ticket"].(string)
	if cam(e, "approve", token, "") != nil {
		t.Fatal("superseded review")
	}
	s.video.reviewed = time.Now().Add(-2 * time.Minute)
	if cam(e, "approve", second, "") != nil {
		t.Fatal("expired review")
	}
	fresh := cam(e, "review", "", "")["ticket"].(string)
	s.peer = "456@s.whatsapp.net"
	if cam(e, "approve", fresh, "") != nil || f.started != 0 {
		t.Fatal("peer changed")
	}
	s.peer = "123@s.whatsapp.net"
	f.event(mc.VideoState{Raw: signaling.VideoStateUpgradeRequest})
	if cam(e, "approve", fresh, "") != nil {
		t.Fatal("pending request changed")
	}
	offer := cam(e, "review", "", "")
	if offer["incoming"] != true {
		t.Fatal("incoming prompt")
	}
	result := cam(e, "approve", offer["ticket"].(string), "")
	key := result["grant"].(string)
	f.grouped = true
	if e.VideoFrame(packet(key)) != nil {
		t.Fatal("roster callback pending")
	}
	f.grouped = false
	s.peer = "456@s.whatsapp.net"
	if e.VideoFrame(packet(key)) != nil {
		t.Fatal("peer changed during call")
	}
	s.peer = "123@s.whatsapp.net"
	e.current.Store(nil)
	if e.VideoFrame(packet(key)) != nil || cam(e, "state", "", key) != nil {
		t.Fatal("signed out")
	}
	e.current.Store(s)
	f.end("ended")
	if e.VideoFrame(packet(key)) != nil || cam(e, "state", "", key) != nil || f.frames != 0 {
		t.Fatal("ended call")
	}
}
