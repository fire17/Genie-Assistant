package whatsapp

import (
	"encoding/json"
	"github.com/polymorfa/hypermeow/types"
	"slices"
	"testing"
	"time"
)

func mentionFixture(t *testing.T) (*session, *testGroupHost, request) {
	t.Helper()
	_, s := local(t)
	me, a, b, group := types.NewJID("100", types.DefaultUserServer), types.NewJID("200", types.DefaultUserServer), types.NewJID("300", types.HiddenUserServer), types.NewJID("444-555", types.GroupServer)
	s.client.Store.ID = &me
	if err := s.upsert(group, "Team", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	if err := s.save(group.String(), "reply", 2, true, "", "quoted", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	h := &testGroupHost{}
	h.info.JID = group
	h.info.Name = "Team"
	h.info.Participants = []types.GroupParticipant{{JID: me}, {JID: a, DisplayName: "אור"}, {JID: b, DisplayName: "Alex"}}
	r := request{JID: group.String(), ID: "reply", Text: "🎉 @אור @Alex! @אור", Tags: []mentionMark{{3, 7, a.String()}, {8, 13, b.String()}, {15, 19, a.String()}}}
	return s, h, r
}
func TestMentionSend(t *testing.T) {
	for _, scenario := range []string{"normal", "uncertain", "no-reply", "cancel", "expired", "renamed", "changed", "left", "another-account", "restricted", "hidden", "edited"} {
		t.Run(scenario, func(t *testing.T) {
			s, h, r := mentionFixture(t)
			if scenario == "no-reply" {
				r.ID = ""
			}
			fake := &cardSender{uncertain: scenario == "uncertain"}
			roster, err := s.mentionRoster(s.ctx, r, h)
			if err != nil || len(roster["members"].([]mentionChoice)) != 2 {
				t.Fatal(roster, err)
			}
			review, err := s.reviewMention(s.ctx, r, h)
			if err != nil {
				t.Fatal(err)
			}
			people := review["members"].([]mentionChoice)
			if review["text"] != "🎉 @200 @300! @200" || review["jid"] != r.JID || review["recipient"] != "Team" || len(people) != 2 || people[0].Identity != "+200" || people[1].Identity != "WhatsApp ID · 300" || fake.calls != 0 {
				t.Fatal(review)
			}
			confirm := request{Op: "sendMention", ID: review["id"].(string)}
			if _, err := s.sendMention(s.ctx, confirm, h, fake); err == nil || fake.calls > 0 {
				t.Fatal("approval bypass")
			}
			confirm.Phase = "confirmed"
			approval, _ := json.Marshal(object{"op": confirm.Op, "phase": confirm.Phase, "id": confirm.ID, "text": "alternate"})
			if exactForwardApproval(approval, confirm) {
				t.Fatal("overriding approved text")
			}
			switch scenario {
			case "cancel":
				s.mentionSend.cancel(confirm.ID)
			case "expired":
				s.mentionSend.until = time.Now()
			case "renamed":
				h.info.Participants[1].DisplayName = "B"
			case "changed":
				h.info.Name = "Other"
			case "left":
				h.info.Participants = h.info.Participants[:2]
			case "another-account":
				s.client.Store.ID = &h.info.Participants[1].JID
			case "restricted":
				h.info.IsAnnounce = true
			case "hidden":
				if _, e := s.selectionAction(s.ctx, request{Op: "hide", JID: r.JID, ID: r.ID, Flag: true}); e != nil {
					t.Fatal(e)
				}
			case "edited":
				s.db.Exec("UPDATE messages SET body='edited' WHERE id='reply'")
			}
			result, err := s.sendMention(s.ctx, confirm, h, fake)
			if scenario != "normal" && scenario != "no-reply" && scenario != "uncertain" {
				if fake.calls != 0 || (err == nil && result["error"] == nil) {
					t.Fatal("sent stale review", result, err)
				}
				return
			}
			if err != nil || fake.calls != 1 || fake.to != h.info.JID {
				t.Fatal(result, err)
			}
			if _, err = s.sendMention(s.ctx, confirm, h, fake); err == nil || fake.calls != 1 {
				t.Fatal("duplicate")
			}
			if scenario == "uncertain" {
				if result["error"] != "uncertain" {
					t.Fatal("uncertain")
				}
				return
			}
			msg := fake.sent.GetExtendedTextMessage()
			info := msg.GetContextInfo()
			if msg.GetText() != review["text"] || !slices.Equal(info.GetMentionedJID(), []string{r.Tags[0].JID, r.Tags[1].JID}) || info.GetStanzaID() != r.ID || info.GetQuotedMessage().GetConversation() != review["quote"] {
				t.Fatal("wire mismatch", msg)
			}
			if result["cached"] != true || result["text"] != review["text"] {
				t.Fatal("cache", result)
			}
			var raw []byte
			if err = s.db.QueryRow("SELECT media FROM messages WHERE jid=? AND id='out'", r.JID).Scan(&raw); err != nil || len(s.mentionLabels(raw, map[string]string{})) != 2 {
				t.Fatal("lost tags", err)
			}
		})
	}
}
func TestInvalidMentions(t *testing.T) {
	s, h, r := mentionFixture(t)
	for _, bad := range []mentionMark{{0, 7, r.Tags[0].JID}, {1, 7, r.Tags[0].JID}, {3, 6, r.Tags[0].JID}, {3, 7, r.Tags[1].JID}, {3, 7, "100@s.whatsapp.net"}, {3, 7, "222@lid"}, {3, 7, "200:1@s.whatsapp.net"}, {3, 7, r.JID}, {3, 99, ""}} {
		forged := r
		forged.Tags = []mentionMark{bad}
		if _, err := s.reviewMention(s.ctx, forged, h); err == nil {
			t.Fatal("invalid mark", bad)
		}
	}
	for _, bad := range [][]mentionMark{nil, {r.Tags[0], r.Tags[0]}, {r.Tags[1], r.Tags[0]}} {
		forged := r
		forged.Tags = bad
		if _, err := s.reviewMention(s.ctx, forged, h); err == nil {
			t.Fatal("invalid tags")
		}
	}
	r.Text += " @200"
	if _, err := s.reviewMention(s.ctx, r, h); err == nil {
		t.Fatal("literal ambiguitity")
	}
}
func TestMentionDraft(t *testing.T) {
	s, _, r := mentionFixture(t)
	if _, err := s.saveDraft(s.ctx, r); err != nil {
		t.Fatal(err)
	}
	forged := r
	forged.Text = "overwritten"
	if _, err := s.saveDraft(s.ctx, forged); err == nil {
		t.Fatal("partial draft overwrite")
	}
	if out, err := s.thread(r); err != nil || out["draft"] != r.Text || !slices.Equal(out["draftTags"].([]mentionMark), r.Tags) {
		t.Fatal(out, err)
	}
	if _, err := s.saveDraft(s.ctx, request{JID: r.JID, Text: r.Text}); err != nil {
		t.Fatal(err)
	}
	if out, err := s.thread(r); err != nil || out["draftTags"] != nil {
		t.Fatal("reused tags")
	}
	if _, err := s.saveDraft(s.ctx, r); err != nil {
		t.Fatal(err)
	}
	if _, err := s.saveDraft(s.ctx, request{JID: r.JID}); err != nil {
		t.Fatal(err)
	}
	var count int
	if s.db.QueryRow("SELECT count(*) FROM draft_mentions").Scan(&count) != nil || count != 0 {
		t.Fatal("orphan metadata")
	}
}
