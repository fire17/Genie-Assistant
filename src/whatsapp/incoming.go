package whatsapp

import (
	"crypto/rand"
	"github.com/polymorfa/hypermeow/types"
	mc "github.com/purpshell/meowcaller"
	"time"
)

const incomingSchema = "CREATE TABLE IF NOT EXISTS incoming_calls(started INTEGER PRIMARY KEY,jid TEXT NOT NULL,name TEXT NOT NULL,seconds INTEGER DEFAULT 0,outcome TEXT NOT NULL);"

type mediaCall interface {
	State() mc.CallPhase
	Answer() error
	Reject() error
	Hangup() error
	OnReady(func())
	OnEnd(func(string))
	Play(mc.AudioSource) *mc.Player
	Receive(mc.AudioSink)
}

func (v *voice) onEnded(c mediaCall) {
	v.lock.Lock()
	defer v.lock.Unlock()
	if v.call == c {
		v.reset()
	}
}

func (v *voice) attach(c mediaCall, a *audio) {
	ready := func() {
		v.lock.Lock()
		defer v.lock.Unlock()
		if v.call == c && v.sound == a && v.since == 0 {
			v.mode = "active"
			v.since = time.Now().UnixMilli()
		}
	}
	c.OnEnd(func(string) { v.onEnded(c) })
	v.attachVideo(c)
	c.OnReady(ready)
	c.Play(a)
	c.Receive(mc.SinkFunc(a.receive))
	switch c.State() {
	case mc.CallPhaseEnded:
		v.onEnded(c)
	case mc.CallPhaseActive:
		ready()
	}
}

func (s *session) acceptOffer(o mc.IncomingOffer) bool {
	if s.ctx.Err() != nil || o.CallID == "" || o.Video {
		return false
	}
	peer := o.Creator
	if peer.IsEmpty() {
		peer = o.From
	}
	if !supported(peer) || peer.Server == types.GroupServer {
		return false
	}
	s.lock.Lock()
	defer s.lock.Unlock()
	return s.mode == ""
}
func (s *session) offered(c *mc.Call) {
	s.lock.Lock()
	generation := s.offerGeneration
	s.lock.Unlock()
	// Never block the signaling handler while resolving a local identity.
	go func() {
		peer := s.address(c.Peer())
		fallback := "WhatsApp"
		if peer.Server == types.DefaultUserServer {
			fallback = "+" + peer.User
		}
		s.ring(c, peer, s.name(peer, fallback), generation)
	}()
}

// An offer cannot be accepted after its signaling connection has gone.
// Do not decline it for other devices or interrupt established media on a
// transient reconnect. Invalidate asynchronous caller lookups as well.
func (v *voice) loseOffers() {
	v.lock.Lock()
	defer v.lock.Unlock()
	v.offerGeneration++
	if v.mode == "incoming" {
		v.reset()
	}
}

func (s *session) ring(c mediaCall, peer types.JID, name string, generation uint64) {
	v := &s.voice
	if !supported(peer) || peer.Server == types.GroupServer || c.State() != mc.CallPhaseRinging {
		return
	}
	v.lock.Lock()
	if v.offerGeneration != generation || v.mode != "" || s.ctx.Err() != nil {
		v.lock.Unlock()
		return
	}
	started := time.Now().UnixMilli()
	v.recordingKey = callRecordingKey(peer.String(), "incoming", started)
	// A permission or confirmation sheet can outlive an offer. Bind its reply
	// to a fresh local token and the peer, never to "the current call".
	id := rand.Text()
	if group, ok := c.(interface {
		GroupState() (mc.GroupCallState, bool)
	}); ok {
		_, v.groupCall = group.GroupState()
	}
	if v.groupCall {
		name = "Group voice · " + name
	}
	v.call, v.peer, v.name, v.mode, v.offerID = c, peer.String(), name, "incoming", id
	v.logEnd = func(seconds int64) {
		outcome := "missed"
		if v.mode == "declined" {
			outcome = "declined"
		} else if seconds > 0 {
			outcome = "incoming"
		}
		if s.ctx.Err() == nil {
			s.db.ExecContext(s.ctx, "INSERT OR IGNORE INTO incoming_calls(started,jid,name,seconds,outcome) VALUES(?,?,?,?,?)", started, peer.String(), name, seconds, outcome)
			s.rev.Add(1)
			s.notifyAlerts()
		}
	}
	v.lock.Unlock()
	c.OnEnd(func(string) { v.onEnded(c) })
	if c.State() == mc.CallPhaseEnded {
		v.onEnded(c)
		return
	}
	s.notifyAlerts()
	time.AfterFunc(60*time.Second, func() {
		v.lock.Lock()
		if v.mode == "incoming" && v.offerID == id {
			v.reset()
		}
		v.lock.Unlock()
	})
}

func (s *session) answerOffer(r request) (object, error) {
	v := &s.voice
	v.lock.Lock()
	if v.mode != "incoming" || v.call == nil || r.ID == "" || r.ID != v.offerID || r.JID != v.peer || s.ctx.Err() != nil || r.Phase != "confirmed" || (r.Op != "answer" && r.Op != "reject") {
		v.lock.Unlock()
		return nil, invalid
	}
	c := v.call
	if r.Op == "reject" {
		v.mode = "declined"
		v.reset()
		v.lock.Unlock()
		if err := c.Reject(); err != nil {
			return nil, err
		}
		return s.state(), nil
	}
	v.mode = "connecting"
	v.lock.Unlock()
	s.notifyAlerts()
	if err := c.Answer(); err != nil {
		v.onEnded(c)
		return nil, err
	}
	v.lock.Lock()
	if v.call != c || v.mode != "connecting" || v.offerID != r.ID {
		v.lock.Unlock()
		return nil, invalid
	}
	a := newAudio()
	v.sound = a
	v.lock.Unlock()
	v.attach(c, a)
	time.AfterFunc(40*time.Second, func() {
		v.lock.Lock()
		stalled := v.call == c && v.since == 0
		if stalled {
			v.reset()
		}
		v.lock.Unlock()
		if stalled {
			c.Hangup()
		}
	})
	return s.state(), nil
}
