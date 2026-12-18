package whatsapp

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"time"

	"github.com/polymorfa/hypermeow/types"
	mc "github.com/purpshell/meowcaller"
	"github.com/purpshell/meowcaller/signaling"
)

// A call is always audio first. Only the native foreground controller can
// exchange an approved offer for a short-lived media grant. Neither grant
// nor encoded video crosses the WebView, the event log or the database.
type videoCall interface {
	StartVideo() error
	AcceptVideo() error
	StopVideo() error
	SetVideoEnabled(bool) error
	SetVideoOrientation(int) error
	OnVideoState(func(mc.VideoState))
	OnVideoKeyframeRequest(func())
	ReceiveVideo(mc.VideoSink)
	SendVideoWithDuration([]byte, time.Duration) error
}

var _ videoCall = (*mc.Call)(nil)

type videoSession struct {
	id, peer              string
	ticket                string
	reviewed              time.Time
	call                  videoCall
	request, grant        string
	accepted, remote, key bool
	turn                  int
	frames                chan []byte
	last                  time.Time
}

const maxVideoFrame = 4 << 20

// All fields are guarded by voice.lock. Never hold it during a library
// call, as signaling and frame delivery can call back synchronously.
func (x *videoSession) clear() {
	x.request, x.grant, x.ticket = "", "", ""
	x.accepted, x.remote, x.key = false, false, false
	x.turn, x.frames, x.last = 0, nil, time.Time{}
}
func (v *voice) attachVideo(c mediaCall) {
	vc, ok := c.(videoCall)
	if !ok {
		return
	}
	v.lock.Lock()
	if v.call != c || v.groupCall {
		v.lock.Unlock()
		return
	}
	x := &videoSession{call: vc, id: v.offerID, peer: v.peer}
	v.video = x
	v.lock.Unlock()
	if gc, ok := c.(interface{ OnGroupState(func(mc.GroupCallState)) }); ok {
		gc.OnGroupState(func(mc.GroupCallState) {
			v.lock.Lock()
			if v.video != x {
				v.lock.Unlock()
				return
			}
			stop := x.grant != ""
			x.clear()
			v.groupCall, v.video = true, nil
			v.lock.Unlock()
			if stop {
				go vc.StopVideo()
			}
		})
	}
	vc.OnVideoState(func(state mc.VideoState) {
		v.lock.Lock()
		defer v.lock.Unlock()
		if v.video != x || v.mode != "active" {
			return
		}
		switch state.Raw {
		case signaling.VideoStateUpgradeRequest, signaling.VideoStateUpgradeRequestV2:
			if x.grant == "" && x.request == "" {
				x.ticket = ""
				x.request = rand.Text()
			}
		case signaling.VideoStateUpgradeCancel, signaling.VideoStateUpgradeReject:
			x.clear()
		case signaling.VideoStateUpgradeAccept:
			if x.grant != "" {
				x.accepted = true
			}
		case signaling.VideoStateEnabled:
			if x.grant != "" {
				x.accepted, x.remote = true, true
				x.turn = state.Orientation & 3
			}
		case signaling.VideoStateDisabled, signaling.VideoStateStopped:
			// Peers may send stopped before accepting our upgrade (receive only).
			x.remote = false
			if x.frames != nil {
				x.frames = make(chan []byte, 4)
			}
		}
	})
	vc.OnVideoKeyframeRequest(func() {
		v.lock.Lock()
		defer v.lock.Unlock()
		if v.video == x && x.grant != "" {
			x.key = true
		}
	})
	vc.ReceiveVideo(mc.VideoSinkFunc(func(au []byte) {
		if len(au) == 0 || len(au) > maxVideoFrame {
			return
		}
		v.lock.Lock()
		defer v.lock.Unlock()
		if v.video == x && x.accepted && x.grant != "" && x.remote {
			push(x.frames, bytes.Clone(au))
		}
	}))
}

func videoResult(data object) []byte { b, _ := json.Marshal(data); return b }

// The library may dispatch a roster change asynchronously. Check it again
// immediately before sharing, even when our callback has not yet run.
func (x *videoSession) group() bool {
	if group, ok := x.call.(interface {
		GroupState() (mc.GroupCallState, bool)
	}); ok {
		_, active := group.GroupState()
		return active
	}
	return false
}
func (v *voice) videoActive(x *videoSession) bool {
	return x != nil && v.video == x && v.mode == "active" && !v.groupCall && v.offerID == x.id && v.peer == x.peer
}

