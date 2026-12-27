package whatsapp

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"image"
	"image/jpeg"
	"io"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
)

type macPhotoQuery struct {
	id, chat, photo string
	version, ttl    int
}

func decodeMacQuery(body []byte, fields map[string]any) bool {
	if len(body) > 1024 || !utf8.Valid(body) {
		return false
	}
	d := json.NewDecoder(bytes.NewReader(body))
	if v, err := d.Token(); err != nil || v != json.Delim('{') {
		return false
	}
	for d.More() {
		key, err := d.Token()
		name, ok := key.(string)
		if !ok || err != nil || fields[name] == nil {
			return false
		}
		var raw json.RawMessage
		if d.Decode(&raw) != nil || bytes.Equal(raw, []byte("null")) || json.Unmarshal(raw, fields[name]) != nil {
			return false
		}
		delete(fields, name)
	}
	if v, err := d.Token(); len(fields) != 0 || err != nil || v != json.Delim('}') {
		return false
	}
	_, err := d.Token()
	return err == io.EOF
}

func parseMacPhotoQuery(body []byte) (macPhotoQuery, bool) {
	var p macPhotoQuery
	if !decodeMacQuery(body, map[string]any{"v": &p.version, "id": &p.id, "chat": &p.chat, "photo": &p.photo, "ttlMs": &p.ttl}) {
		return p, false
	}
	valid := p.version == 1 && p.ttl <= 30000 || p.version == 2 && p.ttl <= int(MacClipDeadline.Milliseconds()) && p.photo != ""
	return p, valid && p.ttl > 0 && snapshotGrant.MatchString(p.id) && archiveKey.MatchString(p.chat) && (p.photo == "" || archiveKey.MatchString(p.photo))
}

// Native-only entry. The Android host gates calls on the separate photo
// choice for the specific device. Neither this probe nor a list wakes WA.
func (e *Engine) MacPhoto(input []byte) []byte {
	s := e.current.Load()
	if s == nil || s.client == nil || s.db == nil {
		return nil
	}
	return e.macPhoto(s, s.client, input)
}

// MacMedia is called only by the separately granted Android media channel.
// A legacy photo grant cannot select a different class of attachment.
func (e *Engine) MacMedia(input []byte) []byte {
	s := e.current.Load()
	if s == nil || s.client == nil || s.db == nil {
		return nil
	}
	return e.macPreview(s, s.client, input, true)
}

func (s *session) photoAccount(c previewProvider) (string, <-chan struct{}) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ctx.Err() != nil || s.phase != "online" || !c.IsLoggedIn() {
		return "", nil
	}
	owner, _ := s.friendAccount()
	return owner, s.pairChanged
}

