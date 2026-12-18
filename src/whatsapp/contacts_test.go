package whatsapp

import (
	"context"
	waStore "github.com/polymorfa/hypermeow/store"
	"github.com/polymorfa/hypermeow/types"
	"testing"
)

type testBook struct {
	waStore.ContactStore
	contacts map[types.JID]types.ContactInfo
	lookups  int
}

func (c *testBook) GetAllContacts(context.Context) (map[types.JID]types.ContactInfo, error) {
	return c.contacts, nil
}
func (c *testBook) GetContact(ctx context.Context, j types.JID) (types.ContactInfo, error) {
	return c.contacts[j], nil
}
func (c *testBook) IsOnWhatsApp(ctx context.Context, phones []string) ([]types.IsOnWhatsAppResponse, error) {
	c.lookups++
	return []types.IsOnWhatsAppResponse{{IsIn: true, JID: types.NewJID(testPhone[1:], types.DefaultUserServer)}}, nil
}
func TestStartContact(t *testing.T) {
	_, s := local(t)
	j := types.NewJID(testPhone[1:], types.DefaultUserServer)
	id := types.NewJID("456", types.DefaultUserServer)
	c := &testBook{contacts: map[types.JID]types.ContactInfo{j: {FullName: "Fixture"}, id: {PushName: "Unknown"}}}
	s.client.Store.Contacts = c
	result, err := s.addressBook(s.ctx)
	if err != nil || len(result["contacts"].([]groupContact)) != 1 {
		t.Fatal(err, "unexpected book")
	}
	if _, err = s.startContact(s.ctx, request{JID: j.String()}, c); err != nil || c.lookups != 0 {
		t.Fatal("contact required a lookup")
	}
	if found, _ := s.startContact(s.ctx, request{JID: id.String()}, c); found["error"] != "changed" {
		t.Fatal("accepted unsaved peer")
	}
	if _, err = s.startContact(s.ctx, request{Phone: "555"}, c); err == nil || c.lookups != 0 {
		t.Fatal("queried incomplete number")
	}
	if found, err := s.startContact(s.ctx, request{Phone: testPhone}, c); err != nil || found["jid"] != j.String() || c.lookups != 1 {
		t.Fatal(err, "number resolution")
	}
	if found, _ := s.startContact(s.ctx, request{Phone: "+15550100124"}, c); found["error"] != "mismatch" {
		t.Fatal("wrong number")
	}
	var chats, messages int
	if err = s.db.QueryRow("select (select count(*) from conversations),(select count(*) from messages)").Scan(&chats, &messages); err != nil || chats != 1 || messages != 0 {
		t.Fatal("duplicate or send")
	}
}