// Each native dialog gets a one-use ticket bound to this audio call,
// its peer, and the specific pending offer (or absence of an offer).
func (e *Engine) VideoControl(input []byte) []byte {
	var r struct {
		ID, Op, Phase, Ticket, Grant string
		Turn                         int
	}
	s := e.current.Load()
	if s == nil || json.Unmarshal(input, &r) != nil || r.ID == "" {
		return nil
	}
	v := &s.voice
	v.lock.Lock()
	x := v.video
	if !v.videoActive(x) || x.id != r.ID || s.ctx.Err() != nil || e.current.Load() != s {
		v.lock.Unlock()
		return nil
	}
	if r.Op == "review" && x.grant == "" {
		x.ticket, x.reviewed = rand.Text(), time.Now()
		data := object{"ok": true, "name": v.name, "ticket": x.ticket, "incoming": x.request != ""}
		if peer, err := types.ParseJID(x.peer); err == nil && peer.Server == types.DefaultUserServer {
			data["phone"] = "+" + peer.User
		}
		v.lock.Unlock()
		return videoResult(data)
	}
	if r.Op == "approve" && r.Phase == "confirmed" && r.Ticket != "" && r.Ticket == x.ticket && x.grant == "" && time.Since(x.reviewed) < time.Minute {
		x.ticket = ""
		accepting := x.request != ""
		grant := rand.Text()
		x.request, x.grant, x.frames = "", grant, make(chan []byte, 4)
		v.lock.Unlock()
		var err error
		if x.group() {
			err = invalid
		} else if accepting {
			err = x.call.AcceptVideo()
			if err == nil {
				v.lock.Lock()
				valid := v.videoActive(x) && x.grant == grant && s.ctx.Err() == nil && e.current.Load() == s
				v.lock.Unlock()
				if !valid || x.group() {
					err = invalid
				} else {
					err = x.call.SetVideoEnabled(true)
				}
			}
		} else {
			err = x.call.StartVideo()
		}
		v.lock.Lock()
		if v.video != x || x.grant != grant {
			v.lock.Unlock()
			return nil
		}
		if err != nil || !v.videoActive(x) || e.current.Load() != s || s.ctx.Err() != nil {
			x.clear()
			v.lock.Unlock()
			x.call.StopVideo()
			return nil
		}
		if accepting {
			x.accepted = true
		}
		v.lock.Unlock()
		return videoResult(object{"ok": true, "grant": grant})
	}
	if r.Grant == "" || r.Grant != x.grant {
		v.lock.Unlock()
		return nil
	}
	switch r.Op {
	case "stop":
		x.clear()
		v.lock.Unlock()
		x.call.StopVideo()
		return videoResult(object{"ok": true})
	case "orientation":
		if !x.accepted || r.Turn < 0 || r.Turn > 3 {
			v.lock.Unlock()
			return nil
		}
		v.lock.Unlock()
		if x.call.SetVideoOrientation(r.Turn) != nil {
			return nil
		}
		return videoResult(object{"ok": true})
	case "state":
		data := object{"ok": true, "accepted": x.accepted, "remote": x.remote, "turn": x.turn, "key": x.key}
		if x.accepted {
			x.key = false
		}
		v.lock.Unlock()
		return videoResult(data)
	}
	v.lock.Unlock()
	return nil
}

// An empty payload polls for one received H.264 Annex B access unit.
func (e *Engine) VideoFrame(input []byte) []byte {
	key, frame, ok := bytes.Cut(input, []byte{0})
	s := e.current.Load()
	if !ok || len(key) == 0 || s == nil || len(frame) > maxVideoFrame {
		return nil
	}
	v := &s.voice
	v.lock.Lock()
	x := v.video
	if !v.videoActive(x) || !x.accepted || x.grant != string(key) || s.ctx.Err() != nil || e.current.Load() != s {
		v.lock.Unlock()
		return nil
	}
	if len(frame) == 0 {
		defer v.lock.Unlock()
		select {
		case data := <-x.frames:
			return data
		default:
			return nil
		}
	}
	now := time.Now()
	duration := now.Sub(x.last)
	if duration > time.Second || duration < time.Millisecond {
		duration = 0
	}
	x.last = now
	v.lock.Unlock()
	if x.group() || x.call.SendVideoWithDuration(frame, duration) != nil {
		return nil
	}
	return []byte{1}
}
