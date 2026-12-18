package whatsapp

import (
	"context"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/reflect/protoreflect"
	"strings"
)

// Do not duplicate bodies. A reply edge has an exact message ID and always
// stays in the same chat. Deleted source messages remove their own edges.
const quoteSchema = `
CREATE TABLE IF NOT EXISTS quote_targets(
 jid TEXT NOT NULL,id TEXT NOT NULL,target TEXT NOT NULL,PRIMARY KEY(jid,id),
 FOREIGN KEY(jid,id) REFERENCES messages(jid,id) ON DELETE CASCADE
) WITHOUT ROWID;`

// Only direct, non-private quotes. Do not infer an ID from matching words,
// traverse quote chains or treat the source chat as a trusted destination.
func directQuote(m *e2e.Message, jid, id string) (text, target string) {
	if m == nil {
		return
	}
	m.ProtoReflect().Range(func(fd protoreflect.FieldDescriptor, v protoreflect.Value) bool {
		if fd.Kind() != protoreflect.MessageKind || fd.IsList() || fd.IsMap() {
			return true
		}
		x, ok := v.Message().Interface().(interface{ GetContextInfo() *e2e.ContextInfo })
		if !ok {
			return true
		}
		info := x.GetContextInfo()
		if remote := info.GetRemoteJID(); remote != "" && remote != jid {
			return true
		}
		q := unwrap(info.GetQuotedMessage())
		if q.msg == nil || q.private != "" {
			return true
		}
		if value, k := content(q.msg); k != "" && k != "unavailable" {
			text = strings.TrimSpace(value)
			n := 0
			for i := range text {
				if n == 240 {
					text = text[:i] + "…"
					break
				}
				n++
			}
			if sid := info.GetStanzaID(); text != "" && sid != id && len(sid) <= 256 {
				target = sid
			}
		}
		return text == ""
	})
	return
}

const recordQuote = `INSERT OR IGNORE INTO quote_targets(jid,id,target)
 SELECT jid,id,? FROM messages WHERE jid=? AND id=? AND kind NOT IN ('deleted','ephemeral','once','masked','unavailable')`

func (s *session) saveSentQuote(jid, id, target, body string) error {
	tx, err := s.db.BeginTx(s.ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(s.ctx, recordQuote, target, jid, id); err != nil {
		return err
	}
	if _, err = tx.ExecContext(s.ctx, `INSERT INTO post_flags(jid,id,reply) VALUES(?,?,?)
 ON CONFLICT(jid,id) DO UPDATE SET reply=excluded.reply`, jid, id, body); err != nil {
		return err
	}
	return tx.Commit()
}

// Older text-only records have no original ID. Recover only actual stanza
// IDs from stored media envelopes when one is present and safe to use.
func (s *session) restoreQuoteTargets() error {
	tx, err := s.db.BeginTx(s.ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	mark, err := tx.Exec("INSERT OR IGNORE INTO chat_migrations VALUES(2)")
	if err != nil {
		return err
	}
	if count, _ := mark.RowsAffected(); count == 0 {
		return nil
	}
	rows, err := tx.Query(`SELECT m.jid,m.id,m.media FROM post_flags p JOIN messages m USING(jid,id)
 WHERE p.reply<>'' AND p.hidden=0 AND m.kind IN ('photo','video','audio','file','sticker')
 AND length(m.media) BETWEEN 1 AND ?`, maxEnvelope)
	if err != nil {
		return err
	}
	var edges [][3]string
	for rows.Next() {
		var jid, id string
		var raw []byte
		if err = rows.Scan(&jid, &id, &raw); err != nil {
			rows.Close()
			return err
		}
		m, _ := decodeMedia(raw)
		if _, target := directQuote(m, jid, id); target != "" {
			edges = append(edges, [3]string{target, jid, id})
		}
	}
	rows.Close()
	if rows.Err() != nil {
		return rows.Err()
	}
	for _, edge := range edges {
		if _, err = tx.Exec(recordQuote, edge[0], edge[1], edge[2]); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// Recheck source and destination on every jump. Never trigger a peer
// recovery request, mark a message read or allow a cross-chat lookup.
func (s *session) quoteWindow(ctx context.Context, r request) (object, error) {
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID || r.ID == "" {
		return nil, invalid
	}
	if _, err = s.selected(ctx, j, r.ID); err != nil {
		return nil, invalid
	}
	id := r.ID
	if !r.Flag {
		if err = s.db.QueryRowContext(ctx, "SELECT target FROM quote_targets WHERE jid=? AND id=?", r.JID, r.ID).Scan(&id); err != nil || id == "" || id != r.Before {
			return nil, invalid
		}
	}
	data, err := s.around(ctx, request{JID: r.JID, ID: id})
	if err != nil {
		return nil, invalid
	}
	if _, err = s.selected(ctx, j, r.ID); err != nil {
		return nil, invalid
	}
	if _, err = s.selected(ctx, j, id); err != nil {
		return nil, invalid
	}
	data["anchor"] = id
	return data, nil
}
