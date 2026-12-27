//go:build !android && !ios && !js

package whatsapp

import (
	"context"
	"strings"
	"time"

	"github.com/polymorfa/hypermeow/types"
)

// This route belongs solely to the native Mac WhatsApp worker. Its caller
// supplies a copied conversation id, never a phone number or recipient JID.
type macCopy struct {
	identity macSelf
	jid      types.JID
}

func (e *MacEngine) Copy(send bool, owner, room, text string) object {
	e.mu.Lock()
	defer e.mu.Unlock()
	s := e.current.Load()
	if s == nil || s.client == nil {
		e.copyReady = macCopy{}
		return object{"error": "unavailable"}
	}
	return e.copyMessage(s, s.client, send, owner, room, text)
}

func (s *session) copyIdentity(client macSender) macSelf {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.linked || s.phase != "online" || s.ctx.Err() != nil || !client.IsLoggedIn() {
		return macSelf{}
	}
	return macSelf{s.pairChanged, s.client.Store.GetJID().ToNonAD(), s.client.Store.GetLID().ToNonAD()}
}

func (e *MacEngine) copyMessage(s *session, client macSender, send bool, owner, room, text string) object {
	previous := e.copyReady
	e.copyReady = macCopy{}
	reject := object{"error": "unavailable"}
	id := s.copyIdentity(client)
	digest, prefixed := strings.CutPrefix(room, "phone.whatsapp.")
	if !prefixed || !archiveKey.MatchString(digest) || id.transition == nil || !phoneJID(id.pn) || !number.MatchString(id.pn.User) || owner != friendHash(id.pn) || e.current.Load() != s {
		return reject
	}
	if !send && text != "" || send && (previous.identity != id || strings.TrimSpace(text) == "" || len(text) > 65536) {
		return reject
	}
	ctx, cancel := context.WithTimeout(s.ctx, 30*time.Second)
	defer cancel()
	j, name, ok := s.resolveCopy(ctx, id, owner, digest)
	if !ok || ctx.Err() != nil || e.current.Load() != s || s.copyIdentity(client) != id {
		return reject
	}
	route := macCopy{id, j}
	wire := j
	if j == id.pn || j == id.lid {
		// Self messages use the logged-in LID, never a contact mapping.
		if id.lid.Server != types.HiddenUserServer || !friendUser.MatchString(id.lid.User) {
			return reject
		}
		wire = id.lid
	}
	if !send {
		e.copyReady = route
		row := object{"jid": j.String(), "name": name, "at": 0, "unread": 0, "text": "", "kind": "", "fav": false, "pinned": false, "archived": false, "group": j.Server == types.GroupServer}
		return object{"account": owner, "chats": []object{row}}
	}
	if previous != route {
		return reject
	}
	// Only the explicit send may create a row. Never overwrite a local name,
	// draft, read cursor, or archive preference with data from the copy.
	if _, err := s.db.ExecContext(ctx, "INSERT OR IGNORE INTO conversations(jid,name) VALUES(?,?)", j.String(), name); err != nil {
		return reject
	}
	if e.current.Load() != s || s.copyIdentity(client) != id {
		return reject
	}
	select {
	case <-id.transition:
		return reject
	default:
	}
	out, err := s.deliverText(ctx, client, wire, request{JID: j.String(), Text: text})
	if err != nil || out["id"] == "" {
		return object{"error": "unknown", "account": owner}
	}
	out["account"] = owner
	return out
}

// All candidates are from this Mac account. A name never determines a
// destination. Resolving a missing row does not query WhatsApp or write data.
func (s *session) resolveCopy(ctx context.Context, id macSelf, owner, digest string) (types.JID, string, bool) {
	var none types.JID
	matches := func(jid string) bool { return snapshotID("wa:"+owner+":"+jid) == digest }
	if matches(id.pn.String()) {
		return id.pn, "You", true
	}
	if !id.lid.IsEmpty() && matches(id.lid.String()) {
		return id.lid, "You", true
	}
	rows, err := s.db.QueryContext(ctx, "SELECT jid FROM conversations")
	if err != nil {
		return none, "", false
	}
	defer rows.Close()
	var addr string
	for rows.Next() {
		var candidate string
		if rows.Scan(&candidate) != nil {
			return none, "", false
		}
		if matches(candidate) {
			if addr != "" && addr != candidate {
				return none, "", false
			}
			addr = candidate
		}
	}
	if rows.Err() != nil || rows.Close() != nil {
		return none, "", false
	}
	if addr != "" {
		j, err := types.ParseJID(addr)
		if err != nil || !snapshotJID.MatchString(addr) || !supported(j) || j.ToNonAD() != j || j.String() != addr {
			return none, "", false
		}
		var name string
		if s.db.QueryRowContext(ctx, "SELECT name FROM conversations WHERE jid=?", addr).Scan(&name) != nil {
			return none, "", false
		}
		return j, name, true
	}
	// Reuse the existing address book and saved-contact checks. They exclude
	// push names, digits guessed from a LID and new number discovery.
	book, err := s.addressBook(ctx)
	if err != nil {
		return none, "", false
	}
	contacts, _ := book["contacts"].([]groupContact)
	for _, c := range contacts {
		if !matches(c.JID) {
			continue
		}
		if addr != "" && addr != c.JID {
			return none, "", false
		}
		addr = c.JID
	}
	j, err := types.ParseJID(addr)
	if err != nil || !phoneJID(j) || !number.MatchString(j.User) || j.String() != addr {
		return none, "", false
	}
	name, err := s.savedPhoneName(ctx, j)
	return j, name, err == nil && name != ""
}
