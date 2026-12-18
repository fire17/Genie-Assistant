package whatsapp

import (
	"context"
	"github.com/polymorfa/hypermeow/types"
)

// Account-local plaintext, as for messages. Drafts never join the network
// queue, search index, link diagnostics, notifications, or composer traces.
func (s *session) saveDraft(ctx context.Context, r request) (object, error) {
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID {
		return nil, invalid
	}
	if r.Text == "" {
		_, err = s.db.ExecContext(ctx, "DELETE FROM chat_drafts WHERE jid=?", r.JID)
	} else {
		// Avoid orphan drafts after a concurrent account reset.
		result, e := s.db.ExecContext(ctx, "INSERT INTO chat_drafts(jid,body) SELECT jid,? FROM conversations WHERE jid=? ON CONFLICT(jid) DO UPDATE SET body=excluded.body", r.Text, r.JID)
		if e != nil {
			return nil, e
		}
		if count, e := result.RowsAffected(); e != nil || count != 1 {
			return nil, invalid
		}
	}
	return object{"ok": err == nil}, err
}
