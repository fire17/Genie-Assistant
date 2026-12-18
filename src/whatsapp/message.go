package whatsapp

import (
	"strings"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/reflect/protoreflect"
)

const unavailable = "Message unavailable"

type envelope struct {
	msg     *e2e.Message
	private string
	edit    *e2e.ProtocolMessage
	edited  bool
}

// History and live events can have different wrapper order, including album
// children. Follow only content wrappers, never quoted messages, and stop at
// disappearing/view-once boundaries even for older locally stored envelopes.
func unwrap(m *e2e.Message) envelope {
	var e envelope
	for depth := 0; m != nil && depth < 12; depth++ {
		switch {
		case m.ViewOnceMessage != nil || m.ViewOnceMessageV2 != nil || m.ViewOnceMessageV2Extension != nil ||
			m.GetImageMessage().GetViewOnce() || m.GetAudioMessage().GetViewOnce() || m.GetVideoMessage().GetViewOnce() ||
			m.GetPtvMessage().GetViewOnce() || m.GetExtendedTextMessage().GetViewOnce():
			return envelope{private: "once"}
		case m.EphemeralMessage != nil:
			return envelope{private: "ephemeral"}
		case m.DeviceSentMessage != nil:
			m = m.DeviceSentMessage.GetMessage()
		case m.BotInvokeMessage != nil:
			m = m.BotInvokeMessage.GetMessage()
		case m.BotForwardedMessage != nil:
			m = m.BotForwardedMessage.GetMessage()
		case m.AssociatedChildMessage != nil:
			m = m.AssociatedChildMessage.GetMessage()
		case m.GroupMentionedMessage != nil:
			m = m.GroupMentionedMessage.GetMessage()
		case m.LottieStickerMessage != nil:
			m = m.LottieStickerMessage.GetMessage()
		case m.DocumentWithCaptionMessage != nil:
			m = m.DocumentWithCaptionMessage.GetMessage()
		case m.CommentMessage != nil:
			m = m.CommentMessage.GetMessage()
		case m.PollCreationMessageV4 != nil:
			m = m.PollCreationMessageV4.GetMessage()
		case m.QuestionMessage != nil:
			m = m.QuestionMessage.GetMessage()
		case m.EditedMessage != nil:
			e.edited = true
			m = m.EditedMessage.GetMessage()
		case m.GetProtocolMessage().GetType() == e2e.ProtocolMessage_MESSAGE_EDIT:
			e.edit = m.ProtocolMessage
			e.edited = true
			m = e.edit.GetEditedMessage()
		case m.PtvMessage != nil:
			m = &e2e.Message{VideoMessage: m.PtvMessage}
		default:
			if expires(m) {
				e.private = "ephemeral"
			} else {
				e.msg = m
			}
			return e
		}
	}
	return e
}

func expires(m *e2e.Message) bool {
	// Check just the top-level payload. Expiry on a quoted message must not
	// swallow the user's own reply.
	expiring := false
	m.ProtoReflect().Range(func(fd protoreflect.FieldDescriptor, v protoreflect.Value) bool {
		if fd.Kind() == protoreflect.MessageKind && !fd.IsList() && !fd.IsMap() {
			if x, ok := v.Message().Interface().(interface{ GetContextInfo() *e2e.ContextInfo }); ok {
				expiring = x.GetContextInfo().GetExpiration() > 0
			}
		}
		return !expiring
	})
	return expiring
}

func privateLabel(kind string) string {
	if kind == "once" {
		return "View once · Open in WhatsApp"
	}
	return "Disappearing message · Open in WhatsApp"
}

