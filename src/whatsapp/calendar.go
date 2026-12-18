package whatsapp

import (
	"context"
	"database/sql"

	"github.com/polymorfa/hypermeow/types"
)

// Return the two visible neighbors of local midnight, never message text.
// The client compares local calendar dates (including DST) and uses the
// existing quoteWindow checks to revalidate the selected ID before display.
func (s *session) calendarNeighbors(ctx context.Context, r request) (object, error) {
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID || r.FromMS <= 0 || r.Text != "" || r.Author != "" || r.Offset != 0 || r.UntilMS != 0 {
		return nil, invalid
	}
	matches := make([]object, 0, 2)
	for _, direction := range []string{"m.ts>=? ORDER BY m.ts,m.id LIMIT 1", "m.ts<? ORDER BY m.ts DESC,m.id DESC LIMIT 1"} {
		var id string
		var ts int64
		err = s.db.QueryRowContext(ctx, "SELECT m.id,m.ts"+visibleMessages+" AND m.jid=? AND "+direction, r.JID, r.FromMS/1000).Scan(&id, &ts)
		if err == sql.ErrNoRows {
			continue
		}
		if err != nil {
			return nil, err
		}
		matches = append(matches, object{"jid": r.JID, "id": id, "at": ts * 1000})
	}
	return object{"matches": matches}, nil
}
