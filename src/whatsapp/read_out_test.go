package whatsapp

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"

	"github.com/polymorfa/hypermeow/appstate"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

type sentRead struct {
	chat, peer types.JID
	ids        []string
	kind       types.ReceiptType
}
type recordingReadWire struct {
	policy   types.PrivacySetting
	receipts []sentRead
	ranges   []appstate.PatchInfo
	fail     bool
	during   func()
}

func (w *recordingReadWire) GetPrivacySettings(context.Context) types.PrivacySettings {
	return types.PrivacySettings{ReadReceipts: w.policy}
}
func (w *recordingReadWire) MarkRead(_ context.Context, ids []types.MessageID, _ time.Time, chat, peer types.JID, kind ...types.ReceiptType) error {
	if w.fail {
		return errors.New("offline")
	}
	w.receipts = append(w.receipts, sentRead{chat, peer, ids, kind[0]})
	return nil
}
func (w *recordingReadWire) SendAppState(_ context.Context, p appstate.PatchInfo) error {
	if w.during != nil {
		f := w.during
		w.during = nil
		f()
	}
	w.ranges = append(w.ranges, p)
	return nil
}
func outRead(t *testing.T, s *session, j types.JID, id string, want int) {
	t.Helper()
	result, err := s.visibleRead(s.ctx, request{Op: "readThrough", JID: j.String(), ID: id})
	if err != nil || result["unread"] != want || result["ok"] != true {
		t.Fatalf("read %s: %v %v", id, result, err)
	}
}
func drainRead(t *testing.T, s *session, w *recordingReadWire) time.Duration {
	t.Helper()
	wait, err := s.flushReads(s.ctx, w)
	if err != nil {
		t.Fatal(err)
	}
	return wait
}

func TestVisibleGroupRangeAndBatchedReceipts(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("333", types.GroupServer)
	a, b := types.NewJID("111", types.DefaultUserServer), types.NewJID("222", types.HiddenUserServer)
	if err := s.upsert(j, "group", 0, 0, false); err != nil {
		t.Fatal(err)
	}
	for _, x := range []struct {
		id     string
		sender types.JID
	}{
		{"history", a}, {"z", a}, {"h", a}, {"out", types.EmptyJID}, {"y", b}, {"x", a}, {"a", b},
	} {
		if err := s.save(j.String(), x.id, 30, x.sender.IsEmpty(), "", "text", "text", nil, x.id != "history"); err != nil {
			t.Fatal(err)
		}
		if !x.sender.IsEmpty() {
			if _, err := s.db.Exec("INSERT INTO message_peers VALUES(?,?,?)", j.String(), x.id, x.sender.String()); err != nil {
				t.Fatal(err)
			}
		}
	}
	if _, err := s.db.Exec("INSERT INTO post_flags(jid,id,hidden) VALUES(?,'h',1)", j.String()); err != nil {
		t.Fatal(err)
	}
	w := &recordingReadWire{policy: types.PrivacySettingAll}
	if _, err := s.thread(request{JID: j.String(), Flag: true}); err != nil {
		t.Fatal(err)
	}
	if drainRead(t, s, w) >= 0 || len(w.receipts)+len(w.ranges) != 0 {
		t.Fatal("fetch marked the chat read")
	}
	outRead(t, s, j, "x", 1)
	outRead(t, s, j, "z", 1) // a delayed viewport must not replace the newer one
	if drainRead(t, s, w) >= 0 || len(w.receipts) != 2 || len(w.ranges) != 1 {
		t.Fatalf("group batches %+v ranges %d", w.receipts, len(w.ranges))
	}
	for _, r := range w.receipts {
		want := map[types.JID][]string{a: {"x", "z"}, b: {"y"}}[r.peer]
		if r.chat != j || r.kind != types.ReceiptTypeRead || !reflect.DeepEqual(r.ids, want) {
			t.Fatalf("wrong audience or ids: %+v", r)
		}
	}
	action := w.ranges[0].Mutations[0].Value.GetMarkChatAsReadAction()
	rng := action.GetMessageRange()
	key := rng.GetMessages()[0].GetKey()
	if !action.GetRead() || rng.GetLastMessageTimestamp() != 30 || key.GetID() != "x" || key.GetFromMe() || key.GetParticipant() != a.String() || key.GetRemoteJID() != j.String() {
		t.Fatal("inexact group range", action)
	}
	outRead(t, s, j, "a", 0)
	outRead(t, s, j, "a", 0)
	drainRead(t, s, w)
	if len(w.ranges) != 2 || len(w.receipts) != 3 || w.receipts[2].ids[0] != "a" {
		t.Fatal("lost arrival or duplicate", w.receipts)
	}
}