func (e *Engine) macPhoto(s *session, c previewProvider, input []byte) []byte {
	return e.macPreview(s, c, input, false)
}
func (e *Engine) macPreview(s *session, c previewProvider, input []byte, media bool) []byte {
	start := time.Now()
	owner, sessionID := s.photoAccount(c)
	if len(input) == 0 {
		return []byte(owner)
	}
	if len(input) > 1200 {
		return nil
	}
	head, body, ok := bytes.Cut(input, []byte{'\n'})
	// owner/binding/elapsed/offset, including a five-digit age and eight-digit offset.
	if !ok || len(head) > 144 {
		return nil
	}
	parts := strings.Split(string(head), "/")
	q, ok := parseMacPhotoQuery(body)
	var rooms []string
	if !ok && media && len(parts) == 3 {
		q, rooms, ok = parseMacPortraitQuery(body)
	}
	if !ok || (q.version == 1 && len(parts) != 3) || (q.version == 2 && (!media || len(parts) != 4)) || !archiveKey.MatchString(parts[1]) {
		return nil
	}
	fail := []byte(q.id + "\nfailed\n")
	if q.version == 2 && parts[3] == "end" {
		e.macClips.close(parts[0], parts[1], q)
		return nil
	}
	age, err := strconv.Atoi(parts[2])
	if err != nil || (q.version == 3 && strconv.Itoa(age) != parts[2]) || age < 0 || age >= q.ttl || owner == "" || parts[0] != owner || sessionID == nil || e.current.Load() != s {
		return fail
	}
	ctx, cancel := context.WithDeadline(s.ctx, start.Add(time.Duration(q.ttl-age)*time.Millisecond))
	defer cancel()
	privacy := s.privacyRev.Load()
	current := func() bool {
		account, live := s.photoAccount(c)
		return ctx.Err() == nil && account == owner && live == sessionID && privacy == s.privacyRev.Load() && e.current.Load() == s
	}
	if q.version == 3 {
		data := s.macPortraits(ctx, owner, parts[1], rooms, current, s.fetchAvatar)
		if data == nil || !current() {
			return fail
		}
		return append([]byte(q.id+"\nportraits\n"), data...)
	}
	list, selected, err := s.macPhotoRows(ctx, owner, parts[1], q, media)
	if err != nil || !current() {
		return fail
	}
	if q.photo == "" {
		data, _ := json.Marshal(list)
		for len(data) > 8192 && len(list) > 0 {
			list = list[:len(list)-1]
			data, _ = json.Marshal(list)
		}
		return append([]byte(q.id+"\nindex\n"), data...)
	}
	if selected == nil {
		return fail
	}
	if q.version == 2 {
		offset, err := strconv.Atoi(parts[3])
		if err != nil || offset < 0 || offset >= MacClipLimit || offset%MacClipPart != 0 || selected.GetImageMessage() != nil {
			return fail
		}
		return e.macClips.next(ctx, c, selected, macClipKey{owner, parts[1], q, sessionID, privacy}, offset, func() bool {
			// Each part has just been re-resolved. Only the first call also
			// waits for provider I/O and must recheck its selection after it.
			if offset != 0 {
				return current()
			}
			if !current() {
				return false
			}
			_, still, err := s.macPhotoRows(ctx, owner, parts[1], q, true)
			return err == nil && still != nil && current()
		})
	}
	var data []byte
	kind := "image"
	if media && selected.GetImageMessage() == nil {
		data, kind = selectedClip(ctx, c, selected, false)
	} else {
		data = selectedJPEG(ctx, c, selected)
	}
	if len(data) == 0 || !current() {
		return fail
	}
	// Never forward a stale selection. Re-resolve from the same completed
	// export after I/O, including the exact media fingerprint and hide flags.
	if _, still, err := s.macPhotoRows(ctx, owner, parts[1], q, media); err != nil || still == nil || !current() {
		return fail
	}
	return append([]byte(q.id+"\n"+kind+"\n"), data...)
}

// Resolve opaque IDs only within a current, already exported phone archive.
// The whole visible set takes one pass, without retaining a reverse index.
func macEligibleRooms(tx *sql.Tx, owner, binding string, ids []string) (map[string]string, error) {
	var raw []byte
	var a archiveState
	// A positive floor only follows a completed generation. Continue during
	// same-binding appends, but never while rebuilding or stale.
	if tx.QueryRow("SELECT state FROM mac_archive_cursor WHERE id=1 AND stale=0").Scan(&raw) != nil ||
		json.Unmarshal(raw, &a) != nil || (!a.Next.Done && a.Floor <= 0) || a.Binding != binding {
		return nil, invalid
	}
	chats, err := tx.Query("SELECT c.jid FROM mac_archive_known k JOIN conversations c ON c.rowid=k.source WHERE k.at>0 AND c.archived=0")
	if err != nil {
		return nil, err
	}
	defer chats.Close()
	wanted := make(map[string]bool, len(ids))
	for _, id := range ids {
		wanted[id] = true
	}
	found := make(map[string]string, len(ids))
	for chats.Next() {
		var jid string
		if chats.Scan(&jid) != nil {
			return nil, invalid
		}
		id := snapshotID("wa:" + owner + ":" + jid)
		if wanted[id] && snapshotJID.MatchString(jid) {
			found[id] = jid
			if len(found) == len(wanted) {
				break
			}
		}
	}
	if chats.Err() != nil || chats.Close() != nil {
		return nil, invalid
	}
	return found, nil
}

