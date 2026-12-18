package whatsapp

import (
	"context"
	"strings"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/reflect/protoreflect"
)

const unavailable = "Message unavailable"

type envelope struct {
	album   *e2e.MessageAssociation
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
	task := false
	for depth := 0; m != nil && depth < 12; depth++ {
		if a := mediaAlbum(m); a != nil {
			e.album = a
		}
		task = task || m.BotTaskMessage != nil
		if task && (m.GetMessageContextInfo().GetLimitSharing().GetSharingLimited() || m.GetMessageContextInfo().GetLimitSharingV2().GetSharingLimited()) {
			return envelope{private: "masked"}
		}
		switch {
		case m.ViewOnceMessage != nil || m.ViewOnceMessageV2 != nil || m.ViewOnceMessageV2Extension != nil ||
			m.GetImageMessage().GetViewOnce() || m.GetAudioMessage().GetViewOnce() || m.GetVideoMessage().GetViewOnce() ||
			m.GetPtvMessage().GetViewOnce() || m.GetExtendedTextMessage().GetViewOnce():
			return envelope{private: "once"}
		case m.PlaceholderMessage != nil || m.ConditionalRevealMessage != nil || m.SpoilerMessage != nil || m.LimitSharingMessage != nil:
			// Never turn a hidden or restricted envelope into a media download.
			return envelope{private: "masked"}
		case m.EphemeralMessage != nil:
			return envelope{private: "ephemeral"}
		case m.DeviceSentMessage != nil:
			m = m.DeviceSentMessage.GetMessage()
		case m.BotTaskMessage != nil:
			m = m.BotTaskMessage.GetMessage()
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
		case m.QuestionReplyMessage != nil:
			m = m.QuestionReplyMessage.GetMessage()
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
				expiring = x.GetContextInfo().GetExpiration() > 0 || x.GetContextInfo().GetAfterReadDuration() > 0
			}
		}
		return !expiring
	})
	return expiring
}

