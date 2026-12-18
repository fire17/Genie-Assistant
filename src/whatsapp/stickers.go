package whatsapp

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"time"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

// Local favorites retain only a content digest. No decrypted stickers, chat
// names, message keys or network locations are persisted by the picker.
const stickerSchema = `
CREATE TABLE IF NOT EXISTS sticker_favorites(digest BLOB PRIMARY KEY,stamp INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS sticker_timeline ON messages(ts DESC,id DESC) WHERE kind='sticker';`
const stickerBytes = 1 << 20

type stickerClient interface {
	IsLoggedIn() bool
	Download(context.Context, wa.DownloadableMessage) ([]byte, error)
	Upload(context.Context, []byte, wa.MediaType) (wa.UploadResponse, error)
	SendMessage(context.Context, types.JID, *e2e.Message, ...wa.SendRequestExtra) (wa.SendResponse, error)
}

func usableSticker(st *e2e.StickerMessage) bool {
	return st != nil && !st.GetIsLottie() && st.GetFileLength() > 0 && st.GetFileLength() <= stickerBytes &&
		len(st.GetMediaKey()) == 32 && len(st.GetFileSHA256()) == 32 && len(st.GetFileEncSHA256()) == 32 &&
		len(st.GetDirectPath()) > 1 && st.GetDirectPath()[0] == '/'
}
func (s *session) stickerSource(ctx context.Context, jid, id string) (*e2e.StickerMessage, error) {
	m, err := s.storedMedia(ctx, request{JID: jid, ID: id})
	if _, kind := content(m); err != nil || kind != "sticker" || !usableSticker(m.GetStickerMessage()) {
		return nil, invalid
	}
	return m.GetStickerMessage(), nil
}
func (s *session) stickerShelf(ctx context.Context, favorites bool) (object, error) {
	// Scan newest-first. Only on explicit picker open, never during sync.
	rows, err := s.db.QueryContext(ctx, `SELECT digest FROM sticker_favorites ORDER BY stamp DESC`)
	if err != nil {
		return nil, err
	}
	order := []string{}
	starred := map[string]bool{}
	for rows.Next() {
		var digest []byte
		if err = rows.Scan(&digest); err != nil {
			rows.Close()
			return nil, err
		}
		order = append(order, string(digest))
		starred[string(digest)] = true
	}
	rows.Close()
	if rows.Err() != nil {
		return nil, rows.Err()
	}
	out := []object{}
	if favorites && len(order) == 0 {
		return object{"items": out}, nil
	}
	rows, err = s.db.QueryContext(ctx, `SELECT jid,id,media FROM messages m WHERE kind='sticker'
 AND length(media) BETWEEN 1 AND ?
 AND NOT EXISTS(SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)
 ORDER BY ts DESC,id DESC`, maxEnvelope)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	have := map[string]object{}
	for rows.Next() {
		var jid, id string
		var raw []byte
		if err = rows.Scan(&jid, &id, &raw); err != nil {
			return nil, err
		}
		m, _ := decodeMedia(raw)
		st := m.GetStickerMessage()
		if _, kind := content(m); kind != "sticker" || !usableSticker(st) {
			continue
		}
		digest := string(st.GetFileSHA256())
		if have[digest] != nil || favorites && !starred[digest] {
			continue
		}
		item := object{"jid": jid, "id": id, "favorite": starred[digest], "thumbRev": thumbnailRevision(raw)}
		have[digest] = item
		if favorites {
			if len(have) == len(order) {
				break
			}
		} else {
			out = append(out, item)
			if len(out) >= 48 {
				break
			}
		}
	}
	if favorites {
		for _, digest := range order {
			if item := have[digest]; item != nil {
				out = append(out, item)
			}
		}
	}
	return object{"items": out}, rows.Err()
}

func stickerData(st *e2e.StickerMessage, b []byte) (int, int, bool) {
	w, h := webpSize(b)
	digest := sha256.Sum256(b)
	if !usableSticker(st) || uint64(len(b)) != st.GetFileLength() || w < 1 || h < 1 || w > 512 || h > 512 ||
		uint64(binary.LittleEndian.Uint32(b[4:8]))+8 != uint64(len(b)) || !bytes.Equal(st.GetFileSHA256(), digest[:]) {
		return 0, 0, false
	}
	return w, h, string(b[12:16]) == "VP8X" && b[20]&2 != 0
}