func TestReadOfflinePrivacyAndConcurrentRange(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	if err := s.upsert(j, "test", 0, 0, false); err != nil {
		t.Fatal(err)
	}
	add := func(id string, at int64, mine bool) {
		if err := s.save(j.String(), id, at, mine, "", "test", "text", nil, true); err != nil {
			t.Fatal(err)
		}
	}
	add("one", 1, false)
	outRead(t, s, j, "one", 0)
	w := &recordingReadWire{fail: true}
	w.during = func() {
		add("two", 2, false)
		add("reply", 3, true)
		outRead(t, s, j, "reply", 0)
	}
	if drainRead(t, s, w) < 0 {
		t.Fatal("lost pending read")
	}
	w.fail = false
	if _, err := s.db.Exec("UPDATE read_out SET due=0"); err != nil {
		t.Fatal(err)
	}
	if drainRead(t, s, w) >= 0 || len(w.ranges) != 2 || len(w.receipts) != 1 {
		t.Fatal("failed to retry just the pending work", w.receipts, len(w.ranges))
	}
	r := w.receipts[0]
	if r.kind != types.ReceiptTypeReadSelf || r.chat != j || len(r.ids) != 2 {
		t.Fatal("unknown privacy leaked a public receipt", r)
	}
	key := w.ranges[1].Mutations[0].Value.GetMarkChatAsReadAction().GetMessageRange().GetMessages()[0].GetKey()
	if key.GetID() != "reply" || !key.GetFromMe() {
		t.Fatal("newer local range dropped")
	}
	add("three", 4, false)
	outRead(t, s, j, "three", 0)
	if _, err := s.db.Exec("UPDATE chat_setting SET flag=0,stamp=stamp+1 WHERE kind='read'"); err != nil {
		t.Fatal(err)
	}
	drainRead(t, s, w)
	if len(w.ranges) != 2 {
		t.Fatal("delayed range overrode newer manually unread state")
	}
}

func TestPlayedRequiresActiveVoicePlayback(t *testing.T) {
	e, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	s.handle(sample(j, "voice", 120, sampleAudio()))
	p := sampleProvider{make(chan context.Context, 1), make(chan struct{}), nil}
	res, err := s.openNote(e.dir, request{Op: "openAudio", JID: j.String(), ID: "voice"}, p)
	if err != nil {
		t.Fatal(err)
	}
	r := request{Op: "played", JID: j.String(), ID: "voice"}
	r.Transfer = res["token"].(string)
	if _, err = s.visibleRead(s.ctx, r); err == nil {
		t.Fatal("played during download")
	}
	close(p.release)
	waitNote(t, s, r.Transfer, "ready")
	w := &recordingReadWire{policy: types.PrivacySettingNone}
	drainRead(t, s, w)
	if len(w.receipts) != 0 {
		t.Fatal("preload sent playback")
	}
	stale := r
	stale.Transfer += "bad"
	if _, err = s.visibleRead(s.ctx, stale); err == nil {
		t.Fatal("wrong clip token accepted")
	}
	for range 2 {
		if _, err = s.visibleRead(s.ctx, r); err != nil {
			t.Fatal(err)
		}
		drainRead(t, s, w)
	}
	if len(w.receipts) != 1 || w.receipts[0].kind != types.ReceiptTypePlayedSelf || w.receipts[0].ids[0] != "voice" {
		t.Fatal("duplicate or public played", w.receipts)
	}
	s.playing.stop(r.Transfer)
	if _, err = s.visibleRead(s.ctx, r); err == nil {
		t.Fatal("played after closing clip")
	}
}

