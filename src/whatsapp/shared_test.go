package whatsapp

import (
	"bytes"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
	"testing"
)

func TestSharedCards(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	contact := &e2e.ContactMessage{DisplayName: proto.String("Demo"), Vcard: proto.String("BEGIN:VCARD\nTEL;TYPE=CELL:+1 (555) 010-0123\nitem1.TEL;waid=15550100123:5550100123\nTEL:invalid\nNOTE:secret\nEND:VCARD")}
	ev := sample(j, "a", 10, &e2e.Message{ContactsArrayMessage: &e2e.ContactsArrayMessage{Contacts: []*e2e.ContactMessage{contact, {DisplayName: proto.String("Two")}}}})
	s.insert(j, ev, true)
	s.insert(j, sample(j, "b", 11, &e2e.Message{ContactMessage: contact}), false)
	loc := &e2e.LocationMessage{DegreesLatitude: proto.Float64(-12), DegreesLongitude: proto.Float64(0), URL: proto.String("secret")}
	s.insert(j, sample(j, "c", 12, &e2e.Message{LocationMessage: loc}), true)
	loc.IsLive = proto.Bool(true)
	s.insert(j, sample(j, "d", 13, &e2e.Message{LocationMessage: loc}), true)
	loc.IsLive = nil
	loc.DegreesLongitude = proto.Float64(181)
	s.insert(j, sample(j, "e", 14, &e2e.Message{LocationMessage: loc}), false)
	rows := messagesByID(t, s, j)
	a := rows["a"]["shared"].(*sharedCard)
	if len(a.Contacts) != 2 || a.Contacts[0].Phone != "+15550100123" || a.Contacts[1].Phone != "" || rows["b"]["shared"] == nil {
		t.Fatal("vCard")
	}
	if rows["c"]["shared"].(*sharedCard).Place.Lat != -12 || rows["d"]["shared"] != nil || rows["e"]["shared"] != nil {
		t.Fatal("place")
	}
	for _, id := range []string{"a", "b", "c"} {
		var data []byte
		if s.db.QueryRow("select media from messages where id=?", id).Scan(&data) != nil || len(data) == 0 || bytes.Contains(data, []byte("secret")) {
			t.Fatal("projection")
		}
	}
	ev.IsEphemeral = true
	s.insert(j, ev, false)
	if messagesByID(t, s, j)["a"]["shared"] != nil {
		t.Fatal("redaction")
	}
}
