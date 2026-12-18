package whatsapp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"testing"
	"time"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

type channelFixture struct {
	channels []*types.NewsletterMetadata
	posts    []*types.NewsletterMessage
	reads    int
	requests []types.JID
	params   wa.GetNewsletterMessagesParams
	problem  error
}

func (c *channelFixture) GetSubscribedNewsletters(ctx context.Context) ([]*types.NewsletterMetadata, error) {
	c.reads++
	return c.channels, c.problem
}
func (c *channelFixture) GetNewsletterMessages(ctx context.Context, j types.JID, p *wa.GetNewsletterMessagesParams) ([]*types.NewsletterMessage, error) {
	c.params = *p
	c.requests = append(c.requests, j)
	return c.posts, nil
}

func TestChannelsMembership(t *testing.T) {
	ctx := context.Background()
	channel := func(n string) *types.NewsletterMetadata {
		return &types.NewsletterMetadata{ID: types.NewJID(n, types.NewsletterServer), ThreadMeta: types.NewsletterThreadMetadata{
			Name: types.NewsletterText{Text: " Sample "}, SubscriberCount: 42, Description: types.NewsletterText{Text: "News"}, InviteCode: "do-not-export", VerificationState: types.NewsletterVerificationStateVerified,
		}}
	}
	good, blocked, visitor := channel("123"), channel("456"), channel("789")
	blocked.State.Type = types.NewsletterStateSuspended
	visitor.ViewerMeta = &types.NewsletterViewerMetadata{Role: types.NewsletterRoleGuest}
	c := &channelFixture{channels: []*types.NewsletterMetadata{nil, blocked, visitor, good, good, {ID: types.NewJID("20", types.GroupServer)}}}
	for _, r := range []request{
		{Op: "read"}, {Op: "channels", JID: good.ID.String()}, {Op: "channelPosts", JID: "1@g.us"}, {Op: "channelPosts", JID: "@newsletter"},
		{Op: "channelPosts", JID: good.ID.String(), Before: "0"}, {Op: "channelPosts", JID: good.ID.String(), Before: "-5"}, {Op: "channelPosts", JID: good.ID.String(), Before: "null"},
	} {
		if _, err := channelAction(ctx, r, c); err == nil {
			t.Fatal("invalid read")
		}
	}
	if c.reads != 0 {
		t.Fatal("validation after request")
	}
	out, err := channelAction(ctx, request{Op: "channels"}, c)
	if err != nil {
		t.Fatal(err)
	}
	rows := out["channels"].([]object)
	if len(rows) != 1 || rows[0]["name"] != "Sample" || rows[0]["verified"] != true || rows[0]["followers"] != 42 {
		t.Fatal("metadata projection")
	}
	b, _ := json.Marshal(out)
	if bytes.Contains(b, []byte("do-not-export")) {
		t.Fatal("invite in list")
	}
	for _, j := range []string{blocked.ID.String(), visitor.ID.String(), "999@newsletter"} {
		if x, e := channelAction(ctx, request{Op: "channelPosts", JID: j}, c); e != nil || x["gone"] != true {
			t.Fatal("unavailable channel accepted")
		}
	}
	if len(c.requests) > 0 {
		t.Fatal("fetched outsider feed")
	}
	for i := 1; i <= channelBatch; i++ {
		c.posts = append(c.posts, &types.NewsletterMessage{MessageServerID: i, Message: &e2e.Message{Conversation: proto.String("Sample")}})
	}
	r := request{Op: "channelPosts", JID: good.ID.String(), Before: "21"}
	out, err = channelAction(ctx, r, c)
	if err != nil || len(c.requests) != 1 || c.requests[0] != good.ID || c.params.Before != 21 || c.params.Count != channelBatch {
		t.Fatal("wrong post request")
	}
	page := out["posts"].([]object)
	if len(page) != channelBatch || page[0]["id"] != strconv.Itoa(channelBatch) || out["before"] != "1" {
		t.Fatal("bad order or cursor")
	}
	c.channels = nil
	if x, e := channelAction(ctx, r, c); e != nil || x["gone"] != true || len(c.requests) != 1 {
		t.Fatal("stale membership")
	}
	c.problem = errors.New("offline")
	if _, e := channelAction(ctx, r, c); !errors.Is(e, c.problem) {
		t.Fatal("connection failure treated as zero subscriptions")
	}
}

func TestChannelProjection(t *testing.T) {
	secret := proto.String("do-not-export")
	hidden := &e2e.FutureProofMessage{Message: &e2e.Message{Conversation: secret}}
	at := time.Unix(1712345678, 0)
	img := &e2e.ImageMessage{Caption: proto.String("Sample"), JPEGThumbnail: syntheticAvatar(t, 30), URL: secret, MediaKey: []byte("private")}
	page := channelPage([]*types.NewsletterMessage{
		nil, {MessageServerID: 0}, {MessageServerID: 12}, {MessageServerID: 11},
		{MessageServerID: 10, Timestamp: at, ViewsCount: 17, ReactionCounts: map[string]int{"🌱": 18, "💛": 6, "😂": 4, "⭐": 3, "🔥": 0}, Message: &e2e.Message{ImageMessage: img}},
		{MessageServerID: 10, Message: &e2e.Message{Conversation: secret}},
		{MessageServerID: 9, Message: &e2e.Message{ViewOnceMessageV2: hidden}},
		{MessageServerID: 8, Message: &e2e.Message{EphemeralMessage: hidden}},
		{MessageServerID: 7, Message: &e2e.Message{ExtendedTextMessage: &e2e.ExtendedTextMessage{Text: secret, ContextInfo: &e2e.ContextInfo{Expiration: proto.Uint32(15)}}}},
		{MessageServerID: 6, Type: "revoke", Message: &e2e.Message{Conversation: secret}},
		{MessageServerID: 5, Message: &e2e.Message{Conversation: secret, ProtocolMessage: &e2e.ProtocolMessage{Type: e2e.ProtocolMessage_REVOKE.Enum()}}},
		{MessageServerID: 4, Message: &e2e.Message{ImageMessage: &e2e.ImageMessage{JPEGThumbnail: []byte("bad")}}},
		{MessageServerID: 3, Message: &e2e.Message{ExtendedTextMessage: &e2e.ExtendedTextMessage{Text: proto.String("Reply"), ContextInfo: &e2e.ContextInfo{QuotedMessage: hidden.Message}}}},
	}, 11)
	posts := page["posts"].([]object)
	if len(posts) != 8 || page["before"] != nil {
		t.Fatal("dedup, cursor")
	}
	first := posts[0]
	if first["text"] != "Sample" || first["kind"] != "photo" || first["at"] != at.UnixMilli() || first["views"] != 17 || first["mime"] != "image/jpeg" || first["thumbnail"] == nil {
		t.Fatal("missing photo fields")
	}
	reactions := first["reactions"].([]object)
	if len(reactions) != 3 || reactions[0]["symbol"] != "🌱" {
		t.Fatal("reaction summary")
	}
	for _, p := range posts[1:6] {
		if p["kind"] != "unavailable" || p["thumbnail"] != nil || p["text"] != nil {
			t.Fatal("private fields leaked")
		}
	}
	if posts[6]["thumbnail"] != nil || posts[7]["text"] != "Reply" {
		t.Fatal("bad thumbnail or quote")
	}
	b, _ := json.Marshal(page)
	if bytes.Contains(b, []byte("do-not-export")) {
		t.Fatal("hidden content in result")
	}
}
