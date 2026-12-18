package whatsapp

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"image"
	"image/jpeg"
	"io"
	"testing"
	"time"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

type relayFixture struct {
	data                         []byte
	duringDownload, duringUpload func()
	sent                         *e2e.Message
	to                           types.JID
	uncertain                    bool
	downloads                    int
}

func (c *relayFixture) IsLoggedIn() bool { return true }
func (c *relayFixture) DownloadToFile(ctx context.Context, m wa.DownloadableMessage, f wa.File) error {
	if ctx.Value(mediaBudget{}) != int64(len(c.data)+32) || m.GetDirectPath() != "/original" {
		return invalid
	}
	c.downloads++
	if c.duringDownload != nil {
		c.duringDownload()
	}
	_, err := f.Write(c.data)
	return err
}
func (c *relayFixture) UploadReader(ctx context.Context, src io.Reader, enc io.ReadWriteSeeker, k wa.MediaType) (wa.UploadResponse, error) {
	if c.duringUpload != nil {
		c.duringUpload()
	}
	h := sha256.New()
	n, err := io.Copy(h, src)
	return wa.UploadResponse{URL: "new", DirectPath: "/fresh", FileLength: uint64(n), FileSHA256: h.Sum(nil), FileEncSHA256: bytes.Repeat([]byte{1}, 32), MediaKey: bytes.Repeat([]byte{2}, 32)}, err
}
func (c *relayFixture) SendMessage(ctx context.Context, to types.JID, m *e2e.Message, _ ...wa.SendRequestExtra) (wa.SendResponse, error) {
	c.sent, c.to = m, to
	if c.uncertain {
		return wa.SendResponse{}, invalid
	}
	return wa.SendResponse{ID: "sent", Timestamp: time.Unix(1234, 0)}, nil
}
func relayRequest(t *testing.T, s *session, src, dst types.JID) request {
	t.Helper()
	var raw []byte
	if err := s.db.QueryRow("SELECT media FROM messages WHERE id='item' AND jid=?", src.String()).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	return request{Op: "reviewForward", JID: dst.String(), ID: "item", Before: src.String(), Revision: thumbnailRevision(raw)}
}

