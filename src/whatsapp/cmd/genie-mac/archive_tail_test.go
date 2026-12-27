package main

import (
	"strings"
	"testing"
)

func TestArchiveTail(t *testing.T) {
	f := newArchiveFixture(t)
	if f.frame(f.phone, "archive", archiveTailProbe, "200") != f.grant {
		t.Fatal("tail probe")
	}
	yes := true
	x, y := fixtureChat("x", 100, 1), fixtureChat("y", 200, 1)
	x.Pinned, x.PinRank, x.Group = true, 120, &yes
	y.Pinned, y.PinRank = true, 20
	x.Messages = []archiveMessage{{ID: "zzz", At: 100, Mine: true, Text: "older"}, {ID: "aaa", At: 100, Mine: true, Text: "latest", Order: 1}}
	x.At = 100
	x.Preview = &archivePreview{At: 120, Kind: "other", Mine: true}
	packet := f.packet(strings.Repeat("e", 32), 0, true, "reset", x, y)
	for _, pair := range [][2]string{{"other", "text"}, {`"order":1`, `"order":-1`}, {`"pinRank":120`, `"pinRank":100000000000000000`}, {`"group":true`, `"group":null`}, {`"preview":{`, `"preview":{"url":"no",`}} {
		f.frame(f.phone, "archive", strings.Replace(packet, pair[0], pair[1], 1), "400")
	}
	f.frame(f.phone, "archive", packet, "204")
	for range 2 {
		out := f.read(input{Op: "phone.archiveList"})
		if len(out.Chats) != 2 || out.Chats[0].ID != "x" || out.Chats[0].At != 120 || out.Chats[0].Messages[0].ID != "aaa" || !sameOptional(out.Chats[0].Preview, x.Preview) {
			t.Fatal("pin order or stale preview")
		}
		history := f.read(input{Op: "phone.archiveThread", JID: x.ID})
		if items := history.Chats[0].Messages; len(items) != 2 || items[1].ID != "aaa" {
			t.Fatal("wrong order in open thread")
		}
		f.restart()
	}
	x.Preview = nil
	x.PinRank = 10
	x.Messages = []archiveMessage{}
	f.frame(f.phone, "archive", f.packet(strings.Repeat("f", 32), 0, true, "append", x), "204")
	out := f.read(input{Op: "phone.archiveList"})
	if len(out.Chats) != 2 || out.Chats[1].ID != "x" || out.Chats[1].Preview != nil || out.Chats[1].At != 100 || out.Chats[1].Messages[0].ID != "aaa" {
		t.Fatal("old preview survived removal or thread lost")
	}
}
