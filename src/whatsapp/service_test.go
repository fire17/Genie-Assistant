package whatsapp

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/polymorfa/hypermeow/proto/waCommon"
	"github.com/polymorfa/hypermeow/proto/waCompanionReg"
	"github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/proto/waHistorySync"
	"github.com/polymorfa/hypermeow/proto/waWa6"
	"github.com/polymorfa/hypermeow/proto/waWeb"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	mc "github.com/purpshell/meowcaller"
	"google.golang.org/protobuf/proto"
)

func local(t *testing.T) (*Engine, *session) {
	e := Open(t.TempDir())
	s, err := e.start()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(e.Close)
	return e, s
}
func TestCompanionIdentity(t *testing.T) {
	if phoneClientType(true) != "e" || phoneClientType(false) != "1" {
		t.Fatal("phone-code client identity")
	}
	for _, android := range []bool{false, true} {
		props := new(waCompanionReg.DeviceProps)
		agent := new(waWa6.ClientPayload_UserAgent)
		identifyCompanion(props, agent, android)
		if props.GetOs() != "Genie Chat" || agent.GetDevice() != "Genie Chat" {
			t.Fatal("missing companion name")
		}
		if android && (props.GetPlatformType() != waCompanionReg.DeviceProps_ANDROID_PHONE || agent.GetDeviceType() != waWa6.ClientPayload_UserAgent_PHONE) {
			t.Fatal("Android identity")
		}
		if !android && (props.GetPlatformType() != waCompanionReg.DeviceProps_DESKTOP || agent.GetDeviceType() != waWa6.ClientPayload_UserAgent_DESKTOP) {
			t.Fatal("desktop identity")
		}
	}
}
func TestNoAutomaticLink(t *testing.T) {
	e, s := local(t)
	if s.state()["phase"] != "idle" || s.client.IsConnected() {
		t.Fatal("opened an unsolicited connection")
	}
	for _, req := range []request{{Op: "pair", Phone: "001"}, {Op: "pair", Phone: "555 12"}, {Op: "send"}, {Op: "dial"}, {Op: "list"}, {Op: "media"}, {Op: "thread"}} {
		if _, err := e.action(req); err == nil {
			t.Fatal(req.Op)
		}
	}
	if _, err := e.action(request{Op: "cancel"}); err != nil {
		t.Fatal(err)
	}
	if state, err := e.action(request{Op: "state"}); err != nil || state["phase"] != "idle" {
		t.Fatal("cancel")
	}
}
func TestQRLinkScope(t *testing.T) {
	e, s := local(t)
	s.set("pairing", "")
	payload := "test-ref,noise,identity,adv,9"
	for _, bad := range []string{"", "https://example.org/#" + payload, linkPrefix + "partial", linkPrefix + payload + "\n", linkPrefix + "ref,a,,b,1"} {
		if s.acceptQR(bad) || e.PairURL() != "" {
			t.Fatal("accepted an invalid QR")
		}
	}
	if !s.acceptQR(linkPrefix+payload) || e.PairURL() != linkPrefix+payload {
		t.Fatal("missing current link")
	}
	for _, op := range []string{"state", "watchPair", "pairURL", "openQR"} {
		out := string(e.Request([]byte(fmt.Sprintf("{\"op\":%q,\"phase\":\"pairing\"}", op))))
		if strings.Contains(out, "test-ref") || strings.Contains(out, linkPrefix) {
			t.Fatal("QR appeared in a page callback")
		}
	}
	next := linkPrefix + "rotated," + strings.SplitN(payload, ",", 2)[1]
	if !s.acceptQR(next) || e.PairURL() != next {
		t.Fatal("QR rotation")
	}
	s.handle(&events.PairSuccess{})
	if e.PairURL() != "" || s.acceptQR(next) || s.state()["linked"] != true {
		t.Fatal("active QR after approval")
	}
}
func TestCombinedCodeHandoff(t *testing.T) {
	for _, end := range []string{"cancel", "expired", "error", "success"} {
		t.Run(end, func(t *testing.T) {
			e, s := local(t)
			s.set("pairing", "")
			first, second := linkPrefix+"ref1,a,b,c,e", linkPrefix+"ref2,a,b,c,e"
			if code, link := e.CodeHandoff(); code != "" || link != "" {
				t.Fatal("premature code handoff")
			}
			s.codeReady("TEST-ONLY", first)
			if code, link := e.CodeHandoff(); code != "TEST-ONLY" || link != first || e.PairURL() != "" {
				t.Fatal("combined handoff missing or exposed via QR-only channel")
			}
			if state := s.watchPair("pairing"); state["phase"] != "code" {
				t.Fatal("opened QR before code")
			}
			changed := s.pairChanged
			s.rotateCodeLink(second)
			if code, link := e.CodeHandoff(); code != "TEST-ONLY" || link != second || changed != s.pairChanged {
				t.Fatal("rotation disturbed code or triggered another launch")
			}
			for _, op := range []string{"state", "watchPair", "codeHandoff", "pairURL"} {
				out := string(e.Request([]byte(fmt.Sprintf("{\"op\":%q,\"phase\":\"pairing\"}", op))))
				if strings.Contains(out, "ref2") || strings.Contains(out, linkPrefix) {
					t.Fatal("private link in web response")
				}
			}
			s.rotateCodeLink("https://example.invalid/#x")
			if code, link := e.CodeHandoff(); code != "TEST-ONLY" || link != "" {
				t.Fatal("invalid QR should fall back to code only")
			}
			s.rotateCodeLink(second)
			switch end {
			case "cancel":
				if _, err := e.action(request{Op: "cancel"}); err != nil {
					t.Fatal(err)
				}
			case "success":
				s.handle(&events.PairSuccess{})
			default:
				s.set(end, "")
			}
			s.rotateCodeLink(first)
			s.codeReady("TEST-ONLY", first)
			if code, link := e.CodeHandoff(); code != "" || link != "" {
				t.Fatal("inactive link still available")
			}
		})
	}
}

