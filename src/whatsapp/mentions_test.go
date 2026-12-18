package whatsapp

import (
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
	"testing"
)

func TestIncomingMentions(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("100", types.GroupServer)
	who := types.NewJID("15550100001", types.DefaultUserServer)
	c := &testBook{contacts: map[types.JID]types.ContactInfo{who: {FullName: "Test Contact"}}}
	s.client.Store.Contacts = c
	msg := &e2e.Message{ExtendedTextMessage: &e2e.ExtendedTextMessage{Text: proto.String("@15550100001 @9999"), ContextInfo: &e2e.ContextInfo{MentionedJID: []string{who.String(), "123@s.whatsapp.net", "9999@g.us"}}}}
	ev := sample(j, "tag", 1, msg)
	s.insert(j, ev, true)
	row := messagesByID(t, s, j)["tag"]
	names := row["mentions"].(map[string]string)
	if names["@15550100001"] != "@Test Contact" || len(names) != 1 || row["_mentionRefs"] != nil || row["text"] != "@15550100001 @9999" || c.lookups != 0 {
		t.Fatal("metadata or lookup")
	}
	c.contacts[who] = types.ContactInfo{FullName: "Updated"}
	names = messagesByID(t, s, j)["tag"]["mentions"].(map[string]string)
	if names["@15550100001"] != "@Updated" {
		t.Fatal("stale name")
	}
	ev.IsEphemeral = true
	s.insert(j, ev, false)
	if messagesByID(t, s, j)["tag"]["mentions"] != nil {
		t.Fatal("redacted")
	}
	if len(mentionRefs(who, "@15550100001", msg)) != 0 {
		t.Fatal("not a group")
	}
	msg.ExtendedTextMessage.ContextInfo.RemoteJID = proto.String("123@g.us")
	if len(mentionRefs(j, "@15550100001", msg)) != 0 {
		t.Fatal("cross-chat")
	}
}