func content(m *e2e.Message) (string, string) {
	if m == nil {
		return "", ""
	}
	switch {
	case m.ImageMessage != nil:
		return first(m.ImageMessage.GetCaption(), "📷 Photo"), "photo"
	case m.VideoMessage != nil:
		return first(m.VideoMessage.GetCaption(), "🎥 Video"), "video"
	case m.AudioMessage != nil:
		return "🎙 Voice message", "audio"
	case m.StickerMessage != nil:
		return "Sticker", "sticker"
	case m.DocumentMessage != nil:
		return first(m.DocumentMessage.GetCaption(), m.DocumentMessage.GetFileName(), "Document"), "file"
	case m.LocationMessage != nil:
		return first(m.LocationMessage.GetName(), m.LocationMessage.GetAddress(), "📍 Location"), "location"
	case m.LiveLocationMessage != nil:
		return first(m.LiveLocationMessage.GetCaption(), "📍 Live location"), "location"
	case m.ContactMessage != nil:
		return first(m.ContactMessage.GetDisplayName(), "Contact"), "contact"
	case m.ContactsArrayMessage != nil:
		return first(m.ContactsArrayMessage.GetDisplayName(), "Contacts"), "contact"
	case m.ExtendedTextMessage != nil || m.Conversation != nil:
		x := m.ExtendedTextMessage
		return first(m.GetConversation(), x.GetText(), x.GetMatchedText(), x.GetTitle(), x.GetDescription()), "text"
	case m.ButtonsResponseMessage != nil:
		return first(m.ButtonsResponseMessage.GetSelectedDisplayText(), "Button response"), "text"
	case m.ButtonsMessage != nil:
		return first(m.ButtonsMessage.GetContentText(), m.ButtonsMessage.GetText(), "Options"), "text"
	case m.ListMessage != nil:
		return first(m.ListMessage.GetDescription(), m.ListMessage.GetTitle(), "List"), "text"
	case m.ListResponseMessage != nil:
		return first(m.ListResponseMessage.GetTitle(), m.ListResponseMessage.GetDescription(), "List response"), "text"
	case m.InteractiveMessage != nil:
		return first(m.InteractiveMessage.GetBody().GetText(), m.InteractiveMessage.GetHeader().GetTitle(), "Interactive message"), "text"
	case m.InteractiveResponseMessage != nil:
		return first(m.InteractiveResponseMessage.GetBody().GetText(), "Interactive response"), "text"
	case m.TemplateButtonReplyMessage != nil:
		return first(m.TemplateButtonReplyMessage.GetSelectedDisplayText(), "Button response"), "text"
	case m.TemplateMessage != nil:
		t := m.TemplateMessage
		return first(t.GetHydratedTemplate().GetHydratedContentText(), t.GetHydratedFourRowTemplate().GetHydratedContentText(), t.GetInteractiveMessageTemplate().GetBody().GetText(), "Business message"), "text"
	case m.GroupInviteMessage != nil:
		return first(m.GroupInviteMessage.GetGroupName(), m.GroupInviteMessage.GetCaption(), "Group invitation"), "text"
	case m.ProductMessage != nil:
		return first(m.ProductMessage.GetProduct().GetTitle(), "Product"), "text"
	case m.EventMessage != nil:
		return first(m.EventMessage.GetName(), "Event"), "text"
	case m.ScheduledCallCreationMessage != nil:
		return first(m.ScheduledCallCreationMessage.GetTitle(), "Scheduled call"), "text"
	case m.CallLogMesssage != nil:
		return "WhatsApp call", "text"
	case m.PollCreationMessage != nil || m.PollCreationMessageV2 != nil || m.PollCreationMessageV3 != nil || m.PollCreationMessageV5 != nil || m.PollCreationMessageV6 != nil:
		return first(m.PollCreationMessage.GetName(), m.PollCreationMessageV2.GetName(), m.PollCreationMessageV3.GetName(), m.PollCreationMessageV5.GetName(), m.PollCreationMessageV6.GetName(), "Poll"), "text"
	case m.RequestPhoneNumberMessage != nil:
		return "Phone number request", "text"
	case m.StickerPackMessage != nil:
		return first(m.StickerPackMessage.GetName(), "Sticker pack"), "text"
	case m.OrderMessage != nil:
		return first(m.OrderMessage.GetMessage(), "Order"), "text"
	case m.ProtocolMessage != nil || m.ReactionMessage != nil || m.EncReactionMessage != nil ||
		m.SenderKeyDistributionMessage != nil || m.FastRatchetKeySenderKeyDistributionMessage != nil ||
		m.GroupRootKeyShare != nil || m.RootSecretDistributeMessage != nil || m.MessageHistoryBundle != nil ||
		m.MessageHistoryNotice != nil || m.AlbumMessage != nil || m.PollUpdateMessage != nil ||
		m.StickerSyncRmrMessage != nil || m.PinInChatMessage != nil || m.KeepInChatMessage != nil ||
		m.EncEventResponseMessage != nil || m.StatusNotificationMessage != nil || m.Call != nil:
		return "", ""
	}
	// Empty envelopes and context-only metadata are not chat bubbles.
	if len(m.ProtoReflect().GetUnknown()) == 0 {
		populated := false
		m.ProtoReflect().Range(func(fd protoreflect.FieldDescriptor, _ protoreflect.Value) bool {
			populated = fd.Name() != "messageContextInfo"
			return !populated
		})
		if !populated {
			return "", ""
		}
	}
	return unavailable, "unavailable"
}

