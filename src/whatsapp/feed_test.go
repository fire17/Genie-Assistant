package whatsapp

import (
	"strconv"
	"testing"
)

func TestFeedInboundPredatesRecentWindow(t *testing.T) {
	_, s := local(t)
	const jid = "15550100001@s.whatsapp.net"
	for i := 1; i <= 40; i++ {
		kind := "text"
		if i == 3 {
			kind = "notice"
		}
		if err := s.save(jid, strconv.Itoa(i), int64(i), i > 3, "", "example", kind, nil, false); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.db.Exec("INSERT INTO post_flags VALUES(?,?,0,1,'')", jid, "2"); err != nil {
		t.Fatal(err)
	}
	r, err := s.thread(request{Op: "thread", JID: jid, Phase: "recent"})
	if err != nil || r["lastInbound"] != int64(1000) {
		t.Fatal("wrong inbound timestamp", r["lastInbound"], err)
	}
}
