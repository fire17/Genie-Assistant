package whatsapp

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"testing"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

type stickerFixture struct {
	fakeUpload
	webp      []byte
	downloads int
	during    func()
}

func (f *stickerFixture) Download(ctx context.Context, _ wa.DownloadableMessage) ([]byte, error) {
	f.downloads++
	if f.during != nil {
		f.during()
	}
	if ctx.Value(mediaBudget{}) == nil {
		return nil, invalid
	}
	return f.webp, nil
}
func stickerSetup(t *testing.T) (*session, *stickerFixture, types.JID, types.JID, *e2e.Message) {
	t.Helper()
	_, s := local(t)
	from, to := types.NewJID("101", types.DefaultUserServer), types.NewJID("205", types.GroupServer)
	if err := s.upsert(to, "Other", 5, 0, false); err != nil {
		t.Fatal(err)
	}
	// One transparent pixel produced by a blank HTML canvas.
	b, err := base64.StdEncoding.DecodeString("UklGRkAAAABXRUJQVlA4WAoAAAAQAAAAAAAAAAAAQUxQSAIAAAAAAFZQOCAYAAAAMAEAnQEqAQABAAFAJiWkAANwAP79NmgA")
	if err != nil {
		t.Fatal(err)
	}
	digest := sha256.Sum256(b)
	item := &e2e.Message{StickerMessage: &e2e.StickerMessage{DirectPath: proto.String("/original"), FileLength: proto.Uint64(uint64(len(b))), MediaKey: bytes.Repeat([]byte{8}, 32), FileSHA256: digest[:], FileEncSHA256: make([]byte, 32), Mimetype: proto.String("image/webp"), ContextInfo: &e2e.ContextInfo{Participant: proto.String(from.String())}}}
	s.handle(sample(from, "item", 10, item))
	return s, &stickerFixture{webp: b}, from, to, item
}

func TestStickerShelfAndFavorites(t *testing.T) {
	s, f, from, _, m := stickerSetup(t)
	s.handle(sample(from, "private", 18, &e2e.Message{ViewOnceMessageV2: &e2e.FutureProofMessage{Message: m}}))
	s.handle(sample(from, "newer", 12, m))
	list := func(only bool) []object {
		v, err := s.stickerAction(s.ctx, request{Op: "stickers", Flag: only}, f)
		if err != nil {
			t.Fatal(err)
		}
		return v["items"].([]object)
	}
	if rows := list(false); len(rows) != 1 || rows[0]["id"] != "newer" || rows[0]["favorite"] != false {
		t.Fatal("incorrect shelf", rows)
	}
	star := request{Op: "favoriteSticker", JID: from.String(), ID: "item", Flag: true}
	if _, err := s.stickerAction(s.ctx, star, f); err != nil {
		t.Fatal(err)
	}
	if rows := list(true); len(rows) != 1 || rows[0]["id"] != "newer" || rows[0]["favorite"] != true {
		t.Fatal("wrong favorite", rows)
	}
	star.ID = "private"
	if _, err := s.stickerAction(s.ctx, star, f); err == nil {
		t.Fatal("exposed restricted item")
	}
	if _, err := s.db.Exec("UPDATE messages SET kind='deleted' WHERE id='newer'"); err != nil {
		t.Fatal(err)
	}
	if rows := list(true); len(rows) != 1 || rows[0]["id"] != "item" {
		t.Fatal("stale reference", rows)
	}
	if _, err := s.db.Exec("INSERT INTO post_flags(jid,id,hidden) VALUES(?,'item',1)", from.String()); err != nil {
		t.Fatal(err)
	}
	if len(list(false)) > 0 || len(list(true)) > 0 || f.downloads != 0 {
		t.Fatal("hidden item or background transfer")
	}
}

func TestConfirmedStickerFreshUpload(t *testing.T) {
	s, f, from, to, item := stickerSetup(t)
	req := request{Op: "sendSticker", JID: to.String(), Before: from.String(), ID: "item"}
	if _, err := s.stickerAction(s.ctx, req, f); err == nil || f.downloads != 0 {
		t.Fatal("confirmation not required")
	}
	req.Phase = "confirmed"
	if !exactStickerApproval([]byte(`{"op":"sendSticker","jid":"205@g.us","before":"101@s.whatsapp.net","id":"item","text":"","name":"Sample","phase":"confirmed"}`), req) {
		t.Fatal("approval rejected")
	}
	altered, _ := json.Marshal(map[string]string{"Op": req.Op, "jid": req.JID, "before": req.Before, "id": req.ID, "text": "", "phase": req.Phase})
	if exactStickerApproval(altered, req) {
		t.Fatal("wrong operation case accepted")
	}
	res, err := s.stickerAction(s.ctx, req, f)
	st := f.message.GetStickerMessage()
	if err != nil || res["cached"] != true || st == nil || st.GetContextInfo() != nil || bytes.Equal(st.GetMediaKey(), item.GetStickerMessage().GetMediaKey()) || st.GetDirectPath() == "/original" || f.kind != wa.MediaImage || st.GetWidth() != 1 || !bytes.Equal(f.data, f.webp) {
		t.Fatal("bad sticker envelope", res, err)
	}
	out := messagesByID(t, s, to)
	if out["ack"]["kind"] != "sticker" {
		t.Fatal("sent sticker missing")
	}
}

func TestStickerRejectsChangedAndCorruptItem(t *testing.T) {
	s, f, from, to, _ := stickerSetup(t)
	r := request{Op: "sendSticker", JID: to.String(), Before: from.String(), ID: "item", Phase: "confirmed"}
	f.webp[len(f.webp)-1] ^= 1
	if res, _ := s.stickerAction(s.ctx, r, f); res["error"] != "format" || f.message != nil || f.data != nil {
		t.Fatal("corrupt sticker uploaded")
	}
	f.webp[len(f.webp)-1] ^= 1
	f.during = func() { s.db.Exec("UPDATE messages SET kind='deleted' WHERE id='item'") }
	if _, err := s.stickerAction(s.ctx, r, f); err == nil || f.message != nil || f.data != nil {
		t.Fatal("revoked sticker uploaded")
	}
}
