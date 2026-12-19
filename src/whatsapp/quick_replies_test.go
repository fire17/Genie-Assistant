package whatsapp

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"google.golang.org/protobuf/proto"
)

func quickReplyFixtureFlow(name, params string) *e2e.InteractiveMessage {
	return &e2e.InteractiveMessage{
		Body: &e2e.InteractiveMessage_Body{Text: proto.String("Pick one")},
		InteractiveMessage: &e2e.InteractiveMessage_NativeFlowMessage_{NativeFlowMessage: &e2e.InteractiveMessage_NativeFlowMessage{
			MessageVersion: proto.Int32(2), MessageParamsJSON: proto.String("unrelated"),
			Buttons: []*e2e.InteractiveMessage_NativeFlowMessage_NativeFlowButton{
				{Name: proto.String(name), ButtonParamsJSON: proto.String(params)},
			},
		}},
	}
}

func quickReplyFixtureContext() *e2e.ContextInfo {
	return &e2e.ContextInfo{StanzaID: proto.String("source"), Participant: proto.String("123@s.whatsapp.net"),
		QuotedMessage: &e2e.Message{Conversation: proto.String("Pick one")}}
}

func TestQuickReplyNativeFlow(t *testing.T) {
	flow := quickReplyFixtureFlow("quick_reply", `{"id":"earlier","display_text":"מוקדם","tracking":"unrelated"}`)
	f := flow.GetNativeFlowMessage()
	f.Buttons = append(f.Buttons,
		&e2e.InteractiveMessage_NativeFlowMessage_NativeFlowButton{Name: proto.String("cta_url"), ButtonParamsJSON: proto.String(`{"id":"unrelated","display_text":"Open","url":"https://example.org"}`)},
		&e2e.InteractiveMessage_NativeFlowMessage_NativeFlowButton{Name: proto.String("quick_reply"), ButtonParamsJSON: proto.String(`{"display_text":"אחרי Lunch","id":"a\"b&c","extra":"unrelated"}`)})
	for _, m := range []*e2e.Message{
		{InteractiveMessage: flow},
		{TemplateMessage: &e2e.TemplateMessage{Format: &e2e.TemplateMessage_InteractiveMessageTemplate{InteractiveMessageTemplate: flow}}},
	} {
		data := quickReplyPayload(m)
		buttons := parseQuickReplies(data)
		if len(buttons) != 2 || buttons[0].Label != "מוקדם" || buttons[1].Label != "אחרי Lunch" || bytes.Contains(data, []byte("unrelated")) {
			t.Fatalf("failed to preserve only the two offered quick replies: %s", data)
		}
		ctx := quickReplyFixtureContext()
		msg, err := quickReplyMessage(data, 1, ctx)
		if err != nil {
			t.Fatal(err)
		}
		wire, err := proto.Marshal(msg)
		if err != nil {
			t.Fatal(err)
		}
		var decoded e2e.Message
		if err := proto.Unmarshal(wire, &decoded); err != nil {
			t.Fatal(err)
		}
		response := decoded.GetInteractiveResponseMessage()
		native := response.GetNativeFlowResponseMessage()
		var params map[string]string
		if native.GetName() != "quick_reply" || native.GetVersion() != 2 || !proto.Equal(response.GetContextInfo(), ctx) ||
			response.GetBody().GetText() != "אחרי Lunch" || json.Unmarshal([]byte(native.GetParamsJSON()), &params) != nil ||
			len(params) != 2 || params["id"] != "a\"b&c" || params["display_text"] != "אחרי Lunch" {
			t.Fatalf("wrong native reply: %v", response)
		}
	}
}