func TestForwardKinds(t *testing.T) {
	for _, kind := range []string{"sticker", "audio", "voice", "video", "photo", "file"} {
		t.Run(kind, func(t *testing.T) {
			s, f, from, to, st := stickerSetup(t)
			var c relayFixture
			c.data = f.webp
			if kind != "sticker" {
				var typ wa.MediaType
				meta := request{Text: "caption"}
				switch kind {
				case "audio", "voice":
					typ = wa.MediaAudio
					c.data = append([]byte("OggS...OpusHead"), make([]byte, 9<<20)...)
					meta.MIME = "audio/ogg"
					meta.Seconds = 5600
					meta.Waveform = []byte{1, 3, 5}
				case "file":
					typ = wa.MediaDocument
					c.data = []byte("hello")
					meta.MIME = "text/plain"
					meta.Filename = "../unsafe.txt"
				case "photo":
					typ = wa.MediaImage
					var jpg bytes.Buffer
					if err := jpeg.Encode(&jpg, image.NewRGBA(image.Rect(0, 0, 20, 20)), nil); err != nil {
						t.Fatal(err)
					}
					c.data = jpg.Bytes()
					meta.MIME = "image/jpeg"
					meta.Thumbnail = append(bytes.Clone(c.data), []byte("do not forward")...)
				case "video":
					typ = wa.MediaVideo
					c.data = []byte("....ftypisom")
					meta.MIME = "video/mp4"
				}
				hash := sha256.Sum256(c.data)
				original := wa.UploadResponse{URL: "old", DirectPath: "/original", MediaKey: make([]byte, 32), FileSHA256: hash[:], FileEncSHA256: make([]byte, 32), FileLength: uint64(len(c.data))}
				hidden := &e2e.ContextInfo{Participant: proto.String("do not forward"), ForwardingScore: proto.Uint32(3)}
				m := uploadedMessage(typ, meta, original, hidden)
				if kind == "audio" {
					m.AudioMessage.PTT = proto.Bool(false)
				}
				raw, _ := proto.Marshal(m)
				_, k := content(m)
				if _, err := s.db.Exec("UPDATE messages SET kind=?,media=? WHERE id='item'", k, raw); err != nil {
					t.Fatal(err)
				}
			}
			query := relayRequest(t, s, from, to)
			snapshot, err := s.reviewForward(s.ctx, query)
			if err != nil || snapshot["jid"] != to.String() || snapshot["name"] != "Other" {
				t.Fatal(snapshot, err)
			}
			if c.downloads != 0 {
				t.Fatal("media downloaded without confirmation")
			}
			requestID := snapshot["id"].(string)
			r := request{Op: "forwardMedia", ID: requestID}
			if _, err = s.forwardMedia(s.ctx, r, &c); err == nil || c.downloads != 0 {
				t.Fatal("confirmation bypass")
			}
			r.Phase = "confirmed"
			res, err := s.forwardMedia(s.ctx, r, &c)
			if err != nil || res["cached"] != true || c.to != to || c.sent == nil {
				t.Fatal(err, res)
			}
			if _, err = s.forwardMedia(s.ctx, r, &c); err == nil || c.downloads != 1 {
				t.Fatal("replay")
			}
			raw, _ := proto.Marshal(c.sent)
			if bytes.Contains(raw, []byte("do not forward")) || bytes.Contains(raw, []byte("/original")) || !bytes.Contains(raw, []byte("/fresh")) {
				t.Fatal("source metadata survived")
			}
			var info *e2e.ContextInfo
			switch kind {
			case "photo":
				info = c.sent.GetImageMessage().GetContextInfo()
				if c.sent.GetImageMessage().GetCaption() != "caption" || len(c.sent.GetImageMessage().GetJPEGThumbnail()) == 0 {
					t.Fatal("photo")
				}
			case "video":
				info = c.sent.GetVideoMessage().GetContextInfo()
			case "audio", "voice":
				a := c.sent.GetAudioMessage()
				info = a.GetContextInfo()
				if a.GetSeconds() != 5600 || a.GetPTT() != (kind == "voice") || len(a.GetWaveform()) != 3 {
					t.Fatal("voice metadata")
				}
			case "file":
				info = c.sent.GetDocumentMessage().GetContextInfo()
				if c.sent.GetDocumentMessage().GetFileName() != "document.txt" {
					t.Fatal("unsafe name")
				}
			case "sticker":
				info = c.sent.GetStickerMessage().GetContextInfo()
				if bytes.Equal(c.sent.GetStickerMessage().GetMediaKey(), st.GetStickerMessage().GetMediaKey()) {
					t.Fatal("old key")
				}
			}
			if !info.GetIsForwarded() || info.GetParticipant() != "" || info.GetForwardingScore() < 1 {
				t.Fatal("bad forwarding context")
			}
		})
	}
}
func TestForwardPrivacy(t *testing.T) {
	for _, mode := range []string{"private", "changed", "hidden", "revoked", "revision", "expired", "ambiguous", "invalidRecipient", "uncertain", "tamper"} {
		t.Run(mode, func(t *testing.T) {
			s, f, from, to, m := stickerSetup(t)
			c := &relayFixture{data: f.webp}
			query := relayRequest(t, s, from, to)
			update := func(sql string, args ...any) {
				if _, err := s.db.Exec(sql, args...); err != nil {
					t.Fatal(err)
				}
			}
			switch mode {
			case "invalidRecipient":
				query.JID = "fake@lid"
			case "revision":
				query.Revision = "stale"
			case "private":
				raw, _ := proto.Marshal(&e2e.Message{ViewOnceMessage: &e2e.FutureProofMessage{Message: m}})
				update("UPDATE messages SET media=?", raw)
				query.Revision = thumbnailRevision(raw)
			case "hidden":
				update("INSERT INTO post_flags(jid,id,hidden) VALUES(?,?,1)", query.Before, query.ID)
			}
			snapshot, err := s.reviewForward(s.ctx, query)
			switch mode {
			case "invalidRecipient", "revision", "private", "hidden":
				if err == nil {
					t.Fatal("restricted review")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			r := request{Op: "forwardMedia", ID: snapshot["id"].(string), Phase: "confirmed"}
			switch mode {
			case "changed":
				c.duringDownload = func() { update("UPDATE conversations SET name='different' WHERE jid=?", query.JID) }
			case "revoked":
				c.duringUpload = func() { update("UPDATE messages SET kind='deleted',media=NULL WHERE id='item'") }
			case "expired":
				s.forward.pending.expires = time.Now().Add(-time.Minute)
			case "uncertain":
				c.uncertain = true
			case "tamper":
				c.data[22] ^= 1
			case "ambiguous":
				b, _ := json.Marshal(map[string]string{"op": r.Op, "id": r.ID, "phase": "confirmed", "jid": query.JID})
				if exactForwardApproval(b, r) {
					t.Fatal("extra unapproved fields")
				}
				return
			}
			result, _ := s.forwardMedia(s.ctx, r, c)
			if mode == "uncertain" {
				if result["error"] != "uncertain" {
					t.Fatal(result)
				}
				if _, err = s.forwardMedia(s.ctx, r, c); err == nil || c.downloads != 1 {
					t.Fatal("uncertain replay")
				}
				return
			}
			if c.sent != nil {
				t.Fatal("unsafe send")
			}
		})
	}
}
