package whatsapp

import (
	"bytes"
	"encoding/json"
	"unicode/utf8"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"google.golang.org/protobuf/proto"
)

// The view receives labels only. Keep the opaque IDs and protocol details
// with their source message, never a full template or arbitrary flow JSON.
const (
	quickReplyPrefix   = "GQR1:"
	maxQuickReplyBytes = 16 << 10
	maxQuickReplies    = 16
)

type quickReply struct {
	Label   string `json:"label"`
	ID      string `json:"id"`
	Kind    string `json:"kind"`
	Index   uint32 `json:"index,omitempty"`
	Version int32  `json:"version,omitempty"`
}

type nativeQuickReply struct {
	Label string `json:"display_text"`
	ID    string `json:"id"`
}

func (b quickReply) valid() bool {
	if b.ID == "" || len(b.ID) > 1024 || !utf8.ValidString(b.ID) || cardText(b.ID) != b.ID ||
		b.Label == "" || len(b.Label) > 512 || !utf8.ValidString(b.Label) || cardText(b.Label) != b.Label {
		return false
	}
	switch b.Kind {
	case "button":
		return b.Index == 0 && b.Version == 0
	case "template":
		return b.Version == 0
	case "quick_reply":
		return b.Index == 0 && b.Version > 0
	}
	return false
}

func validQuickReplies(replies []quickReply) bool {
	if len(replies) == 0 || len(replies) > maxQuickReplies {
		return false
	}
	for i, b := range replies {
		if !b.valid() {
			return false
		}
		for _, other := range replies[:i] {
			if b.ID == other.ID || b.Label == other.Label {
				return false
			}
		}
	}
	return true
}

// Called for ordinary text after unwrap has enforced privacy. A URL,
// payment or arbitrary flow must never become a reply just because it
// supplies a display label.
func quickReplyPayload(m *e2e.Message) []byte {
	buttons, interactive, t := m.GetButtonsMessage(), m.GetInteractiveMessage(), m.GetTemplateMessage()
	if t == nil {
		t = m.GetHighlyStructuredMessage().GetHydratedHsm()
	}
	if buttons == nil && interactive == nil && t == nil {
		return nil
	}
	if m.Conversation != nil || m.ExtendedTextMessage != nil || m.ListMessage != nil ||
		(buttons != nil && interactive != nil) || (t != nil && (buttons != nil || interactive != nil)) {
		return nil
	}
	// Nested templates may have their own lifetime or linked-device mask.
	for _, ctx := range []*e2e.ContextInfo{buttons.GetContextInfo(), interactive.GetContextInfo(), t.GetContextInfo(), t.GetInteractiveMessageTemplate().GetContextInfo()} {
		if ctx.GetExpiration() != 0 || ctx.GetAfterReadDuration() != 0 {
			return nil
		}
	}
	var replies []quickReply
	native := func(name, params string, version int32) {
		if name != "quick_reply" || len(params) > maxQuickReplyBytes || !utf8.ValidString(params) {
			return
		}
		var b nativeQuickReply
		if json.Unmarshal([]byte(params), &b) != nil {
			return
		}
		if version == 0 {
			version = 3
		}
		replies = append(replies, quickReply{Kind: name, Label: b.Label, ID: b.ID, Version: version})
	}
	if t != nil {
		h := t.GetHydratedTemplate()
		if h.GetMaskLinkedDevices() || t.GetHydratedFourRowTemplate().GetMaskLinkedDevices() {
			return nil
		}
		if len(h.GetHydratedButtons()) == 0 {
			h = t.GetHydratedFourRowTemplate()
		}
		if len(h.GetHydratedButtons()) > maxQuickReplies {
			return nil
		}
		for i, button := range h.GetHydratedButtons() {
			if b := button.GetQuickReplyButton(); b != nil {
				// Preserve the template's slot even when preceding URL/call
				// buttons were omitted from the on-screen choices.
				slot := button.GetIndex()
				if button.Index == nil {
					slot = uint32(i + 1)
				}
				replies = append(replies, quickReply{Kind: "template", Label: b.GetDisplayText(), ID: b.GetID(), Index: slot})
			}
		}
		if len(replies) == 0 {
			interactive = t.GetInteractiveMessageTemplate()
		}
	}
	if buttons != nil {
		if len(buttons.GetButtons()) > maxQuickReplies {
			return nil
		}
		for _, b := range buttons.GetButtons() {
			switch b.GetType() {
			case e2e.ButtonsMessage_Button_RESPONSE:
				replies = append(replies, quickReply{Kind: "button", Label: b.GetButtonText().GetDisplayText(), ID: b.GetButtonID()})
			case e2e.ButtonsMessage_Button_NATIVE_FLOW:
				f := b.GetNativeFlowInfo()
				native(f.GetName(), f.GetParamsJSON(), 0)
			}
		}
	}
	if flow := interactive.GetNativeFlowMessage(); flow != nil {
		if len(flow.GetButtons()) > maxQuickReplies {
			return nil
		}
		for _, b := range flow.GetButtons() {
			native(b.GetName(), b.GetButtonParamsJSON(), flow.GetMessageVersion())
		}
	}
	if !validQuickReplies(replies) {
		return nil
	}
	data, err := json.Marshal(replies)
	if err != nil || len(data)+len(quickReplyPrefix) > maxQuickReplyBytes {
		return nil
	}
	return append([]byte(quickReplyPrefix), data...)
}

