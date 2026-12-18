package whatsapp

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/types"
)

type inviteFixture struct {
	testGroupHost
	lookups, reads int
	reset          bool
	value          string
	err            error
}

func (h *inviteFixture) GetGroupInfo(c context.Context, j types.JID) (*types.GroupInfo, error) {
	h.lookups++
	return h.testGroupHost.GetGroupInfo(c, j)
}
func (h *inviteFixture) GetGroupInviteLink(_ context.Context, j types.JID, reset bool) (string, error) {
	h.reads++
	h.reset = h.reset || reset
	if j != h.info.JID {
		return "", invalid
	}
	return h.value, h.err
}
func TestGroupInviteReadOnly(t *testing.T) {
	_, s := local(t)
	me := types.NewJID("42", types.DefaultUserServer)
	j := types.NewJID("77", types.GroupServer)
	s.client.Store.ID = &me
	if err := s.upsert(j, "Synthetic group", 10, 0, false); err != nil {
		t.Fatal(err)
	}
	h := &inviteFixture{value: wa.InviteLinkPrefix + "SyntheticInvite_Only-77"}
	h.info.JID, h.info.Name = j, "Synthetic group"
	h.info.Participants = []types.GroupParticipant{{JID: me, IsAdmin: true}}
	act := func(q request) object { r, _ := s.groupAction(s.ctx, q, h); return r }
	group := act(request{Op: "group", JID: j.String()})
	if group["admin"] != true || h.reads != 0 {
		t.Fatal("prefetched invite")
	}
	q := request{Op: "groupInvite", JID: j.String(), Before: group["version"].(string), Name: h.info.Name}
	if act(q)["invite"] != nil || h.reads != 0 || h.lookups != 1 {
		t.Fatal("read before owner confirmation")
	}
	q.Phase = "confirmed"
	for _, change := range []func(*request){
		func(q *request) { q.Flag = true },
		func(q *request) { q.JID = "78@g.us" },
		func(q *request) { q.Before = "stale" },
		func(q *request) { q.Name = "Different" },
		func(q *request) { q.ID = "member" },
	} {
		bad := q
		change(&bad)
		if act(bad)["invite"] != nil || h.reads != 0 {
			t.Fatal("unreviewed action")
		}
	}
	h.info.Participants[0].IsAdmin = false
	if act(q)["invite"] != nil || h.reads != 0 {
		t.Fatal("stale admin")
	}
	other := q
	other.Before = groupVersion(&h.info)
	if act(other)["invite"] != nil || h.reads != 0 {
		t.Fatal("member sees link")
	}
	h.info.Participants[0].IsAdmin = true
	h.info.IsParent = true
	if act(q)["invite"] != nil || h.reads != 0 {
		t.Fatal("unsupported group")
	}
	h.info.IsParent = false
	before := s.rev.Load()
	if act(q)["invite"] != h.value || h.reads != 1 || h.reset || h.edits != 0 || before != s.rev.Load() {
		t.Fatal("invite modified or invalid")
	}
	after, _ := json.Marshal(act(request{Op: "group", JID: j.String()}))
	if strings.Contains(string(after), h.value) || h.reads != 1 {
		t.Fatal("link cached or re-fetched")
	}
	for _, bad := range []string{"", "https://example.invalid/Synthetic", wa.InviteLinkPrefix + "", wa.InviteLinkPrefix + "a?token=b", wa.InviteLinkPrefix + "a/b", wa.InviteLinkPrefix + "a\n"} {
		h.value = bad
		if act(q)["invite"] != nil {
			t.Fatal("unexpected link format")
		}
	}
	h.err = errors.New("sensitive failure")
	if act(q)["error"] != "denied" || h.reset {
		t.Fatal("failure not contained")
	}
}

func TestGroupInviteApprovalShape(t *testing.T) {
	valid := []byte(`{"op":"groupInvite","jid":"77@g.us","name":"Name","phase":"confirmed","before":"version"}`)
	var r request
	if json.Unmarshal(valid, &r) != nil || !exactInviteApproval(valid, r) {
		t.Fatal("valid review rejected")
	}
	for _, wire := range []string{
		`{"op":"group","Op":"groupInvite","jid":"77@g.us","name":"Name","phase":"confirmed","before":"version"}`,
		`{"op":"groupInvite","jid":"77@g.us","name":"Name","phase":"confirmed","before":"version","reset":true}`,
		`{"op":"groupInvite","jid":"77@g.us","name":"Name","before":"version"}`,
	} {
		if exactInviteApproval([]byte(wire), r) {
			t.Fatal("unreviewed parameters accepted")
		}
	}
}
