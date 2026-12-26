package whatsapp

import (
	"cmp"
	"slices"
	"time"

	"github.com/polymorfa/hypermeow/proto/waHistorySync"
	"github.com/polymorfa/hypermeow/types"
)

// Rank a private copy. Keep per-thread message order and the single SQLite
// writer intact. No network lookups or account identifiers leave this session.
func (s *session) historyPriority(chats []*waHistorySync.Conversation, now time.Time) []*waHistorySync.Conversation {
	if len(chats) < 2 {
		return chats
	}
	var focus string
	visible := make(map[string]bool)
	s.mu.Lock()
	if now.Before(s.activity.focusedUntil) {
		if !s.activity.chat.IsEmpty() {
			focus = s.activity.chat.String()
		}
		for j := range s.activity.watch {
			visible[j.String()] = true
		}
	}
	s.mu.Unlock()
	priority := func(c *waHistorySync.Conversation) int {
		jid, pn := c.GetID(), c.GetPnJID()
		switch {
		case focus != "" && (focus == jid || focus == pn):
			return 0
		case visible[jid] || visible[pn]:
			return 1
		case c.GetArchived():
			return 5
		case c.GetPinned() > 0:
			return 2
		case c.GetUnreadCount() > 0 || c.GetMarkedAsUnread():
			return 3
		default:
			return 4
		}
	}
	latest := func(c *waHistorySync.Conversation) uint64 {
		return max(c.GetConversationTimestamp(), c.GetLastMsgTimestamp())
	}
	ordered := slices.Clone(chats)
	slices.SortStableFunc(ordered, func(a, b *waHistorySync.Conversation) int {
		if order := cmp.Compare(priority(a), priority(b)); order != 0 {
			return order
		}
		return cmp.Compare(latest(b), latest(a))
	})
	return ordered
}

// Reuse the foreground-only, coalescing activity signal after committing a
// message. An offscreen inbox arrival can move to the top. A background
// connection or a different open room needs no immediate UI work.
func (s *session) wakeVisible(j types.JID) {
	s.mu.Lock()
	defer s.mu.Unlock()
	a := &s.activity
	if s.phase == "online" && s.linked && time.Now().Before(a.focusedUntil) &&
		len(a.watch) > 0 && (a.chat.IsEmpty() || a.watch[j] != nil) {
		s.notifyActivity()
	}
}
