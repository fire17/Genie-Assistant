package whatsapp

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/types"
)

type groupCreator interface {
	IsLoggedIn() bool
	CreateGroup(context.Context, wa.ReqCreateGroup) (*types.GroupInfo, error)
}

type groupContact struct {
	JID  string `json:"jid"`
	Name string `json:"name"`
}
type groupReview struct {
	id, title string
	members   []groupContact
	sealed    bool
	seen      map[types.JID]bool
}
type groupReviews struct {
	sync.Mutex
	pending  groupReview
	creating bool
}

var groupIdentity = regexp.MustCompile("^[0-9]+$")
var unsafeLabel = regexp.MustCompile("[[:cntrl:]\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]")

func (s *session) groupContact(jid, name string) (groupContact, bool) {
	j, err := types.ParseJID(jid)
	if err != nil || (j.Server != types.DefaultUserServer && j.Server != types.HiddenUserServer) ||
		j.ToNonAD().String() != jid || !groupIdentity.MatchString(j.User) || j == s.client.Store.GetJID().ToNonAD() || j == s.client.Store.GetLID().ToNonAD() {
		return groupContact{}, false
	}
	name = strings.Join(strings.Fields(unsafeLabel.ReplaceAllString(name, " ")), " ")
	fallback := "WhatsApp"
	if j.Server == types.DefaultUserServer {
		fallback = "+" + j.User
	}
	return groupContact{JID: jid, Name: first(name, fallback)}, true
}

