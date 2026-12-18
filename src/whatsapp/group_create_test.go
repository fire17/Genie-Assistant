package whatsapp

import (
	"context"
	"encoding/json"
	"errors"
	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/types"
	"slices"
	"strconv"
	"testing"
)

type fakeCreator struct {
	calls            int
	offline, timeout bool
	last             wa.ReqCreateGroup
}

func (c *fakeCreator) IsLoggedIn() bool { return !c.offline }
func (c *fakeCreator) CreateGroup(_ context.Context, r wa.ReqCreateGroup) (*types.GroupInfo, error) {
	c.calls++
	c.last = r
	if c.timeout {
		return nil, errors.New("timeout")
	}
	g := &types.GroupInfo{JID: types.NewJID("100", types.GroupServer)}
	for i, j := range r.Participants {
		p := types.GroupParticipant{JID: j}
		if i == 1 {
			p.Error = 403
		}
		g.Participants = append(g.Participants, p)
	}
	return g, nil
}
func TestGroupDraftApproval(t *testing.T) {
	_, s := local(t)
	me := types.NewJID("777", types.DefaultUserServer)
	s.client.Store.ID = &me
	a := types.NewJID("111", types.DefaultUserServer)
	b := types.NewJID("222", types.HiddenUserServer)
	old := types.NewJID("333", types.GroupServer)
	for j, n := range map[types.JID]string{a: "Alice", b: "Ben", old: "Group", me: "Me"} {
		if err := s.upsert(j, n, 1, 0, false); err != nil {
			t.Fatal(err)
		}
	}
	picker, err := s.groupPeople(s.ctx, request{})
	if err != nil || len(picker["members"].([]groupContact)) != 2 {
		t.Fatal("picker", picker, err)
	}
	people := []groupContact{{a.String(), "Alice"}, {b.String(), "Ben"}}
	c := &fakeCreator{}
	draft := request{Op: "reviewGroup", Text: "Weekend", Members: people}
	call := func(r request) object {
		t.Helper()
		out, err := s.createGroup(s.ctx, r, c)
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	for _, members := range [][]groupContact{nil, {{"444@s.whatsapp.net", "Stranger"}}, {{me.String(), "Me"}}, {{old.String(), "Group"}}, {people[0], people[0]}, {{a.String(), "Alice\nFake"}}} {
		r := draft
		r.Members = members
		if call(r)["error"] != "changed" {
			t.Fatal("unreviewable participants accepted")
		}
	}
	review := func() request {
		t.Helper()
		snap := call(draft)
		if snap["id"] == nil {
			t.Fatal("review", snap)
		}
		var r request
		r.ID = snap["id"].(string)
		r.Op = "createGroup"
		r.Phase = "confirmed"
		return r
	}
	r := review()
	no := r
	no.Phase = ""
	if call(no)["error"] != "changed" {
		t.Fatal("missing confirmation accepted")
	}
	no = r
	no.Text = "Other"
	if call(no)["error"] != "changed" {
		t.Fatal("changed name accepted")
	}
	no = r
	no.Members = people[:1]
	if call(no)["error"] != "changed" {
		t.Fatal("changed membership accepted")
	}
	call(request{Op: "cancelGroup", ID: r.ID})
	if call(r)["error"] != "changed" {
		t.Fatal("cancel accepted")
	}
	r = review()
	review()
	if call(r)["error"] != "changed" {
		t.Fatal("superseded review accepted")
	}
	r = review()
	if err := s.upsert(a, "Alex", 2, 0, false); err != nil {
		t.Fatal(err)
	}
	if call(r)["error"] != "changed" {
		t.Fatal("outdated contact accepted")
	}
	if err := s.upsert(a, "Alice", 3, 0, false); err != nil {
		t.Fatal(err)
	}
	r = review()
	c.offline = true
	if call(r)["error"] != "offline" || c.calls != 0 {
		t.Fatal("call before consent")
	}
	c.offline = false
	c.timeout = true
	r = review()
	if call(r)["error"] != "uncertain" || call(r)["error"] != "changed" || c.calls != 1 {
		t.Fatal("repeated uncertain dispatch")
	}
	c.timeout = false
	r = review()
	out := call(r)
	if out["created"] != true || out["cached"] != true || out["name"] != "Weekend" || !slices.Equal(out["unconfirmed"].([]groupContact), people[1:]) || !slices.Equal(c.last.Participants, []types.JID{a, b}) {
		t.Fatal("partial reply", out)
	}
	if call(r)["error"] != "changed" || c.calls != 2 {
		t.Fatal("repeated dispatch")
	}
}
func TestGroupHostAgreement(t *testing.T) {
	for _, extra := range []string{"", `,"Op":"createGroup"`} {
		raw := []byte(`{"op":"createGroup","id":"t","phase":"confirmed"` + extra + `}`)
		var r request
		if err := json.Unmarshal(raw, &r); err != nil {
			t.Fatal(err)
		}
		if exactGroupApproval(raw, r) != (extra == "") {
			t.Fatal("ambiguous host fields", extra)
		}
	}
}
func TestGroupLargeReview(t *testing.T) {
	_, s := local(t)
	people := []groupContact{}
	for i := range 245 {
		j := types.NewJID(strconv.Itoa(100+i), types.DefaultUserServer)
		if err := s.upsert(j, "Person "+j.User, 1, 0, false); err != nil {
			t.Fatal(err)
		}
		people = append(people, groupContact{j.String(), "Person " + j.User})
	}
	c := &fakeCreator{}
	first := request{Op: "reviewGroup", Text: "ABCDEFGHIJKLMNOPQRSTUVWXY", Flag: true, Members: people[:140]}
	p, err := s.createGroup(s.ctx, first, c)
	if err != nil || p["sealed"] != false {
		t.Fatal(p, err)
	}
	id := p["id"].(string)
	confirm := request{Op: "createGroup", ID: id, Phase: "confirmed"}
	if out, _ := s.createGroup(s.ctx, confirm, c); out["error"] != "changed" {
		t.Fatal("incomplete review accepted")
	}
	second := request{Op: "reviewGroup", ID: id, Text: first.Text, Offset: 140, Members: people[140:]}
	p, err = s.createGroup(s.ctx, second, c)
	if err != nil || p["sealed"] != true || p["count"] != len(people) {
		t.Fatal(p, err)
	}
	if out, _ := s.createGroup(s.ctx, second, c); out["error"] != "changed" {
		t.Fatal("sealed review changed")
	}
	snapshot, _ := s.createGroup(s.ctx, request{Op: "describeGroup", ID: id}, c)
	if !slices.Equal(snapshot["members"].([]groupContact), people) {
		t.Fatal("truncated review")
	}
	if out, _ := s.createGroup(s.ctx, confirm, c); out["created"] != true || len(c.last.Participants) != len(people) {
		t.Fatal("missing participant")
	}
}
