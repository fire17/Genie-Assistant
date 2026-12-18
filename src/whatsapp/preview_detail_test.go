package whatsapp

import (
	"bytes"
	"image"
	"image/jpeg"
	"image/png"
	"testing"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

func TestProgressivePreview(t *testing.T) {
	ctx := t.Context()
	key := make([]byte, 32)
	tiny, big := syntheticAvatar(t, 48), syntheticAvatar(t, 512)
	photo := &e2e.ImageMessage{DirectPath: proto.String("/image"), FileLength: proto.Uint64(uint64(len(big))), MediaKey: key, FileSHA256: key, FileEncSHA256: key,
		JPEGThumbnail: tiny, ThumbnailDirectPath: proto.String("/thumbnail"), ThumbnailSHA256: key, ThumbnailEncSHA256: key}
	m := &e2e.Message{ImageMessage: photo}
	c := &previewFixture{photo: big, thumbnail: tiny}
	if out := makePreview(ctx, c, m); out["source"] != "embedded" || out["previewWidth"] != 48 || out["upgrade"] != "detail" || len(c.trace) != 0 {
		t.Fatal("placeholder blocked on network")
	}
	if out := previewPhase(ctx, c, m, "detail"); out["source"] != "photo" || out["previewHeight"] != 512 || out["upgrade"] != nil || len(c.trace) != 1 || c.trace[0] != "photo" {
		t.Fatal("duplicate downloads", c.trace)
	}
	photo.JPEGThumbnail = nil
	c.trace = nil
	if out := makePreview(ctx, c, m); out["upgrade"] != "original" || out["source"] != "thumbnail" {
		t.Fatal("tiny remote not eligible")
	}
	if out := previewPhase(ctx, c, m, "original"); out["source"] != "photo" || len(c.trace) != 2 || c.trace[1] != "photo" {
		t.Fatal("retried remote thumbnail", c.trace)
	}
	c.trace = nil
	photo.FileLength = proto.Uint64(detailLimit + 1)
	photo.JPEGThumbnail = tiny
	c.thumbnail = big
	if out := previewPhase(ctx, c, m, "detail"); out["source"] != "thumbnail" || len(c.trace) != 1 || c.trace[0] != "thumbnail-image" {
		t.Fatal("downloaded large original", c.trace)
	}
	photo.ThumbnailDirectPath = nil
	if out := makePreview(ctx, c, m); out["upgrade"] != nil {
		t.Fatal("large file upgrade offered")
	}
	if out := previewPhase(ctx, c, m, "original"); out["bytes"] != nil || len(c.trace) != 1 {
		t.Fatal("forced oversized upgrade")
	}
	photo.FileLength = proto.Uint64(1024)
	c.offline = true
	if out := makePreview(ctx, c, m); out["upgrade"] != nil || !bytes.Equal(out["bytes"].([]byte), tiny) || len(c.trace) != 1 {
		t.Fatal("lost offline placeholder")
	}
	c.offline = false
	photo.JPEGThumbnail = big
	if out := makePreview(ctx, c, m); out["upgrade"] != nil {
		t.Fatal("sufficient preview downloaded again")
	}
	better, _ := proto.Marshal(m)
	photo.JPEGThumbnail = tiny
	prior, _ := proto.Marshal(m)
	if !improvesPreview(prior, better) || improvesPreview(better, prior) {
		t.Fatal("history lost higher resolution")
	}
}

func TestPreviewOtherFormats(t *testing.T) {
	ctx := t.Context()
	key := make([]byte, 32)
	tiny, big := syntheticAvatar(t, 64), syntheticAvatar(t, 480)
	c := &previewFixture{photo: big, thumbnail: big}
	video := &e2e.Message{VideoMessage: &e2e.VideoMessage{JPEGThumbnail: tiny, DirectPath: proto.String("/video"), MediaKey: key, FileLength: proto.Uint64(2048),
		ThumbnailDirectPath: proto.String("/thumbnail"), ThumbnailSHA256: key, ThumbnailEncSHA256: key}}
	if out := makePreview(ctx, c, video); out["upgrade"] != "detail" {
		t.Fatal("video quality")
	}
	if out := previewPhase(ctx, c, video, "detail"); out["source"] != "thumbnail" || out["canFrame"] != nil || len(c.trace) != 1 || c.trace[0] != "thumbnail-video" {
		t.Fatal("video downloaded", c.trace)
	}
	sticker := &e2e.Message{StickerMessage: &e2e.StickerMessage{PngThumbnail: tiny, DirectPath: proto.String("/sticker"), MediaKey: key, FileSHA256: key, FileEncSHA256: key, FileLength: proto.Uint64(2048)}}
	if out := makePreview(ctx, c, sticker); out["upgrade"] != "detail" {
		t.Fatal("sticker quality")
	}
	sticker.StickerMessage.IsLottie = proto.Bool(true)
	if out := makePreview(ctx, c, sticker); out["upgrade"] != nil {
		t.Fatal("Lottie upgraded")
	}
	d := &e2e.DocumentMessage{FileName: proto.String("photo.jpg"), Mimetype: proto.String(binaryMIME), DirectPath: proto.String("/img"), MediaKey: key, FileSHA256: key, FileEncSHA256: key, FileLength: proto.Uint64(uint64(len(big)))}
	file := &e2e.Message{DocumentMessage: d}
	if out := makePreview(ctx, c, file); out["docThumb"] != true || out["source"] != "photo" || len(c.trace) != 2 {
		t.Fatal("small image file not previewed")
	}
	d.FileLength = proto.Uint64(detailLimit + 1)
	if out := makePreview(ctx, c, file); out["docThumb"] != false || len(c.trace) != 2 {
		t.Fatal("large file automatically fetched")
	}
	d.FileLength = proto.Uint64(100)
	d.FileName = proto.String("document.pdf")
	if out := makePreview(ctx, c, file); out["docThumb"] != false || len(c.trace) != 2 {
		t.Fatal("unrelated document downloaded")
	}
}

func TestPreviewResizingLimits(t *testing.T) {
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewGray(image.Rect(0, 0, 4032, 3024)), nil); err != nil {
		t.Fatal(err)
	}
	if mime, w, h := previewInfo(photoPreview(buf.Bytes())); mime != "image/jpeg" || w != 640 || h != 480 {
		t.Fatal("12 MP camera", mime, w, h)
	}
	buf.Reset()
	if err := png.Encode(&buf, image.NewGray(image.Rect(0, 0, 1080, 2160))); err != nil {
		t.Fatal(err)
	}
	if mime, w, h := previewInfo(photoPreview(buf.Bytes())); mime != "image/jpeg" || w != 320 || h != 640 {
		t.Fatal("portrait PNG", mime, w, h)
	}
	if b := photoPreview(make([]byte, maxPhotoBytes+1)); b != nil {
		t.Fatal("oversize")
	}
}

func TestPreviewUpgradeBoundToRevision(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("42", types.DefaultUserServer)
	m := &e2e.Message{ImageMessage: &e2e.ImageMessage{JPEGThumbnail: syntheticAvatar(t, 36)}}
	s.handle(sample(j, "item", 100, m))
	r := request{JID: j.String(), ID: "item", Op: "preview", Phase: "detail"}
	for _, v := range []string{"", "stale"} {
		r.Before = v
		if _, err := s.preview(t.Context(), r); err == nil {
			t.Fatal("accepted missing or stale revision")
		}
	}
	r.Before = messagesByID(t, s, j)["item"]["thumbRev"].(string)
	if _, err := s.preview(t.Context(), r); err != nil {
		t.Fatal(err)
	}
	s.revoke(j.String(), "item", 110)
	if _, err := s.preview(t.Context(), r); err == nil {
		t.Fatal("revoked media returned")
	}
}
