package whatsapp

import (
	"context"
	"fmt"
	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"testing"
	"time"
)

type orderedForward struct {
	relayFixture
	sentKinds   []string
	destination types.JID
	afterFirst  func()
	fail        int
}

func (f *orderedForward) SendMessage(ctx context.Context, to types.JID, m *e2e.Message, _ ...wa.SendRequestExtra) (wa.SendResponse, error) {
	if to != f.destination {
		return wa.SendResponse{}, invalid
	}
	body, kind := content(m)
	if kind == "text" {
		if !m.GetExtendedTextMessage().GetContextInfo().GetIsForwarded() {
			return wa.SendResponse{}, invalid
		}
		kind = body
	}
	f.sentKinds = append(f.sentKinds, kind)
	n := len(f.sentKinds)
	if n == 1 && f.afterFirst != nil {
		f.afterFirst()
	}
	if n == f.fail {
		return wa.SendResponse{}, invalid
	}
	return wa.SendResponse{ID: fmt.Sprint(n), Timestamp: time.Unix(100+int64(n), 0)}, nil
}
func TestMixedForwards(t *testing.T) {
	for _, mode := range []string{"sent", "repeat", "ambiguous", "private", "revoked", "edited", "offline", "uncertain", "stale"} {
		t.Run(mode, func(t *testing.T) {
			s, f, from, to, m := stickerSetup(t)
			source := from.String()
			for i, id := range []string{"alpha", "omega"} {
				if err := s.save(source, id, int64(9+i*2), false, "", id, "text", nil, false); err != nil {
					t.Fatal(err)
				}
			}
			thread, err := s.thread(request{JID: source})
			if err != nil {
				t.Fatal(err)
			}
			rows := thread["messages"].([]object)
			var refs []forwardRef
			for i := len(rows) - 1; i >= 0; i-- {
				row := rows[i]
				revision, ok := row["textRev"].(string)
				if !ok {
					revision = row["thumbRev"].(string)
				}
				refs = append(refs, forwardRef{row["id"].(string), revision})
			}
			if len(refs) != 3 {
				t.Fatal("missing fixture")
			}
			r := request{Op: "reviewForward", JID: to.String(), Before: source, ForwardItems: refs}
			c := &orderedForward{relayFixture: relayFixture{data: f.webp}, destination: to}
			update := func(q string) {
				if _, err := s.db.Exec(q); err != nil {
					t.Fatal(err)
				}
			}
			switch mode {
			case "repeat":
				refs[2] = refs[0]
			case "ambiguous":
				r.ID = "unexpected"
			case "private":
				s.handle(sample(from, "item", 12, &e2e.Message{ViewOnceMessage: &e2e.FutureProofMessage{Message: m}}))
			case "stale":
				refs[2].Revision = "stale"
			}
			result, err := s.reviewForward(s.ctx, r)
			switch mode {
			case "repeat", "ambiguous", "private", "stale":
				if result["id"] != nil || c.downloads != 0 {
					t.Fatal("accepted a restricted or stale item")
				}
				return
			}
			if err != nil || result["id"] == nil {
				t.Fatal(result, err)
			}
			items := result["items"].([]object)
			if len(items) != 3 || items[0]["caption"] != "alpha" || items[1]["item"] != "sticker" || items[2]["caption"] != "omega" {
				t.Fatal("review order")
			}
			expected, failed := 3, 0
			switch mode {
			case "revoked":
				c.afterFirst = func() { update("UPDATE messages SET kind='deleted' WHERE id='item'") }
				expected, failed = 1, 2
			case "edited":
				update("UPDATE messages SET body='changed' WHERE id='omega'")
				expected, failed = 0, 3
			case "offline":
				c.afterFirst = func() { c.data = nil }
				expected, failed = 1, 2
			case "uncertain":
				c.fail = 2
				expected, failed = 1, 2
			}
			send := request{Op: "forwardMedia", ID: result["id"].(string), Phase: "confirmed"}
			outcome, err := s.forwardMedia(s.ctx, send, c)
			if err != nil || outcome["sent"] != expected {
				t.Fatal(outcome, err)
			}
			attempts := expected
			if failed > 0 && (outcome["error"] == nil || outcome["failed"] != failed) {
				t.Fatal("incorrect failure position", outcome)
			}
			if mode == "uncertain" {
				attempts++
				if outcome["error"] != "uncertain" {
					t.Fatal(outcome)
				}
			}
			order := []string{"alpha", "sticker", "omega"}
			if fmt.Sprint(c.sentKinds) != fmt.Sprint(order[:attempts]) {
				t.Fatal("order or extra sends", c.sentKinds)
			}
			if _, err = s.forwardMedia(s.ctx, send, c); err == nil || len(c.sentKinds) != attempts {
				t.Fatal("replayed")
			}
		})
	}
}
