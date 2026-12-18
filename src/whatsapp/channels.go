package whatsapp

import (
	"context"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/types"
)

// Read-only by construction. No live subscription, view receipt, media
// download, invite lookup or chat-store writes are necessary for this screen.
type channelReader interface {
	GetSubscribedNewsletters(context.Context) ([]*types.NewsletterMetadata, error)
	GetNewsletterMessages(context.Context, types.JID, *wa.GetNewsletterMessagesParams) ([]*types.NewsletterMessage, error)
}

const channelBatch = 20

func channelAction(ctx context.Context, r request, c channelReader) (object, error) {
	var before int
	switch r.Op {
	case "channels":
		if r.JID != "" || r.Before != "" {
			return nil, invalid
		}
	case "channelPosts":
		j, err := types.ParseJID(r.JID)
		if err != nil || j.Server != types.NewsletterServer || j.User == "" || j.String() != r.JID {
			return nil, invalid
		}
		if r.Before != "" {
			before, err = strconv.Atoi(r.Before)
			if err != nil || before <= 0 || strconv.Itoa(before) != r.Before {
				return nil, invalid
			}
		}
	default:
		return nil, invalid
	}
	// Recheck membership for each read, including pagination. Never use a JID
	// from the renderer to fetch an arbitrary public or previously followed feed.
	list, err := c.GetSubscribedNewsletters(ctx)
	if err != nil {
		return nil, err
	}
	rows := make([]object, 0, len(list))
	seen := map[types.JID]bool{}
	for _, ch := range list {
		if ch == nil || ch.ID.Server != types.NewsletterServer || ch.ID.User == "" || seen[ch.ID] ||
			(ch.State.Type != "" && ch.State.Type != types.NewsletterStateActive) ||
			(ch.ViewerMeta != nil && ch.ViewerMeta.Role == types.NewsletterRoleGuest) {
			continue
		}
		seen[ch.ID] = true
		if r.Op == "channelPosts" {
			if ch.ID.String() != r.JID {
				continue
			}
			page, err := c.GetNewsletterMessages(ctx, ch.ID, &wa.GetNewsletterMessagesParams{Count: channelBatch, Before: before})
			if err != nil {
				return nil, err
			}
			return channelPage(page, before), ctx.Err()
		}
		meta := ch.ThreadMeta
		rows = append(rows, object{"jid": ch.ID.String(), "name": strings.TrimSpace(meta.Name.Text),
			"description": strings.TrimSpace(meta.Description.Text), "followers": meta.SubscriberCount,
			"verified": meta.VerificationState == types.NewsletterVerificationStateVerified})
	}
	if r.Op == "channelPosts" {
		return object{"gone": true}, nil
	}
	return object{"channels": rows}, ctx.Err()
}

func channelPage(page []*types.NewsletterMessage, before int) object {
	posts := make([]object, 0, channelBatch)
	seen := map[int]bool{}
	// The server may include the cursor again. Only advance towards older IDs.
	sort.SliceStable(page, func(i, j int) bool {
		return page[i] != nil && (page[j] == nil || page[i].MessageServerID > page[j].MessageServerID)
	})
	for _, item := range page {
		if item == nil {
			continue
		}
		id := item.MessageServerID
		if id <= 0 || seen[id] || (before != 0 && id >= before) {
			continue
		}
		if len(posts) == channelBatch {
			break
		}
		seen[id] = true
		post := object{"id": strconv.Itoa(id), "kind": "unavailable"}
		posts = append(posts, post)
		if !item.Timestamp.IsZero() {
			post["at"] = item.Timestamp.UnixMilli()
		}
		env := unwrap(item.Message)
		if env.private != "" || env.msg == nil || env.msg.ProtocolMessage != nil || item.Type == "revoke" || item.Type == "deleted" {
			continue
		}
		body, kind := content(env.msg)
		if kind == "" || kind == "unavailable" {
			continue
		}
		post["text"], post["kind"] = body, kind
		// Only already embedded, validated thumbnails can cross the bridge.
		if thumb := mediaFields(env.msg, object{}); len(thumb) <= 64<<10 {
			if mime := previewMIME(thumb); mime != "" {
				post["thumbnail"], post["mime"] = thumb, mime
			}
		}
		if item.ViewsCount > 0 {
			post["views"] = item.ViewsCount
		}
		var reactions []string
		for symbol, n := range item.ReactionCounts {
			if n > 0 && symbol != "" && utf8.RuneCountInString(symbol) <= 16 {
				reactions = append(reactions, symbol)
			}
		}
		sort.Slice(reactions, func(i, j int) bool {
			a, b := reactions[i], reactions[j]
			if item.ReactionCounts[a] == item.ReactionCounts[b] {
				return a < b
			}
			return item.ReactionCounts[a] > item.ReactionCounts[b]
		})
		if len(reactions) > 3 {
			reactions = reactions[:3]
		}
		top := make([]object, 0, len(reactions))
		for _, symbol := range reactions {
			top = append(top, object{"symbol": symbol, "count": item.ReactionCounts[symbol]})
		}
		if len(top) > 0 {
			post["reactions"] = top
		}
	}
	result := object{"posts": posts}
	if len(page) >= channelBatch && len(posts) > 0 {
		result["before"] = posts[len(posts)-1]["id"]
	}
	return result
}
