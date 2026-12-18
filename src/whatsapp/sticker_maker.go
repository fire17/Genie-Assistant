package whatsapp

import (
	"encoding/base64"
	"encoding/binary"
)

// The entire sticker and approval must fit in a single 100,000-byte desktop
// or Android request. Do not stage a source photo in the linked account.
const madeStickerLimit = 68 << 10

// Permit a static 512px WebP with an optional alpha plane and canvas colour
// profile. Reject EXIF/XMP, animation and additional trailing payloads.
func madeSticker(encoded string) []byte {
	if len(encoded) > base64.StdEncoding.EncodedLen(madeStickerLimit) {
		return nil
	}
	data, err := base64.StdEncoding.Strict().DecodeString(encoded)
	if err != nil || len(data) > madeStickerLimit {
		return nil
	}
	w, h := webpSize(data)
	if w != 512 || h != 512 {
		return nil
	}
	var extended, alpha, profile bool
	for off := 12; off+8 <= len(data); {
		tag := string(data[off : off+4])
		size := binary.LittleEndian.Uint32(data[off+4 : off+8])
		if size == 0 || size > uint32(len(data)-off-8) {
			return nil
		}
		payload := data[off+8 : off+8+int(size)]
		off += 8 + int(size) + int(size&1)
		switch tag {
		case "VP8X":
			if off != 30 || len(payload) != 10 || payload[0]&^byte(0x30) != 0 {
				return nil
			}
			extended = true
		case "ICCP":
			if !extended || profile || alpha || len(payload) > 4096 {
				return nil
			}
			profile = true
		case "ALPH":
			if !extended || alpha {
				return nil
			}
			alpha = true
		case "VP8 ":
			if off != len(data) || len(payload) < 10 || payload[0]&1 != 0 || string(payload[3:6]) != "\x9d\x01\x2a" ||
				binary.LittleEndian.Uint16(payload[6:8]) != 512 || binary.LittleEndian.Uint16(payload[8:10]) != 512 {
				return nil
			}
			return data
		case "VP8L":
			if off != len(data) || len(payload) < 5 || payload[0] != 0x2f || alpha {
				return nil
			}
			canvas := binary.LittleEndian.Uint32(payload[1:5])
			if canvas&0x3fff != 511 || canvas>>14&0x3fff != 511 || canvas>>29 != 0 {
				return nil
			}
			return data
		default:
			return nil
		}
	}
	return nil
}
