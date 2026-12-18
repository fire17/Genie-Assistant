package whatsapp

import (
	"bytes"
	"encoding/json"
	"image"
	"image/jpeg"
	"image/png"
	"testing"
	"time"

	waCommon "github.com/polymorfa/hypermeow/proto/waCommon"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	waWeb "github.com/polymorfa/hypermeow/proto/waWeb"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

func sample(j types.JID, id string, sec int64, m *e2e.Message) *events.Message {
	return &events.Message{Info: types.MessageInfo{MessageSource: types.MessageSource{Chat: j, Sender: types.NewJID("111", types.DefaultUserServer)}, ID: id, Timestamp: time.Unix(sec, 0)}, Message: m}
}
func messagesByID(t *testing.T, s *session, j types.JID) map[string]object {
	t.Helper()
	out, err := s.thread(request{JID: j.String()})
	if err != nil {
		t.Fatal(err)
	}
	result := map[string]object{}
	for _, row := range out["messages"].([]object) {
		result[row["id"].(string)] = row
	}
	return result
}

func TestThreadPreviewAndPrivateMedia(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	var b bytes.Buffer
	if err := jpeg.Encode(&b, image.NewRGBA(image.Rect(0, 0, 6, 4)), nil); err != nil {
		t.Fatal(err)
	}
	v := &e2e.VideoMessage{Width: proto.Uint32(1920), Height: proto.Uint32(1080), Seconds: proto.Uint32(12), JPEGThumbnail: b.Bytes()}
	s.handle(sample(j, "album", 1, &e2e.Message{AlbumMessage: &e2e.AlbumMessage{}}))
	s.handle(sample(j, "video", 2, &e2e.Message{AssociatedChildMessage: &e2e.FutureProofMessage{Message: &e2e.Message{VideoMessage: v}}}))
	s.handle(sample(j, "metadata", 3, &e2e.Message{MessageContextInfo: &e2e.MessageContextInfo{}}))
	s.handle(sample(j, "empty", 4, &e2e.Message{}))
	s.handle(sample(j, "audio", 5, &e2e.Message{AudioMessage: &e2e.AudioMessage{Seconds: proto.Uint32(3)}}))
	s.handle(sample(j, "photo", 6, &e2e.Message{ImageMessage: &e2e.ImageMessage{Caption: proto.String("Caption"), JPEGThumbnail: b.Bytes()}}))
	s.handle(sample(j, "ptv", 7, &e2e.Message{PtvMessage: v}))
	var sticker bytes.Buffer
	if err := png.Encode(&sticker, image.NewRGBA(image.Rect(0, 0, 4, 4))); err != nil {
		t.Fatal(err)
	}
	s.handle(sample(j, "sticker", 8, &e2e.Message{StickerMessage: &e2e.StickerMessage{PngThumbnail: sticker.Bytes()}}))
	rows := messagesByID(t, s, j)
	if len(rows) != 5 || rows["video"]["width"] != uint32(1920) || rows["video"]["height"] != uint32(1080) || rows["video"]["seconds"] != uint32(12) || rows["video"]["caption"] != "" || rows["photo"]["caption"] != "Caption" || rows["audio"]["seconds"] != uint32(3) || rows["audio"]["caption"] != "" {
		t.Fatal(rows)
	}
	for id, mime := range map[string]string{"video": "image/jpeg", "ptv": "image/jpeg", "photo": "image/jpeg", "sticker": "image/png"} {
		q := request{JID: j.String(), ID: id}
		out, err := s.preview(s.ctx, q)
		if err != nil || out["mime"] != mime || rows[id]["bytes"] != nil {
			t.Fatal(id, err)
		}
		want := b.Bytes()
		if id == "sticker" {
			want = sticker.Bytes()
		}
		if !bytes.Equal(out["bytes"].([]byte), want) {
			t.Fatal(id)
		}
	}
	v.Caption = proto.String("SECRET")
	v.ViewOnce = proto.Bool(true)
	s.handle(sample(j, "once", 9, &e2e.Message{VideoMessage: v}))
	s.handle(sample(j, "private", 10, &e2e.Message{AssociatedChildMessage: &e2e.FutureProofMessage{Message: &e2e.Message{ViewOnceMessageV2: &e2e.FutureProofMessage{Message: &e2e.Message{VideoMessage: v}}}}}))
	s.handle(sample(j, "expire", 11, &e2e.Message{ImageMessage: &e2e.ImageMessage{Caption: proto.String("SECRET"), ContextInfo: &e2e.ContextInfo{Expiration: proto.Uint32(60)}}}))
	legacy, _ := proto.Marshal(&e2e.Message{VideoMessage: v})
	if err := s.save(j.String(), "legacy", 12, false, "", "SECRET", "video", legacy, false); err != nil {
		t.Fatal(err)
	}
	rows = messagesByID(t, s, j)
	data, _ := json.Marshal(rows)
	if bytes.Contains(data, []byte("SECRET")) || rows["legacy"]["kind"] != "once" || rows["expire"]["kind"] != "ephemeral" {
		t.Fatal("private content in thread")
	}
	if _, err := s.db.Exec("DELETE FROM chat_migrations"); err != nil {
		t.Fatal(err)
	}
	if err := s.prepareMessages(); err != nil {
		t.Fatal(err)
	}
	list, err := s.list(request{Text: "SECRET"})
	if err != nil || len(list["chats"].([]object)) != 0 {
		t.Fatal("private caption searchable after migration")
	}
	if _, err := s.preview(s.ctx, request{JID: j.String(), ID: "video"}); err != nil {
		t.Fatal("ordinary history lost")
	}
	for _, id := range []string{"once", "private", "expire", "legacy"} {
		q := request{JID: j.String(), ID: id}
		if _, err := s.preview(s.ctx, q); err == nil {
			t.Fatal(id)
		}
		if _, err := s.media(s.ctx, q); err == nil {
			t.Fatal(id)
		}
	}
	var oversized bytes.Buffer
	if err := png.Encode(&oversized, image.NewRGBA(image.Rect(0, 0, previewEdge+1, 2))); err != nil {
		t.Fatal(err)
	}
	for _, bad := range [][]byte{oversized.Bytes(), append(b.Bytes(), make([]byte, previewLimit)...), []byte("invalid"), nil} {
		if previewMIME(bad) != "" {
			t.Fatal("unsafe preview")
		}
	}
}

func TestMessageChanges(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.GroupServer)
	key := &waCommon.MessageKey{ID: proto.String("main")}
	start := sample(j, "main", 1, &e2e.Message{Conversation: proto.String("Start")})
	s.handle(start)
	react := func(actor, emoji string, stamp int64) {
		m := sample(j, "reaction", stamp, &e2e.Message{ReactionMessage: &e2e.ReactionMessage{Key: key, Text: proto.String(emoji), SenderTimestampMS: proto.Int64(stamp)}})
		m.Info.Sender = types.NewJID(actor, types.DefaultUserServer)
		s.handle(m)
	}
	react("321", "🌱", 2)
	react("321", "🌱", 2)
	react("456", "🌱", 3)
	react("789", "🌱", 4)
	react("789", "", 5)
	react("789", "🤔", 4)
	edit := func(stamp int64, text string) {
		p := &e2e.ProtocolMessage{Key: key, Type: e2e.ProtocolMessage_MESSAGE_EDIT.Enum(), TimestampMS: proto.Int64(stamp * 1000), EditedMessage: &e2e.Message{Conversation: proto.String(text)}}
		m := sample(j, "change", stamp, &e2e.Message{EditedMessage: &e2e.FutureProofMessage{Message: &e2e.Message{ProtocolMessage: p}}})
		s.handle(m)
	}
	edit(8, "Latest")
	edit(7, "Older")
	s.handle(start)
	rows := messagesByID(t, s, j)
	row := rows["main"]
	if len(rows) != 1 || row["text"] != "Latest" || row["edited"] != true || row["at"] != int64(1000) {
		t.Fatal(rows)
	}
	got, _ := json.Marshal(row["reactions"])
	if string(got) != "[{\"emoji\":\"🌱\",\"count\":2}]" {
		t.Fatal(string(got))
	}
	list, _ := s.list(request{})
	if list["chats"].([]object)[0]["unread"] != int64(1) {
		t.Fatal(list)
	}
	if _, err := s.thread(request{JID: j.String(), Flag: true}); err != nil {
		t.Fatal(err)
	}
	list, _ = s.list(request{})
	if list["chats"].([]object)[0]["unread"] != int64(1) {
		t.Fatal("fetching a window must not mark it read", list)
	}
	if err := s.markReadThrough(s.ctx, j, "main", time.Now()); err != nil {
		t.Fatal(err)
	}
	list, _ = s.list(request{})
	if list["chats"].([]object)[0]["unread"] != int64(0) {
		t.Fatal(list)
	}
	s.handle(sample(j, "revoke", 9, &e2e.Message{ProtocolMessage: &e2e.ProtocolMessage{Type: e2e.ProtocolMessage_REVOKE.Enum(), Key: key}}))
	edit(10, "Late")
	s.handle(start)
	row = messagesByID(t, s, j)["main"]
	if row["kind"] != "deleted" || row["reactions"] != nil || row["edited"] != nil {
		t.Fatal(row)
	}
}

