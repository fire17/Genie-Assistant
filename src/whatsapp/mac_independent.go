//go:build !android && !ios && !js

package whatsapp

import (
	"context"
	"strings"
	"time"

	"github.com/polymorfa/hypermeow/types"
)

// MacEngine is owned by the private native WhatsApp process. Phone pairing,
// mailbox and ordinary JSON requests cannot invoke Self.
type MacEngine struct {
	*Engine
	ready     macSelf // guarded by Engine.mu
	copyReady macCopy // guarded by Engine.mu
}

func OpenMac(dir string) *MacEngine {
	return &MacEngine{Engine: &Engine{dir: dir, managedNetwork: true}}
}

// A transition closes this channel. Even reconnecting the same account
// requires a new lookup, without retaining the previous session or database.
type macSelf struct {
	transition <-chan struct{}
	pn, lid    types.JID
}

type macSender interface {
	receiptSender
	IsLoggedIn() bool
}

// Self never accepts a destination. Lookup uses only the native session's
// device identity. A separate explicit send consumes exactly one lookup.
func (e *MacEngine) Self(send bool, account, text string) map[string]any {
	e.mu.Lock()
	defer e.mu.Unlock()
	s := e.current.Load()
	if s != nil {
		if reply, err := e.self(s, s.client, send, account, text); err == nil {
			return reply
		}
	}
	return object{"error": "unavailable"}
}

func (e *MacEngine) self(s *session, client macSender, send bool, account, text string) (object, error) {
	previous := e.ready
	e.ready = macSelf{}
	s.mu.Lock()
	id := macSelf{s.pairChanged, s.client.Store.GetJID().ToNonAD(), s.client.Store.GetLID().ToNonAD()}
	online := s.linked && s.phase == "online" && client.IsLoggedIn() && s.ctx.Err() == nil
	s.mu.Unlock()
	if !online || id.transition == nil || !phoneJID(id.pn) || !number.MatchString(id.pn.User) ||
		id.lid.Server != types.HiddenUserServer || !friendUser.MatchString(id.lid.User) {
		return nil, invalid
	}
	owner := friendHash(id.pn)
	jid := id.pn.String()
	if !send {
		if account != "" || text != "" {
			return nil, invalid
		}
		e.ready = id
		row := object{"jid": jid, "name": "You", "at": 0, "unread": 0, "text": "", "kind": "", "fav": false, "pinned": false, "archived": false}
		return object{"account": owner, "chats": []object{row}}, nil
	}
	if previous != id || account != owner || strings.TrimSpace(text) == "" || len(text) > 65536 {
		return nil, invalid
	}
	ctx, cancel := context.WithTimeout(s.ctx, 30*time.Second)
	defer cancel()
	if _, err := s.db.ExecContext(ctx, "INSERT OR IGNORE INTO conversations(jid) VALUES(?)", jid); err != nil {
		return nil, err
	}
	select {
	case <-id.transition:
		return nil, invalid
	default:
	}
	// A phone JID would be converted via a contact mapping by the transport.
	// Only our own authenticated LID is a valid target for this operation.
	reply, err := s.deliverText(ctx, client, id.lid, request{JID: jid, Text: text})
	if err != nil {
		return nil, err
	}
	reply["account"] = owner
	return reply, nil
}