// Pass the actual outbound app-state payload to a second independent
// account database. No direct updates to its counters or notification rows.
func TestLinkedGroupAlertRoundTrip(t *testing.T) {
	_, a := local(t)
	e, b := local(t)
	b.handle(&events.PairSuccess{})
	e.alertCommand("start")
	j := types.NewJID("1234567890", types.GroupServer)
	for _, s := range []*session{a, b} {
		s.handle(sample(j, "first", 500, sampleAudio()))
		s.handle(sample(j, "next", 500, sampleAudio()))
	}
	alerts := func(want int64) {
		t.Helper()
		entries := e.alertCommand("start")["alerts"].([]object)
		if want == 0 && len(entries) != 0 || want != 0 && (len(entries) != 1 || entries[0]["count"] != want) {
			t.Fatalf("expected %d unread, got %v", want, entries)
		}
	}
	w := &recordingReadWire{policy: types.PrivacySettingAll}
	syncRange := func(want bool) {
		t.Helper()
		n := len(w.ranges)
		drainRead(t, a, w)
		if len(w.ranges) != n+1 {
			t.Fatal("wrong number of patches")
		}
		patch := w.ranges[n]
		mutation := patch.Mutations[0]
		action := mutation.Value.GetMarkChatAsReadAction()
		if action.GetRead() != want || mutation.Index[1] != j.String() {
			t.Fatal("wrong chat or flag")
		}
		b.handle(&events.MarkChatAsRead{JID: j, Timestamp: patch.Timestamp, Action: action})
	}
	alerts(2)
	outRead(t, a, j, "first", 1)
	syncRange(true)
	alerts(1)
	outRead(t, a, j, "next", 0)
	syncRange(true)
	alerts(0)
	if err := a.markPlayed(a.ctx, j, "next"); err != nil {
		t.Fatal(err)
	}
	drainRead(t, a, w)
	played := w.receipts[len(w.receipts)-1]
	if played.kind != types.ReceiptTypePlayed || played.chat != j || played.ids[0] != "next" {
		t.Fatal(played)
	}
	b.handle(&events.Receipt{MessageSource: types.MessageSource{Chat: j, IsFromMe: true}, Type: played.kind, MessageIDs: played.ids, Timestamp: time.Now()})
	if messagesByID(t, b, j)["next"]["incomingPlayed"] != true {
		t.Fatal("playback did not reach linked session")
	}
	if len(w.receipts) != 3 {
		t.Fatal("wrong number of receipts")
	}
	if drainRead(t, b, w) >= 0 || len(w.receipts) != 3 || len(w.ranges) != 2 {
		t.Fatal("reflected peer events")
	}
}

func TestManualChatFlagDoesNotClaimIndividualReads(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("111", types.DefaultUserServer)
	s.handle(sample(j, "first", 500, sampleAudio()))
	w := &recordingReadWire{policy: types.PrivacySettingAll}
	for i, unread := range []bool{false, true} {
		r := request{Op: "seen", JID: j.String(), Flag: unread}
		if i == 0 {
			r.Swipe = &swipeMark{At: 500000, Was: 1, To: 0}
		}
		if result, err := s.swipeRead(s.ctx, r); err != nil || result["error"] != nil {
			t.Fatal(result, err)
		}
		drainRead(t, s, w)
		if len(w.receipts) != 0 || len(w.ranges) != i+1 || w.ranges[i].Mutations[0].Value.GetMarkChatAsReadAction().GetRead() == unread {
			t.Fatal("unexpected chat state")
		}
	}
}
