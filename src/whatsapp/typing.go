package whatsapp

import (
	"context"
	"encoding/json"
	"time"

	"github.com/polymorfa/hypermeow/types"
)

type chatPresenceSender interface {
	SendChatPresence(context.Context, types.JID, types.ChatPresence, types.ChatPresenceMedia) error
}

type typingSignal struct {
	chat  types.JID
	phase string
	at    time.Time
}

// A typing hint never needs the draft, attachments or any other request fields.
func exactTypingRequest(data []byte, r request) bool {
	var wire map[string]string
	return json.Unmarshal(data, &wire) == nil && len(wire) == 4 && wire["op"] == "typing" &&
		wire["jid"] == r.JID && wire["phase"] == r.Phase && wire["account"] == r.Account
}

// Serialize only these ephemeral signals, never blocking state, calls, reads
// or navigation. A stale hint must not be queued for a later connection.
func (s *session) sendTyping(r request, client chatPresenceSender, now time.Time) (object, error) {
	j := activityJID(r.JID)
	if j.IsEmpty() || !forwardJID.MatchString(r.JID) || j.Server != types.GroupServer && !friendUser.MatchString(j.User) {
		return nil, invalid
	}
	state, media := types.ChatPresenceComposing, types.ChatPresenceMediaText
	switch r.Phase {
	case "composing":
	case "recording":
		media = types.ChatPresenceMediaAudio
	case "paused":
		state = types.ChatPresencePaused
	default:
		return nil, invalid
	}
	// Desktop requests may race. A quick stop must follow a start that is
	// still on the wire, while a later start can wait for the next edit.
	if state == types.ChatPresencePaused {
		s.typingMu.Lock()
	} else if !s.typingMu.TryLock() {
		return nil, invalid
	}
	defer s.typingMu.Unlock()
	s.mu.Lock()
	defer s.mu.Unlock()
	account, lid := s.friendAccount()
	peer := friendHash(j)
	if s.ctx.Err() != nil || s.phase != "online" || account == "" || account != r.Account || peer == account || peer == lid {
		return nil, invalid
	}
	last := s.typing
	if state == types.ChatPresencePaused {
		// Closing the composer can race the next focus poll. Allow a stop
		// only for the same chat that actually started composing.
		if last.chat != j || now.Sub(last.at) >= activityTTL {
			return object{}, nil
		}
	} else {
		if s.activity.chat != j || !now.Before(s.activity.focusedUntil) {
			return object{"error": "focus"}, nil
		}
		if last.chat == j && last.phase == r.Phase && now.Sub(last.at) < 2*time.Second {
			return object{}, nil
		}
	}
	ctx, cancel := context.WithTimeout(s.ctx, time.Second)
	defer cancel()
	signal := typingSignal{chat: j, phase: r.Phase, at: now}
	if state == types.ChatPresencePaused {
		signal = typingSignal{}
	}
	s.typing = signal
	s.mu.Unlock()
	err := client.SendChatPresence(ctx, j, state, media)
	s.mu.Lock()
	if err != nil && s.typing == signal {
		s.typing = typingSignal{}
	}
	return object{}, err
}
