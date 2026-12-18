package whatsapp

import (
	"context"
	"encoding/json"
)

// These transitions may affect a page far outside the latest 80 messages.
// Signal only committed changes, independently of typing, receipts and list sync.
func (s *session) noteRestriction(kind string) {
	switch kind {
	case "deleted", "masked", "once", "ephemeral":
		s.privacyRev.Add(1)
	}
}

// Bound work to loaded identifiers, including quoted originals. No payload,
// read receipt, unread-count mutation or secondary account lookup.
func (s *session) restrictions(ctx context.Context, r request) (object, error) {
	if len(r.CheckIDs) == 0 || len(r.CheckIDs) > 128 || r.JID == "" || r.Flag || r.Before != "" {
		return nil, invalid
	}
	ids, err := json.Marshal(r.CheckIDs)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT m.id,m.kind FROM json_each(?) q
 CROSS JOIN messages m ON m.jid=? AND m.id=q.value
 WHERE m.kind IN ('deleted','masked','once','ephemeral')
 AND NOT EXISTS (SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)`, string(ids), r.JID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	blocked := []object{}
	for rows.Next() {
		var id, kind string
		if err = rows.Scan(&id, &kind); err != nil {
			return nil, err
		}
		label := privateLabel(kind)
		if kind == "deleted" {
			label = "Message deleted"
		}
		blocked = append(blocked, object{"id": id, "kind": kind, "text": label})
	}
	return object{"blocked": blocked}, rows.Err()
}
