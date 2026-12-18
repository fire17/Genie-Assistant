package whatsapp

import (
	"context"
	"crypto/rand"
	"strings"
	"sync"
	"time"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
)

type contactSender interface {
	IsLoggedIn() bool
	SendMessage(context.Context, types.JID, *e2e.Message, ...wa.SendRequestExtra) (wa.SendResponse, error)
}
type contactSelection struct {
	to, person      types.JID
	recipient, name string
}
type contactReview struct {
	sync.Mutex
	choice contactSelection
	ticket string
	until  time.Time
	busy   bool
}

// Resolve only a saved phone-number entry. Group members, push names, arbitrary
// numbers, other address books and broadcast recipients are not candidates.
func (s *session) contactChoice(ctx context.Context, to, person types.JID) (contactSelection, error) {
	var entry contactSelection
	contacts := s.client.Store.Contacts
	if contacts == nil || !phoneJID(person) || !number.MatchString(person.User) || person == s.client.Store.GetJID().ToNonAD() ||
		!supported(to) || !forwardJID.MatchString(to.String()) || to.ToNonAD() != to {
		return entry, invalid
	}
	contact, err := contacts.GetContact(ctx, person)
	if err != nil {
		return entry, invalid
	}
	entry.name = savedName(contact)
	if entry.name == "" || cardText(entry.name) != entry.name {
		return entry, invalid
	}
	if s.db.QueryRowContext(ctx, "SELECT name FROM conversations WHERE jid=?", to.String()).Scan(&entry.recipient) != nil {
		return entry, invalid
	}
	entry.to, entry.person = to, person
	return entry, nil
}

func (s *session) reviewContact(ctx context.Context, r request) (object, error) {
	to, err := types.ParseJID(r.JID)
	if err != nil || to.String() != r.JID {
		return nil, invalid
	}
	person, err := types.ParseJID(r.ID)
	if err != nil || person.String() != r.ID {
		return nil, invalid
	}
	choice, err := s.contactChoice(ctx, to, person)
	if err != nil || choice.name != r.Text {
		return object{"error": "changed"}, nil
	}
	review := &s.contactShare
	review.Lock()
	defer review.Unlock()
	if review.busy {
		return object{"error": "busy"}, nil
	}
	review.choice, review.ticket, review.until = choice, rand.Text(), time.Now().Add(5*time.Minute)
	return object{"id": review.ticket, "jid": to.String(), "recipient": cardText(choice.recipient), "name": choice.name, "phone": "+" + person.User}, nil
}

// A new minimal vCard with exactly the two user-reviewed fields. In
// particular no profile photo, labels, additional numbers, notes or URLs.
func contactPayload(choice contactSelection) *e2e.Message {
	safe := strings.NewReplacer("\\", "\\\\", ",", "\\,", ";", "\\;").Replace(choice.name)
	digits := choice.person.User
	card := strings.Join([]string{"BEGIN:VCARD", "VERSION:3.0", "N:" + safe + ";;;;", "FN:" + safe, "TEL;TYPE=CELL;waid=" + digits + ":+" + digits, "END:VCARD", ""}, "\r\n")
	return &e2e.Message{ContactMessage: &e2e.ContactMessage{DisplayName: &choice.name, Vcard: &card}}
}
func (s *session) sendContact(ctx context.Context, r request, c contactSender) (object, error) {
	state := &s.contactShare
	state.Lock()
	if r.Phase != "confirmed" || state.busy || r.ID == "" || r.ID != state.ticket || time.Now().After(state.until) {
		state.Unlock()
		return nil, invalid
	}
	choice := state.choice
	state.ticket, state.choice, state.busy = "", contactSelection{}, true
	state.Unlock()
	defer func() { state.Lock(); state.busy = false; state.Unlock() }()
	if !c.IsLoggedIn() {
		return object{"error": "offline"}, nil
	}
	current, err := s.contactChoice(ctx, choice.to, choice.person)
	if err != nil || current != choice {
		return object{"error": "changed"}, nil
	}
	return s.sendShared(ctx, c, choice.to, contactPayload(choice))
}
func (s *session) sendShared(ctx context.Context, c contactSender, to types.JID, m *e2e.Message) (object, error) {
	body, kind := content(m)
	raw := sharePayload(m, kind)
	if len(raw) == 0 {
		return nil, invalid
	}
	sent, err := s.sendWithReceipts(ctx, c, to, m)
	if err != nil {
		return object{"error": "uncertain"}, nil
	}
	err = s.save(to.String(), sent.ID, sent.Timestamp.Unix(), true, "", body, kind, raw, false)
	s.rev.Add(1)
	return object{"cached": err == nil, "id": sent.ID, "at": sent.Timestamp.UnixMilli()}, nil
}
