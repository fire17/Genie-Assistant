package whatsapp

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	wa "github.com/polymorfa/hypermeow"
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
	if phoneClientType != wa.PairClientChrome || phoneClientDisplay != "Chrome (Linux)" {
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

const testQR = linkPrefix + "test-ref,a,b,c,e"
const testPhone = "+15550100123"

// Inject the first local QR event without opening a network connection.
func pendingQR(t *testing.T) (*Engine, *session) {
	t.Helper()
	e, s := local(t)
	s.set("pairing", "")
	s.phoneCode = "pending"
	phone, err := (request{Op: "pairQR", Combined: true, Phone: testPhone}).pairingNumber()
	if err != nil || phone != strings.TrimPrefix(testPhone, "+") {
		t.Fatal("invalid phone normalization")
	}
	changed := s.pairChanged
	start, err := s.pairingRef(testQR, phone, true)
	if err != nil || !start || s.pairChanged != changed || e.PairURL() != "" || e.CodeHandoff() != "" {
		t.Fatal("first QR must start the code request without exposing a link")
	}
	if c, q := e.CombinedHandoff(); c != "" || q != "" {
		t.Fatal("premature handoff")
	}
	return e, s
}

func TestEarlyPairInterruption(t *testing.T) {
	e, s := local(t)
	s.set("pairing", "")
	s.phoneCode = "pending"
	s.set("expired", "")
	state, err := e.action(request{Op: "watchPair", Phase: "pairing"})
	if err != nil || state["phoneIssue"] != "interrupted" || state["phase"] != "expired" || state["linked"] != false {
		t.Fatal("a disconnect before the first reference must permit recovery")
	}
	if start, _ := s.pairingRef(testQR, testPhone, true); start {
		t.Fatal("old reference started a phone request after disconnect")
	}
	_, pending := pendingQR(t)
	pending.set("expired", "")
	pending.finishCode(true, "LATE-ONLY", nil)
	if state := pending.state(); state["phoneIssue"] != "awaiting_code" || state["code"] != nil {
		t.Fatal("a request in flight cannot be automatically replayed")
	}
	_, issued := pendingQR(t)
	issued.finishCode(true, "TEST-ONLY", nil)
	issued.set("expired", "")
	if state := issued.state(); state["phase"] != "expired" || state["phoneIssue"] != nil {
		t.Fatal("real expiry after code handoff must not restart pairing")
	}
	_, failed := local(t)
	failed.set("pairing", "")
	failed.set("error", "")
	if failed.state()["phoneIssue"] != nil {
		t.Fatal("unexpected errors cannot trigger a retry")
	}
}

func TestCombinedCodeHandoff(t *testing.T) {
	e, s := pendingQR(t)
	changed := s.pairChanged
	var latest string
	for i := 0; i < 3; i++ {
		latest = fmt.Sprintf("%srotated%d,a,b,c,e", linkPrefix, i)
		if start, err := s.pairingRef(latest, testPhone, true); err != nil || start || s.pairChanged != changed || e.PairURL() != "" {
			t.Fatal("pending rotation restarted code request or signaled launch")
		}
	}
	wait := func() <-chan object {
		result := make(chan object, 1)
		go func() {
			state, _ := e.action(request{Op: "watchPair", Phase: "pairing", PhoneCode: "pending"})
			result <- state
		}()
		return result
	}
	first := wait()
	s.finishCode(true, "TEST-ONLY", nil)
	for _, result := range []<-chan object{first, wait()} {
		select {
		case state := <-result:
			if state["phase"] != "qr" || state["phoneCode"] != "ready" || state["code"] != nil || e.CodeHandoff() != "TEST-ONLY" || e.PairURL() != "" {
				t.Fatal("combined code must be native only")
			}
		case <-time.After(time.Second):
			t.Fatal("missed code update before or during subscription")
		}
	}
	if c, q := e.CombinedHandoff(); c != "TEST-ONLY" || q != latest {
		t.Fatal("code must accompany latest QR")
	}
	changed = s.pairChanged
	if start, err := s.pairingRef(testQR, testPhone, true); err != nil || start || changed != s.pairChanged {
		t.Fatal("ready rotation restarted code request or signaled launch")
	}
	if c, q := e.CombinedHandoff(); c != "TEST-ONLY" || q != testQR {
		t.Fatal("reopen must use fresh QR")
	}
	for _, op := range []string{"state", "watchPair", "combinedHandoff", "codeHandoff", "pairURL"} {
		out := string(e.Request([]byte(fmt.Sprintf("{\"op\":%q,\"phase\":\"pairing\"}", op))))
		if strings.Contains(out, "TEST-ONLY") || strings.Contains(out, linkPrefix) || strings.Contains(out, "test-ref") || strings.Contains(out, testPhone) {
			t.Fatal("native credentials appeared in a page callback")
		}
	}
}

func TestExplicitLinkMethods(t *testing.T) {
	e, s := local(t)
	for _, phone := range []string{"", "0001234567", "bad"} {
		if _, err := (request{Op: "pairQR", Combined: true, Phone: phone}).pairingNumber(); err == nil {
			t.Fatal("invalid combined number accepted")
		}
	}
	phone, err := (request{Op: "pairQR", Phone: testPhone}).pairingNumber()
	if err != nil || phone != "" {
		t.Fatal("QR-only request retained number")
	}
	s.set("pairing", "")
	if start, err := s.pairingRef(testQR, phone, false); err != nil || start || e.PairURL() != testQR {
		t.Fatal("standalone QR must not start a phone request")
	}
	if c, q := e.CombinedHandoff(); c != "" || q != "" {
		t.Fatal("combined credentials on standalone QR")
	}
	e, s = local(t)
	s.set("pairing", "")
	if start, err := s.pairingRef(testQR, testPhone, false); err != nil || !start {
		t.Fatal("missing standalone code request")
	}
	s.finishCode(false, "TEST-ONLY", nil)
	if e.CodeHandoff() != "TEST-ONLY" || s.state()["code"] != "TEST-ONLY" || e.PairURL() != "" {
		t.Fatal("standalone code missing")
	}
	if c, q := e.CombinedHandoff(); c != "" || q != "" {
		t.Fatal("combined credentials on standalone code")
	}
}

func TestCodeFailure(t *testing.T) {
	for _, tc := range []struct {
		err   error
		issue string
	}{
		{context.DeadlineExceeded, "timeout"},
		{&wa.IQError{Code: 419}, "limited"},
		{fmt.Errorf("private response: %w", &wa.IQError{Code: 429}), "limited"},
		{&wa.IQError{Code: 400}, "rejected"},
		{fmt.Errorf("private response"), "unavailable"},
		{nil, "unavailable"},
	} {
		e, s := pendingQR(t)
		s.finishCode(true, "", tc.err)
		v := s.state()
		if v["phase"] != "qr" || v["phoneCode"] != "failed" || v["phoneIssue"] != tc.issue || e.PairURL() != testQR || e.CodeHandoff() != "" {
			t.Fatal("failed code request disrupted the QR")
		}
		if c, q := e.CombinedHandoff(); c != "" || q != "" {
			t.Fatal("failure exposed combined credentials")
		}
		if start, err := s.pairingRef(testQR, testPhone, true); err != nil || start {
			t.Fatal("QR refresh retried failed code")
		}
		if strings.Contains(string(e.Request([]byte(`{"op":"state"}`))), "private response") {
			t.Fatal("raw error exposed")
		}
		_, manual := local(t)
		manual.set("pairing", "")
		manual.finishCode(false, "", tc.err)
		manual.set("expired", "") // late QR listener disconnect
		if v := manual.state(); v["phase"] != "error" || v["phoneIssue"] != tc.issue {
			t.Fatal("missing manual error category")
		}
	}
}

func TestCombinedEnd(t *testing.T) {
	for _, end := range []string{"cancel", "expired", "error", "success"} {
		t.Run(end, func(t *testing.T) {
			e, s := pendingQR(t)
			done := make(chan struct{})
			go func() { s.finishCode(true, "TEST-ONLY", nil); close(done) }()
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
			<-done
			s.finishCode(true, "TOO-LATE", nil)
			if c, q := e.CombinedHandoff(); c != "" || q != "" {
				t.Fatal("late credentials in combined handoff")
			}
			if e.CodeHandoff() != "" || e.PairURL() != "" || s.acceptQR(testQR) {
				t.Fatal("ended session exposed credentials")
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
	if got := watch("code", func() { s.handle(&events.PairSuccess{}) }); got["linked"] != true || got["code"] != nil {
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

func TestRecordingLink(t *testing.T) {
	_, s := local(t)
	peer := types.NewJID("123", types.DefaultUserServer)
	if err := s.upsert(peer, "Fixture", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	exec := func(query string) {
		if _, err := s.db.Exec(query, peer.String()); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO outgoing_calls VALUES(20000,?1,51)")
	exec("INSERT INTO incoming_calls VALUES(90000,?1,'Fixture',20,'incoming')")
	check := func(want ...string) {
		reply, err := s.recentCalls()
		if err != nil {
			t.Fatal(err)
		}
		rows := reply["calls"].([]object)
		if len(rows) != len(want) {
			t.Fatal(rows)
		}
		for i, row := range rows {
			if k, _ := row["recordingKey"].(string); k != want[i] {
				t.Fatal(i, row)
			}
		}
	}
	in, out := callRecordingKey(peer.String(), "incoming", 90000), callRecordingKey(peer.String(), "outgoing", 20000)
	if len(in) != 64 || in == out || in == callRecordingKey(peer.String(), "outgoing", 90000) || in == callRecordingKey("another", "incoming", 90000) {
		t.Fatal("wrong identity")
	}
	check(in, out)
	exec("INSERT INTO synced_calls VALUES('a',?1,21000,51,'outgoing',0,1),('b',?1,89999,20,'incoming',0,1)")
	check(in, out)
	exec("INSERT INTO synced_calls VALUES('c',?1,89998,8,'incoming',0,1)")
	check("", "", out)
	exec("INSERT INTO outgoing_calls VALUES(21001,?1,10)")
	check("", "", "")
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

// Formatting even an error argument could disclose pairing details.
type sensitivePairArgument struct{ formatted bool }

func (arg *sensitivePairArgument) Error() string {
	arg.formatted = true
	return "private"
}

const finishFailureFormat = "Failed to handle code pair notification: %s"

func TestCompanionFinishFailure(t *testing.T) {
	for _, combined := range []bool{true, false} {
		t.Run(fmt.Sprintf("combined=%t", combined), func(t *testing.T) {
			e, s := local(t)
			if s.client.InitialAutoReconnect {
				t.Fatal("an unregistered client cannot automatically reconnect")
			}
			s.set("pairing", "")
			if combined {
				s.phoneCode = "pending"
			}
			if start, err := s.pairingRef(testQR, testPhone, combined); !start || err != nil {
				t.Fatal("expected a single code request")
			}
			arg := &sensitivePairArgument{}
			s.client.Log.Errorf(finishFailureFormat, arg)
			s.finishCode(combined, "TEST-ONLY", nil)
			if start, err := s.pairingRef(testQR, testPhone, combined); start || err != nil {
				t.Fatal("rotation started another code request")
			}
			s.client.Log.Errorf("another error: %s", arg)
			s.client.Log.Sub("Socket").Errorf(finishFailureFormat, arg)
			s.client.Log.Warnf(finishFailureFormat, arg)
			if e.CodeHandoff() == "" {
				t.Fatal("unrelated event invalidated active code")
			}
			changed := s.pairChanged
			s.client.Log.Errorf(finishFailureFormat, arg)
			select {
			case <-changed:
			default:
				t.Fatal("failure did not wake approval watcher")
			}
			if arg.formatted {
				t.Fatal("formatted a sensitive argument")
			}
			s.set("expired", "")
			s.client.Log.Errorf(finishFailureFormat, arg)
			state := s.state()
			if state["phase"] != "error" || state["phoneIssue"] != "finish" || state["linked"] != false || state["code"] != nil || state["phoneCode"] != nil {
				t.Fatal("missing terminal finish failure or stale code")
			}
			if code, link := e.CombinedHandoff(); code != "" || link != "" || e.CodeHandoff() != "" || e.PairURL() != "" || s.acceptQR(testQR) {
				t.Fatal("failed attempt still usable")
			}
			s.handle(&events.PairSuccess{})
			s.client.Log.Errorf(finishFailureFormat, arg)
			if state := s.state(); state["linked"] != true || state["phoneIssue"] != nil {
				t.Fatal("approval must win")
			}
		})
	}
}

func TestLateCompanionFinishFailure(t *testing.T) {
	e, s := pendingQR(t)
	s.finishCode(true, "TEST-ONLY", nil)
	s.set("expired", "")
	s.client.Log.Errorf(finishFailureFormat, &sensitivePairArgument{})
	if state := s.state(); state["phase"] != "expired" || state["phoneIssue"] != nil {
		t.Fatal("misclassified ordinary expiry")
	}
	e, s = pendingQR(t)
	s.finishCode(true, "TEST-ONLY", nil)
	if _, err := e.action(request{Op: "cancel"}); err != nil {
		t.Fatal(err)
	}
	next, err := e.start()
	if err != nil {
		t.Fatal(err)
	}
	next.set("pairing", "")
	if start, err := next.pairingRef(testQR, testPhone, false); !start || err != nil {
		t.Fatal("replacement request")
	}
	next.finishCode(false, "NEW-ONLY", nil)
	s.client.Log.Errorf(finishFailureFormat, &sensitivePairArgument{})
	if e.CodeHandoff() != "NEW-ONLY" || s.state()["phoneIssue"] != nil {
		t.Fatal("cancelled worker affected a replacement")
	}
}
