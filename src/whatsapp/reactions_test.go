package whatsapp

import (
	"encoding/json"
	"github.com/polymorfa/hypermeow/types"
	"strings"
	"testing"
)

func TestReactionRoster(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.GroupServer)
	if err := s.upsert(j, "group", 0, 0, false); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"target", "fromActor", "private"} {
		kind := "text"
		if id == "private" {
			kind = "once"
		}
		if err := s.save(j.String(), id, 1, id == "target", "Maya", "test", kind, nil, false); err != nil {
			t.Fatal(err)
		}
	}
	peer := types.NewJID("456", types.HiddenUserServer)
	if _, err := s.db.Exec("INSERT INTO message_peers(jid,id,peer) VALUES(?,'fromActor',?)", j.String(), peer.String()); err != nil {
		t.Fatal(err)
	}
	s.reaction(j, "target", peer.String(), false, "🫱🏻‍🫲🏾", 20)
	s.reaction(j, "target", "", true, "👍🏽", 10)
	s.reaction(j, "private", "", true, "✨", 10)
	removed := types.NewJID("101", types.DefaultUserServer)
	s.reaction(j, "target", removed.String(), false, "😀", 1)
	s.reaction(j, "target", removed.String(), false, "", 3)
	s.reaction(j, "target", removed.String(), false, "😀", 2)
	for i := 0; i < 10; i++ {
		actor := types.NewJID(strings.Repeat("1", i+1), types.DefaultUserServer)
		s.reaction(j, "target", actor.String(), false, string(rune(0x1f600+i)), int64(100+i))
	}
	call := func(id string) (object, error) { return s.reactionPeople(s.ctx, request{JID: j.String(), ID: id}) }
	if _, err := call("private"); err == nil {
		t.Fatal("exposed private row")
	}
	if messagesByID(t, s, j)["private"]["reactions"] != nil {
		t.Fatal("private reaction exposed")
	}
	value, err := call("target")
	if err != nil {
		t.Fatal(err)
	}
	actors := value["people"].([]object)
	last := actors[len(actors)-1]
	if len(actors) != 12 || actors[0]["mine"] != true || actors[0]["emoji"] != "👍🏽" || last["label"] != "Maya" || last["emoji"] != "🫱🏻‍🫲🏾" || last["at"] != int64(20000) {
		t.Fatal(actors)
	}
	b, _ := json.Marshal(actors)
	if strings.Contains(string(b), "@") {
		t.Fatal("leaked a WhatsApp identifier")
	}
	if _, err := s.db.Exec("INSERT INTO post_flags(jid,id,hidden) VALUES(?,'target',1)", j.String()); err != nil {
		t.Fatal(err)
	}
	if _, err := call("target"); err == nil {
		t.Fatal("hidden row exposed")
	}
}
