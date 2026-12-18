package whatsapp

import (
	"context"
	"github.com/polymorfa/hypermeow/types"
	"testing"
	"time"
)

type mockReadHost struct {
	testGroupHost
	policy     types.PrivacySetting
	sender, to types.JID
	ids        []types.MessageID
	hook       func()
}

func (f *mockReadHost) GetPrivacySettings(context.Context) types.PrivacySettings {
	if f.hook != nil {
		f.hook()
	}
	return types.PrivacySettings{ReadReceipts: f.policy}
}
func (f *mockReadHost) MarkRead(_ context.Context, ids []types.MessageID, _ time.Time, to, sender types.JID, _ ...types.ReceiptType) error {
	f.ids = append(f.ids, ids...)
	f.sender, f.to = sender, to
	return nil
}

func TestConfirmedReadOnlyOneMessage(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	if err := s.upsert(j, "Sample", 2, 0, false); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"in", "out", "another", "hidden", "once", "deleted", "unavailable"} {
		kind := "text"
		switch id {
		case "once", "deleted", "unavailable":
			kind = id
		}
		if err := s.save(j.String(), id, 3, id == "out", "", "x", kind, nil, false); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.db.Exec("INSERT INTO post_flags(jid,id,hidden) VALUES(?,'hidden',1)", j.String()); err != nil {
		t.Fatal(err)
	}
	f := &mockReadHost{policy: types.PrivacySettingAll}
	call := func(id, phase string) (object, error) {
		return s.receiptAction(s.ctx, request{Op: "sendReadReceipt", JID: j.String(), ID: id, Phase: phase}, f)
	}
	if _, err := call("in", ""); err == nil {
		t.Fatal("unconfirmed")
	}
	for _, id := range []string{"", "missing", "out", "hidden", "once", "deleted", "unavailable"} {
		if _, err := call(id, "confirmed"); err == nil {
			t.Fatal("should reject", id)
		}
	}
	for _, setting := range []types.PrivacySetting{"", types.PrivacySettingNone} {
		f.policy = setting
		if res, err := call("in", "confirmed"); err != nil || res["error"] != "privacy" {
			t.Fatal("privacy not enforced", res, err)
		}
	}
	f.policy = types.PrivacySettingAll
	f.hook = func() {
		if _, err := s.db.Exec("UPDATE messages SET kind='deleted' WHERE id='another'"); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := call("another", "confirmed"); err == nil {
		t.Fatal("selected message no longer exists")
	}
	if res, err := call("in", "confirmed"); err != nil || res["submitted"] != true || len(f.ids) != 1 || f.ids[0] != "in" || f.to != j || f.sender != j {
		t.Fatal("not just one", res, err, f.ids)
	}
}

func TestReceiptDetailsJoinAliasesAndProtectMembership(t *testing.T) {
	_, s := local(t)
	g := types.NewJID("100", types.GroupServer)
	me := types.NewJID("101", types.DefaultUserServer)
	pn := types.NewJID("102", types.DefaultUserServer)
	lid := types.NewJID("103", types.HiddenUserServer)
	s.client.Store.ID = &me
	f := &mockReadHost{policy: types.PrivacySettingAll}
	f.info = types.GroupInfo{JID: g, Participants: []types.GroupParticipant{{JID: me}, {JID: lid, PhoneNumber: pn, DisplayName: "Test person"}}}
	if err := s.upsert(g, "Demo", 3, 0, false); err != nil {
		t.Fatal(err)
	}
	if err := s.save(g.String(), "out", 3, true, "", "x", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	if err := s.save(g.String(), "in", 4, false, "", "x", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	s.saveReceipt(g.String(), "out", receiptKey(g, pn), 3, 43, 0, 0)
	s.saveReceipt(g.String(), "out", receiptKey(g, lid), 4, 42, 66, 0)
	s.saveReceipt(g.String(), "out", "unknown", 3, 110, 0, 0)
	detail := func() (object, error) {
		return s.receiptAction(s.ctx, request{Op: "receiptPeople", JID: g.String(), ID: "out"}, f)
	}
	r, err := detail()
	if err != nil {
		t.Fatal(err)
	}
	rows := r["people"].([]receiptPerson)
	if len(rows) != 2 || rows[0].Status != 4 || rows[0].Delivered != 42 || rows[0].Read != 66 || rows[0].Label != "Test person" || rows[1].Label != "" || rows[1].Delivered != 110 {
		t.Fatal(rows)
	}
	read := func() (object, error) {
		return s.receiptAction(s.ctx, request{Op: "sendReadReceipt", Phase: "confirmed", JID: g.String(), ID: "in"}, f)
	}
	if _, err := read(); err == nil {
		t.Fatal("unknown sender")
	}
	if _, err := s.db.Exec("INSERT INTO message_peers(jid,id,peer) VALUES(?,'in',?)", g.String(), lid.String()); err != nil {
		t.Fatal(err)
	}
	if r, err := read(); err != nil || r["submitted"] != true || f.sender != lid || f.to != g || len(f.ids) != 1 {
		t.Fatal("wrong group author", r, err)
	}
	f.info.IsIncognito = true
	if r, _ := detail(); r["error"] != "restricted" {
		t.Fatal("restricted group", r)
	}
	f.info.IsIncognito = false
	f.info.Participants = f.info.Participants[1:]
	if r, _ := detail(); r["error"] != "restricted" {
		t.Fatal("no longer a member", r)
	}
	if r, _ := read(); r["error"] != "restricted" || len(f.ids) != 1 {
		t.Fatal("no longer a member", r)
	}
}
