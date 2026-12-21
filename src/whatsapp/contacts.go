package whatsapp

import (
	"context"
	"strings"

	waStore "github.com/polymorfa/hypermeow/store"
	"github.com/polymorfa/hypermeow/types"
)

// Use contact names synced to this linked account only. Encountering a group
// participant (push name or redacted phone) does not add them to the address book.
func savedName(c types.ContactInfo) string {
	return strings.TrimSpace(unsafeLabel.ReplaceAllString(first(c.FullName, c.FirstName), ""))
}
func phoneJID(j types.JID) bool {
	return j.Server == types.DefaultUserServer && j.ToNonAD() == j && groupIdentity.MatchString(j.User)
}

// A saved contact may be synced only under its linked ID. Revalidate
// the phone mapping and saved name when the user selects a result.
func (s *session) savedPhoneName(ctx context.Context, phone types.JID) (string, error) {
	book := s.client.Store.Contacts
	if book == nil || !phoneJID(phone) {
		return "", invalid
	}
	c, err := book.GetContact(ctx, phone)
	if err != nil {
		return "", err
	}
	name := savedName(c)
	links := s.client.Store.LIDs
	if name != "" || links == nil {
		return name, nil
	}
	lid, err := links.GetLIDForPN(ctx, phone)
	if err != nil || lid.Server != types.HiddenUserServer || lid.ToNonAD() != lid || !groupIdentity.MatchString(lid.User) {
		return "", err
	}
	c, err = book.GetContact(ctx, lid)
	return savedName(c), err
}

func (s *session) addressBook(ctx context.Context) (object, error) {
	store := s.client.Store
	if store.Contacts == nil {
		return nil, invalid
	}
	contacts, err := store.Contacts.GetAllContacts(ctx)
	if err != nil {
		return nil, err
	}
	self := store.GetJID().ToNonAD()
	names := make(map[types.JID]string, len(contacts))
	var lids []types.JID
	for j, c := range contacts {
		if name := savedName(c); name != "" {
			if phoneJID(j) && j != self {
				names[j] = name
			}
			if j.Server == types.HiddenUserServer && j.ToNonAD() == j && groupIdentity.MatchString(j.User) {
				lids = append(lids, j)
			}
		}
	}
	if batch, ok := store.LIDs.(waStore.LIDBatchReverseStore); ok {
		for len(lids) > 0 {
			n := min(400, len(lids))
			phones, err := batch.GetManyPNsForLIDs(ctx, lids[:n])
			if err != nil {
				return nil, err
			}
			for _, lid := range lids[:n] {
				j := phones[lid]
				if phoneJID(j) && j != self && names[j] == "" {
					names[j] = savedName(contacts[lid])
				}
			}
			lids = lids[n:]
		}
	}
	out := make([]groupContact, 0, len(names))
	for j, name := range names {
		out = append(out, groupContact{JID: j.String(), Name: name})
	}
	result := object{"contacts": out}
	if phoneJID(self) {
		result["self"] = self.String()
	}
	return result, nil
}

type numberResolver interface {
	IsOnWhatsApp(context.Context, []string) ([]types.IsOnWhatsAppResponse, error)
}

// Only an explicit tap on the complete international number goes to WhatsApp.
// Opening a thread does not send a message, a read receipt or an invitation.
func (s *session) startContact(ctx context.Context, r request, client numberResolver) (object, error) {
	var j types.JID
	var name string
	if r.Phone != "" {
		digits := strings.TrimPrefix(r.Phone, "+")
		if r.JID != "" || !number.MatchString(digits) || r.Phone != "+"+digits {
			return nil, invalid
		}
		match, err := client.IsOnWhatsApp(ctx, []string{r.Phone})
		if err != nil {
			return object{"error": "offline"}, nil
		}
		if len(match) != 1 || !match[0].IsIn {
			return object{"error": "missing"}, nil
		}
		j = match[0].PhoneNumber
		if j.IsEmpty() {
			j = s.address(match[0].JID)
		}
		if !phoneJID(j) || j.User != digits {
			return object{"error": "mismatch"}, nil
		}
		name = s.name(j, "+"+digits)
	} else {
		var err error
		j, err = types.ParseJID(r.JID)
		if err != nil || !phoneJID(j) || r.JID != j.String() {
			return nil, invalid
		}
		if j == s.client.Store.GetJID().ToNonAD() {
			name = "הודעות לעצמי"
		} else {
			name, err = s.savedPhoneName(ctx, j)
			if err != nil {
				return nil, err
			}
			if name == "" {
				return object{"error": "changed"}, nil
			}
		}
	}
	var alias string
	if m := s.client.Store.LIDs; m != nil {
		if lid, err := m.GetLIDForPN(ctx, j); err == nil && !lid.IsEmpty() {
			alias = lid.String()
		}
	}
	var jid, existing string
	// Prefer an existing thread even when the first history sync used its LID.
	if err := s.db.QueryRowContext(ctx, "SELECT jid,name FROM conversations WHERE jid IN (?,?) ORDER BY ts DESC LIMIT 1", j.String(), alias).Scan(&jid, &existing); err == nil {
		if r.Phone == "" {
			existing = name
		}
		return object{"jid": jid, "name": first(existing, name)}, nil
	}
	if err := s.upsert(j, name, 0, 0, false); err != nil {
		return nil, err
	}
	s.rev.Add(1)
	return object{"jid": j.String(), "name": name}, nil
}
