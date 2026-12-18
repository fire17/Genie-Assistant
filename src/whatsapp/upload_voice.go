package whatsapp

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"io"
	"math/bits"
	"os"

	wa "github.com/polymorfa/hypermeow"
)

// Keep a single Ogg page resident. The client encrypts the stream into
// another private, delete-on-close file and then uploads that encrypted file.
func uploadVoice(ctx context.Context, c mediaSender, file *os.File, dir, mime string) (wa.UploadResponse, error) {
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return wa.UploadResponse{}, err
	}
	encrypted, err := newUploadFile(dir)
	if err != nil {
		return wa.UploadResponse{}, err
	}
	defer encrypted.Close()
	reader, writer := io.Pipe()
	done := make(chan error, 1)
	go func() {
		err := remuxVoice(ctx, file, writer, mime)
		writer.CloseWithError(err)
		done <- err
	}()
	result, err := c.UploadReader(ctx, reader, encrypted, wa.MediaAudio)
	reader.Close()
	streamErr := <-done
	if streamErr == invalid || err == nil && streamErr != nil {
		return wa.UploadResponse{}, streamErr
	}
	return result, err
}

// Chromium records Opus in WebM. Remux the packets incrementally without
// decoding, transcoding or estimating how long a conversation may last.
func remuxVoice(ctx context.Context, source io.Reader, out io.Writer, mime string) error {
	in := bufio.NewReaderSize(source, 32768)
	if mime == "audio/ogg" {
		head, err := in.Peek(48)
		if err != nil || string(head[:4]) != "OggS" || string(head[28:36]) != "OpusHead" {
			return invalid
		}
		for {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			_, err = io.CopyN(out, in, 32768)
			if err == io.EOF {
				return nil
			}
			if err != nil {
				return invalid
			}
		}
	}
	magic, err := in.Peek(4)
	if err != nil || binary.BigEndian.Uint32(magic) != 0x1a45dfa3 {
		return invalid
	}
	var head []byte
	var opus bool
	var packets [][]byte
	var pos, start uint64
	var page uint32
	var segments int
	var buf bytes.Buffer
	flush := func(flag byte) error {
		oggPage(&buf, page, pos, flag, packets)
		page++
		packets = packets[:0]
		segments = 0
		start = pos
		_, err := buf.WriteTo(out)
		return err
	}
	for {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if _, err := in.Peek(1); err == io.EOF {
			break
		} else if err != nil {
			return invalid
		}
		field, _ := in.Peek(8)
		id, n := mediaVInt(field, false)
		if n == 0 || n > 4 {
			return invalid
		}
		in.Discard(n)
		field, _ = in.Peek(8)
		size, n := mediaVInt(field, true)
		if n == 0 {
			return invalid
		}
		in.Discard(n)
		switch id {
		case 0x18538067, 0x1654ae6b, 0xae, 0x1f43b675, 0xa0: // Segment, Tracks, TrackEntry, Cluster, BlockGroup
			continue
		case 0x86, 0x63a2, 0xa3, 0xa1:
			// This is a bound on one encoded Opus packet, never the full note.
			if size > 8192 {
				return invalid
			}
		default:
			if _, err = io.CopyN(io.Discard, in, int64(size)); err != nil {
				return invalid
			}
			continue
		}
		part := make([]byte, size)
		if _, err = io.ReadFull(in, part); err != nil {
			return invalid
		}
		switch id {
		case 0x86:
			if string(part) != "A_OPUS" || opus {
				return invalid
			}
			opus = true
		case 0x63a2:
			if head != nil || len(part) != 19 || string(part[:8]) != "OpusHead" || part[8] != 1 || part[9] < 1 || part[9] > 2 || part[18] != 0 {
				return invalid
			}
			head = part
		case 0xa3, 0xa1:
			track, k := mediaVInt(part, true)
			if !opus || head == nil || track != 1 || k == 0 || len(part) <= k+3 || part[k+2]&6 != 0 {
				return invalid
			}
			if page == 0 {
				packets = append(packets, head)
				if err = flush(2); err != nil {
					return err
				}
				packets = append(packets, []byte("OpusTags\x05\x00\x00\x00Genie\x00\x00\x00\x00"))
				if err = flush(0); err != nil {
					return err
				}
			}
			packet := part[k+3:]
			frames := opusSamples(packet)
			if frames == 0 {
				return invalid
			}
			needed := len(packet)/255 + 1
			if pos-start >= 48000 || segments+needed > 255 {
				if err = flush(0); err != nil {
					return err
				}
			}
			packets = append(packets, packet)
			segments += needed
			pos += uint64(frames)
		}
	}
	if len(packets) == 0 {
		return invalid
	}
	return flush(4)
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