func TestClearQR(t *testing.T) {
	for _, op := range []string{"expired", "error", "cancel"} {
		e, s := local(t)
		s.set("pairing", "")
		if !s.acceptQR(linkPrefix + "test-ref,a,b,c,1") {
			t.Fatal("fixture rejected")
		}
		if op == "cancel" {
			if _, err := e.action(request{Op: op}); err != nil {
				t.Fatal(err)
			}
		} else {
			s.set(op, "")
		}
		if e.PairURL() != "" || s.acceptQR(linkPrefix+"test-ref,1,2,3,4") {
			t.Fatal("inactive link still available")
		}
	}
}
func TestPairEvents(t *testing.T) {
	e, s := local(t)
	watch := func(phase string, change func()) object {
		t.Helper()
		result := make(chan object, 1)
		go func() {
			state, _ := e.action(request{Op: "watchPair", Phase: phase})
			result <- state
		}()
		go change()
		select {
		case got := <-result:
			return got
		case <-time.After(time.Second):
			t.Fatal("missed pairing notification or blocked engine")
			return nil
		}
	}
	s.set("pairing", "")
	if got := watch("pairing", func() { s.set("code", "TESTONLY") }); got["code"] != "TESTONLY" {
		t.Fatal("code was not delivered")
	}
	if got := watch("code", func() { s.handle(&events.PairSuccess{}) }); got["linked"] != true || got["code"] != "" {
		t.Fatal("approval not delivered")
	}
	s.set("expired", "")
	if got := watch("code", func() {}); got["linked"] != true || got["phase"] != "connecting" {
		t.Fatal("missed approval before subscribe")
	}
	if got, err := e.action(request{Op: "cancel"}); err != nil || got["linked"] != true {
		t.Fatal("late cancel tore down the link")
	}
}
func TestCancelUnblocksPairWatcher(t *testing.T) {
	e, s := local(t)
	s.set("code", "TESTONLY")
	done := make(chan object, 1)
	go func() { v, _ := e.action(request{Op: "watchPair", Phase: "code"}); done <- v }()
	if _, err := e.action(request{Op: "cancel"}); err != nil {
		t.Fatal(err)
	}
	select {
	case got := <-done:
		if got["phase"] != "idle" || got["code"] == "TESTONLY" {
			t.Fatal("old session leaked")
		}
	case <-time.After(time.Second):
		t.Fatal("cancel did not unblock watcher")
	}
}
func TestHistoryAndLive(t *testing.T) {
	e, s := local(t)
	j := types.NewJID("1234567", types.DefaultUserServer)
	item := &waWeb.WebMessageInfo{Key: &waCommon.MessageKey{ID: proto.String("abc")}, MessageTimestamp: proto.Uint64(5), Message: &waE2E.Message{Conversation: proto.String("שלום 👋")}}
	h := &events.HistorySync{Data: &waHistorySync.HistorySync{Conversations: []*waHistorySync.Conversation{
		{ID: proto.String(j.String()), Name: proto.String("Test"), UnreadCount: proto.Uint32(3), ConversationTimestamp: proto.Uint64(5), Messages: []*waHistorySync.HistorySyncMsg{{Message: item}}},
	}}}
	s.handle(h)
	s.handle(h)
	l, err := s.list(request{})
	if err != nil {
		t.Fatal(err)
	}
	chats := l["chats"].([]object)
	if len(chats) != 1 || chats[0]["text"] != "שלום 👋" || chats[0]["unread"] != int64(3) {
		t.Fatal(chats)
	}
	m := &events.Message{Info: types.MessageInfo{MessageSource: types.MessageSource{Chat: j, Sender: j}, ID: "msg", Timestamp: time.Unix(6, 0)}, Message: &waE2E.Message{Conversation: proto.String("arrival")}}
	s.handle(m)
	s.handle(m)
	l, err = s.list(request{Text: "arrival"})
	if err != nil || l["chats"].([]object)[0]["unread"] != int64(4) {
		t.Fatal(l, err)
	}
	m.Info.ID = "private"
	m.IsViewOnce = true
	m.Message.Conversation = proto.String("NEVER_PERSIST")
	s.handle(m)
	result, err := s.thread(request{JID: j.String()})
	if err != nil || len(result["messages"].([]object)) != 3 {
		t.Fatal(result, err)
	}
	raw, _ := json.Marshal(result)
	if strings.Contains(string(raw), "NEVER_PERSIST") {
		t.Fatal("view once content persisted")
	}
	if _, err = e.action(request{Op: "logout"}); err != nil {
		t.Fatal(err)
	}
	if files, err := os.ReadDir(e.dir); err != nil || len(files) != 0 {
		t.Fatal("account not wiped", files, err)
	}
}
func TestHistoryPagination(t *testing.T) {
	_, s := local(t)
	jid := types.NewJID("100", types.GroupServer)
	if err := s.upsert(jid, "Group", 200, 0, false); err != nil {
		t.Fatal(err)
	}
	for n := 0; n < 167; n++ {
		if err := s.save(jid.String(), fmt.Sprintf("%03d", n), int64(n/3), false, "Sender", "Text", "text", nil, false); err != nil {
			t.Fatal(err)
		}
	}
	r := request{JID: jid.String()}
	count := 0
	for {
		result, err := s.thread(r)
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range result["messages"].([]object) {
			r.Before = row["id"].(string)
			if r.Before != fmt.Sprintf("%03d", 166-count) {
				t.Fatal("page gap", count)
			}
			count++
		}
		if result["more"] != true {
			break
		}
	}
	if count != 167 {
		t.Fatal(count)
	}
}
func TestAudio(t *testing.T) {
	e, s := local(t)
	a := newAudio()
	s.sound = a
	data := make([]byte, mc.FrameSamples*2)
	data[1] = 64
	e.PCM(data)
	f, _ := a.ReadFrame()
	if f[0] != 0.5 {
		t.Fatal("capture")
	}
	a.receive(f)
	out := e.PCM(nil)
	if len(out) != len(data) || out[1] != 63 {
		t.Fatal("playout")
	}
	s.mute(true)
	e.PCM(data)
	f, _ = a.ReadFrame()
	if f[0] != 0 {
		t.Fatal("mute")
	}
	for i := 0; i < 200; i++ {
		a.receive(f)
	}
	if len(a.out) > 5 {
		t.Fatal("unbounded")
	}
	s.end()
	if e.PCM(data) != nil {
		t.Fatal("audio after hangup")
	}
}

func TestLocalCalls(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("100", types.DefaultUserServer)
	if err := s.upsert(j, "Test", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	for i := range 2 {
		if _, err := s.db.Exec("INSERT INTO outgoing_calls(started,jid,seconds) VALUES(?,?,?)", i, j.String(), i*75); err != nil {
			t.Fatal(err)
		}
	}
	history, err := s.recentCalls()
	if err != nil {
		t.Fatal(err)
	}
	calls := history["calls"].([]object)
	if len(calls) != 2 || calls[0]["seconds"] != int64(75) || calls[1]["seconds"] != int64(0) {
		t.Fatal(history)
	}
}
