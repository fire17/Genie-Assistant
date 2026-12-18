package whatsapp

import (
	"github.com/polymorfa/hypermeow/types"
	"testing"
)

func TestActionTargetScopeAndReply(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("222", types.DefaultUserServer)
	other := types.NewJID("333", types.DefaultUserServer)
	if err := s.upsert(j, "Local example", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	if err := s.save(j.String(), "source", 1, false, "", "שלום", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	req := request{ID: "source", JID: j.String(), Text: "ok"}
	msg, body, err := s.outgoing(s.ctx, j, req)
	if err != nil {
		t.Fatal(err)
	}
	info := msg.GetExtendedTextMessage().GetContextInfo()
	if info.GetStanzaID() != "source" || info.GetParticipant() != j.String() || info.GetQuotedMessage().GetConversation() != "שלום" || body != "שלום" {
		t.Fatal("wrong reply metadata")
	}
	if _, _, err = s.outgoing(s.ctx, other, req); err == nil {
		t.Fatal("cross-chat reply accepted")
	}
	for _, kind := range []string{"deleted", "ephemeral", "once", "masked", "unavailable"} {
		if err := s.save(j.String(), kind, 2, false, "", "private", kind, nil, false); err != nil {
			t.Fatal(err)
		}
		if _, err := s.selected(s.ctx, j, kind); err == nil {
			t.Fatal("private item selectable")
		}
	}
	req.Op = "hide"
	req.Flag = true
	if _, err := s.selectionAction(s.ctx, req); err != nil {
		t.Fatal(err)
	}
	if _, _, err = s.outgoing(s.ctx, j, req); err == nil {
		t.Fatal("hidden message selectable")
	}
	req.Flag = false
	if _, err := s.selectionAction(s.ctx, req); err != nil {
		t.Fatal(err)
	}
	if _, _, err = s.outgoing(s.ctx, j, req); err != nil {
		t.Fatal(err)
	}
	for _, op := range []string{"pin", "chatmute", "star", "react", "revise", "revoke"} {
		req.Op = op
		res, err := s.selectionAction(s.ctx, req)
		if err == nil && res["error"] != "offline" {
			t.Fatalf("unexpected offline success: %s", op)
		}
	}
}
