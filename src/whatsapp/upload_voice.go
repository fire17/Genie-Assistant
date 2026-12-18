package whatsapp

import (
	"bytes"
	"encoding/binary"
	"math/bits"
)

// Chromium records Opus in WebM. WhatsApp voice notes expect Opus in Ogg.
// Rewrap the encoded packets locally, preserving the waveform and avoiding
// a second lossy encode or an external transcoder.
func voiceOgg(b []byte, mime string) ([]byte, error) {
	if mime == "audio/ogg" {
		if len(b) < 48 || string(b[:4]) != "OggS" || string(b[28:36]) != "OpusHead" {
			return nil, invalid
		}
		return b, nil
	}
	if len(b) < 4 || binary.BigEndian.Uint32(b) != 0x1a45dfa3 {
		return nil, invalid
	}
	var head []byte
	var opus bool
	var packets [][]byte
	// Walk the small subset emitted by an audio-only MediaRecorder. A Segment
	// or Cluster may have unknown length, including consecutive live clusters.
	for count := 0; len(b) > 0; count++ {
		if count > 120000 {
			return nil, invalid
		}
		id, n := mediaVInt(b, false)
		if n == 0 || n > 4 {
			return nil, invalid
		}
		b = b[n:]
		size, n := mediaVInt(b, true)
		if n == 0 {
			return nil, invalid
		}
		b = b[n:]
		if (id == 0x18538067 || id == 0x1f43b675) && size == (uint64(1)<<(n*7))-1 {
			continue
		}
		if size > uint64(len(b)) {
			return nil, invalid
		}
		part := b[:size]
		switch id {
		case 0x18538067, 0x1654ae6b, 0xae, 0x1f43b675, 0xa0: // Segment, Tracks, TrackEntry, Cluster, BlockGroup
			continue
		case 0x86:
			if string(part) != "A_OPUS" || opus {
				return nil, invalid
			}
			opus = true
		case 0x63a2:
			if len(part) != 19 || string(part[:8]) != "OpusHead" || part[8] != 1 || part[9] < 1 || part[9] > 2 || part[18] != 0 {
				return nil, invalid
			}
			head = part
		case 0xa3, 0xa1:
			track, k := mediaVInt(part, true)
			if track != 1 || k == 0 || len(part) <= k+3 || part[k+2]&6 != 0 || len(part) > 8192 || len(packets) > 40000 {
				return nil, invalid
			}
			packets = append(packets, part[k+3:])
		}
		b = b[size:]
	}
	if !opus || len(head) == 0 || len(packets) == 0 {
		return nil, invalid
	}
	var out bytes.Buffer
	// OpusTags, 5-byte vendor, no comments.
	tags := []byte("OpusTags\x05\x00\x00\x00Genie\x00\x00\x00\x00")
	oggPage(&out, 0, 0, 2, [][]byte{head})
	oggPage(&out, 1, 0, 0, [][]byte{tags})
	var pos uint64
	var page uint32 = 2
	for len(packets) > 0 {
		start := pos
		n, segments := 0, 0
		for n < len(packets) && pos-start < 48000 {
			segments += len(packets[n])/255 + 1
			if segments > 255 {
				break
			}
			frames := opusSamples(packets[n])
			if frames == 0 {
				return nil, invalid
			}
			pos += uint64(frames)
			n++
		}
		flag := byte(0)
		if n == len(packets) {
			flag = 4
		}
		oggPage(&out, page, pos, flag, packets[:n])
		if out.Len() > fullMediaLimit || pos > 602*48000 {
			return nil, invalid
		}
		packets = packets[n:]
		page++
	}
	return out.Bytes(), nil
}

func mediaVInt(b []byte, strip bool) (uint64, int) {
	if len(b) == 0 {
		return 0, 0
	}
	n := bits.LeadingZeros8(b[0]) + 1
	if n > 8 || n > len(b) {
		return 0, 0
	}
	v := uint64(b[0])
	if strip {
		v &= (1 << (8 - n)) - 1
	}
	for _, c := range b[1:n] {
		v = v<<8 | uint64(c)
	}
	return v, n
}

// Ogg granule positions for Opus always count samples at 48 kHz.
func opusSamples(b []byte) int {
	if len(b) == 0 {
		return 0
	}
	toc := b[0]
	var size int
	switch {
	case toc&128 != 0:
		size = 120 << ((toc >> 3) & 3)
	case toc&96 == 96:
		size = 480 << ((toc >> 3) & 1)
	default:
		size = [4]int{480, 960, 1920, 2880}[(toc>>3)&3]
	}
	switch toc & 3 {
	case 1, 2:
		size *= 2
	case 3:
		if len(b) < 2 {
			return 0
		}
		size *= int(b[1] & 63)
	}
	if size > 5760 {
		return 0
	}
	return size
}

var oggCRC = func() (t [256]uint32) {
	for i := range t {
		v := uint32(i) << 24
		for n := 0; n < 8; n++ {
			if v&0x80000000 != 0 {
				v = (v << 1) ^ 0x04c11db7
			} else {
				v <<= 1
			}
		}
		t[i] = v
	}
	return
}()

func oggPage(out *bytes.Buffer, index uint32, pos uint64, flag byte, packets [][]byte) {
	var header [27 + 255]byte
	copy(header[:], "OggS")
	header[5] = flag
	binary.LittleEndian.PutUint64(header[6:], pos)
	binary.LittleEndian.PutUint32(header[14:], 1)
	binary.LittleEndian.PutUint32(header[18:], index)
	count := 27
	for _, data := range packets {
		length := len(data)
		for length >= 255 {
			header[count] = 255
			count++
			length -= 255
		}
		header[count] = byte(length)
		count++
	}
	header[26] = byte(count - 27)
	start := out.Len()
	out.Write(header[:count])
	for _, data := range packets {
		out.Write(data)
	}
	page := out.Bytes()[start:]
	var crc uint32
	for _, b := range page {
		crc = (crc << 8) ^ oggCRC[byte(crc>>24)^b]
	}
	binary.LittleEndian.PutUint32(page[22:], crc)
}
