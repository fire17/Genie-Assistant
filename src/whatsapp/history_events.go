package whatsapp

import (
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	waWeb "github.com/polymorfa/hypermeow/proto/waWeb"
	"github.com/polymorfa/hypermeow/types"
)

// Replaying history can identify a previously unsupported record as an
// action on a different message. Only retire that action's placeholder.
// Keep actual messages, hidden rows and edits intact even on ID collisions.
func (s *session) clearPlaceholder(jid, id string) {
	if id == "" {
		return
	}
	s.db.ExecContext(s.ctx, `DELETE FROM messages WHERE jid=? AND id=? AND kind='unavailable'
 AND NOT EXISTS(SELECT 1 FROM changes c WHERE c.jid=messages.jid AND c.id=messages.id)
 AND NOT EXISTS(SELECT 1 FROM post_flags p WHERE p.jid=messages.jid AND p.id=messages.id AND p.hidden=1)`, jid, id)
}

// No message body is needed for these events. Never interpret free-form
// stub parameters (which may include addresses, invite tokens or old text).
func (s *session) historyStub(j types.JID, web *waWeb.WebMessageInfo) bool {
	if web == nil || web.MessageStubType == nil && web.GetMessage() != nil {
		return false
	}
	id := web.GetKey().GetID()
	if id == "" {
		return true
	}
	if remote := web.GetKey().GetRemoteJID(); remote != "" && remote != j.String() {
		peer, err := types.ParseJID(remote)
		if err != nil || !supported(peer) || s.address(peer) != j {
			return true
		}
	}
	if web.MessageStubType == nil {
		s.historyReceiptOnly(j, web)
		return true
	}
	jid, ts := j.String(), int64(web.GetMessageTimestamp())
	switch web.GetMessageStubType() {
	case waWeb.WebMessageInfo_REVOKE, waWeb.WebMessageInfo_ADMIN_REVOKE:
		s.revoke(jid, id, ts)
		return true
	}
	// A real payload takes precedence over informational stubs.
	if web.GetMessage() != nil {
		return false
	}
	if web.GetEphemeralDuration() > 0 || web.GetEphemeralExpirationTimestamp() > 0 {
		s.save(jid, id, ts, false, "", privateLabel("ephemeral"), "ephemeral", nil, false)
		return true
	}
	var text string
	switch web.GetMessageStubType() {
	case waWeb.WebMessageInfo_CALL_MISSED_VOICE:
		text = "Missed voice call"
	case waWeb.WebMessageInfo_CALL_MISSED_VIDEO:
		text = "Missed video call"
	case waWeb.WebMessageInfo_CALL_MISSED_GROUP_VOICE:
		text = "Missed group voice call"
	case waWeb.WebMessageInfo_CALL_MISSED_GROUP_VIDEO:
		text = "Missed group video call"
	case waWeb.WebMessageInfo_SCHEDULED_CALL_CANCEL:
		text = "Scheduled call canceled"
	case waWeb.WebMessageInfo_GROUP_CREATE:
		text = "Group created"
	case waWeb.WebMessageInfo_GROUP_CHANGE_SUBJECT:
		text = "Group name changed"
	case waWeb.WebMessageInfo_GROUP_CHANGE_ICON:
		text = "Group photo changed"
	case waWeb.WebMessageInfo_GROUP_CHANGE_DESCRIPTION:
		text = "Group description changed"
	case waWeb.WebMessageInfo_GROUP_CHANGE_INVITE_LINK:
		text = "Group invite link updated"
	case waWeb.WebMessageInfo_GROUP_CHANGE_RESTRICT, waWeb.WebMessageInfo_GROUP_CHANGE_ANNOUNCE:
		text = "Group permissions changed"
	case waWeb.WebMessageInfo_GROUP_PARTICIPANT_ADD:
		text = "Members added"
	case waWeb.WebMessageInfo_GROUP_PARTICIPANT_REMOVE:
		text = "Members removed"
	case waWeb.WebMessageInfo_GROUP_PARTICIPANT_PROMOTE, waWeb.WebMessageInfo_GROUP_PARTICIPANT_DEMOTE:
		text = "Group admins changed"
	case waWeb.WebMessageInfo_GROUP_PARTICIPANT_LEAVE:
		text = "A member left"
	case waWeb.WebMessageInfo_E2E_ENCRYPTED, waWeb.WebMessageInfo_E2E_ENCRYPTED_NOW, waWeb.WebMessageInfo_E2E_DEVICE_CHANGED:
		s.clearPlaceholder(jid, id)
		return true
	default:
		// Ciphertext and future formats remain eligible for a later real payload.
		return false
	}
	s.save(jid, id, ts, false, "", text, "notice", nil, false)
	return true
}

func callLogLabel(log *e2e.CallLogMessage) string {
	kind := "voice call"
	if log.GetIsVideo() {
		kind = "video call"
	}
	if log.GetCallType() == e2e.CallLogMessage_VOICE_CHAT {
		kind = "voice chat"
	}
	if log.CallOutcome != nil {
		switch log.GetCallOutcome() {
		case e2e.CallLogMessage_MISSED:
			return "Missed " + kind
		case e2e.CallLogMessage_REJECTED:
			return "Declined " + kind
		case e2e.CallLogMessage_FAILED:
			return "Failed " + kind
		case e2e.CallLogMessage_ACCEPTED_ELSEWHERE:
			return "Answered elsewhere · " + kind
		case e2e.CallLogMessage_SILENCED_BY_DND, e2e.CallLogMessage_SILENCED_UNKNOWN_CALLER:
			return "Silenced " + kind
		}
	}
	return "WhatsApp " + kind
}
