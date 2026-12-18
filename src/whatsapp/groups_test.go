package whatsapp

import (
	"context"
	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/types"
	"strings"
	"testing"
)

type testGroupHost struct {
	info   types.GroupInfo
	edits  int
	target types.JID
	action wa.ParticipantChange
	denied int
}

func (h *testGroupHost) IsLoggedIn() bool { return true }
func (h *testGroupHost) GetGroupInfo(context.Context, types.JID) (*types.GroupInfo, error) {
	return &h.info, nil
}
func (h *testGroupHost) UpdateGroupParticipants(_ context.Context, _ types.JID, ids []types.JID, a wa.ParticipantChange) ([]types.GroupParticipant, error) {
	h.edits++
	h.action = a
	h.target = ids[0]
	return []types.GroupParticipant{{JID: ids[0], Error: h.denied}}, nil
}
func (h *testGroupHost) SetGroupName(_ context.Context, _ types.JID, v string) error {
	h.edits++
	h.info.Name = v
	return nil
}
func (h *testGroupHost) SetGroupTopic(_ context.Context, _ types.JID, _, _, v string) error {
	h.edits++
	h.info.Topic = v
	return nil
}
func (h *testGroupHost) SetGroupLocked(_ context.Context, _ types.JID, v bool) error {
	h.edits++
	h.info.IsLocked = v
	return nil
}
func (h *testGroupHost) SetGroupAnnounce(_ context.Context, _ types.JID, v bool) error {
	h.edits++
	h.info.IsAnnounce = v
	return nil
}

func TestLinkedGroupActions(t *testing.T) {
	_, s := local(t)
	g := types.NewJID("101", types.GroupServer)
	other := types.NewJID("202", types.HiddenUserServer)
	owner := types.NewJID("303", types.DefaultUserServer)
	me := types.NewJID("404", types.DefaultUserServer)
	next := types.NewJID("505", types.DefaultUserServer)
	lid := types.NewJID("606", types.HiddenUserServer)
	s.client.Store.ID = &me
	s.client.Store.LID = lid
	h := &testGroupHost{}
	h.info = types.GroupInfo{JID: g, OwnerJID: owner, Participants: []types.GroupParticipant{{JID: lid, IsAdmin: true}, {JID: owner, IsSuperAdmin: true}, {JID: other, Username: "Sample"}}}
	h.info.Name = "Demo"
	h.info.IsLocked = true
	if err := s.upsert(g, "Demo", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	if err := s.upsert(next, "Next", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	call := func(r request) (object, error) { return s.groupAction(s.ctx, r, h) }
	result, err := call(request{Op: "group", JID: g.String()})
	if err != nil || result["admin"] != true || len(result["members"].([]object)) != 3 {
		t.Fatal("group info", err, result)
	}
	version := result["version"].(string)
	r := request{JID: g.String(), ID: other.String(), Op: "groupPromote", Before: version}
	call(r)
	r.Phase = "confirmed"
	r.Before = ""
	call(r)
	r.Before = version
	for _, target := range []types.JID{owner, lid, me, next} {
		r.ID = target.String()
		call(r)
	}
	r.ID = other.String()
	h.info.Participants[0].IsAdmin = false
	out, _ := call(r)
	if out["error"] != "changed" {
		t.Fatal("outdated group status accepted")
	}
	r.Before = groupVersion(&h.info)
	call(r)
	h.info.Participants[0].IsAdmin = true
	r.Before = groupVersion(&h.info)
	if h.edits != 0 {
		t.Fatal("edit bypassed role, version, target or confirmation guard")
	}
	check := func() {
		t.Helper()
		out, err := call(r)
		if err != nil || out["changed"] != true {
			t.Fatal(r.Op, out, err)
		}
	}
	check()
	if h.action != wa.ParticipantChangePromote || h.target != other {
		t.Fatal("wrong member")
	}
	h.info.Participants[2].IsAdmin = true
	r.Before = groupVersion(&h.info)
	r.Op = "groupDemote"
	check()
	r.Op = "groupRemove"
	check()
	r.Op = "groupAdd"
	r.ID = next.String()
	check()
	h.denied = 403
	if out, _ := call(r); out["error"] != "denied" || out["changed"] == true {
		t.Fatal("wrong success on partial failure")
	}
	r.ID = ""
	r.Text = strings.Repeat("x", 101)
	r.Op = "groupSubject"
	if _, err := call(r); err == nil {
		t.Fatal("oversize name")
	}
	r.Text = "Edited"
	check()
	r.Before = groupVersion(&h.info)
	r.Op = "groupTopic"
	check()
	r.Before = groupVersion(&h.info)
	r.Op = "groupLock"
	check()
	r.Before = groupVersion(&h.info)
	r.Op = "groupAnnounce"
	r.Flag = true
	check()
	if h.info.Name != "Edited" || h.info.Topic != "Edited" || h.info.IsLocked || !h.info.IsAnnounce {
		t.Fatal("settings not applied")
	}
}
