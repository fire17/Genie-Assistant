package whatsapp

import (
	"bytes"
	"image"
	"image/jpeg"
	"testing"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

func TestSyncedLinkPreview(t *testing.T) {
	_, s := local(t)
	room := types.NewJID("100", types.GroupServer)
	var raw bytes.Buffer
	if err := jpeg.Encode(&raw, image.NewGray(image.Rect(0, 0, 5, 5)), nil); err != nil {
		t.Fatal(err)
	}
	href := "https://example.org/post"
	body := "@15550100001 " + href
	data := &e2e.ExtendedTextMessage{Text: &body, MatchedText: &href, Title: proto.String("Safe\u202e title"), Description: proto.String("body"), JPEGThumbnail: append(raw.Bytes(), []byte("private-suffix")...), ContextInfo: &e2e.ContextInfo{MentionedJID: []string{"15550100001@s.whatsapp.net"}}}
	msg := &e2e.Message{ExtendedTextMessage: data}
	ev := sample(room, "card", 1, msg)
	s.insert(room, ev, true)
	row := messagesByID(t, s, room)["card"]
	card, ok := row["linkPreview"].(*linkCard)
	if !ok || card.Matched != href || card.Title != "Safe title" || card.Description != "body" || len(card.JPEG) == 0 || bytes.Contains(card.JPEG, []byte("private-suffix")) || row["text"] != body || row["mentions"] == nil {
		t.Fatal("preview, text or mentions lost")
	}
	ev.IsEphemeral = true
	s.insert(room, ev, false)
	if messagesByID(t, s, room)["card"]["linkPreview"] != nil {
		t.Fatal("retained protected preview")
	}
	for _, tag := range []string{"javascript:void(0)", "https://example.org@wrong.test/", "https://example.org/\u202e", "https://example.org/a b", "https://wrong.test/"} {
		data.MatchedText = &tag
		text := tag
		if tag == "https://wrong.test/" {
			text = body
		}
		if _, p := splitTextPayload(textPayload(room, text, msg)); p != nil {
			t.Fatal(tag)
		}
	}
}
