package whatsapp

import (
	"context"
	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"slices"
	"testing"
	"time"
)

type pollStub struct {
	*wa.Client
	sent int
}

func (*pollStub) IsLoggedIn() bool { return true }
func (f *pollStub) BuildPollVote(_ context.Context, i *types.MessageInfo, v []string) (*e2e.Message, error) {
	if i.ID != "created" || !i.IsFromMe || i.Sender.IsEmpty() {
		return nil, invalid
	}
	return &e2e.Message{PollUpdateMessage: &e2e.PollUpdateMessage{}}, nil
}
func (f *pollStub) SendMessage(_ context.Context, j types.JID, m *e2e.Message, _ ...wa.SendRequestExtra) (wa.SendResponse, error) {
	f.sent++
	return wa.SendResponse{Timestamp: time.Unix(int64(f.sent), 0), ID: "created"}, nil
}
func TestPollCycle(t *testing.T) {
	_, s := local(t)
	me := types.NewJID("1212", types.DefaultUserServer)
	s.client.Store.ID = &me
	f := &pollStub{Client: s.client}
	r := request{JID: "222@s.whatsapp.net", Op: "createPoll", Text: "Where?", Options: []string{"Lake", "Park", "Sea"}}
	send := func(valid bool) {
		t.Helper()
		v, e := s.pollAction(s.ctx, r, f)
		if (e == nil && v["id"] != nil) != valid {
			t.Fatalf("unexpected result %v %v", v, e)
		}
	}
	send(false)
	r.Phase = "confirmed"
	send(true)
	r.Op = "votePoll"
	r.ID = "created"
	r.Options = []string{"Lake", "Park"}
	send(false)
	r.Options = []string{"Unknown"}
	send(false)
	r.Options = []string{"Lake"}
	send(true)
	s.saveBallot(r.JID, r.ID, "peer", 2800, wa.HashPollOptions([]string{"Sea"}))
	s.saveBallot(r.JID, r.ID, "peer", 1000, wa.HashPollOptions([]string{"Park"}))
	check := func(voters int, counts []int) {
		t.Helper()
		m, e := s.thread(request{JID: r.JID})
		if e != nil {
			t.Fatal(e)
		}
		p := m["messages"].([]object)[0]["poll"].(*pollCard)
		if p.Voters != voters || !slices.Equal(p.Counts, counts) || p.Mine[0] != (voters == 2) {
			t.Fatal(p)
		}
	}
	check(2, []int{1, 0, 1})
	r.Options = []string{}
	send(true)
	check(1, []int{0, 0, 1})
	s.revoke(r.JID, r.ID, 4)
	send(false)
	var n int
	if s.db.QueryRow("SELECT count(*) FROM poll_votes").Scan(&n) != nil || n != 0 || f.sent != 3 {
		t.Fatal(n, f.sent)
	}
}
func TestPollInbound(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	ev := &events.Message{Info: types.MessageInfo{ID: "in", Timestamp: time.Now(), MessageSource: types.MessageSource{Sender: j, Chat: j}}, Message: s.client.BuildPollCreation("Team?", []string{"A", "B"}, 0)}
	s.insert(j, ev, true)
	var kind string
	if s.db.QueryRow("SELECT kind FROM messages WHERE id='in'").Scan(&kind) != nil || kind != "poll" {
		t.Fatal(kind)
	}
	ev.IsEphemeral = true
	s.insert(j, ev, false)
	var scrubbed bool
	if s.db.QueryRow("SELECT kind='ephemeral' AND media IS NULL FROM messages WHERE id='in'").Scan(&scrubbed) != nil || !scrubbed {
		t.Fatal("private poll")
	}
	if (pollCard{Options: []string{"One", " ONE "}}).valid() {
		t.Fatal("duplicate")
	}
}