func TestQuickReplyLegacyButtons(t *testing.T) {
	m := &e2e.Message{ButtonsMessage: &e2e.ButtonsMessage{Buttons: []*e2e.ButtonsMessage_Button{
		{Type: e2e.ButtonsMessage_Button_RESPONSE.Enum(), ButtonID: proto.String("internal"), ButtonText: &e2e.ButtonsMessage_Button_ButtonText{DisplayText: proto.String("Confirm")}},
		{Type: e2e.ButtonsMessage_Button_NATIVE_FLOW.Enum(), NativeFlowInfo: &e2e.ButtonsMessage_Button_NativeFlowInfo{Name: proto.String("quick_reply"), ParamsJSON: proto.String(`{"id":"alt","display_text":"Later"}`)}},
		{Type: e2e.ButtonsMessage_Button_UNKNOWN.Enum(), ButtonID: proto.String("no")},
	}}}
	data := quickReplyPayload(m)
	ctx := quickReplyFixtureContext()
	got, err := quickReplyMessage(data, 0, ctx)
	r := got.GetButtonsResponseMessage()
	if err != nil || !proto.Equal(r.GetContextInfo(), ctx) || r.GetType() != e2e.ButtonsResponseMessage_DISPLAY_TEXT || r.GetSelectedButtonID() != "internal" || r.GetSelectedDisplayText() != "Confirm" {
		t.Fatalf("wrong button response: %v %v", r, err)
	}
	got, err = quickReplyMessage(data, 1, ctx)
	if err != nil || got.GetInteractiveResponseMessage().GetNativeFlowResponseMessage().GetVersion() != 3 || got.GetInteractiveResponseMessage().GetBody().GetText() != "Later" {
		t.Fatalf("wrong native flow button: %v %v", got, err)
	}
}

func TestQuickReplyTemplateSlot(t *testing.T) {
	h := &e2e.TemplateMessage_HydratedFourRowTemplate{HydratedButtons: []*e2e.HydratedTemplateButton{
		{HydratedButton: &e2e.HydratedTemplateButton_CallButton{CallButton: &e2e.HydratedTemplateButton_HydratedCallButton{PhoneNumber: proto.String("unrelated")}}},
		{Index: proto.Uint32(6), HydratedButton: &e2e.HydratedTemplateButton_QuickReplyButton{QuickReplyButton: &e2e.HydratedTemplateButton_HydratedQuickReplyButton{ID: proto.String("opaque"), DisplayText: proto.String("Yes")}}},
	}}
	for _, m := range []*e2e.Message{
		{TemplateMessage: &e2e.TemplateMessage{HydratedTemplate: h}},
		{TemplateMessage: &e2e.TemplateMessage{Format: &e2e.TemplateMessage_HydratedFourRowTemplate_{HydratedFourRowTemplate: h}}},
		{HighlyStructuredMessage: &e2e.HighlyStructuredMessage{HydratedHsm: &e2e.TemplateMessage{HydratedTemplate: h}}},
	} {
		data := quickReplyPayload(m)
		if len(parseQuickReplies(data)) != 1 || bytes.Contains(data, []byte("unrelated")) {
			t.Fatal("unexpected template actions")
		}
		ctx := quickReplyFixtureContext()
		got, err := quickReplyMessage(data, 0, ctx)
		r := got.GetTemplateButtonReplyMessage()
		if err != nil || !proto.Equal(r.GetContextInfo(), ctx) || r.GetSelectedID() != "opaque" || r.GetSelectedDisplayText() != "Yes" || r.GetSelectedIndex() != 6 {
			t.Fatalf("lost original template slot: %v %v", r, err)
		}
	}
	m := &e2e.Message{TemplateMessage: &e2e.TemplateMessage{HydratedTemplate: h}}
	h.HydratedButtons[1].Index = nil
	if got, err := quickReplyMessage(quickReplyPayload(m), 0, quickReplyFixtureContext()); err != nil || got.GetTemplateButtonReplyMessage().GetSelectedIndex() != 2 {
		t.Fatal("missing index must count non-reply slots")
	}
	h.MaskLinkedDevices = proto.Bool(true)
	if quickReplyPayload(m) != nil {
		t.Fatal("masked template exposed")
	}
}

