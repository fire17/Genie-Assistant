package whatsapp

import (
	"context"

	"github.com/polymorfa/hypermeow/types"
)

// A local swipe changes only the Genie inbox counter. A normal read or an
// undo must not consume any messages received since this row was displayed.
type swipeMark struct {
	At      int64
	Was, To int
}

func (s *session) swipeRead(ctx context.Context, r request) (object, error) {
	m := r.Swipe
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID || m == nil || r.Op != "seen" || m.At < 0 ||
		m.Was < 0 || m.To < 0 || m.To > 2147483647 || m.Was > 2147483647 || (m.To == 0) == (m.Was == 0) || r.Flag != (m.To > 0) {
		return nil, invalid
	}
	result, err := s.db.ExecContext(ctx, "UPDATE conversations SET unread=? WHERE jid=? AND ts*1000=? AND unread=?", m.To, r.JID, m.At, m.Was)
	if err != nil {
		return nil, err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return nil, err
	}
	if n != 1 {
		return object{"error": "changed"}, nil
	}
	s.rev.Add(1)
	return object{}, nil
}
