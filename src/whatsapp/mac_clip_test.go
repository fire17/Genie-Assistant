package whatsapp

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"testing"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"google.golang.org/protobuf/proto"
)

func (f *phonePhotoFixture) clipQuery(id, expect string) []byte {
	f.Helper()
	packet, _ := json.Marshal(object{"v": 1, "id": f.nonce, "chat": f.chat, "photo": id, "ttlMs": 30000})
	out := f.e.macPreview(f.s, f, append([]byte(f.owner+"/"+f.binding+"/50\n"), packet...), true)
	prefix := []byte(f.nonce + "\n" + expect + "\n")
	if !bytes.HasPrefix(out, prefix) {
		f.Fatal("expected result", expect)
	}
	return out[len(prefix):]
}

func clipBox(kind string, body []byte) []byte {
	hdr := make([]byte, 8)
	binary.BigEndian.PutUint32(hdr, uint32(len(body)+8))
	copy(hdr[4:], kind)
	return append(hdr, body...)
}
func syntheticMP4(handler string) []byte {
	h := clipBox("hdlr", append(make([]byte, 8), handler...))
	return bytes.Join([][]byte{clipBox("ftyp", []byte("isom0000")), clipBox("moov", clipBox("trak", clipBox("mdia", h))), clipBox("mdat", []byte("synthetic"))}, nil)
}
func syntheticOpus() []byte {
	raw := make([]byte, 47)
	copy(raw, "OggS")
	raw[5], raw[26], raw[27] = 2, 1, 19
	copy(raw[28:], "OpusHead")
	raw[36], raw[37] = 1, 1
	return raw
}

func (f *phonePhotoFixture) clipRow(id, kind string, data []byte, restricted bool) {
	f.Helper()
	sum := sha256.Sum256(data)
	length := uint64(len(data))
	if id == "large" {
		length = 1 + maxPhoneClip
	}
	var m e2e.Message
	row := kind
	if kind == "video" {
		m.VideoMessage = &e2e.VideoMessage{Mimetype: proto.String("video/mp4"), MediaKey: make([]byte, 32), FileSHA256: sum[:], FileEncSHA256: make([]byte, 32), FileLength: &length, DirectPath: proto.String("/private"), Seconds: proto.Uint32(5), ViewOnce: proto.Bool(restricted), Caption: proto.String("Private caption")}
	} else {
		mime := "audio/mp4"
		if kind == "voice" {
			mime = "audio/ogg;codecs=opus"
		}
		m.AudioMessage = &e2e.AudioMessage{Mimetype: &mime, PTT: proto.Bool(kind == "voice"), MediaKey: make([]byte, 32), FileSHA256: sum[:], FileEncSHA256: make([]byte, 32), FileLength: &length, DirectPath: proto.String("/private"), Seconds: proto.Uint32(5), ViewOnce: proto.Bool(restricted)}
		row = "audio"
	}
	packet, err := proto.Marshal(&m)
	if err != nil {
		f.Fatal(err)
	}
	if err = f.s.save(photoTestJID, id, 150, false, "", "Private", row, packet, false); err != nil {
		f.Fatal(err)
	}
}

func TestMacMediaQuery(t *testing.T) {
	for _, kind := range []string{"voice", "audio", "video"} {
		t.Run(kind, func(t *testing.T) {
			f := photoSetup(t)
			data := map[string][]byte{"voice": syntheticOpus(), "audio": syntheticMP4("soun"), "video": syntheticMP4("vide")}[kind]
			f.clipRow("wanted", kind, data, false)
			f.clipRow("private", kind, data, true)
			f.clipRow("large", kind, data, false)
			f.clipRow("hidden", kind, data, false)
			f.change("INSERT INTO post_flags(jid,id,hidden) VALUES(?,'hidden',1)", photoTestJID)
			f.archive()
			f.index(0)
			index := f.clipQuery("", "index")
			var rows []struct {
				ID, Kind, Post string
				Seconds, Size  int
			}
			if json.Unmarshal(index, &rows) != nil || len(rows) != 2 || len(f.trace) != 0 || bytes.Contains(index, []byte("Private")) || bytes.Contains(index, []byte("wanted")) {
				t.Fatal("index leaked, incomplete or downloaded")
			}
			item := rows[0]
			if item.Kind != kind || item.Post != snapshotID(f.chat+":wanted") || item.Size != len(data) || item.Seconds != 5 {
				t.Fatal("incorrect clip metadata")
			}
			f.query(item.ID, "failed")
			f.clipQuery(rows[1].ID, "failed")
			if len(f.trace) != 0 {
				t.Fatal("legacy or oversize requested a clip")
			}
			f.photo = data
			if out := f.clipQuery(item.ID, kind); !bytes.Equal(out, data) || len(f.trace) != 1 {
				t.Fatal("clip did not arrive")
			}
			f.photo = append([]byte(nil), data...)
			f.photo[len(data)-1] ^= 1
			f.clipQuery(item.ID, "failed")
			f.photo = data
			f.during = func() { f.change("INSERT INTO post_flags(jid,id,hidden) VALUES(?,'wanted',1)", photoTestJID) }
			f.clipQuery(item.ID, "failed")
			if len(f.trace) != 3 {
				t.Fatal("unexpected download count")
			}
		})
	}
}

func TestMacClipLimits(t *testing.T) {
	for _, b := range [][]byte{nil, []byte("https://example.invalid"), syntheticMP4("soun"), syntheticOpus(), syntheticMP4("vide")[:28]} {
		if MacClipMIME("video", b) != "" {
			t.Fatal("misclassified non-video")
		}
	}
	if MacClipMIME("voice", syntheticMP4("vide")) != "" || MacClipMIME("audio", syntheticOpus()[:40]) != "" {
		t.Fatal("misclassified non-audio")
	}
}
