package whatsapp

import (
	"strings"
	"time"

	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

// Only the focused chat and visible inbox rows can hold transient activity.
// The session mutex protects this state. It never enters history or alerts.
type threadActivity struct {
	chat         types.JID
	focusedUntil time.Time
	watch        map[types.JID]*watchedThread
}

type watchedThread struct {
	peers map[types.JID]peerActivity
}

type peerActivity struct {
	voice bool
	until time.Time
	name  string
	alias types.JID
}

const activityTTL = 6 * time.Second
const maxActivityRows = 40

func activityJID(raw string) types.JID {
	j, err := types.ParseJID(raw)
	if err != nil || !supported(j) || j.ToNonAD().String() != raw {
		return types.EmptyJID
	}
	return j
}

// Only a foreground chat poll supplies focus. A generic state request, e.g.
// from the background host, neither changes it nor reveals any activity.
func (s *session) activitiesFor(raw string, rows []string, now time.Time) (object, object) {
	j := activityJID(raw)
	s.mu.Lock()
	defer s.mu.Unlock()
	a := &s.activity
	if !s.linked || s.phase != "online" || s.ctx.Err() != nil {
		*a = threadActivity{}
		return nil, nil
	}
	if now.Sub(s.typing.at) >= activityTTL {
		s.typing = typingSignal{}
	}
	if !now.Before(a.focusedUntil) {
		a.watch = nil
	}
	// This snapshot consumes any previous nudge that hasn't reached the host.
	select {
	case <-s.activityChanged:
	default:
	}
	// Preserve the TTL when opening a visible thread or returning to the
	// inbox. Drop data immediately for any chat outside the new viewport.
	next := threadActivity{chat: j, focusedUntil: now.Add(activityTTL), watch: make(map[types.JID]*watchedThread)}
	observe := func(id types.JID) object {
		if id.IsEmpty() {
			return nil
		}
		thread := a.watch[id]
		if thread == nil {
			thread = &watchedThread{}
		}
		next.watch[id] = thread
		return thread.snapshot(now, rows != nil)
	}
	active := observe(j)
	var visible object
	if rows != nil {
		visible = object{}
		for _, row := range rows[:min(len(rows), maxActivityRows)] {
			id := activityJID(row)
			if id == j || next.watch[id] != nil {
				continue
			}
			if summary := observe(id); summary != nil {
				visible[row] = summary
			}
		}
	}
	*a = next
	return active, visible
}

func (s *session) activityFor(raw string, now time.Time) object {
	focused, _ := s.activitiesFor(raw, nil, now)
	return focused
}

func (a *watchedThread) snapshot(now time.Time, names bool) object {
	var typing, recording int64
	var typer, recorder string
	for sender, p := range a.peers {
		ms := p.until.Sub(now).Milliseconds()
		if ms <= 0 {
			delete(a.peers, sender)
		} else if p.voice && ms > recording {
			recording, recorder = ms, p.name
		} else if !p.voice && ms > typing {
			typing, typer = ms, p.name
		}
	}
	if typing == 0 && recording == 0 {
		return nil
	}
	summary := object{"typing": typing, "recording": recording}
	if names && typer != "" {
		summary["typingName"] = typer
	}
	if names && recorder != "" {
		summary["recordingName"] = recorder
	}
	return summary
}

// Never subscribe to contacts or announce online presence. A pause or an
// incoming message clears only its own participant, including in groups.
func (s *session) activityEvent(v *events.ChatPresence, now time.Time) {
	if v == nil || v.IsFromMe {
		return
	}
	j, sender, alt := v.Chat.ToNonAD(), v.Sender.ToNonAD(), v.SenderAlt.ToNonAD()
	group := j.Server == types.GroupServer
	if !supported(j) || !supported(sender) || sender.Server == types.GroupServer || !group && sender != j && alt != j {
		return
	}
	composing := v.State == types.ChatPresenceComposing && (v.Media == types.ChatPresenceMediaText || v.Media == types.ChatPresenceMediaAudio)
	s.mu.Lock()
	defer s.mu.Unlock()
	a := &s.activity
	if !s.linked || s.phase != "online" || !now.Before(a.focusedUntil) || s.ctx.Err() != nil {
		*a = threadActivity{}
		return
	}
	if len(a.watch) == 0 {
		return
	}
	id := j
	if !group && a.watch[id] == nil {
		// Resolve a missing direct-chat alias only when an event needs it,
		// using the local store, never a network lookup on scroll.
		id = alt
		if sender != j {
			id = sender
		}
		if id.IsEmpty() && s.client != nil && s.client.Store != nil && s.client.Store.LIDs != nil {
			watch := a.watch
			possible := false
			for target, thread := range watch {
				if target.Server != types.GroupServer && target.Server != j.Server && (composing || len(thread.peers) != 0) {
					possible = true
					break
				}
			}
			if !possible {
				return
			}
			s.mu.Unlock()
			id = s.pictureAlias(j)
			s.mu.Lock()
			if a.watch[id] != watch[id] {
				return
			}
		}
		if !supported(id) || id.Server == types.GroupServer {
			return
		}
	}
	thread := a.watch[id]
	if thread == nil || s.ctx.Err() != nil {
		return
	}
	if !group {
		sender = id
	} else if _, known := thread.peers[sender]; !known {
		// Group chat-state and message events can identify the same sender
		// by phone or LID. Whichever came first owns the timer.
		for key, peer := range thread.peers {
			if key == alt || peer.alias == sender {
				sender = key
				break
			}
		}
	}
	if !composing {
		if _, active := thread.peers[sender]; active {
			delete(thread.peers, sender)
			s.notifyActivity()
		}
		return
	}
	if thread.peers == nil {
		thread.peers = make(map[types.JID]peerActivity)
	}
	p, known := thread.peers[sender]
	voice := v.Media == types.ChatPresenceMediaAudio
	if !known || p.voice != voice || !now.Before(p.until) {
		s.notifyActivity()
	}
	p.voice = voice
	p.until = now.Add(activityTTL)
	thread.peers[sender] = p
	if group && !known && s.client != nil && s.client.Store != nil {
		s.mu.Unlock()
		if alt.IsEmpty() {
			alt = s.pictureAlias(sender)
		}
		contact := sender
		if alt.Server == types.DefaultUserServer && alt.User != "" {
			contact = alt
		}
		name := strings.Join(strings.Fields(unsafeLabel.ReplaceAllString(s.name(contact, ""), " ")), " ")
		s.mu.Lock()
		// A newer pause, disconnect or viewport change wins over a slow lookup.
		if a.watch[id] == thread && thread.peers[sender] == p {
			p.alias = alt
			if len(name) <= 256 {
				p.name = name
			}
			thread.peers[sender] = p
		}
	}
}

// Native-only wake-up. The single slot coalesces bursts without contending
// with the alert listener, incrementing history revisions or carrying data.
func (s *session) notifyActivity() {
	select {
	case s.activityChanged <- struct{}{}:
	default:
	}
}

// ActivityWake waits at most one foreground lease. 1 means check the normal
// snapshot, 0 means the lease needs rechecking, 2 retires the Android worker.
// A host pause can release the waiter without waking a client or sending data.
func (e *Engine) ActivityWake(interrupt bool) byte {
	s := e.current.Load()
	if s == nil || s.ctx.Err() != nil {
		return 2
	}
	if interrupt {
		s.notifyActivity()
		return 2
	}
	s.mu.Lock()
	remaining := time.Until(s.activity.focusedUntil)
	watching := len(s.activity.watch) > 0 && remaining > 0 && s.linked && s.phase == "online"
	s.mu.Unlock()
	if !watching {
		return 2
	}
	select {
	case <-s.ctx.Done():
		return 2
	case <-time.After(min(activityTTL, remaining)):
		return 0
	case <-s.activityChanged:
		if s.ctx.Err() != nil || e.current.Load() != s {
			return 2
		}
		return 1
	}
}
