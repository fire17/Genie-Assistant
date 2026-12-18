package whatsapp

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"sort"
	"strings"
	"unicode/utf8"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/types"
)

type groupProvider interface {
	IsLoggedIn() bool
	GetGroupInfo(context.Context, types.JID) (*types.GroupInfo, error)
	UpdateGroupParticipants(context.Context, types.JID, []types.JID, wa.ParticipantChange) ([]types.GroupParticipant, error)
	SetGroupName(context.Context, types.JID, string) error
	SetGroupTopic(context.Context, types.JID, string, string, string) error
	SetGroupLocked(context.Context, types.JID, bool) error
	SetGroupAnnounce(context.Context, types.JID, bool) error
}

func participantIs(p types.GroupParticipant, j types.JID) bool {
	if j.IsEmpty() {
		return false
	}
	j = j.ToNonAD()
	return p.JID.ToNonAD() == j || p.PhoneNumber.ToNonAD() == j || p.LID.ToNonAD() == j
}
func groupOwner(g *types.GroupInfo, p types.GroupParticipant) bool {
	return p.IsSuperAdmin || participantIs(p, g.OwnerJID) || participantIs(p, g.OwnerPN)
}
func memberOf(g *types.GroupInfo, j types.JID) *types.GroupParticipant {
	for i, p := range g.Participants {
		if participantIs(p, j) {
			return &g.Participants[i]
		}
	}
	return nil
}

// Bind confirmations to the membership, roles and settings the owner reviewed.
// Participant order may change independently on successive WhatsApp lookups.
func groupVersion(g *types.GroupInfo) string {
	h := sha256.New()
	fmt.Fprintf(h, "%q:%q:%q:%q:%q:%t:%t:%t:%q", g.JID.String(), g.Name, g.Topic, g.OwnerJID.String(), g.TopicID, g.IsLocked, g.IsAnnounce, g.IsJoinApprovalRequired, g.MemberAddMode)
	ids := make([]string, 0, len(g.Participants))
	for _, p := range g.Participants {
		ids = append(ids, fmt.Sprintf("%s:%t:%t", p.JID.String(), p.IsAdmin, groupOwner(g, p)))
	}
	sort.Strings(ids)
	for _, id := range ids {
		fmt.Fprintf(h, "|%q", id)
	}
	return hex.EncodeToString(h.Sum(nil)[:16])
}