func TestHistoryRecovery(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	if err := s.upsert(j, "", 1, 2, false); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"old", "meta", "still"} {
		if err := s.save(j.String(), id, 1, false, "", "Unsupported message", "text", nil, false); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.db.Exec("DELETE FROM chat_migrations"); err != nil {
		t.Fatal(err)
	}
	if err := s.prepareMessages(); err != nil {
		t.Fatal(err)
	}
	s.insert(j, sample(j, "old", 1, &e2e.Message{PollCreationMessageV3: &e2e.PollCreationMessage{Name: proto.String("Poll title")}}), false)
	s.insert(j, sample(j, "meta", 1, &e2e.Message{SenderKeyDistributionMessage: &e2e.SenderKeyDistributionMessage{}}), false)
	s.insert(j, sample(j, "literal", 2, &e2e.Message{Conversation: proto.String("Unsupported message")}), false)
	if err := s.prepareMessages(); err != nil {
		t.Fatal(err)
	}
	key := &waCommon.MessageKey{ID: proto.String("origin")}
	updated := &waWeb.WebMessageInfo{Key: &waCommon.MessageKey{ID: proto.String("edit")}, MessageTimestamp: proto.Uint64(4), Message: &e2e.Message{ProtocolMessage: &e2e.ProtocolMessage{Type: e2e.ProtocolMessage_MESSAGE_EDIT.Enum(), Key: key, EditedMessage: &e2e.Message{Conversation: proto.String("Edited")}}}, Reactions: []*waWeb.Reaction{{Key: key, Text: proto.String("🌱"), SenderTimestampMS: proto.Int64(4000)}}}
	m, err := s.client.ParseWebMessage(j, updated)
	if err != nil {
		t.Fatal(err)
	}
	s.insert(j, m, false)
	s.insert(j, sample(j, "origin", 3, &e2e.Message{Conversation: proto.String("Earlier")}), false)
	rows := messagesByID(t, s, j)
	if rows["old"]["text"] != "Poll title" || rows["still"]["kind"] != "unavailable" || rows["meta"] != nil || rows["literal"]["text"] != "Unsupported message" || rows["origin"]["text"] != "Edited" || rows["origin"]["edited"] != true || rows["origin"]["reactions"] == nil {
		t.Fatal(rows)
	}
}
