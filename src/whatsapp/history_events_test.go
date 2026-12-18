package whatsapp

import (
	"bytes"
	"encoding/json"
	"testing"

	common "github.com/polymorfa/hypermeow/proto/waCommon"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	web "github.com/polymorfa/hypermeow/proto/waWeb"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

func TestReadableHistoryFormatsAndPrivacy(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	bot := func(m *e2e.Message) *e2e.Message {
		return &e2e.Message{BotTaskMessage: &e2e.FutureProofMessage{Message: m}}
	}
	business := func(text string) *e2e.Message {
		return &e2e.Message{HighlyStructuredMessage: &e2e.HighlyStructuredMessage{Params: []string{"SECRET-parameters"}, HydratedHsm: &e2e.TemplateMessage{HydratedTemplate: &e2e.TemplateMessage_HydratedFourRowTemplate{HydratedContentText: proto.String(text)}}}}
	}
	s.handle(sample(j, "template", 1, business("Order ready")))
	s.handle(sample(j, "bot", 2, bot(&e2e.Message{Conversation: proto.String("Task done")})))
	s.handle(sample(j, "media", 3, bot(&e2e.Message{ImageMessage: &e2e.ImageMessage{Caption: proto.String("Photo caption")}})))
	private := business("SECRET-template")
	private.HighlyStructuredMessage.HydratedHsm.ContextInfo = &e2e.ContextInfo{Expiration: proto.Uint32(5)}
	s.handle(sample(j, "timed", 4, private))
	s.handle(sample(j, "once", 5, bot(&e2e.Message{VideoMessage: &e2e.VideoMessage{ViewOnce: proto.Bool(true), Caption: proto.String("SECRET-once")}})))
	limited := bot(&e2e.Message{Conversation: proto.String("SECRET-limited")})
	limited.MessageContextInfo = &e2e.MessageContextInfo{LimitSharingV2: &common.LimitSharing{SharingLimited: proto.Bool(true)}}
	s.handle(sample(j, "limited", 6, limited))
	inner := bot(&e2e.Message{Conversation: proto.String("SECRET-inner"), MessageContextInfo: limited.MessageContextInfo})
	s.handle(sample(j, "inner", 9, inner))
	s.handle(sample(j, "comment", 7, &e2e.Message{EncCommentMessage: &e2e.EncCommentMessage{EncPayload: []byte("SECRET-opaque")}}))
	s.handle(sample(j, "call", 8, &e2e.Message{CallLogMesssage: &e2e.CallLogMessage{CallOutcome: e2e.CallLogMessage_MISSED.Enum(), IsVideo: proto.Bool(true)}}))
	rows := messagesByID(t, s, j)
	if rows["template"]["text"] != "Order ready" || rows["bot"]["text"] != "Task done" || rows["media"]["caption"] != "Photo caption" || rows["media"]["kind"] != "photo" || rows["call"]["text"] != "Missed video call" || rows["call"]["kind"] != "notice" {
		t.Fatal("missing formatted history")
	}
	if b, _ := json.Marshal(rows); bytes.Contains(b, []byte("SECRET")) {
		t.Fatal("private payload exposed")
	}
	for _, id := range []string{"timed", "once", "limited", "inner", "comment", "call"} {
		if _, err := s.selected(s.ctx, j, id); err == nil {
			t.Fatal(id, "action exposed")
		}
		if _, err := s.recoveryRequest(s.ctx, request{JID: j.String(), ID: id}); err == nil {
			t.Fatal(id, "retry exposed")
		}
	}
}

func TestHistoryControlEventsRemoveOnlyKnownStaleRows(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	jid := j.String()
	if err := s.upsert(j, "", 100, 3, false); err != nil {
		t.Fatal(err)
	}
	old := func(id string) {
		if err := s.save(jid, id, 1, false, "", unavailable, "unavailable", nil, false); err != nil {
			t.Fatal(err)
		}
	}
	original := &e2e.Message{Conversation: proto.String("OLD-DRAFT")}
	s.insert(j, sample(j, "origin", 1, original), false)
	s.insert(j, sample(j, "reply", 2, quoteSample("origin", jid, original)), false)
	key := &common.MessageKey{ID: proto.String("origin")}
	for id, m := range map[string]*e2e.Message{
		"reaction":         {ReactionMessage: &e2e.ReactionMessage{Key: key, Text: proto.String("👍")}},
		"channel":          {NewsletterAdminProfileMessageV2: &e2e.FutureProofMessage{Message: original}},
		"encrypted-update": {SecretEncryptedMessage: &e2e.SecretEncryptedMessage{SecretEncType: e2e.SecretEncryptedMessage_POLL_EDIT.Enum()}},
		"receipt":          {SenderKeyDistributionMessage: &e2e.SenderKeyDistributionMessage{}},
		"context":          {MessageContextInfo: &e2e.MessageContextInfo{}},
		"revocation":       {ProtocolMessage: &e2e.ProtocolMessage{Type: e2e.ProtocolMessage_REVOKE.Enum(), Key: &common.MessageKey{ID: proto.String("gone")}}},
	} {
		old(id)
		s.insert(j, sample(j, id, 3, m), false)
		if messagesByID(t, s, j)[id] != nil {
			t.Fatal("metadata lingered", id)
		}
	}
	old("edit")
	item := &web.WebMessageInfo{Key: &common.MessageKey{ID: proto.String("edit")}, MessageTimestamp: proto.Uint64(10), Message: &e2e.Message{ProtocolMessage: &e2e.ProtocolMessage{Type: e2e.ProtocolMessage_MESSAGE_EDIT.Enum(), Key: key, EditedMessage: &e2e.Message{Conversation: proto.String("Current draft")}}}}
	edit, err := s.client.ParseWebMessage(j, item)
	if err != nil {
		t.Fatal(err)
	}
	s.insert(j, edit, false)
	s.insert(j, sample(j, "origin", 1, original), false)
	old("empty")
	s.insert(j, sample(j, "empty", 3, &e2e.Message{}), false)
	old("hidden")
	if _, err = s.db.Exec("INSERT INTO post_flags(jid,id,hidden) VALUES(?,?,1)", jid, "hidden"); err != nil {
		t.Fatal(err)
	}
	old("changed")
	if _, err = s.db.Exec("INSERT INTO changes VALUES(?,?,?)", jid, "changed", 3000); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"hidden", "changed"} {
		s.clearPlaceholder(jid, id)
		var n int
		if err = s.db.QueryRow("SELECT count(*) FROM messages WHERE jid=? AND id=?", jid, id).Scan(&n); err != nil || n != 1 {
			t.Fatal("affected protected record", id)
		}
		if _, err = s.recoveryRequest(s.ctx, request{JID: jid, ID: id}); err == nil {
			t.Fatal("recovery leaked", id)
		}
	}
	rows := messagesByID(t, s, j)
	data, _ := json.Marshal(rows)
	if rows["hidden"] != nil || rows["empty"]["kind"] != "unavailable" || rows["edit"] != nil || rows["origin"]["text"] != "Current draft" || rows["reply"]["reply"] != "Current draft" || bytes.Contains(data, []byte("OLD-DRAFT")) {
		t.Fatal("stale revision or lost row")
	}
	list, _ := s.list(request{})
	if list["chats"].([]object)[0]["unread"] != int64(3) {
		t.Fatal("manufactured unread")
	}
}

