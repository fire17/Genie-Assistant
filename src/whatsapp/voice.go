package whatsapp

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"io"
	"strconv"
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
	video            *videoSession
	groupCall        bool
	invited          []string
	lock             sync.Mutex
	call             mediaCall
	offerID          string
	offerGeneration  uint64
	cancelCall       context.CancelFunc
	logEnd           func(int64)
	peer, name, mode string
	since            int64
	recordingKey     string
	muted            bool
	sound            *audio
}

// Correlate a local recording with the original log row. Keep the peer
// address and the live control token out of the recording library.
func callRecordingKey(peer, direction string, started int64) string {
	if started <= 0 || peer == "" || (direction != "incoming" && direction != "outgoing") {
		return ""
	}
	sum := sha256.Sum256([]byte(peer + "\x00" + direction + "\x00" + strconv.FormatInt(started, 10)))
	return hex.EncodeToString(sum[:])
}

func (v *voice) status() any {
	v.lock.Lock()
	defer v.lock.Unlock()
	if v.mode == "" {
		return nil
	}
	return object{"videoAvailable": v.video != nil, "videoRequest": v.video != nil && v.video.request != "", "group": v.groupCall, "invited": v.invited, "jid": v.peer, "id": v.offerID, "name": v.name, "phase": v.mode, "muted": v.muted, "since": v.since, "recordingKey": v.recordingKey}
}
func (v *voice) mute(flag bool) { v.muteFor(flag, "") }
func (v *voice) muteFor(flag bool, id string) {
	v.lock.Lock()
	defer v.lock.Unlock()
	if (id == "" || id == v.offerID) && v.mode != "incoming" {
		v.muteLocked(flag)
	}
}
func (v *voice) muteLocked(flag bool) {
	v.muted = flag
	if flag && v.sound != nil {
		// Flush microphone samples already queued behind a slow sender.
		for {
			select {
			case <-v.sound.in:
			default:
				return
			}
		}
	}
}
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
	if v.video != nil {
		v.video.clear()
		v.video = nil
	}
	v.call = nil
	v.offerID = ""
	v.groupCall = false
	v.invited = nil
	v.sound = nil
	v.mode = ""
	v.since = 0
	v.recordingKey = ""
	v.muted = false
	v.cancelCall = nil
}
func (v *voice) end()                  { v.stop(false) }
func (v *voice) stop(keepRinging bool) { v.stopFor(keepRinging, "") }

// A delayed tap must not terminate the next call. Check the token under
// the same lock as reset. Native lifecycle cleanup still has no call ID.
func (v *voice) stopFor(keepRinging bool, id string) {
	v.lock.Lock()
	if id != "" && id != v.offerID {
		v.lock.Unlock()
		return
	}
	c := v.call
	// A late audio-socket cleanup or Activity pause must never reject or
	// interrupt an unanswered offer, including one on the primary device.
	if v.mode == "incoming" {
		if keepRinging {
			v.lock.Unlock()
			return
		}
		c = nil
	}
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
	return s.placeVoice(j, name, nil, func(ctx context.Context) (*mc.Call, error) {
		return s.calls.Call(ctx, s.address(j).String())
	})
}
func (s *session) placeVoice(j types.JID, name string, invited []string, place func(context.Context) (*mc.Call, error)) (object, error) {
	v := &s.voice
	v.lock.Lock()
	if v.mode != "" {
		v.lock.Unlock()
		return nil, invalid
	}
	started := time.Now().UnixMilli()
	v.recordingKey = callRecordingKey(j.String(), "outgoing", started)
	v.logEnd = func(seconds int64) {
		s.db.ExecContext(s.ctx, "INSERT OR IGNORE INTO outgoing_calls(started,jid,seconds) VALUES(?,?,?)", started, j.String(), seconds)
	}
	ctx, cancel := context.WithCancel(s.ctx)
	a := newAudio()
	v.offerID = rand.Text()
	v.groupCall = j.Server == types.GroupServer
	v.invited = invited
	v.peer, v.name, v.mode, v.sound, v.cancelCall = j.String(), first(name, j.User), "dialing", a, cancel
	v.lock.Unlock()
	go func() {
		c, err := place(ctx)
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
		v.attach(c, a)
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
func (e *Engine) PCM(data []byte) []byte { return e.pcm("", data, nil) }
func (e *Engine) pcm(callID string, data []byte, disposition *byte) []byte {
	s := e.current.Load()
	if s == nil {
		return nil
	}
	s.lock.Lock()
	if callID != "" && (s.mode != "active" || s.offerID != callID || s.ctx.Err() != nil) {
		s.lock.Unlock()
		return nil
	}
	a, muted := s.sound, s.muted
	defer s.lock.Unlock()
	if a == nil {
		return nil
	}
	// Decide local inclusion under the same lock as mute, including
	// notification controls. Never infer it from delayed UI state.
	if disposition != nil {
		*disposition = 1
	}
	if len(data) == mc.FrameSamples*2 && !muted {
		if disposition != nil {
			*disposition = 2
		}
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
