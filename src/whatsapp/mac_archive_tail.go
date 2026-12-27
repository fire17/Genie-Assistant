package whatsapp

import (
	"database/sql"
	"strings"
)

// Rank ties locally in the same order as the phone list and thread. A raw
// provider id must never become visible merely to order second-resolution rows.
func orderedArchiveQuery(query string, tail bool) string {
	rank := "0"
	if tail {
		rank = `(SELECT count(*) FROM messages n WHERE n.jid=m.jid AND n.ts=m.ts AND n.id<m.id
    AND ` + strings.ReplaceAll(snapshotTextSQL, "m.", "n.") + `
    AND instr(n.body,'GCF1.')=0 AND instr(n.body,'GENIE-ASSISTANT')=0 AND trim(n.body)!='')`
	}
	return strings.Replace(query, "\n FROM messages m ", ", "+rank+"\n FROM messages m ", 1)
}

// A newly arrived row can sort before an existing row in the same second.
// Only replay affected seconds. The Mac upserts the same opaque ids.
func deltaArchiveQuery(query string, tail bool) string {
	if !tail {
		return strings.Replace(query, "FROM messages m ", "FROM messages m NOT INDEXED ", 1)
	}
	return strings.Replace(query, "m.rowid>?5", "m.ts IN (SELECT d.ts FROM messages d WHERE d.jid=?2 AND d.rowid>?5 AND d.rowid<=?6 AND d.kind='text')", 1)
}

// This is a header hint for an already eligible text conversation. There is
// never a media row, caption, URL, sender, provider id or file in the packet.
type archivePreview struct {
	At   int64  `json:"at"`
	Mine bool   `json:"mine"`
	Kind string `json:"kind"`
}

const archiveTailQuery = `SELECT m.ts,m.mine,m.kind,
 CASE WHEN m.kind!='text' AND length(m.media) BETWEEN 1 AND ?2 THEN m.media END
 FROM messages m WHERE m.jid=?1 AND m.id!='' AND m.ts BETWEEN 1 AND 253402300799
 AND m.kind IN ('text','audio','video','photo','file','sticker')
 AND NOT EXISTS(SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)
 ORDER BY m.ts DESC,m.id DESC LIMIT 1`

func (c *snapshotChat) archiveTail(query *sql.Stmt, photos bool) error {
	group := strings.HasSuffix(c.jid, "@g.us")
	c.Group = &group
	var sec int64
	var mine bool
	var kind string
	var data []byte
	err := query.QueryRow(c.jid, maxEnvelope).Scan(&sec, &mine, &kind, &data)
	if err == sql.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	if kind == "text" || len(data) == 0 {
		return nil
	}
	m, private := decodeMedia(data)
	if private != "" || m == nil {
		return nil
	}
	info := m.GetMessageContextInfo()
	if info.GetLimitSharing().GetSharingLimited() || info.GetLimitSharingV2().GetSharingLimited() {
		return nil
	}
	if _, actual := content(m); actual != kind {
		return nil
	}
	preview := &archivePreview{At: sec * 1000, Mine: mine, Kind: "other"}
	if photos && !c.Archived && kind == "photo" && hasPhotoSource(m) {
		preview.Kind = "photo"
	}
	c.Preview = preview
	return nil
}