func privateLabel(kind string) string {
	if kind == "masked" {
		return "Restricted message · Open in WhatsApp"
	}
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
		if m.VideoMessage.GetGifPlayback() {
			return first(m.VideoMessage.GetCaption(), "GIF"), "video"
		}
		return first(m.VideoMessage.GetCaption(), "🎥 Video"), "video"
	case m.AudioMessage != nil:
		if !m.AudioMessage.GetPTT() {
			return "🎵 Audio", "audio"
		}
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
		return callLogLabel(m.CallLogMesssage), "notice"
	case m.PollCreationMessage != nil || m.PollCreationMessageV2 != nil || m.PollCreationMessageV3 != nil || m.PollCreationMessageV5 != nil || m.PollCreationMessageV6 != nil:
		return first(m.PollCreationMessage.GetName(), m.PollCreationMessageV2.GetName(), m.PollCreationMessageV3.GetName(), m.PollCreationMessageV5.GetName(), m.PollCreationMessageV6.GetName(), "Poll"), "text"
	case m.RequestPhoneNumberMessage != nil:
		return "Phone number request", "text"
	case m.StickerPackMessage != nil:
		return first(m.StickerPackMessage.GetName(), "Sticker pack"), "text"
	case m.OrderMessage != nil:
		return first(m.OrderMessage.GetMessage(), "Order"), "text"
	case m.ScheduledCallEditMessage != nil:
		return "Scheduled call updated", "text"
	case m.EventInviteMessage != nil:
		return first(m.EventInviteMessage.GetEventTitle(), m.EventInviteMessage.GetCaption(), "Event invitation"), "text"
	case m.NewsletterAdminInviteMessage != nil:
		return first(m.NewsletterAdminInviteMessage.GetCaption(), m.NewsletterAdminInviteMessage.GetNewsletterName(), "Channel invitation"), "text"
	case m.NewsletterFollowerInviteMessageV2 != nil:
		return first(m.NewsletterFollowerInviteMessageV2.GetCaption(), m.NewsletterFollowerInviteMessageV2.GetNewsletterName(), "Channel invitation"), "text"
	case m.PollResultSnapshotMessage != nil || m.PollResultSnapshotMessageV3 != nil:
		return first(m.PollResultSnapshotMessage.GetName(), m.PollResultSnapshotMessageV3.GetName(), "Poll results"), "text"
	case m.QuestionResponseMessage != nil:
		return first(m.QuestionResponseMessage.GetText(), "Question response"), "text"
	case m.StatusQuotedMessage != nil:
		return first(m.StatusQuotedMessage.GetText(), "Status reply"), "text"
	case m.StatusMentionMessage != nil || m.GroupStatusMentionMessage != nil || m.GroupStatusMessage != nil || m.GroupStatusMessageV2 != nil || m.StatusQuestionAnswerMessage != nil || m.StatusAddYours != nil:
		return "Status · Open in WhatsApp", "text"
	case m.BcallMessage != nil:
		return "WhatsApp call", "text"
	case m.SendPaymentMessage != nil || m.RequestPaymentMessage != nil || m.DeclinePaymentRequestMessage != nil || m.CancelPaymentRequestMessage != nil || m.PaymentInviteMessage != nil || m.PaymentReminderMessage != nil || m.SplitPaymentMessage != nil || m.SplitPaymentUpdateMessage != nil:
		return "Payment · Open in WhatsApp", "text"
	case m.InvoiceMessage != nil:
		return first(m.InvoiceMessage.GetNote(), "Invoice"), "text"
	case m.MusicMessage != nil:
		return "Music · Open in WhatsApp", "text"
	case m.HighlyStructuredMessage != nil:
		// Only the rendered text is user-facing. Never concatenate raw template parameters.
		t := m.HighlyStructuredMessage.GetHydratedHsm()
		if t.GetContextInfo().GetExpiration() > 0 || t.GetContextInfo().GetAfterReadDuration() > 0 {
			return privateLabel("ephemeral"), "ephemeral"
		}
		return first(t.GetHydratedTemplate().GetHydratedContentText(), t.GetHydratedFourRowTemplate().GetHydratedContentText(), t.GetInteractiveMessageTemplate().GetBody().GetText(), "Business message · Open in WhatsApp"), "text"
	case m.RichResponseMessage != nil:
		return "Assistant message · Open in WhatsApp", "text"
	case m.EncCommentMessage != nil:
		return "Encrypted comment · Open in WhatsApp", "masked"
	case m.SecretEncryptedMessage != nil:
		switch m.SecretEncryptedMessage.GetSecretEncType() {
		case e2e.SecretEncryptedMessage_EVENT_EDIT, e2e.SecretEncryptedMessage_MESSAGE_EDIT, e2e.SecretEncryptedMessage_POLL_EDIT, e2e.SecretEncryptedMessage_POLL_ADD_OPTION:
			return "", ""
		}
		return privateLabel("masked"), "masked"
	case m.NewsletterAdminProfileMessage != nil || m.NewsletterAdminProfileMessageV2 != nil || m.NewsletterAdminProfileStatusMessage != nil:
		return "", ""
	case m.EventCoverImage != nil || m.PollCreationOptionImageMessage != nil || m.PollAddOptionMessage != nil ||
		m.Chat != nil || m.StatusLinkPreviewMetadata != nil || m.StatusStickerInteractionMessage != nil || m.BotPlatformRegistrationSuccessMessage != nil ||
		m.ProtocolMessage != nil || m.ReactionMessage != nil || m.EncReactionMessage != nil ||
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
	return "New message format · Open in WhatsApp", "unavailable"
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
	r, err := tx.Exec("INSERT INTO messages VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(jid,id) DO UPDATE SET body=excluded.body,kind=excluded.kind,media=excluded.media WHERE messages.mine=excluded.mine AND messages.kind NOT IN ('deleted','ephemeral','once','masked') AND NOT EXISTS (SELECT 1 FROM changes WHERE jid=? AND id=? AND changed>=?)", jid, id, ts, mine, sender, text, kind, raw, jid, id, stamp)
	if err != nil {
		return err
	}
	if n, _ := r.RowsAffected(); n == 1 {
		if _, err = tx.Exec("INSERT OR REPLACE INTO changes VALUES(?,?,?)", jid, id, stamp); err != nil {
			return err
		}
	}
	if err = tx.Commit(); err == nil {
		s.noteRestriction(kind)
	}
	return err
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
	if tx.Commit() == nil {
		s.noteRestriction("deleted")
	}
}

// A missing legacy item can only be restored from the primary device. Resolve
// its author locally and never send a peer request for hidden or private media.
func (s *session) recoveryRequest(ctx context.Context, r request) (*e2e.Message, error) {
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID || r.ID == "" {
		return nil, invalid
	}
	var mine bool
	var peer string
	err = s.db.QueryRowContext(ctx, `SELECT m.mine,coalesce(p.peer,'') FROM messages m
 JOIN conversations c USING(jid)
 LEFT JOIN message_peers p USING(jid,id) LEFT JOIN post_flags f USING(jid,id)
 WHERE m.jid=? AND m.id=? AND coalesce(f.hidden,0)=0 AND ((m.kind='unavailable' AND m.body=?) OR (m.kind='file' AND m.media IS NULL))
 AND NOT EXISTS(SELECT 1 FROM changes c WHERE c.jid=m.jid AND c.id=m.id)`, r.JID, r.ID, unavailable).Scan(&mine, &peer)
	if err != nil {
		return nil, invalid
	}
	sender := types.EmptyJID
	if !mine {
		sender = j
		if j.Server == types.GroupServer {
			sender, err = types.ParseJID(peer)
			if err != nil || !supported(sender) || sender.Server == types.GroupServer {
				return nil, invalid
			}
		}
	}
	return s.client.BuildUnavailableMessageRequest(j, sender, r.ID), nil
}

func (s *session) recoverMessage(ctx context.Context, r request) (object, error) {
	msg, err := s.recoveryRequest(ctx, r)
	if err != nil {
		return s.recoverMedia(ctx, r)
	}
	if !s.client.IsLoggedIn() {
		return object{"status": "offline"}, nil
	}
	_, err = s.client.SendPeerMessage(ctx, msg)
	if err != nil {
		return object{"status": "retry"}, nil
	}
	return object{"requested": true}, nil
}
