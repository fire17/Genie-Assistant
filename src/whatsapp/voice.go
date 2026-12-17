package whatsapp

import (
	"context"
	"encoding/binary"
	"io"
	"sync"
	"time"

	"github.com/polymorfa/hypermeow/types"
	mc "github.com/purpshell/meowcaller"
)

// The audio callback must never block on a device. Drop stale samples when
// hosts fall behind, and emit one frame of silence on input underrun.
type audio struct {
	in  chan []float32
	out chan []byte
}

func newAudio() *audio { return &audio{make(chan []float32, 3), make(chan []byte, 5)} }
func (a *audio) ReadFrame() ([]float32, error) {
	select {
	case f := <-a.in:
		return f, nil
	default:
		return make([]float32, mc.FrameSamples), nil
	}
}
func (a *audio) Close() error { return nil }
func push[T any](q chan T, x T) {
	select {
	case q <- x:
		return
	default:
	}
	select {
	case <-q:
	default:
	}
	select {
	case q <- x:
	default:
	}
}
func (a *audio) receive(samples []float32) {
	data := make([]byte, len(samples)*2)
	for i, f := range samples {
		binary.LittleEndian.PutUint16(data[i*2:], uint16(int16(max(-1, min(1, f))*32767)))
	}
	push(a.out, data)
}

type voice struct {
	lock             sync.Mutex
	call             *mc.Call
	cancelCall       context.CancelFunc
	logEnd           func(int64)
	peer, name, mode string
	since            int64
	muted            bool
	sound            *audio
}

func (v *voice) status() any {
	v.lock.Lock()
	defer v.lock.Unlock()
	if v.mode == "" {
		return nil
	}
	return object{"jid": v.peer, "name": v.name, "phase": v.mode, "muted": v.muted, "since": v.since}
}
func (v *voice) mute(flag bool) { v.lock.Lock(); v.muted = flag; v.lock.Unlock() }
func (v *voice) reset() {
	if v.logEnd != nil {
		var seconds int64
		if v.since > 0 {
			seconds = max(1, (time.Now().UnixMilli()-v.since)/1000)
		}
		v.logEnd(seconds)
		v.logEnd = nil
	}
	if v.cancelCall != nil {
		v.cancelCall()
	}
	v.call = nil
	v.sound = nil
	v.mode = ""
	v.since = 0
	v.muted = false
	v.cancelCall = nil
}
func (v *voice) end() {
	v.lock.Lock()
	c := v.call
	v.reset()
	v.lock.Unlock()
	if c != nil {
		go c.Hangup()
	}
}
func (s *session) dial(j types.JID, name string) (object, error) {
	if j.Server != types.DefaultUserServer && j.Server != types.HiddenUserServer {
		return nil, invalid
	}
	v := &s.voice
	v.lock.Lock()
	if v.mode != "" {
		v.lock.Unlock()
		return nil, invalid
	}
	started := time.Now().UnixMilli()
	v.logEnd = func(seconds int64) {
		s.db.ExecContext(s.ctx, "INSERT OR IGNORE INTO outgoing_calls(started,jid,seconds) VALUES(?,?,?)", started, j.String(), seconds)
	}
	ctx, cancel := context.WithCancel(s.ctx)
	a := newAudio()
	v.peer, v.name, v.mode, v.sound, v.cancelCall = j.String(), first(name, j.User), "dialing", a, cancel
	v.lock.Unlock()
	go func() {
		c, err := s.calls.Call(ctx, s.address(j).String())
		v.lock.Lock()
		if v.sound != a {
			v.lock.Unlock()
			if c != nil {
				c.Hangup()
			}
			return
		}
		if err != nil || c == nil {
			v.reset()
			v.lock.Unlock()
			return
		}
		v.call = c
		v.mode = "ringing"
		v.lock.Unlock()
		ready := func() {
			v.lock.Lock()
			defer v.lock.Unlock()
			if v.call == c && v.since == 0 {
				v.mode = "active"
				v.since = time.Now().UnixMilli()
			}
		}
		ended := func(string) {
			v.lock.Lock()
			defer v.lock.Unlock()
			if v.call == c {
				v.reset()
			}
		}
		c.OnEnd(ended)
		c.OnReady(ready)
		c.Play(a)
		c.Receive(mc.SinkFunc(a.receive))
		switch c.State() {
		case mc.CallPhaseEnded:
			ended("")
		case mc.CallPhaseActive:
			ready()
		}
	}()
	time.AfterFunc(60*time.Second, func() {
		v.lock.Lock()
		if v.sound == a && v.since == 0 {
			c := v.call
			v.reset()
			v.lock.Unlock()
			if c != nil {
				c.Hangup()
			}
			return
		}
		v.lock.Unlock()
	})
	return s.state(), nil
}
func (e *Engine) PCM(data []byte) []byte {
	s := e.current.Load()
	if s == nil {
		return nil
	}
	s.lock.Lock()
	a, muted := s.sound, s.muted
	s.lock.Unlock()
	if a == nil {
		return nil
	}
	if len(data) == mc.FrameSamples*2 && !muted {
		f := make([]float32, mc.FrameSamples)
		for i := range f {
			f[i] = float32(int16(binary.LittleEndian.Uint16(data[i*2:]))) / 32768
		}
		push(a.in, f)
	}
	select {
	case b := <-a.out:
		return b
	default:
		return nil
	}
}

var _ io.Closer = (*audio)(nil)
