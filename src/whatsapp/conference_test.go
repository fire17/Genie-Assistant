package whatsapp

import (
	"context"
	"errors"
	"github.com/polymorfa/hypermeow/types"
	mc "github.com/purpshell/meowcaller"
	"slices"
	"testing"
	"time"
)

func TestConferenceCallsOnlyReviewedPeople(t *testing.T) {
	_, s := local(t)
	me := types.NewJID("100", types.HiddenUserServer)
	s.client.Store.LID = me
	g := types.NewJID("123", types.GroupServer)
	a := types.NewJID("111", types.HiddenUserServer)
	b := types.NewJID("222", types.DefaultUserServer)
	c := types.NewJID("333", types.DefaultUserServer)
	h := &testGroupHost{}
	h.info = types.GroupInfo{JID: g, Participants: []types.GroupParticipant{{JID: me}, {JID: a, Username: "A"}, {JID: b, Username: "B"}, {JID: c, Username: "C"}}}
	h.info.Name = "Weekend"
	if err := s.upsert(g, h.info.Name, 2, 0, false); err != nil {
		t.Fatal(err)
	}
	type selection struct {
		ids  []string
		opts mc.GroupCallOptions
	}
	calls := make(chan selection, 4)
	place := func(_ context.Context, ids []string, opts mc.GroupCallOptions) (*mc.Call, error) {
		calls <- selection{ids, opts}
		return nil, errors.New("fake dispatch")
	}
	act := func(r request) object { out, _ := s.conference(s.ctx, r, h, place); return out }
	preview := func(lookup ...types.JID) string {
		r := request{Op: "reviewConference", JID: g.String(), Before: groupVersion(&h.info)}
		for _, j := range lookup {
			r.Members = append(r.Members, groupContact{JID: j.String(), Name: "Spoofed"})
		}
		id, _ := act(r)["id"].(string)
		return id
	}
	if preview(a) != "" || preview(me, b) != "" || preview(b, b) != "" || preview(a, g) != "" {
		t.Fatal("invalid group selection")
	}
	confirm := request{Op: "dialGroup", ID: preview(a, b)}
	act(confirm)
	confirm.Phase = "confirmed"
	act(request{Op: "cancelConference", ID: confirm.ID})
	act(confirm)
	confirm.ID = preview(a, b)
	h.info.Participants[1].Username = "Renamed"
	act(confirm)
	confirm.ID = preview(a, b)
	h.info.Participants = h.info.Participants[:3]
	act(confirm)
	if len(calls) != 0 || s.status() != nil {
		t.Fatal("outdated contacts or missing consent")
	}
	confirm.ID = preview(a, b)
	summary := act(request{Op: "describeConference", ID: confirm.ID})
	if summary["members"].([]groupContact)[0].Name != "Renamed" {
		t.Fatal("unverified name")
	}
	act(confirm)
	select {
	case got := <-calls:
		if !slices.Equal(got.ids, []string{a.String(), b.String()}) || got.opts.GroupJID != g.String() || got.opts.Video {
			t.Fatal("unexpected participant or media")
		}
	case <-time.After(time.Second):
		t.Fatal("missing call")
	}
	if act(confirm)["error"] != "changed" {
		t.Fatal("replayed confirmation")
	}
}

type ringingGroup struct{ offerFixture }

func (c *ringingGroup) GroupState() (mc.GroupCallState, bool) { return mc.GroupCallState{}, true }
func TestGroupOfferRequiresSpecificConsent(t *testing.T) {
	_, s := local(t)
	c := &ringingGroup{offerFixture{phase: mc.CallPhaseRinging}}
	peer := types.NewJID("123", types.HiddenUserServer)
	s.ring(c, peer, "Caller", 0)
	state := s.status().(object)
	if state["group"] != true || s.sound != nil || c.answers != 0 {
		t.Fatal("incorrect group disclosure or premature audio")
	}
	_, err := s.answerOffer(request{Op: "answer", Phase: "confirmed", JID: peer.String(), ID: state["id"].(string)})
	if err != nil || c.answers != 1 || c.sinks != 1 {
		t.Fatal("single confirmed answer failed")
	}
	c.end("test")
}