func TestHistoryWebStubsPrivateAndNonInteractive(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.GroupServer)
	jid := j.String()
	if err := s.upsert(j, "", 100, 3, false); err != nil {
		t.Fatal(err)
	}
	for id, kind := range map[string]web.WebMessageInfo_StubType{
		"group": web.WebMessageInfo_GROUP_CHANGE_INVITE_LINK, "miss": web.WebMessageInfo_CALL_MISSED_GROUP_VOICE,
		"cross": web.WebMessageInfo_REVOKE, "revoke": web.WebMessageInfo_REVOKE, "private": web.WebMessageInfo_CALL_MISSED_VIDEO,
		"open": web.WebMessageInfo_CIPHERTEXT, "device": web.WebMessageInfo_E2E_DEVICE_CHANGED,
	} {
		if err := s.save(jid, id, 1, false, "", unavailable, "unavailable", nil, false); err != nil {
			t.Fatal(err)
		}
		rec := &web.WebMessageInfo{Key: &common.MessageKey{ID: &id, RemoteJID: &jid}, MessageStubType: kind.Enum(), MessageTimestamp: proto.Uint64(1), MessageStubParameters: []string{"SECRET"}}
		if id == "cross" {
			rec.Key.RemoteJID = proto.String("456@g.us")
		}
		if id == "private" {
			rec.EphemeralDuration = proto.Uint32(3)
		}
		s.historyStub(j, rec)
	}
	rows := messagesByID(t, s, j)
	if rows["group"]["kind"] != "notice" || rows["group"]["text"] != "Group invite link updated" || rows["miss"]["text"] != "Missed group voice call" || rows["private"]["kind"] != "ephemeral" || rows["revoke"]["kind"] != "deleted" || rows["cross"]["kind"] != "unavailable" || rows["open"]["kind"] != "unavailable" || rows["device"] != nil {
		t.Fatal("wrong placeholder handling")
	}
	if b, _ := json.Marshal(rows); bytes.Contains(b, []byte("SECRET")) {
		t.Fatal("raw stub parameters leaked")
	}
}
