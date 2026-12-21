package whatsapp

import (
	"database/sql"
	"strings"

	"github.com/polymorfa/hypermeow/types"
)

// A conversation can predate its LID mapping. Keep a lone LID intact.
// Only join two already present direct chats linked by WhatsApp itself.
// Never match a display name or move a group. Rechecking inside the write
// transaction protects a newer identity mapping and simultaneous syncs.
func (s *session) repairConversations() error {
	rows, err := s.db.QueryContext(s.ctx, `SELECT c.jid, m.pn||'@s.whatsapp.net'
 FROM conversations c JOIN whatsmeow_lid_map m ON m.lid=substr(c.jid,1,length(c.jid)-4)
 JOIN conversations b ON b.jid=m.pn||'@s.whatsapp.net' WHERE c.jid GLOB '*@lid'`)
	if err != nil {
		return err
	}
	var pairs [][2]string
	for rows.Next() {
		var pair [2]string
		if err = rows.Scan(&pair[0], &pair[1]); err != nil {
			rows.Close()
			return err
		}
		pairs = append(pairs, pair)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return err
	}
	for _, pair := range pairs {
		if !groupIdentity.MatchString(strings.TrimSuffix(pair[0], "@lid")) || !number.MatchString(strings.TrimSuffix(pair[1], "@"+types.DefaultUserServer)) {
			continue
		}
		if err = s.joinConversation(pair[0], pair[1]); err != nil {
			return err
		}
	}
	return nil
}

func (s *session) joinConversation(lid, phone string) error {
	tx, err := s.db.BeginTx(s.ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Never discard competing drafts, re-target a queued read, or join two
	// incompatible messages with the same id. Retry once the conflict clears.
	var ok bool
	err = tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM whatsmeow_lid_map m
 JOIN conversations a ON a.jid=m.lid||'@lid' JOIN conversations b ON b.jid=m.pn||'@s.whatsapp.net'
 WHERE a.jid=?1 AND b.jid=?2)
 AND (SELECT count(*) FROM chat_drafts WHERE jid IN (?1,?2))<2
 AND NOT EXISTS(SELECT 1 FROM read_out WHERE jid=?1)
 AND NOT EXISTS(SELECT 1 FROM messages a JOIN messages b ON a.id=b.id AND b.jid=?2
 WHERE a.jid=?1 AND a.mine<>b.mine)`, lid, phone).Scan(&ok)
	if err != nil || !ok {
		return err
	}
	if _, err = tx.Exec("PRAGMA defer_foreign_keys=ON"); err != nil {
		return err
	}
	move := func(q string) error {
		_, err := tx.Exec(q, lid, phone)
		return err
	}
	// Keep the strictest visibility, latest edits and receipt progress. For
	// overlapping history the stable WhatsApp id is the deduplication key.
	for _, q := range []string{
		`UPDATE conversations AS b SET ts=max(a.ts,b.ts),unread=max(a.unread,b.unread),fav=max(a.fav,b.fav),
    archived=max(a.archived,b.archived),name=coalesce(nullif(b.name,''),a.name)
    FROM conversations a WHERE a.jid=?1 AND b.jid=?2`,
		`UPDATE messages AS b SET kind=a.kind,body=a.body,media=a.media,sender=a.sender FROM messages a
    WHERE a.jid=?1 AND b.jid=?2 AND a.id=b.id AND b.kind NOT IN ('masked','ephemeral','once','deleted')
    AND (a.kind IN ('masked','ephemeral','once','deleted') OR b.kind='unavailable' OR
      coalesce((SELECT changed FROM changes WHERE jid=?1 AND id=a.id),0)>coalesce((SELECT changed FROM changes WHERE jid=?2 AND id=b.id),0))`,
		`UPDATE post_flags AS b SET hidden=max(a.hidden,b.hidden),star=max(a.star,b.star)
    FROM post_flags a WHERE a.jid=?1 AND b.jid=?2 AND a.id=b.id`,
		`UPDATE chat_flags AS b SET muted=max(a.muted,b.muted),pinned=max(a.pinned,b.pinned)
    FROM chat_flags a WHERE a.jid=?1 AND b.jid=?2`,
		`UPDATE chat_receipts AS b SET status=max(a.status,b.status),delivered=coalesce(b.delivered,a.delivered),
    seen=coalesce(b.seen,a.seen),played=coalesce(b.played,a.played) FROM chat_receipts a
    WHERE a.jid=?1 AND b.jid=?2 AND a.id=b.id AND a.actor=b.actor`,
		`UPDATE changes AS b SET changed=max(b.changed,a.changed) FROM changes a WHERE a.jid=?1 AND b.jid=?2 AND a.id=b.id`,
		`UPDATE chat_setting AS b SET stamp=a.stamp,flag=a.flag,until=a.until FROM chat_setting a WHERE a.jid=?1 AND b.jid=?2 AND a.kind=b.kind AND a.id=b.id AND a.stamp>b.stamp`,
		`UPDATE reactions AS b SET stamp=a.stamp,emoji=a.emoji FROM reactions a WHERE a.jid=?1 AND b.jid=?2 AND a.id=b.id AND a.actor=b.actor AND a.stamp>b.stamp`,
	} {
		if err = move(q); err != nil {
			return err
		}
	}
	// Keep message row IDs and dependent quote and playback edges together.
	tables := []string{"messages", "quote_targets", "incoming_played", "post_flags", "changes", "reactions", "chat_receipts", "chat_receipt_audiences", "chat_flags", "chat_setting", "pending_self_reads", "message_peers", "poll_votes", "chat_drafts", "draft_activity", "draft_mentions", "synced_calls", "incoming_calls", "outgoing_calls"}
	for _, table := range tables {
		if err = move("UPDATE OR IGNORE " + table + " SET jid=?2 WHERE jid=?1"); err != nil {
			return err
		}
	}
	for _, table := range tables {
		if err = clearAlias(tx, table, lid); err != nil {
			return err
		}
	}
	if err = move(`UPDATE OR IGNORE chat_alerts SET jid=?2 WHERE jid=?1 AND EXISTS(
 SELECT 1 FROM conversations c JOIN messages m ON m.jid=c.jid AND m.id=chat_alerts.id
 LEFT JOIN post_flags p ON p.jid=m.jid AND p.id=m.id LEFT JOIN chat_flags f ON f.jid=c.jid
 WHERE c.jid=?2 AND c.archived=0 AND c.unread>0 AND coalesce(f.muted,0)=0 AND coalesce(p.hidden,0)=0 AND m.kind NOT IN ('deleted','once','masked','ephemeral'))`); err != nil {
		return err
	}
	if err = clearAlias(tx, "conversations", lid); err != nil {
		return err
	}
	if err = tx.Commit(); err == nil {
		s.rev.Add(1)
	}
	return err
}
func clearAlias(tx *sql.Tx, table, jid string) error {
	_, err := tx.Exec("DELETE FROM "+table+" WHERE jid=?", jid)
	return err
}