func (s *session) groupAction(ctx context.Context, r request, client groupProvider) (object, error) {
	// Do not even refresh membership until the host has confirmed the
	// administrator's separate, explicit invite request.
	if r.Op == "groupInvite" && (r.Phase != "confirmed" || r.Before == "" || r.Flag || r.ID != "" || r.Text != "") {
		return nil, invalid
	}
	j, err := types.ParseJID(r.JID)
	if err != nil || j.Server != types.GroupServer || j.User == "" || j.ToNonAD().String() != r.JID {
		return nil, invalid
	}
	var known int
	if s.db.QueryRowContext(ctx, "SELECT 1 FROM conversations WHERE jid=?", r.JID).Scan(&known) != nil {
		return nil, invalid
	}
	if !client.IsLoggedIn() {
		return object{"error": "offline"}, nil
	}
	g, err := client.GetGroupInfo(ctx, j)
	if err != nil || g == nil || g.JID != j {
		return nil, invalid
	}
	self := memberOf(g, s.client.Store.GetLID())
	if self == nil {
		self = memberOf(g, s.client.Store.GetJID())
	}
	if self == nil || g.IsIncognito || g.IsParent || g.Suspended {
		return object{"error": "restricted"}, nil
	}
	admin := self.IsAdmin || groupOwner(g, *self)
	canAdd := admin || g.MemberAddMode == types.GroupMemberAddModeAllMember
	current := groupVersion(g)
	if r.Op == "group" {
		// One local lookup for all display names, including numbers already known
		// from linked conversations. Do not turn private LIDs into phone labels.
		names := map[string]string{}
		rows, err := s.db.QueryContext(ctx, "SELECT jid,name FROM conversations WHERE name<>''")
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var jid, name string
			if rows.Scan(&jid, &name) == nil {
				names[jid] = name
			}
		}
		rows.Close()
		members := make([]object, 0, len(g.Participants))
		for _, p := range g.Participants {
			if !supported(p.JID) || p.JID.Server == types.GroupServer {
				continue
			}
			id := p.JID.ToNonAD().String()
			label := first(names[id], names[p.PhoneNumber.ToNonAD().String()], names[p.LID.ToNonAD().String()], p.DisplayName, p.Username)
			if label == "" && p.JID.Server == types.DefaultUserServer {
				label = "+" + p.JID.User
			}
			if label == "" {
				label = "…" + p.JID.User[max(0, len(p.JID.User)-5):]
			}
			owner := groupOwner(g, p)
			members = append(members, object{"jid": id, "name": label, "self": p.JID == self.JID, "admin": owner || p.IsAdmin, "owner": owner})
		}
		return object{"subject": g.Name, "topic": g.Topic, "admin": admin, "canAdd": canAdd, "locked": g.IsLocked, "announce": g.IsAnnounce, "version": current, "members": members}, nil
	}
	if r.Phase != "confirmed" {
		return nil, invalid
	}
	if r.Before != current {
		return object{"error": "changed"}, nil
	}
	switch r.Op {
	case "groupInvite":
		reader, ok := client.(groupInviteReader)
		if !ok || !admin || r.Name != g.Name || ctx.Err() != nil || s.ctx.Err() != nil {
			return object{"error": "restricted"}, nil
		}
		return s.readGroupInvite(ctx, j, reader)
	case "groupSubject", "groupTopic":
		if g.IsLocked && !admin {
			return nil, invalid
		}
		value := strings.TrimSpace(r.Text)
		if r.Op == "groupSubject" {
			if value == "" || utf8.RuneCountInString(value) > 100 || strings.ContainsAny(value, "\r\n") {
				return nil, invalid
			}
			err = client.SetGroupName(ctx, j, value)
			if err == nil {
				_, e := s.db.ExecContext(s.ctx, "UPDATE conversations SET name=? WHERE jid=?", value, r.JID)
				s.rev.Add(1)
				return object{"changed": true, "cached": e == nil}, nil
			}
		} else {
			if utf8.RuneCountInString(value) > 2048 {
				return nil, invalid
			}
			err = client.SetGroupTopic(ctx, j, g.TopicID, "", value)
		}
	case "groupLock", "groupAnnounce":
		if !admin {
			return nil, invalid
		}
		if r.Op == "groupLock" {
			err = client.SetGroupLocked(ctx, j, r.Flag)
		} else {
			err = client.SetGroupAnnounce(ctx, j, r.Flag)
		}
	case "groupAdd", "groupPromote", "groupDemote", "groupRemove":
		target, e := types.ParseJID(r.ID)
		if e != nil || !supported(target) || target.Server == types.GroupServer || target.ToNonAD().String() != r.ID || participantIs(*self, target) {
			return nil, invalid
		}
		person := memberOf(g, target)
		action := wa.ParticipantChangeAdd
		if r.Op == "groupAdd" {
			if !canAdd || person != nil || s.db.QueryRowContext(ctx, "SELECT 1 FROM conversations WHERE jid=?", r.ID).Scan(&known) != nil {
				return nil, invalid
			}
			if target.Server == types.DefaultUserServer && s.client.Store.LIDs != nil {
				lid, e := s.client.Store.LIDs.GetLIDForPN(ctx, target)
				if e != nil {
					return nil, e
				}
				if memberOf(g, lid) != nil {
					return object{"error": "already"}, nil
				}
			}
		} else {
			if !admin || person == nil || person.JID != target || groupOwner(g, *person) {
				return nil, invalid
			}
			switch r.Op {
			case "groupRemove":
				action = wa.ParticipantChangeRemove
			case "groupPromote":
				if person.IsAdmin {
					return nil, invalid
				}
				action = wa.ParticipantChangePromote
			case "groupDemote":
				if !person.IsAdmin {
					return nil, invalid
				}
				action = wa.ParticipantChangeDemote
			}
		}
		result, e := client.UpdateGroupParticipants(ctx, j, []types.JID{target}, action)
		if e != nil {
			return nil, e
		}
		if len(result) != 1 {
			return nil, invalid
		}
		if result[0].AddRequest != nil {
			return object{"error": "invite"}, nil
		}
		if result[0].Error != 0 {
			return object{"error": "denied"}, nil
		}
	default:
		return nil, invalid
	}
	if err != nil {
		return nil, err
	}
	s.rev.Add(1)
	return object{"changed": true}, nil
}
