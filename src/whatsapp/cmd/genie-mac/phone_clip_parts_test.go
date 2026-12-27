package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"fmt"
	wa "genie/whatsapp"
	"strings"
	"testing"
	"time"
)

func TestPhoneClipParts(t *testing.T) {
	f := openRelay(t)
	lease := f.proof + "\n2"
	id, oversize := strings.Repeat("4", 64), strings.Repeat("5", 64)
	if f.frame(f.phone, "archive", archiveClipProbe, "200") != f.grant {
		t.Fatal("no capability")
	}
	f.frame(f.other, "media-pull", lease, "412")
	f.frame(f.browser, "media-pull", lease, "403")
	f.frame(f.phone, "media-pull", f.proof, "204")
	if f.status()["mediaMaxBytes"] != int64(2<<20) {
		t.Fatal("legacy consent upgraded")
	}
	f.frame(f.phone, "media-pull", lease, "204")
	if f.status()["mediaMaxBytes"] != int64(wa.MacClipLimit) {
		t.Fatal("size limit")
	}
	query := func(item string) input {
		cmd := input{Op: "phone.photoQuery", ID: f.room, Phase: f.grant, Transfer: snapshotID(), Before: item}
		s := f.m.workerCommand(cmd)
		if item == oversize {
			if s["error"] == nil {
				t.Fatal("oversize query accepted")
			}
			return cmd
		}
		if s["photoState"] != "queued" {
			t.Fatal("missing queue")
		}
		var v dict
		raw := f.frame(f.phone, "media-pull", lease, "200")
		if json.Unmarshal([]byte(raw), &v) != nil || v["id"] != cmd.Transfer || v["photo"] != item {
			t.Fatal("wrong request")
		}
		if item == "" {
			if v["v"] != float64(1) {
				t.Fatal("index changed")
			}
		} else if v["v"] != float64(2) || v["ttlMs"].(float64) <= 30000 || v["ttlMs"].(float64) > 90000 {
			t.Fatal("wrong version or ttl")
		}
		return cmd
	}
	read := func(cmd input) dict { cmd.Op = "phone.photoRead"; return f.m.workerCommand(cmd) }
	send := func(cmd input, tag string, packet []byte, code string) {
		f.frame(f.phone, "media-result", f.proof+"\n"+cmd.Transfer+"\n"+tag+"\n"+string(packet), code)
	}
	index := query("")
	list := fmt.Sprintf(`[{"id":"%s","post":"%s","kind":"voice","seconds":1,"size":%d,"mine":false,"at":3000},{"id":"%s","post":"%s","kind":"audio","seconds":1,"size":%d,"mine":false,"at":3000}]`, id, id, wa.MacClipLimit, oversize, oversize, wa.MacClipLimit+1)
	send(index, "index", []byte(list), "204")
	if read(index)["error"] != nil {
		t.Fatal("index fail")
	}
	query(oversize)

	const part = wa.MacClipPart
	sample := make([]byte, wa.MacClipLimit)
	copy(sample, "OggS")
	sample[5], sample[26], sample[27] = 2, 1, 19
	copy(sample[28:], "OpusHead")
	sample[36], sample[37] = 1, 1
	sample[len(sample)-1] = 53
	digest := sha256.Sum256(sample)
	piece := func(offset int) []byte {
		out := make([]byte, 4, 4+part+32)
		binary.BigEndian.PutUint32(out, uint32(offset))
		if offset+part == len(sample) {
			out = append(out, digest[:]...)
		}
		return append(out, sample[offset:offset+part]...)
	}
	cmd := query(id)
	send(cmd, "part", piece(part), "400")
	cmd = query(id)
	send(cmd, "part", piece(0), "204")
	send(cmd, "part", piece(0), "400")
	if f.m.photos.data != nil || read(cmd)["error"] == nil {
		t.Fatal("duplicate accepted")
	}
	cmd = query(id)
	send(cmd, "last", piece(0), "400")
	cmd = query(id)
	send(cmd, "part", piece(0), "204")
	cmd.Op = "phone.photoCancel"
	if f.m.workerCommand(cmd)["error"] != nil || f.m.photos.data != nil {
		t.Fatal("cancel failed")
	}
	stale := cmd
	cmd = query(id)
	send(stale, "part", piece(part), "412")
	send(cmd, "part", piece(0), "204")
	f.m.photos.start = time.Now().Add(-wa.MacClipDeadline)
	send(cmd, "part", piece(part), "412")
	if f.m.photos.data != nil {
		t.Fatal("expired bytes retained")
	}
	epoch := f.status()["archiveEpoch"]
	rev := snapshotID()
	f.frame(f.phone, "archive", f.packet(rev, 0, false, "append", fixtureChat(f.room, 40, 1)), "204")
	if s := f.status(); s["archiveAppend"] != true || s["archiveComplete"] != false || s["archiveEpoch"] != epoch || s["photoReady"] != true {
		t.Fatal("incremental continuity")
	}
	for _, corrupt := range []bool{true, false} {
		cmd = query(id)
		for offset := 0; offset < len(sample); offset += part {
			packet := piece(offset)
			if read(cmd)["error"] == nil {
				t.Fatal("partial read")
			}
			if offset+part == len(sample) {
				if corrupt {
					packet[len(packet)-1] ^= 1
					send(cmd, "last", packet, "400")
					if read(cmd)["error"] == nil || f.m.photos.data != nil {
						t.Fatal("invalid digest")
					}
				} else {
					send(cmd, "last", packet, "204")
					send(cmd, "last", packet, "412")
					out := read(cmd)
					if out["mime"] != "audio/ogg" || !bytes.Equal(sample, out["bytes"].([]byte)) || read(cmd)["error"] == nil {
						t.Fatal("incorrect clip")
					}
				}
			} else {
				send(cmd, "part", packet, "204")
				if s := f.status(); s["photoReceived"] != offset+part || s["bytes"] != nil {
					t.Fatal("missing progress")
				}
			}
		}
	}
	cmd = query(id)
	send(cmd, "part", piece(0), "204")
	f.frame(f.phone, "media-pull", f.proof, "204")
	send(cmd, "part", piece(part), "412")
	if read(cmd)["error"] == nil || f.m.photos.ids != nil || f.m.photos.data != nil {
		t.Fatal("downgrade")
	}
}
