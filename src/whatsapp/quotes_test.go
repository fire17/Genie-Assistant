package whatsapp

import (
	"fmt"
	"testing"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

func quoteSample(id, remote string, origin *e2e.Message) *e2e.Message {
	return &e2e.Message{ExtendedTextMessage: &e2e.ExtendedTextMessage{Text: proto.String("reply"), ContextInfo: &e2e.ContextInfo{StanzaID: &id, RemoteJID: &remote, QuotedMessage: origin}}}
}
func TestQuoteNavigationAndVisibility(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("222", types.DefaultUserServer)
	original := &e2e.Message{Conversation: proto.String("same")}
	s.handle(sample(j, "first", 1, original))
	for i := 2; i < 116; i++ {
		s.handle(sample(j, fmt.Sprintf("same-%d", i), int64(i), original))
	}
	s.handle(sample(j, "reply", 120, quoteSample("first", j.String(), original)))
	s.handle(sample(j, "cross", 121, quoteSample("first", "333@s.whatsapp.net", original)))
	s.handle(sample(j, "private", 122, quoteSample("first", "", &e2e.Message{ViewOnceMessage: &e2e.FutureProofMessage{Message: original}})))
	s.handle(sample(j, "legacy", 123, quoteSample("", "", original)))
	items := messagesByID(t, s, j)
	if items["reply"]["replyId"] != "first" || items["reply"]["reply"] != "same" || items["first"] != nil {
		t.Fatal("missing outside-window edge")
	}
	if items["cross"]["replyId"] != nil || items["private"]["reply"] != nil || items["legacy"]["replyId"] != nil || items["legacy"]["reply"] != "same" {
		t.Fatal("wrong legacy/cross/private behavior")
	}
	req := request{JID: j.String(), ID: "reply", Before: "first"}
	window, err := s.quoteWindow(s.ctx, req)
	if err != nil || window["anchor"] != "first" || window["historical"] != true {
		t.Fatal("older target not loaded", err)
	}
	req.Flag = true
	window, err = s.quoteWindow(s.ctx, req)
	if err != nil || window["anchor"] != "reply" || window["historical"] != false {
		t.Fatal("manual return", err)
	}
	req.Flag = false
	req.Before = "same-2"
	if _, err := s.quoteWindow(s.ctx, req); err == nil {
		t.Fatal("wrong same-text target")
	}
	req.Before = "first"
	block := func() {
		t.Helper()
		if _, err := s.quoteWindow(s.ctx, req); err == nil {
			t.Fatal("jumped to unavailable origin")
		}
		item := messagesByID(t, s, j)["reply"]
		if item["replyBlocked"] != true || item["reply"] != nil || item["replyId"] != nil {
			t.Fatal("quoted text leaked", item)
		}
	}
	if _, err = s.db.Exec("INSERT INTO post_flags(jid,id,hidden) VALUES(?,'first',1)", j.String()); err != nil {
		t.Fatal(err)
	}
	block()
	if _, err = s.db.Exec("DELETE FROM post_flags WHERE id='first'"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.quoteWindow(s.ctx, req); err != nil {
		t.Fatal("restored quote unavailable")
	}
	s.revoke(j.String(), "first", 1)
	block()
}

func TestQuotedMediaBackfillAndSentReference(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("333", types.DefaultUserServer)
	original := &e2e.Message{Conversation: proto.String("original")}
	s.handle(sample(j, "one", 1, original))
	media := &e2e.Message{ImageMessage: &e2e.ImageMessage{ContextInfo: quoteSample("one", "", original).GetExtendedTextMessage().GetContextInfo()}}
	s.handle(sample(j, "image", 2, media))
	if _, err := s.db.Exec("DELETE FROM quote_targets;DELETE FROM chat_migrations WHERE version=2"); err != nil {
		t.Fatal(err)
	}
	if err := s.restoreQuoteTargets(); err != nil {
		t.Fatal(err)
	}
	if err := s.save(j.String(), "out", 3, true, "", "response", "text", nil, false); err != nil {
		t.Fatal(err)
	}
	if err := s.saveSentQuote(j.String(), "out", "one", "original"); err != nil {
		t.Fatal(err)
	}
	items := messagesByID(t, s, j)
	for _, id := range []string{"image", "out"} {
		if items[id]["replyId"] != "one" || items[id]["reply"] != "original" {
			t.Fatal("missing quote", items[id])
		}
	}
	if _, err := s.db.Exec("DELETE FROM messages"); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := s.db.QueryRow("SELECT count(*) FROM quote_targets").Scan(&n); err != nil || n != 0 {
		t.Fatal("retained orphan quote links", n, err)
	}
}
