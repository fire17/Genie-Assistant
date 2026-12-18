package whatsapp

import (
	"context"
	"github.com/polymorfa/hypermeow/types"
	"strings"
)

// This drilldown is deliberately offline. Never fetch an unrelated profile
// or send a read receipt just because somebody inspected the reaction count.
func (s *session) reactionPeople(ctx context.Context, r request) (object, error) {
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID {
		return nil, invalid
	}
	if _, err = s.selected(ctx, j, r.ID); err != nil {
		return nil, invalid
	}
	rows, err := s.db.QueryContext(ctx, `SELECT r.actor,r.emoji,r.stamp,coalesce(c.name,'')
 FROM reactions r LEFT JOIN conversations c ON c.jid=r.actor
 WHERE r.jid=? AND r.id=?
 ORDER BY r.actor='self' DESC,r.stamp DESC,r.actor`, r.JID, r.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	type event struct {
		actor, emoji, label string
		stamp               int64
	}
	var events []event
	for rows.Next() {
		var a event
		if err = rows.Scan(&a.actor, &a.emoji, &a.stamp, &a.label); err != nil {
			return nil, err
		}
		if len(a.emoji) <= 128 {
			events = append(events, a)
		}
	}
	rows.Close()
	if rows.Err() != nil {
		return nil, rows.Err()
	}
	names := map[string]string{}
	if j.Server == types.GroupServer && len(events) > 0 {
		// One indexed pass through the currently visible nickname history,
		// restricted to this message's actors in this group.
		rows, err = s.db.QueryContext(ctx, `SELECT p.peer,m.sender,max(m.ts)
   FROM message_peers p JOIN messages m USING(jid,id)
   JOIN reactions r ON r.jid=p.jid AND r.id=? AND r.actor=p.peer AND r.emoji<>''
   WHERE p.jid=? AND m.mine=0 AND m.sender<>'' AND m.kind NOT IN('once','deleted','ephemeral','masked','unavailable')
   AND NOT EXISTS (SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)
   GROUP BY p.peer`, r.ID, r.JID)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var actor, label string
			var stamp int64
			if err = rows.Scan(&actor, &label, &stamp); err != nil {
				rows.Close()
				return nil, err
			}
			names[actor] = label
		}
		rows.Close()
		if rows.Err() != nil {
			return nil, rows.Err()
		}
	}
	// Fold device, phone number and LID aliases. A later empty entry for an
	// alias is a removal, and should win over its previous visible reaction.
	who := map[string]bool{}
	people := []object{}
	for _, a := range events {
		mine := a.actor == "self"
		if !mine {
			sender, err := types.ParseJID(a.actor)
			if err != nil || !supported(sender) || sender.Server == types.GroupServer {
				continue
			}
			sender = s.address(sender)
			if j.Server != types.GroupServer && sender != j {
				continue
			}
			if who[sender.String()] {
				continue
			}
			who[sender.String()] = true
			if a.emoji == "" {
				continue
			}
			a.label = first(a.label, names[a.actor])
			if a.label == "" {
				a.label = s.name(sender, "")
			}
			if a.label == sender.User || a.label == a.actor || strings.Contains(a.label, "@lid") {
				a.label = ""
			}
		}
		if a.emoji == "" {
			continue
		}
		people = append(people, object{"mine": mine, "label": a.label, "emoji": a.emoji, "at": receiptMillis(a.stamp)})
	}
	if _, err = s.selected(ctx, j, r.ID); err != nil {
		return nil, invalid
	}
	return object{"people": people}, nil
}
