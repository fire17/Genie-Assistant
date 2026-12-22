package whatsapp

import (
	"bytes"
	"encoding/json"
	mc "github.com/purpshell/meowcaller"
)

// Notification actions can outlive a call. A local one-use call ID binds
// every action and audio frame to the already connected media session.
// No account identifiers, peer names or remotely supplied IDs leave here.
func (e *Engine) CallControl(input []byte) []byte {
	var r struct{ ID, Op string }
	s := e.current.Load()
	if s == nil || json.Unmarshal(input, &r) != nil || r.ID == "" {
		return []byte("{}")
	}
	v := &s.voice
	v.lock.Lock()
	if v.mode != "active" || v.offerID != r.ID || v.sound == nil || s.ctx.Err() != nil {
		v.lock.Unlock()
		return []byte("{}")
	}
	switch r.Op {
	case "hangup":
		c := v.call
		v.reset()
		v.lock.Unlock()
		if c != nil {
			go c.Hangup()
		}
		return []byte("{}")
	case "mute", "unmute":
		v.muteLocked(r.Op == "mute")
	case "state":
	default:
		v.lock.Unlock()
		return []byte("{}")
	}
	status := object{"active": true, "muted": v.muted, "since": v.since}
	v.lock.Unlock()
	result, _ := json.Marshal(status)
	return result
}

func (e *Engine) CallFrame(input []byte) []byte {
	key, frame, ok := bytes.Cut(input, []byte{0})
	if !ok || len(key) == 0 || len(frame) != mc.FrameSamples*2 {
		return nil
	}
	return e.pcm(string(key), frame, nil)
}

// RecordingFrame is native-only. It performs one normal exchange and appends
// its input disposition after the even-length 16-bit playback samples.
// Empty means the call no longer owns this stream.
func (e *Engine) RecordingFrame(input []byte) []byte {
	key, frame, ok := bytes.Cut(input, []byte{0})
	if !ok || len(key) == 0 || len(frame) != mc.FrameSamples*2 {
		return nil
	}
	var disposition byte
	down := e.pcm(string(key), frame, &disposition)
	if disposition == 0 {
		return nil
	}
	return append(down, disposition)
}