func (s *session) reaction(j types.JID, id, actor string, mine bool, emoji string, stamp int64) {
	if id == "" || len(emoji) > 128 {
		return
	}
	if mine {
		actor = "self"
	} else if j.Server != types.GroupServer {
		actor = j.String()
	} else if a, err := types.ParseJID(actor); err == nil && supported(a) {
		actor = s.address(a).String()
	} else {
		return
	}
	_, _ = s.db.ExecContext(s.ctx, "INSERT INTO reactions VALUES(?,?,?,?,?) ON CONFLICT(jid,id,actor) DO UPDATE SET emoji=excluded.emoji,stamp=excluded.stamp WHERE excluded.stamp>=stamp", j.String(), id, actor, strings.TrimSpace(emoji), stamp)
}

func (s *session) processReaction(j types.JID, m *events.Message, msg *e2e.Message) bool {
	r := msg.GetReactionMessage()
	if msg.GetEncReactionMessage() != nil {
		var err error
		r, err = s.client.DecryptReaction(s.ctx, m)
		if err != nil {
			return true
		}
	}
	if r == nil {
		return false
	}
	stamp := r.GetSenderTimestampMS()
	if stamp == 0 {
		stamp = m.Info.Timestamp.UnixMilli()
	}
	s.reaction(j, r.GetKey().GetID(), m.Info.Sender.ToNonAD().String(), m.Info.IsFromMe, r.GetText(), stamp)
	return true
}

// Keep the original message position and a monotonic revision timestamp.
// History can arrive newest first, so an edit may precede its original.
func (s *session) edit(jid, id string, ts, stamp int64, mine bool, sender, text, kind string, raw []byte) error {
	tx, err := s.db.BeginTx(s.ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	r, err := tx.Exec("INSERT INTO messages VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(jid,id) DO UPDATE SET body=excluded.body,kind=excluded.kind,media=excluded.media WHERE messages.mine=excluded.mine AND messages.kind NOT IN ('deleted','ephemeral','once') AND NOT EXISTS (SELECT 1 FROM changes WHERE jid=? AND id=? AND changed>=?)", jid, id, ts, mine, sender, text, kind, raw, jid, id, stamp)
	if err != nil {
		return err
	}
	if n, _ := r.RowsAffected(); n == 1 {
		if _, err = tx.Exec("INSERT OR REPLACE INTO changes VALUES(?,?,?)", jid, id, stamp); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *session) revoke(jid, id string, ts int64) {
	if id == "" {
		return
	}
	tx, err := s.db.BeginTx(s.ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	if _, err = tx.Exec("INSERT INTO messages VALUES(?,?,?,0,'','Message deleted','deleted',NULL) ON CONFLICT(jid,id) DO UPDATE SET body=excluded.body,kind='deleted',media=NULL", jid, id, ts); err != nil {
		return
	}
	if _, err = tx.Exec("DELETE FROM reactions WHERE jid=? AND id=?", jid, id); err != nil {
		return
	}
	tx.Commit()
}
