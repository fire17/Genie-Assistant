package whatsapp

import (
	"bytes"
	"image"
	"image/color/palette"
	"image/gif"
	"testing"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"google.golang.org/protobuf/proto"
)

func TestMotionPreviews(t *testing.T) {
	clip := &e2e.Message{VideoMessage: &e2e.VideoMessage{GifPlayback: proto.Bool(true)}}
	row := object{}
	mediaFields(clip, row)
	if label, kind := content(clip); label != "GIF" || kind != "video" || row["gif"] != true {
		t.Fatal("GIF sent as video lost playback flag")
	}
	clip.VideoMessage.GifPlayback = proto.Bool(false)
	row = object{}
	mediaFields(clip, row)
	if row["gif"] != nil {
		t.Fatal("ordinary clip looped")
	}
	key := make([]byte, 32)
	item := &e2e.Message{StickerMessage: &e2e.StickerMessage{
		DirectPath: proto.String("/sticker"), IsAnimated: proto.Bool(true), MediaKey: key, FileSHA256: key, FileEncSHA256: key,
		FileLength: proto.Uint64(128), PngThumbnail: syntheticAvatar(t, 512),
	}}
	provider := &previewFixture{}
	if out := makePreview(t.Context(), provider, item); out["animated"] != true || out["upgrade"] != "detail" || len(provider.trace) > 0 {
		t.Fatal("missing animated original")
	}
	item.StickerMessage.IsLottie = proto.Bool(true)
	if out := makePreview(t.Context(), provider, item); out["animated"] != nil || out["upgrade"] != nil {
		t.Fatal("unsupported animation")
	}
}

func TestGIFDocumentPoster(t *testing.T) {
	var buf bytes.Buffer
	first := image.NewPaletted(image.Rect(0, 0, 120, 64), palette.WebSafe)
	if err := gif.EncodeAll(&buf, &gif.GIF{Image: []*image.Paletted{first, first}, Delay: []int{10, 10}}); err != nil {
		t.Fatal(err)
	}
	file := fixtureDocument(buf.Bytes())
	file.DocumentMessage.Mimetype = proto.String("image/gif")
	file.DocumentMessage.FileName = proto.String("animation.gif")
	client := &previewFixture{photo: buf.Bytes()}
	result := makePreview(t.Context(), client, file)
	if result["mime"] != "image/jpeg" || result["previewWidth"] != 120 || result["previewHeight"] != 64 || result["docThumb"] != true {
		t.Fatal("no static poster")
	}
	file.DocumentMessage.FileLength = proto.Uint64(detailLimit + 1)
	if makePreview(t.Context(), client, file)["docThumb"] != false || len(client.trace) != 1 {
		t.Fatal("large GIF fetched")
	}
	data := bytes.Clone(buf.Bytes())
	data[6], data[7] = 255, 255
	if photoPreview(data) != nil {
		t.Fatal("oversize GIF canvas")
	}
}
