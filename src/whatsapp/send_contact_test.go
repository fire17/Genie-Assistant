package whatsapp

import (
	"bytes"
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
)

type cardSender struct {
	to        types.JID
	calls     int
	sent      *e2e.Message
	uncertain bool
}

func (f *cardSender) IsLoggedIn() bool { return true }
func (f *cardSender) SendMessage(ctx context.Context, to types.JID, m *e2e.Message, _ ...wa.SendRequestExtra) (wa.SendResponse, error) {
	f.to, f.sent = to, m
	f.calls++
	if f.uncertain {
		return wa.SendResponse{}, invalid
	}
	return wa.SendResponse{ID: "out", Timestamp: time.Unix(45, 0)}, nil
}

func TestContactSharing(t *testing.T) {
	for _, mode := range []string{"approved", "unsaved", "unknown", "forgedName", "lookup", "pushOnly", "changed", "renameTarget", "replayed", "uncertain", "expired"} {
		t.Run(mode, func(t *testing.T) {
			_, s := local(t)
			person := types.NewJID(testPhone[1:], types.DefaultUserServer)
			target := types.NewJID("333", types.GroupServer)
			if err := s.upsert(target, "Team", 1, 0, false); err != nil {
				t.Fatal(err)
			}
			saved := "אדם, ב; ג\\ד"
			c := &testBook{contacts: map[types.JID]types.ContactInfo{person: {FullName: saved, PushName: "private-label"}}}
			s.client.Store.Contacts = c
			q := request{Op: "reviewContact", JID: target.String(), ID: person.String(), Text: saved}
			fake := &cardSender{}
			switch mode {
			case "unsaved":
				delete(c.contacts, person)
			case "unknown":
				q.JID = "1999@lid"
			case "forgedName":
				q.Text = "Other"
			case "lookup":
				q.ID = "12345@lid"
			case "pushOnly":
				c.contacts[person] = types.ContactInfo{PushName: saved}
			}
			review, err := s.reviewContact(s.ctx, q)
			switch mode {
			case "unsaved", "unknown", "forgedName", "lookup", "pushOnly":
				if review["id"] != nil {
					t.Fatal("unsafe review", review)
				}
				return
			}
			if err != nil || review["phone"] != testPhone || review["name"] != saved || review["recipient"] != "Team" || review["jid"] != target.String() {
				t.Fatal(review, err)
			}
			send := request{Op: "sendContact", ID: review["id"].(string)}
			if _, err = s.sendContact(s.ctx, send, fake); err == nil || fake.calls != 0 {
				t.Fatal("unapproved send")
			}
			send.Phase = "confirmed"
			switch mode {
			case "changed":
				c.contacts[person] = types.ContactInfo{FullName: "Someone else"}
			case "renameTarget":
				s.db.Exec("UPDATE conversations SET name='Changed'")
			case "uncertain":
				fake.uncertain = true
			case "expired":
				s.contactShare.until = time.Now().Add(-time.Minute)
			case "replayed":
				wire, _ := json.Marshal(map[string]string{"op": "sendContact", "id": send.ID, "phase": "confirmed", "jid": "123@lid"})
				if exactForwardApproval(wire, send) {
					t.Fatal("extra target accepted")
				}
			}
			result, err := s.sendContact(s.ctx, send, fake)
			if mode == "changed" || mode == "renameTarget" || mode == "expired" {
				if fake.calls != 0 {
					t.Fatal("stale contact sent")
				}
				return
			}
			if err != nil || fake.to != target || fake.calls != 1 || c.lookups != 0 {
				t.Fatal("recipient or contact lookup", result, err)
			}
			if _, err = s.sendContact(s.ctx, send, fake); err == nil || fake.calls != 1 {
				t.Fatal("duplicate send")
			}
			if mode == "uncertain" {
				if result["error"] != "uncertain" {
					t.Fatal(result)
				}
				return
			}
			card := fake.sent.GetContactMessage()
			if card.GetDisplayName() != saved || strings.Contains(card.GetVcard(), "private-label") || !strings.Contains(card.GetVcard(), "FN:אדם\\, ב\\; ג\\\\ד\r\n") || strings.Count(card.GetVcard(), "TEL;") != 1 {
				t.Fatal("unexpected fields")
			}
			var raw []byte
			if err = s.db.QueryRow("SELECT media FROM messages WHERE kind='contact' AND id='out'").Scan(&raw); err != nil {
				t.Fatal(err)
			}
			var row sharedCard
			if json.Unmarshal(raw, &row) != nil || len(row.Contacts) != 1 || row.Contacts[0].Phone != testPhone || row.Contacts[0].Name != saved || bytes.Contains(raw, []byte("VCARD")) {
				t.Fatal("unrenderable local contact")
			}
		})
	}
}
