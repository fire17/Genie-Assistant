package whatsapp

import (
	"context"
	"encoding/json"
	"github.com/polymorfa/hypermeow/types"
)

// Account-local plaintext, as for messages. Drafts never join the network
// queue, search index, link diagnostics, notifications, or composer traces.
func (s *session) saveDraft(ctx context.Context, r request) (object, error) {
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID {
		return nil, invalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if r.Text == "" {
		_, err = tx.ExecContext(ctx, "DELETE FROM chat_drafts WHERE jid=?", r.JID)
	} else {
		// Avoid orphan drafts after a concurrent account reset.
		result, e := tx.ExecContext(ctx, "INSERT INTO chat_drafts(jid,body) SELECT jid,? FROM conversations WHERE jid=? ON CONFLICT(jid) DO UPDATE SET body=excluded.body", r.Text, r.JID)
		if e != nil {
			return nil, e
		}
		if count, e := result.RowsAffected(); e != nil || count != 1 {
			return nil, invalid
		}
	}
	if err != nil {
		return nil, err
	}
	if len(r.Tags) > 0 {
		if _, err = mentionRanges(r); err != nil {
			return nil, err
		}
		raw, err := json.Marshal(r.Tags)
		if err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, "INSERT OR REPLACE INTO draft_mentions(jid,refs) VALUES(?,?)", r.JID, raw); err != nil {
			return nil, err
		}
	} else if r.Text != "" {
		if _, err = tx.ExecContext(ctx, "DELETE FROM draft_mentions WHERE jid=?", r.JID); err != nil {
			return nil, err
		}
	}
	err = tx.Commit()
	return object{"ok": err == nil}, err
}
