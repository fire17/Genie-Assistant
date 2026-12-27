package whatsapp

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func TestMacClipParts(t *testing.T) {
	for _, n := range []int{maxPhoneClip, maxPhoneClip + 1, MacClipLimit, MacClipLimit + 1} {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			f := photoSetup(t)
			f.photo = make([]byte, n)
			copy(f.photo, syntheticOpus())
			f.photo[n-1] = 42
			want := sha256.Sum256(f.photo)
			f.clipRow("voice", "voice", f.photo, false)
			f.archive()
			var ids []struct {
				ID   string
				Size int
			}
			if json.Unmarshal(f.clipQuery("", "index"), &ids) != nil || len(ids) != 1 || ids[0].Size != n {
				t.Fatal("size missing")
			}
			q := object{"v": 2, "photo": ids[0].ID, "id": f.nonce, "chat": f.chat, "ttlMs": 90000}
			packet, _ := json.Marshal(q)
			ask := func(age, offset int) []byte {
				head := fmt.Sprintf("%s/%s/%d/%d\n", f.owner, f.binding, age, offset)
				return f.e.macPreview(f.s, f, append([]byte(head), packet...), true)
			}
			if f.e.macPhoto(f.s, f, append([]byte(f.owner+"/"+f.binding+"/1/0\n"), packet...)) != nil {
				t.Fatal("photo upgrade")
			}
			if f.e.macPreview(f.s, f, append([]byte(f.owner+"/"+f.binding+"/1\n"), packet...), true) != nil {
				t.Fatal("legacy upgrade")
			}
			if n <= maxPhoneClip || n > MacClipLimit {
				if !bytes.HasSuffix(ask(1, 0), []byte("failed\n")) || len(f.trace) != 0 {
					t.Fatal("invalid size downloaded")
				}
				return
			}
			sum := sha256.New()
			for offset := 0; offset < n; offset += MacClipPart {
				age := 1500
				last := n-offset <= MacClipPart
				if last {
					age = 89500
				}
				out := ask(age, offset)
				tag := "part"
				if last {
					tag = "last"
				}
				if len(out) < 42 || string(out[:38]) != f.nonce+"\n"+tag+"\n" || int(binary.BigEndian.Uint32(out[38:])) != offset {
					t.Fatal("bad header", offset)
				}
				body := out[42:]
				if last {
					if len(body) < sha256.Size || !bytes.Equal(body[:sha256.Size], want[:]) {
						t.Fatal("digest")
					}
					body = body[sha256.Size:]
				}
				if len(body) != min(MacClipPart, n-offset) {
					t.Fatal("size", offset)
				}
				sum.Write(body)
			}
			if len(f.trace) != 1 || !bytes.Equal(sum.Sum(nil), want[:]) || f.e.macClips.active != nil {
				t.Fatal("download or cleanup")
			}
		})
	}
}

func TestMacClipPrivacyDuringTransfer(t *testing.T) {
	for _, what := range []string{"hidden", "privacy", "stop", "offset", "expiry"} {
		t.Run(what, func(t *testing.T) {
			f := photoSetup(t)
			f.photo = make([]byte, 3<<20)
			copy(f.photo, syntheticOpus())
			f.clipRow("note", "voice", f.photo, false)
			f.archive()
			var ids []struct{ ID string }
			if json.Unmarshal(f.clipQuery("", "index"), &ids) != nil || len(ids) != 1 {
				t.Fatal("index")
			}
			q, _ := json.Marshal(object{"v": 2, "id": f.nonce, "photo": ids[0].ID, "chat": f.chat, "ttlMs": 90000})
			call := func(s string) []byte {
				return f.e.macPreview(f.s, f, append([]byte(f.owner+"/"+f.binding+"/"+s+"\n"), q...), true)
			}
			if len(call("1/0")) != 42+MacClipPart {
				t.Fatal("initial")
			}
			defer call("89500/end")
			switch what {
			case "hidden":
				f.change("INSERT INTO post_flags(jid,id,hidden) VALUES(?,'note',1)", photoTestJID)
			case "privacy":
				f.s.privacyRev.Add(1)
			case "stop":
				call("89500/end")
			case "offset":
				if len(call("2200/2097152")) > 42 {
					t.Fatal("skip")
				}
				return
			case "expiry":
				if len(call("90000/1048576")) > 42 {
					t.Fatal("expired")
				}
				return
			}
			if len(call("1300/1048576")) > 42 {
				t.Fatal("stale disclosure")
			}
		})
	}
}

func TestMacClipDuringIncrement(t *testing.T) {
	f := photoSetup(t)
	f.photo = make([]byte, 3<<20)
	copy(f.photo, syntheticOpus())
	f.clipRow("note", "voice", f.photo, false)
	f.archive()
	var ids []struct{ ID string }
	if json.Unmarshal(f.clipQuery("", "index"), &ids) != nil || len(ids) != 1 {
		t.Fatal("index")
	}
	q, _ := json.Marshal(object{"v": 2, "id": f.nonce, "photo": ids[0].ID, "chat": f.chat, "ttlMs": 90000})
	call := func(s string) []byte {
		return f.e.macPreview(f.s, f, append([]byte(f.owner+"/"+f.binding+"/"+s+"\n"), q...), true)
	}
	defer call("89500/end")
	if len(call("1/0")) != 42+MacClipPart {
		t.Fatal("first part")
	}
	var raw []byte
	var a archiveState
	if f.s.db.QueryRow("SELECT state FROM mac_archive_cursor WHERE id=1").Scan(&raw) != nil || json.Unmarshal(raw, &a) != nil || !a.Next.Done {
		t.Fatal("cursor")
	}
	f.change(`WITH RECURSIVE t(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM t WHERE n<256)
        INSERT INTO messages(jid,id,ts,mine,sender,body,kind) SELECT '123@g.us','m'||n,200+n,0,'','hi','text' FROM t`)
	input := fmt.Sprintf("archive/%s/%s/%s/%s %d 1", f.owner, strings.Repeat("a", 64), snapshotTestGrant, a.Revision, a.Next.Page)
	_, page, ok := bytes.Cut(f.e.MacSnapshot([]byte(input)), []byte("\n"))
	var partial historyPage
	if !ok || json.Unmarshal(page, &partial) != nil || !partial.Append || partial.Last {
		t.Fatal("expected partial append")
	}
	if len(call("1500/1048576")) != 42+MacClipPart {
		t.Fatal("append interrupted")
	}
	f.change("UPDATE mac_archive_cursor SET stale=1")
	if len(call("2300/2097152")) > 42 {
		t.Fatal("stale release")
	}
}
