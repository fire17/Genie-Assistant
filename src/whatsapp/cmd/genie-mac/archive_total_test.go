package main

import (
	"strings"
	"testing"
)

func TestArchiveReportsOnlyExactTotals(t *testing.T) {
	f := newArchiveFixture(t)
	f.frame(f.other, "archive", archiveTotalsProbe, "412")
	f.frame(f.browser, "archive", archiveTotalsProbe, "403")
	if f.frame(f.phone, "archive", archiveTotalsProbe, "200") != f.grant {
		t.Fatal("capability probe must retain the existing permission")
	}
	f.frame(f.phone, "archive-progress", "", "204")
	rev := snapshotID()
	packet := func(n int, last bool, mode string, chat archiveChat, total string) string {
		raw := f.packet(rev, n, last, mode, chat)
		return raw[:len(raw)-1] + `,"total":` + total + "}"
	}
	status := func(total any, messages int64, done bool) {
		t.Helper()
		v := f.m.command("phone.status", "", nil)
		if v["archiveTotal"] != total || v["archiveMessages"] != messages || v["archiveComplete"] != done {
			t.Fatal("incorrect count", v["archiveTotal"], v["archiveMessages"], v["archiveComplete"])
		}
	}
	status(nil, 0, false)
	for _, bad := range []string{"-1", "0.1", "null", `"4"`, "9007199254740992", `1,"total":2`} {
		f.frame(f.phone, "archive", packet(0, false, "reset", fixtureChat("a", 1, 1), bad), "400")
	}
	status(nil, 0, false)
	first := f.packet(rev, 0, false, "reset", fixtureChat("a", 1, 1))
	f.frame(f.phone, "archive", first, "204")
	status(nil, 1, false)
	second := packet(1, false, "", fixtureChat("a", 1, 2), "4")
	f.frame(f.phone, "archive", second, "204")
	status(int64(4), 2, false)
	f.restart()
	f.frame(f.phone, "archive", second, "204")
	status(int64(4), 2, false)
	f.frame(f.phone, "archive", strings.Replace(second, `"total":4`, `"total":7`, 1), "409")
	status(int64(4), 2, false)
	f.frame(f.phone, "archive", packet(2, false, "", fixtureChat("a", 2, 2), "3"), "204")
	status(int64(3), 3, false) // all texts received does not prove the final page arrived
	f.frame(f.phone, "archive", f.packet(rev, 3, false, ""), "204")
	status(nil, 3, false)
	f.frame(f.phone, "archive", packet(4, true, "", fixtureChat("a", 4, 1), "10"), "204")
	status(int64(4), 4, true)
	rev = snapshotID()
	f.frame(f.phone, "archive", packet(0, false, "append", fixtureChat("b", 1, 1), "8"), "204")
	status(int64(8), 5, false)
	f.frame(f.phone, "archive", packet(1, false, "", fixtureChat("b", 2, 1), "1"), "204")
	status(nil, 6, false)
	f.frame(f.phone, "archive", f.packet(rev, 2, true, ""), "204")
	status(int64(6), 6, true)
	rev = snapshotID()
	f.frame(f.phone, "archive", f.packet(rev, 0, false, "reset"), "204")
	status(nil, 0, false)
	f.frame(f.phone, "archive", f.packet(rev, 1, true, ""), "204")
	status(int64(0), 0, true)
	f.frame(f.phone, "snapshot-stop", "", "204")
	if f.m.command("phone.status", "", nil)["archiveTotal"] != nil {
		t.Fatal("total leaked after stop")
	}
	f.frame(f.phone, "archive", archiveTotalsProbe, "412")
}