func TestQuickReplyRejectUnsupportedAndMalformed(t *testing.T) {
	const good = `{"id":"a","display_text":"Okay"}`
	ctx := quickReplyFixtureContext()
	for _, n := range []string{"cta_call", "cta_url", "payment", "single_select", "unknown", ""} {
		if quickReplyPayload(&e2e.Message{InteractiveMessage: quickReplyFixtureFlow(n, good)}) != nil {
			t.Fatalf("unsupported action %s", n)
		}
	}
	for _, p := range []string{"", "{", "null", `{"id":"a"}`, `{"display_text":"Okay"}`, `{"id":123,"display_text":"Okay"}`,
		`{"id":"a","display_text":"\u202eOkay"}`, `{"id":"a\n","display_text":"Okay"}`, strings.Replace(good, "Okay", strings.Repeat("X", 513), 1), strings.Replace(good, `"a"`, `"`+strings.Repeat("a", 1025)+`"`, 1)} {
		if quickReplyPayload(&e2e.Message{InteractiveMessage: quickReplyFixtureFlow("quick_reply", p)}) != nil {
			t.Fatal("malformed flow exposed")
		}
	}
	flow := quickReplyFixtureFlow("quick_reply", good)
	m := &e2e.Message{InteractiveMessage: flow}
	data := quickReplyPayload(m)
	for _, bad := range [][]byte{nil, []byte(good), []byte(quickReplyPrefix + `[{"kind":"cta_url","label":"A","id":"foo"}]`), data[:len(data)-1], bytes.Repeat([]byte{'0'}, maxQuickReplyBytes+1)} {
		if _, e := quickReplyMessage(bad, 0, ctx); e == nil {
			t.Fatal("accepted malformed or unknown data")
		}
	}
	for _, idx := range []int{-1, 1} {
		if _, e := quickReplyMessage(data, idx, ctx); e == nil {
			t.Fatal("accepted invalid offset")
		}
	}
	for _, c := range []*e2e.ContextInfo{nil, {StanzaID: ctx.StanzaID}, {Participant: ctx.Participant}} {
		if _, e := quickReplyMessage(data, 0, c); e == nil {
			t.Fatal("accepted incomplete reply context")
		}
	}
	f := flow.GetNativeFlowMessage()
	f.Buttons = append(f.Buttons, f.Buttons[0])
	if quickReplyPayload(m) != nil {
		t.Fatal("ambiguous actions exposed")
	}
}

func TestQuickReplyBoundaries(t *testing.T) {
	flow := quickReplyFixtureFlow("quick_reply", `{"id":"a","display_text":"Confirm"}`)
	quoted := &e2e.Message{InteractiveMessage: flow}
	for _, m := range []*e2e.Message{
		nil,
		{Conversation: proto.String("unrelated"), InteractiveMessage: flow},
		{ButtonsMessage: &e2e.ButtonsMessage{}, InteractiveMessage: flow},
		{ExtendedTextMessage: &e2e.ExtendedTextMessage{ContextInfo: &e2e.ContextInfo{QuotedMessage: quoted}}},
		{ViewOnceMessage: &e2e.FutureProofMessage{Message: quoted}},
		{EphemeralMessage: &e2e.FutureProofMessage{Message: quoted}},
	} {
		if quickReplyPayload(m) != nil {
			t.Fatal("replies attached to a different or protected message")
		}
	}
	template := &e2e.TemplateMessage{Format: &e2e.TemplateMessage_InteractiveMessageTemplate{InteractiveMessageTemplate: flow}}
	flow.ContextInfo = &e2e.ContextInfo{Expiration: proto.Uint32(30)}
	if quickReplyPayload(&e2e.Message{TemplateMessage: template}) != nil {
		t.Fatal("expiring nested template retained")
	}
	flow.ContextInfo = nil
	f := flow.GetNativeFlowMessage()
	f.Buttons = append(f.Buttons, make([]*e2e.InteractiveMessage_NativeFlowMessage_NativeFlowButton, maxQuickReplies)...)
	if quickReplyPayload(quoted) != nil {
		t.Fatal("accepted oversized flow")
	}
}
