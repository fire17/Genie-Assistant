package main

import (
	"cmp"
	"slices"
)

// A history page can also carry a recent arrival in an unrelated chat.
// Only update ordered indexes after the encrypted page commits. Retain just
// the visible headers and one thread's timestamps, never message bodies.
type archiveChanges struct {
	headers map[string]archiveHeader
	posts   []postIndex
	overlap bool
}

func compareHeaders(a, b archiveHeader) int {
	x, y := a.Chat, b.Chat
	if x.Pinned != y.Pinned {
		if x.Pinned {
			return -1
		}
		return 1
	}
	if x.Pinned && x.PinRank != y.PinRank {
		return cmp.Compare(y.PinRank, x.PinRank)
	}
	if x.At != y.At {
		return cmp.Compare(y.At, x.At)
	}
	return cmp.Compare(x.ID, y.ID)
}

func comparePosts(a, b postIndex) int {
	if a.At != b.At {
		return cmp.Compare(b.At, a.At)
	}
	if a.Order != b.Order {
		return cmp.Compare(b.Order, a.Order)
	}
	return cmp.Compare(b.ID, a.ID)
}

func sameOptional[T comparable](a, b *T) bool {
	return a == b || a != nil && b != nil && *a == *b
}

// Neither list order nor content changes when filling in older messages.
// A replacement of the top message always refreshes the preview separately.
func samePreview(a, b archiveHeader) bool {
	x, y := a.Chat, b.Chat
	return a.Top == b.Top && a.Latest == b.Latest && a.TopOrder == b.TopOrder && sameOptional(x.Group, y.Group) && sameOptional(x.Preview, y.Preview) && x.ID == y.ID && x.Source == y.Source &&
		x.IsSelf == y.IsSelf && x.Name == y.Name && x.At == y.At && x.Unread == y.Unread && x.Pinned == y.Pinned && x.PinRank == y.PinRank && x.Archived == y.Archived && x.Fav == y.Fav
}

func (a *phoneArchive) publish(c archiveChanges) {
	if a.headers != nil && len(c.headers) > 0 {
		for i, h := range a.headers {
			if updated, ok := c.headers[h.Chat.ID]; ok {
				a.headers[i] = updated
				delete(c.headers, h.Chat.ID)
			}
		}
		for _, h := range c.headers {
			a.headers = append(a.headers, h)
		}
		slices.SortFunc(a.headers, compareHeaders)
	}
	if len(c.posts) == 0 {
		return
	}
	posts := a.order.posts
	if c.overlap {
		newIDs := make(map[string]bool, len(c.posts))
		for _, p := range c.posts {
			newIDs[p.ID] = true
		}
		posts = slices.DeleteFunc(posts, func(p postIndex) bool { return newIDs[p.ID] })
	}
	slices.SortFunc(c.posts, comparePosts)
	sortAll := len(posts) > 0 && comparePosts(posts[len(posts)-1], c.posts[0]) > 0
	a.order.posts = append(posts, c.posts...)
	if sortAll {
		slices.SortFunc(a.order.posts, comparePosts)
	}
}
