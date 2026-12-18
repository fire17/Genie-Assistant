package whatsapp

import (
	"context"
	"sort"
	"time"

	"github.com/polymorfa/hypermeow/types"
)

type receiptProvider interface {
	IsLoggedIn() bool
	GetGroupInfo(context.Context, types.JID) (*types.GroupInfo, error)
	GetPrivacySettings(context.Context) types.PrivacySettings
	MarkRead(context.Context, []types.MessageID, time.Time, types.JID, types.JID, ...types.ReceiptType) error
}

// Local unread flags are independent. Only this explicit, confirmed action
// may submit a receipt and only for the selected incoming message.
func (s *session) receiptAction(ctx context.Context, r request, client receiptProvider) (object, error) {
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID {
		return nil, invalid
	}
	x, err := s.selected(ctx, j, r.ID)
	if err != nil {
		return nil, invalid
	}
	switch r.Op {
	case "receiptPeople":
		if !x.mine || j.Server != types.GroupServer {
			return nil, invalid
		}
	case "sendReadReceipt":
		if x.mine || r.Phase != "confirmed" || x.sender.IsEmpty() || x.sender == s.client.Store.GetJID().ToNonAD() || x.sender == s.client.Store.GetLID().ToNonAD() {
			return nil, invalid
		}
	default:
		return nil, invalid
	}
	if !client.IsLoggedIn() {
		return object{"error": "offline"}, nil
	}
	if j.Server == types.GroupServer {
		g, err := client.GetGroupInfo(ctx, j)
		if err != nil || g == nil || g.JID != j {
			return nil, invalid
		}
		if g.IsIncognito || g.IsParent || g.Suspended || memberOf(g, s.client.Store.GetJID()) == nil && memberOf(g, s.client.Store.GetLID()) == nil {
			return object{"error": "restricted"}, nil
		}
		if r.Op == "receiptPeople" {
			return s.receiptPeople(ctx, g, r.ID)
		}
		if memberOf(g, x.sender) == nil {
			return object{"error": "restricted"}, nil
		}
	}
	// Never bypass or change the owner's account privacy policy. If the
	// provider could not obtain the setting, fail closed.
	if client.GetPrivacySettings(ctx).ReadReceipts != types.PrivacySettingAll {
		return object{"error": "privacy"}, nil
	}
	// The network lookups above may have raced an edit, revoke, or local hide.
	current, err := s.selected(ctx, j, r.ID)
	if err != nil || current != x {
		return nil, invalid
	}
	if err = client.MarkRead(ctx, []types.MessageID{r.ID}, time.Now(), j, x.sender); err != nil {
		return nil, err
	}
	return object{"submitted": true}, nil
}

type receiptPerson struct {
	Label     string `json:"label"`
	Status    int    `json:"status"`
	Delivered int64  `json:"deliveredAt,omitempty"`
	Read      int64  `json:"readAt,omitempty"`
	Played    int64  `json:"playedAt,omitempty"`
}

func earliestAck(a, b int64) int64 {
	if a == 0 || b > 0 && b < a {
		return b
	}
	return a
}

// Join hashed actors only when details are requested. Never infer a read
// from current group membership or expose the member list to the renderer.
func (s *session) receiptPeople(ctx context.Context, g *types.GroupInfo, id string) (object, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT actor,status,coalesce(delivered,0),coalesce(seen,0),coalesce(played,0)
 FROM chat_receipts WHERE jid=? AND id=? AND actor<>''`, g.JID.String(), id)
	if err != nil {
		return nil, err
	}
	byActor := map[string]receiptPerson{}
	for rows.Next() {
		var actor string
		var p receiptPerson
		if err = rows.Scan(&actor, &p.Status, &p.Delivered, &p.Read, &p.Played); err != nil {
			rows.Close()
			return nil, err
		}
		byActor[actor] = p
	}
	rows.Close()
	if rows.Err() != nil {
		return nil, rows.Err()
	}
	out := make([]receiptPerson, 0, len(byActor))
	for _, member := range g.Participants {
		self := participantIs(member, s.client.Store.GetJID()) || participantIs(member, s.client.Store.GetLID())
		var p receiptPerson
		// A LID could have been mapped after the first acknowledgement. Merge
		// every known alias into a single visible row without persisting names.
		for _, alias := range []types.JID{member.JID, member.PhoneNumber, member.LID} {
			if !supported(alias) || alias.Server == types.GroupServer {
				continue
			}
			key := receiptKey(g.JID, alias.ToNonAD())
			if row, ok := byActor[key]; ok {
				p.Status = max(p.Status, row.Status)
				p.Delivered = earliestAck(p.Delivered, row.Delivered)
				p.Read = earliestAck(p.Read, row.Read)
				p.Played = earliestAck(p.Played, row.Played)
				delete(byActor, key)
			}
		}
		if p.Status == 0 || self {
			continue
		}
		p.Label = s.name(member.JID, first(member.DisplayName, member.Username))
		if p.Label == "" && member.PhoneNumber.Server == types.DefaultUserServer {
			p.Label = s.name(member.PhoneNumber, "")
		}
		out = append(out, p)
	}
	// Former participants retain their actual timestamps without stale labels.
	for _, row := range byActor {
		out = append(out, row)
	}
	sort.Slice(out, func(i, k int) bool {
		a, b := out[i], out[k]
		if a.Status != b.Status {
			return a.Status > b.Status
		}
		if a.Read != b.Read {
			return a.Read > b.Read
		}
		if a.Played != b.Played {
			return a.Played > b.Played
		}
		if a.Delivered != b.Delivered {
			return a.Delivered > b.Delivered
		}
		return a.Label < b.Label
	})
	if x, err := s.selected(ctx, g.JID, id); err != nil || !x.mine {
		return nil, invalid
	}
	return object{"people": out}, nil
}
