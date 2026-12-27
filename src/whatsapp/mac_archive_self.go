package whatsapp

import "github.com/polymorfa/hypermeow/types"

// Only the linked native session supplies both addresses. Neither a contact
// mapping nor a name, message direction, or supplied route is proof of self.
type archiveSelf struct {
	transition <-chan struct{}
	pn, lid    types.JID
}

func (s *session) archiveIdentity(owner, device string) archiveSelf {
	s.mu.Lock()
	defer s.mu.Unlock()
	current, _ := s.friendAccount()
	if current == "" || current != owner || s.pairChanged == nil || s.ctx.Err() != nil {
		return archiveSelf{}
	}
	jid := s.client.Store.GetJID()
	id := archiveSelf{s.pairChanged, jid.ToNonAD(), s.client.Store.GetLID().ToNonAD()}
	if (device != "" && device != jid.String()) || friendHash(id.pn) != owner ||
		!phoneJID(id.pn) || !number.MatchString(id.pn.User) ||
		id.lid.Server != types.HiddenUserServer || !friendUser.MatchString(id.lid.User) {
		return archiveSelf{}
	}
	select {
	case <-id.transition:
		return archiveSelf{}
	default:
		return id
	}
}

func (id archiveSelf) matches(jid string) bool {
	return id.transition != nil && (jid == id.pn.String() || jid == id.lid.String())
}

// Local cursor only. Recheck the old and new headers on a capability or
// identity change without refetching history or persisting the addresses.
func (id archiveSelf) scope() string {
	if id.transition == nil {
		return ""
	}
	return snapshotID("self:" + id.pn.String() + ":" + id.lid.String())
}
