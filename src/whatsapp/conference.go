package whatsapp

import (
	"context"
	"crypto/rand"
	"slices"
	"strings"
	"sync"

	"github.com/polymorfa/hypermeow/types"
	mc "github.com/purpshell/meowcaller"
)

// Bind a host confirmation to the exact selected contacts. Calling the group
// by ID alone would also ring unselected people, including recent additions.
type callReview struct {
	id, group, title, version string
	members                   []groupContact
}
type callReviews struct {
	sync.Mutex
	pending callReview
}
type groupDialer func(context.Context, []string, mc.GroupCallOptions) (*mc.Call, error)

func (s *session) conference(ctx context.Context, r request, client groupProvider, place groupDialer) (object, error) {
	q := &s.callReviews
	if r.Op == "reviewConference" {
		snap, err := s.conferenceRoster(ctx, r, client)
		if err != nil {
			return object{"error": "changed"}, nil
		}
		snap.id = rand.Text()
		q.Lock()
		q.pending = snap
		q.Unlock()
		return object{"id": snap.id}, nil
	}
	q.Lock()
	draft := q.pending
	if r.ID == "" || r.ID != draft.id {
		q.Unlock()
		return object{"error": "changed"}, nil
	}
	switch r.Op {
	case "cancelConference":
		q.pending = callReview{}
		q.Unlock()
		return object{}, nil
	case "describeConference":
		q.Unlock()
		return object{"id": draft.id, "text": draft.title, "members": slices.Clone(draft.members)}, nil
	case "dialGroup":
		if r.Phase != "confirmed" {
			q.Unlock()
			return nil, invalid
		}
	default:
		q.Unlock()
		return nil, invalid
	}
	q.pending = callReview{}
	q.Unlock()
	// Re-fetch the group only after consent, since a permission dialog can
	// outlive a membership change or a disconnect.
	latest, err := s.conferenceRoster(ctx, request{JID: draft.group, Before: draft.version, Members: draft.members}, client)
	if err != nil || latest.title != draft.title || !slices.Equal(latest.members, draft.members) || ctx.Err() != nil {
		return object{"error": "changed"}, nil
	}
	targets := make([]string, len(draft.members))
	names := make([]string, len(draft.members))
	for i, p := range draft.members {
		targets[i] = p.JID
		names[i] = p.Name
	}
	j, _ := types.ParseJID(draft.group)
	return s.placeVoice(j, draft.title, names, func(ctx context.Context) (*mc.Call, error) {
		return place(ctx, targets, mc.GroupCallOptions{GroupJID: draft.group})
	})
}

func (s *session) conferenceRoster(ctx context.Context, r request, client groupProvider) (callReview, error) {
	// The pinned engine accepts 2–31 remote targets plus the local caller.
	if len(r.Members) < 2 || len(r.Members) > 31 || r.Before == "" {
		return callReview{}, invalid
	}
	group, err := s.groupAction(ctx, request{Op: "group", JID: r.JID}, client)
	if err != nil || group["version"] != r.Before {
		return callReview{}, invalid
	}
	people := map[string]string{}
	for _, m := range group["members"].([]object) {
		if m["self"] == true {
			continue
		}
		people[m["jid"].(string)] = m["name"].(string)
	}
	clean := func(label string) string {
		return strings.Join(strings.Fields(unsafeLabel.ReplaceAllString(label, " ")), " ")
	}
	draft := callReview{group: r.JID, version: r.Before, title: first(clean(group["subject"].(string)), "WhatsApp")}
	seen := map[types.JID]bool{}
	for _, person := range r.Members {
		name, exists := people[person.JID]
		j, err := types.ParseJID(person.JID)
		if !exists || err != nil || !groupIdentity.MatchString(j.User) || !supported(j) || j.Server == types.GroupServer {
			return callReview{}, invalid
		}
		canonical := s.address(j)
		if seen[canonical] || canonical == s.client.Store.GetJID().ToNonAD() || j == s.client.Store.GetLID().ToNonAD() {
			return callReview{}, invalid
		}
		seen[canonical] = true
		draft.members = append(draft.members, groupContact{JID: person.JID, Name: first(clean(name), "WhatsApp")})
	}
	return draft, nil
}
