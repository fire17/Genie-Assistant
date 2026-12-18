package whatsapp

import (
	"context"
	"strings"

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
	out := make([]groupContact, 0, len(contacts))
	for j, c := range contacts {
		if name := savedName(c); name != "" && phoneJID(j) && j != self {
			out = append(out, groupContact{JID: j.String(), Name: name})
		}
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
			contacts := s.client.Store.Contacts
			if contacts == nil {
				return nil, invalid
			}
			c, err := contacts.GetContact(ctx, j)
			if err != nil {
				return nil, err
			}
			name = savedName(c)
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
		return object{"jid": jid, "name": first(existing, name)}, nil
	}
	if err := s.upsert(j, name, 0, 0, false); err != nil {
		return nil, err
	}
	s.rev.Add(1)
	return object{"jid": j.String(), "name": name}, nil
}