func (s *session) stickerAction(ctx context.Context, r request, c stickerClient) (object, error) {
	if r.Op == "stickers" {
		return s.stickerShelf(ctx, r.Flag)
	}
	if r.Op == "favoriteSticker" {
		st, err := s.stickerSource(ctx, r.JID, r.ID)
		if err != nil {
			return nil, err
		}
		if r.Flag {
			_, err = s.db.ExecContext(ctx, "INSERT OR REPLACE INTO sticker_favorites VALUES(?,?)", st.GetFileSHA256(), time.Now().UnixMilli())
		} else {
			_, err = s.db.ExecContext(ctx, "DELETE FROM sticker_favorites WHERE digest=?", st.GetFileSHA256())
		}
		return object{"favorite": r.Flag}, err
	}
	if (r.Op != "sendSticker" && r.Op != "sendMadeSticker") || r.Phase != "confirmed" {
		return nil, invalid
	}
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID {
		return nil, invalid
	}
	var known int
	if s.db.QueryRowContext(ctx, "SELECT 1 FROM conversations WHERE jid=?", r.JID).Scan(&known) != nil {
		return nil, invalid
	}
	var b []byte
	w, h, animated := 512, 512, false
	check := func() bool { return ctx.Err() == nil }
	if r.Op == "sendMadeSticker" {
		b = madeSticker(r.Sticker)
		if b == nil || r.ID != "" || r.Before != "" {
			return object{"error": "format"}, nil
		}
		if !c.IsLoggedIn() {
			return object{"error": "offline"}, nil
		}
	} else {
		if r.Sticker != "" {
			return nil, invalid
		}
		st, err := s.stickerSource(ctx, r.Before, r.ID)
		if err != nil {
			return nil, invalid
		}
		if !c.IsLoggedIn() {
			return object{"error": "offline"}, nil
		}
		b, err = c.Download(withMediaLimit(ctx, stickerBytes), st)
		if err != nil {
			return object{"error": previewStatus(err)}, nil
		}
		w, h, animated = stickerData(st, b)
		if w == 0 {
			return object{"error": "format"}, nil
		}
		check = func() bool {
			now, err := s.stickerSource(ctx, r.Before, r.ID)
			return err == nil && bytes.Equal(st.GetFileSHA256(), now.GetFileSHA256())
		}
	}
	if !check() {
		return nil, invalid
	}
	// Reupload under a fresh media key. Never forward the source conversation,
	// participant metadata, quote, URL or old encryption context.
	u, err := c.Upload(ctx, b, wa.MediaImage)
	if err != nil {
		return object{"error": "transfer"}, nil
	}
	if !check() {
		return nil, invalid
	}
	st := &e2e.StickerMessage{URL: &u.URL, DirectPath: &u.DirectPath, FileLength: &u.FileLength, MediaKey: u.MediaKey,
		FileEncSHA256: u.FileEncSHA256, FileSHA256: u.FileSHA256, Mimetype: proto.String("image/webp"),
		Width: proto.Uint32(uint32(w)), Height: proto.Uint32(uint32(h)), IsAnimated: &animated}
	var quoted string
	if r.Text != "" {
		q, label, e := s.outgoing(ctx, j, request{JID: r.JID, ID: r.Text})
		if e != nil {
			return object{"error": "quote"}, nil
		}
		st.ContextInfo = q.GetExtendedTextMessage().GetContextInfo()
		quoted = label
	}
	m := &e2e.Message{StickerMessage: st}
	res, err := s.sendWithReceipts(ctx, c, j, m)
	if err != nil {
		return object{"error": "uncertain"}, nil
	}
	raw, _ := proto.Marshal(m)
	body, kind := content(m)
	err = s.save(r.JID, res.ID, res.Timestamp.Unix(), true, "", body, kind, raw, false)
	if err == nil && quoted != "" {
		err = s.saveSentQuote(r.JID, res.ID, r.Text, quoted)
	}
	s.rev.Add(1)
	return object{"id": res.ID, "at": res.Timestamp.UnixMilli(), "cached": err == nil}, nil
}

// Ensure the same recipient, sticker, and optional reply identifier were
// selected by the page, approved by the host and interpreted by Go.
func exactStickerApproval(data []byte, r request) bool {
	var wire map[string]string
	return json.Unmarshal(data, &wire) == nil && wire["op"] == r.Op && wire["sticker"] == r.Sticker && wire["id"] == r.ID && wire["jid"] == r.JID && wire["before"] == r.Before && wire["text"] == r.Text && wire["phase"] == "confirmed" && r.Phase == "confirmed"
}