func isQuickReplyData(data []byte) bool {
	return bytes.HasPrefix(data, []byte(quickReplyPrefix))
}

func parseQuickReplies(data []byte) []quickReply {
	if len(data) > maxQuickReplyBytes || !isQuickReplyData(data) || !utf8.Valid(data) {
		return nil
	}
	var replies []quickReply
	if json.Unmarshal(data[len(quickReplyPrefix):], &replies) != nil || !validQuickReplies(replies) {
		return nil
	}
	return replies
}

func quickReplyMessage(data []byte, index int, ctx *e2e.ContextInfo) (*e2e.Message, error) {
	replies := parseQuickReplies(data)
	if index < 0 || index >= len(replies) || ctx.GetStanzaID() == "" || ctx.GetParticipant() == "" {
		return nil, invalid
	}
	b := replies[index]
	switch b.Kind {
	case "button":
		return &e2e.Message{ButtonsResponseMessage: &e2e.ButtonsResponseMessage{
			ContextInfo: ctx, SelectedButtonID: &b.ID, Type: e2e.ButtonsResponseMessage_DISPLAY_TEXT.Enum(),
			Response: &e2e.ButtonsResponseMessage_SelectedDisplayText{SelectedDisplayText: b.Label},
		}}, nil
	case "template":
		return &e2e.Message{TemplateButtonReplyMessage: &e2e.TemplateButtonReplyMessage{
			ContextInfo: ctx, SelectedID: &b.ID, SelectedDisplayText: &b.Label, SelectedIndex: &b.Index,
		}}, nil
	case "quick_reply":
		params, err := json.Marshal(nativeQuickReply{Label: b.Label, ID: b.ID})
		if err != nil {
			return nil, invalid
		}
		return &e2e.Message{InteractiveResponseMessage: &e2e.InteractiveResponseMessage{
			ContextInfo: ctx,
			Body:        &e2e.InteractiveResponseMessage_Body{Text: &b.Label, Format: e2e.InteractiveResponseMessage_Body_DEFAULT.Enum()},
			InteractiveResponseMessage: &e2e.InteractiveResponseMessage_NativeFlowResponseMessage_{
				NativeFlowResponseMessage: &e2e.InteractiveResponseMessage_NativeFlowResponseMessage{
					Name: &b.Kind, ParamsJSON: proto.String(string(params)), Version: &b.Version,
				},
			},
		}}, nil
	}
	return nil, invalid
}
