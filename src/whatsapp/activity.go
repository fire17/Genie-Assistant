package whatsapp

import (
	"time"

	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

// Only the focused thread may hold transient activity. The session mutex
// protects this state. It never enters chat history, logs or notifications.
type threadActivity struct {
	chat, alias  types.JID
	focusedUntil time.Time
	peers        map[types.JID]peerActivity
}

type peerActivity struct {
	voice bool
	until time.Time
}

const activityTTL = 6 * time.Second

// The existing foreground state poll supplies the current focus. Merely
// reading generic state, e.g. from the background host, reveals nothing.
func (s *session) activityFor(raw string, now time.Time) object {
	j, err := types.ParseJID(raw)
	s.mu.Lock()
	defer s.mu.Unlock()
	a := &s.activity
	if err != nil || !supported(j) || j.ToNonAD().String() != raw || !s.linked || s.phase != "online" || s.ctx.Err() != nil {
		*a = threadActivity{}
		return nil
	}
	if j != a.chat || !now.Before(a.focusedUntil) {
		*a = threadActivity{chat: j, focusedUntil: now.Add(activityTTL)}
		// Resolve a direct-chat alias only on focus changes, from the existing
		// local LID mapping. Never subscribe to or request a contact's presence.
		if j.Server != types.GroupServer && s.client != nil && s.client.Store != nil && s.client.Store.LIDs != nil {
			var alias types.JID
			s.mu.Unlock()
			if j.Server == types.DefaultUserServer {
				alias, _ = s.client.Store.LIDs.GetLIDForPN(s.ctx, j)
			}
			if j.Server == types.HiddenUserServer {
				alias, _ = s.client.Store.LIDs.GetPNForLID(s.ctx, j)
			}
			s.mu.Lock()
			if a.chat != j || s.ctx.Err() != nil {
				return nil
			}
			a.alias = alias.ToNonAD()
		}
	}
	a.focusedUntil = now.Add(activityTTL)
	var typing, recording int64
	for sender, p := range a.peers {
		ms := p.until.Sub(now).Milliseconds()
		if ms <= 0 {
			delete(a.peers, sender)
			continue
		}
		if p.voice {
			recording = max(recording, ms)
		} else {
			typing = max(typing, ms)
		}
	}
	if typing == 0 && recording == 0 {
		return nil
	}
	return object{"typing": typing, "recording": recording}
}

// Passive only. Suppressed updates remain absent rather than forcing an
// online announcement. A pause or message clears only its own participant.
func (s *session) activityEvent(v *events.ChatPresence, now time.Time) {
	if v == nil || v.IsFromMe {
		return
	}
	j, sender, alt := v.Chat.ToNonAD(), v.Sender.ToNonAD(), v.SenderAlt.ToNonAD()
	if !supported(j) || !supported(sender) || sender.Server == types.GroupServer {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	a := &s.activity
	if !s.linked || s.phase != "online" || !now.Before(a.focusedUntil) || s.ctx.Err() != nil {
		*a = threadActivity{}
		return
	}
	if j.Server != types.GroupServer && sender != j && alt != j {
		return
	}
	if j != a.chat && j != a.alias && (j.Server == types.GroupServer || alt != a.chat) {
		return
	}
	if a.chat.Server == types.GroupServer {
		if j != a.chat {
			return
		}
		if alt.Server == types.DefaultUserServer && alt.User != "" {
			sender = alt
		}
	} else {
		sender = a.chat
	}
	if v.State != types.ChatPresenceComposing || (v.Media != types.ChatPresenceMediaText && v.Media != types.ChatPresenceMediaAudio) {
		delete(a.peers, sender)
		return
	}
	if a.peers == nil {
		a.peers = make(map[types.JID]peerActivity)
	}
	a.peers[sender] = peerActivity{voice: v.Media == types.ChatPresenceMediaAudio, until: now.Add(activityTTL)}
}
