package whatsapp

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"

	wa "github.com/polymorfa/hypermeow"
)

// A synthetic blue square on a transparent 512px Chromium canvas.
const squareSticker = "UklGRngEAABXRUJQVlA4WAoAAAAwAAAA/wEA/wEASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZBTFBIJQAAAAEPMP8REUJt2zaM/386e9bGiP5PQPifg6sh//Ef//HfhON/8QUAVlA4IFwCAADQQwCdASoAAgACPiEQhUKhoQiIDAECWlu4XdhH8gfwD8gCk4gRbXYVfeaoemuwq+81Q9NdhV95qh6a7Cr7zVD012FX3mqHprsKvvNUPTXYVfeaoemuwq+81Q9NdhV95qh6a7Cr7zVD012FX3mqHprsKvvNUPTXYVfeaoemuwq+81Q9NdhV95qh6a6yScBdlVxXFcVxXFcVxXFcVxXFcVxXFWkkfK1rsKvvMvXuuwq+81Q8rLRhV95qh5WWjCr7zVD001+ZHdUPTXWbIs1Q9NdhV8KWs612FX3jTFKKYVfeaobhgpV95qh6VDBSr7zVD01wfyeD0PTXYK/k8Hoemuwq05MW12FX3mXr3XYVfeaoeVlowq+81Q8rLRhV95qh6aa/MjuqHprrNkWaoemuwq+FLWda7Cr7xpilFMKvvNUNwwUq+81Q9KhgpV95qh6a4P5PB6HprsFfyeD0PTXYVacmLa7Cr7zL17rsKvvNUPKy0YVfeaoeVlowq+81Q9NNfmR3VD011myLNUPTXYVfClrOtdhV940xSimFX3mqG4YKVfeaoelIX5QwN63ret63ret63ret63ret63ret3dFeQUzCr7zVD012FX3mqHprsKvvNUPTXYVfeaoemuwq+81Q9NdhV95qh6a7Cr7zVD012FX3mqHprsKvvNUPTXYVfeaoemuwq+81Q9NdhV95qh6a7Cr7zVD012FX3mqHprsKvvNUPTXYUgAAD+//q/QAAAAAADL/KqgjS1DaT3TYjPAAAAAAAAAAAAAAAAAHrpsRnn3po+zwAAAAAAAAAA"

func TestMadeSticker(t *testing.T) {
	s, client, _, to, _ := stickerSetup(t)
	r := request{Op: "sendMadeSticker", JID: to.String(), Sticker: squareSticker}
	if _, err := s.stickerAction(s.ctx, r, client); err == nil || client.data != nil {
		t.Fatal("no approval")
	}
	r.Phase = "confirmed"
	wire, _ := json.Marshal(map[string]string{"op": r.Op, "jid": r.JID, "sticker": r.Sticker, "text": "", "phase": r.Phase})
	if !exactStickerApproval(wire, r) {
		t.Fatal("approved sticker rejected")
	}
	for _, wrong := range []string{"jid", "sticker", "op", "phase"} {
		if exactStickerApproval(bytes.Replace(wire, []byte("\""+wrong+"\""), []byte("\""+strings.ToUpper(wrong)+"\""), 1), r) {
			t.Fatal("accepted altered " + wrong)
		}
	}
	old := r.JID
	r.JID = "999@g.us"
	if _, err := s.stickerAction(s.ctx, r, client); err == nil || client.data != nil {
		t.Fatal("unknown recipient")
	}
	r.JID = old
	result, err := s.stickerAction(s.ctx, r, client)
	output := client.message.GetStickerMessage()
	if err != nil || result["cached"] != true || client.downloads != 0 || client.kind != wa.MediaImage || !bytes.Equal(client.data, madeSticker(squareSticker)) ||
		output.GetIsAnimated() || output.GetWidth() != 512 || output.GetHeight() != 512 || output.GetMimetype() != "image/webp" ||
		messagesByID(t, s, to)["ack"]["kind"] != "sticker" {
		t.Fatal("invalid sticker send")
	}
}

func TestMadeStickerBoundaries(t *testing.T) {
	s, client, _, to, _ := stickerSetup(t)
	b := madeSticker(squareSticker)
	if b == nil {
		t.Fatal("fixture")
	}
	changed := func(pos int, v byte) []byte {
		p := bytes.Clone(b)
		p[pos] = v
		return p
	}
	vp := bytes.LastIndex(b, []byte("VP8 "))
	for _, bad := range [][]byte{nil, b[:28], append(bytes.Clone(b), 0), changed(20, 0x32), changed(30, 'X'), changed(16, 0xff),
		changed(vp+14, 0xff), changed(25, 0), bytes.Repeat([]byte{'x'}, madeStickerLimit+1)} {
		r := request{Op: "sendMadeSticker", JID: to.String(), Sticker: base64.StdEncoding.EncodeToString(bad), Phase: "confirmed"}
		if result, _ := s.stickerAction(s.ctx, r, client); result["error"] != "format" || client.data != nil || client.downloads != 0 {
			t.Fatal("invalid sticker uploaded")
		}
	}
}