// The Mac receives no raw JIDs, captions, media keys, URLs or provider IDs.
// The identifier binds the selected image to this grant and envelope.
func (s *session) macPhotoRows(ctx context.Context, owner, binding string, q macPhotoQuery, media bool) ([]object, *e2e.Message, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback()
	eligible, err := macEligibleRooms(tx, owner, binding, []string{q.chat})
	address := eligible[q.chat]
	if err != nil || address == "" {
		return nil, nil, invalid
	}
	rows, err := tx.Query(`SELECT id,ts,mine,media,kind FROM messages m WHERE m.jid=? AND (m.kind='photo' OR (? AND m.kind IN ('audio','video'))) AND length(m.media) BETWEEN 1 AND ?
        AND ts BETWEEN 1 AND 253402300799 AND NOT EXISTS(SELECT 1 FROM post_flags p WHERE p.jid=m.jid AND p.id=m.id AND p.hidden=1)
        ORDER BY ts DESC,id DESC LIMIT 30`, address, media, maxEnvelope)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	list := make([]object, 0, 30)
	for rows.Next() {
		var id, rowKind string
		var ts int64
		var mine bool
		var data []byte
		if rows.Scan(&id, &ts, &mine, &data, &rowKind) != nil {
			return nil, nil, invalid
		}
		m, private := decodeMedia(data)
		info := m.GetMessageContextInfo()
		if private != "" || id == "" || m == nil || m.GetImageMessage().GetViewOnce() ||
			info.GetLimitSharing().GetSharingLimited() || info.GetLimitSharingV2().GetSharingLimited() {
			continue
		}
		item := object{"at": ts * 1000, "mine": mine}
		domain := "photo"
		if media {
			item["post"] = snapshotID(q.chat + ":" + id)
			domain = "media:" + rowKind
		}
		if rowKind == "photo" {
			if m.GetImageMessage() == nil || !hasPhotoSource(m) {
				continue
			}
			if media {
				item["kind"] = "photo"
			}
		} else {
			clip, kind, _, seconds := macClipSource(m)
			if !media || clip == nil || m.GetImageMessage() != nil || rowKind != kind && !(rowKind == "audio" && kind == "voice") {
				continue
			}
			item["kind"], item["size"], item["seconds"] = kind, clip.GetFileLength(), seconds
		}
		opaque := snapshotID(domain + ":" + binding + ":" + q.chat + ":" + id + ":" + snapshotID(string(data)))
		if q.photo == opaque {
			return nil, m, nil
		}
		if q.photo == "" {
			item["id"] = opaque
			list = append(list, item)
		}
	}
	return list, nil, rows.Err()
}

func photoOriginal(m *e2e.Message) playbackMedia {
	src, kind := playbackSource(m, "openVisual")
	if (kind == "image/jpeg" || kind == "image/png") && src.GetFileLength() > 0 && src.GetFileLength() <= maxPhotoBytes {
		return src
	}
	return nil
}

func hasPhotoSource(m *e2e.Message) bool {
	i := m.GetImageMessage()
	return photoOriginal(m) != nil || hasRemoteThumbnail(i) || previewMIME(i.GetJPEGThumbnail()) != ""
}

func selectedJPEG(ctx context.Context, c previewProvider, m *e2e.Message) []byte {
	media, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	if original := photoOriginal(m); original != nil {
		if raw, err := c.Download(withMediaLimit(media, maxPhotoBytes), original); err == nil {
			if data := cleanPhotoJPEG(ctx, raw); data != nil {
				return data
			}
		}
	}
	if hasRemoteThumbnail(m.GetImageMessage()) && media.Err() == nil {
		if raw, err := remoteThumbnail(media, c, m); err == nil {
			if data := cleanPhotoJPEG(ctx, raw); data != nil {
				return data
			}
		}
	}
	return cleanPhotoJPEG(ctx, m.GetImageMessage().GetJPEGThumbnail())
}

// Always re-encode to drop EXIF, comments and trailing bytes. Keep ordinary
// images at their original resolution. Larger ones use the bounded preview.
func cleanPhotoJPEG(ctx context.Context, raw []byte) []byte {
	if len(raw) == 0 || len(raw) > maxPhotoBytes || ctx.Err() != nil {
		return nil
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || (format != "jpeg" && format != "png") || cfg.Width <= 0 || cfg.Height <= 0 {
		return nil
	}
	if cfg.Width > 2560 || cfg.Height > 2560 {
		return photoPreview(raw)
	}
	select {
	case resizing <- struct{}{}:
		defer func() { <-resizing }()
	case <-ctx.Done():
		return nil
	}
	src, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil
	}
	var out bytes.Buffer
	for _, q := range []int{90, 76, 58} {
		if ctx.Err() != nil {
			return nil
		}
		out.Reset()
		if jpeg.Encode(&out, src, &jpeg.Options{Quality: q}) == nil && out.Len() <= 2<<20 {
			return out.Bytes()
		}
	}
	return nil
}