// Read the linked account's known direct chats only. Searching the picker
// never queries message bodies or the phone address book.
func (s *session) groupPeople(ctx context.Context, r request) (object, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT jid,name FROM conversations
    WHERE (jid LIKE '%@s.whatsapp.net' OR jid LIKE '%@lid') AND instr(lower(name||jid),lower(?))>0
    ORDER BY ts DESC,jid LIMIT 81 OFFSET ?`, strings.TrimSpace(r.Text), max(0, r.Offset))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	people := []groupContact{}
	n := 0
	for rows.Next() {
		if n == 80 {
			return object{"members": people, "next": r.Offset + n}, nil
		}
		var jid, name string
		if err := rows.Scan(&jid, &name); err != nil {
			return nil, err
		}
		n++
		if p, ok := s.groupContact(jid, name); ok {
			people = append(people, p)
		}
	}
	return object{"members": people}, rows.Err()
}

func (s *session) groupParticipants(ctx context.Context, r request) ([]types.JID, error) {
	if r.Text == "" || r.Text != strings.TrimSpace(r.Text) || unsafeLabel.MatchString(r.Text) || utf8.RuneCountInString(r.Text) > 25 ||
		len(r.Members) == 0 {
		return nil, invalid
	}
	seen := map[types.JID]bool{}
	ids := make([]types.JID, 0, len(r.Members))
	for _, p := range r.Members {
		var name string
		if s.db.QueryRowContext(ctx, "SELECT name FROM conversations WHERE jid=?", p.JID).Scan(&name) != nil {
			return nil, invalid
		}
		current, ok := s.groupContact(p.JID, name)
		if !ok || current != p {
			return nil, invalid
		}
		j, _ := types.ParseJID(p.JID)
		resolved := s.address(j)
		if seen[resolved] || resolved == s.client.Store.GetJID().ToNonAD() {
			return nil, invalid
		}
		seen[resolved] = true
		ids = append(ids, j)
	}
	return ids, nil
}

// Reject aliases such as "Op" in place of the lower-case fields inspected by
// the native consent dialog. The default Go JSON decoder folds field names.
func exactGroupApproval(data []byte, r request) bool {
	var wire map[string]any
	return json.Unmarshal(data, &wire) == nil && len(wire) == 3 && wire["op"] == r.Op &&
		wire["id"] == r.ID && wire["phase"] == r.Phase
}

// Each request fits the host's transport frame. Additional pages append to
// this same local review. Only its final sealed snapshot can be submitted.
func (s *session) reviewGroup(ctx context.Context, r request) (object, error) {
	ids, err := s.groupParticipants(ctx, r)
	if err != nil {
		return object{"error": "changed"}, nil
	}
	q := &s.groupReviews
	q.Lock()
	defer q.Unlock()
	if q.creating {
		return object{"error": "busy"}, nil
	}
	if r.ID == "" && r.Offset == 0 {
		q.pending = groupReview{id: rand.Text(), title: r.Text, seen: map[types.JID]bool{}}
	}
	p := &q.pending
	if p.id == "" || p.sealed || p.title != r.Text || (r.Offset != 0 && r.ID != p.id) || r.Offset != len(p.members) {
		return object{"error": "changed"}, nil
	}
	for _, j := range ids {
		resolved := s.address(j)
		if p.seen[resolved] {
			q.pending = groupReview{}
			return object{"error": "changed"}, nil
		}
		p.seen[resolved] = true
	}
	p.members = append(p.members, r.Members...)
	p.sealed = !r.Flag
	return object{"id": p.id, "count": len(p.members), "sealed": p.sealed}, nil
}

func (s *session) createGroup(ctx context.Context, r request, client groupCreator) (object, error) {
	q := &s.groupReviews
	if r.Op == "cancelGroup" {
		q.Lock()
		if r.ID == q.pending.id {
			q.pending = groupReview{}
		}
		q.Unlock()
		return object{}, nil
	}
	if !client.IsLoggedIn() {
		return object{"error": "offline"}, nil
	}
	if r.Op == "reviewGroup" {
		return s.reviewGroup(ctx, r)
	}
	q.Lock()
	if q.creating {
		q.Unlock()
		return object{"error": "busy"}, nil
	}
	pending := q.pending
	if !pending.sealed || r.ID == "" || r.ID != pending.id || r.Text != "" || len(r.Members) != 0 || ctx.Err() != nil {
		q.Unlock()
		return object{"error": "changed"}, nil
	}
	// The native host obtains the precise names and IDs from the engine,
	// independent of any labels in a renderer-supplied command.
	if r.Op == "describeGroup" {
		q.Unlock()
		return object{"id": pending.id, "text": pending.title, "members": slices.Clone(pending.members)}, nil
	}
	if r.Op != "createGroup" || r.Phase != "confirmed" {
		q.Unlock()
		return object{"error": "changed"}, nil
	}
	// Consume before dispatch. Lost replies and duplicate taps must never
	// create a second group or send private invitations.
	q.pending = groupReview{}
	q.creating = true
	q.Unlock()
	defer func() { q.Lock(); q.creating = false; q.Unlock() }()
	r.Text = pending.title
	r.Members = pending.members
	ids, err := s.groupParticipants(ctx, r)
	if err != nil || ctx.Err() != nil {
		return object{"error": "changed"}, nil
	}
	g, err := client.CreateGroup(ctx, wa.ReqCreateGroup{Name: r.Text, Participants: ids})
	if err != nil || g == nil || g.JID.Server != types.GroupServer || g.JID.User == "" {
		return object{"error": "uncertain"}, nil
	}
	name := first(g.Name, r.Text)
	cached := s.upsert(g.JID, name, time.Now().Unix(), 0, false) == nil
	s.rev.Add(1)
	unconfirmed := []groupContact{}
	added := map[types.JID]bool{}
	for _, p := range g.Participants {
		if p.Error == 0 && p.AddRequest == nil {
			added[p.JID.ToNonAD()] = true
			added[p.LID.ToNonAD()] = true
			added[p.PhoneNumber.ToNonAD()] = true
		}
	}
	for i, j := range ids {
		if !added[j] {
			unconfirmed = append(unconfirmed, r.Members[i])
		}
	}
	return object{"created": true, "jid": g.JID.String(), "name": name, "cached": cached, "unconfirmed": unconfirmed}, nil
}
