package whatsapp

import (
	"encoding/json"
	"github.com/polymorfa/hypermeow/proto/waSyncAction"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	mc "github.com/purpshell/meowcaller"
	"google.golang.org/protobuf/proto"
	"strings"
	"testing"
	"time"
)

func TestAlertPrivacyAndDedup(t *testing.T) {
	e, s := local(t)
	if p := e.alertCommand("start"); p["unlinked"] != true || s.alerts.enabled.Load() {
		t.Fatal("service armed before link")
	}
	s.handle(&events.PairSuccess{})
	j := types.NewJID("100", types.DefaultUserServer)
	if err := s.upsert(j, "private display name", 0, 0, false); err != nil {
		t.Fatal(err)
	}
	write := func(id string, mine, live bool) {
		t.Helper()
		if err := s.save(j.String(), id, time.Now().Unix(), mine, "private sender", "private body", "text", nil, live); err != nil {
			t.Fatal(err)
		}
	}
	snapshot := func(count int) []object {
		t.Helper()
		p := e.alertCommand("start")
		b, _ := json.Marshal(p)
		if strings.Contains(string(b), "private") {
			t.Fatal("message details exposed")
		}
		if len(p["alerts"].([]object)) != count {
			t.Fatal(count, p)
		}
		return p["alerts"].([]object)
	}
	write("disabled", false, true)
	snapshot(0)
	write("history", false, false)
	write("mine", true, true)
	snapshot(0)
	write("one", false, true)
	a := snapshot(1)[0]
	token := a["ticket"].(string)
	if len(token) != 32 || e.alertCommand(token)["jid"] != j.String() || e.alertCommand(strings.Repeat("7", 32))["jid"] != nil {
		t.Fatal("bad route")
	}
	write("one", false, true)
	if snapshot(1)[0]["version"] != a["version"] {
		t.Fatal("replayed message alerted")
	}
	write("two", false, true)
	b := snapshot(1)[0]
	if b["ticket"] != token || b["version"] == a["version"] {
		t.Fatal("incorrect update")
	}
	s.handle(&events.Receipt{MessageSource: types.MessageSource{Chat: j, IsFromMe: true}, Type: types.ReceiptTypeReadSelf, MessageIDs: []string{"one"}})
	snapshot(1)
	s.handle(&events.Receipt{MessageSource: types.MessageSource{Chat: j, IsFromMe: true}, Type: types.ReceiptTypeReadSelf, MessageIDs: []string{"two"}})
	snapshot(0)
	if e.alertCommand(token)["jid"] != nil {
		t.Fatal("stale route")
	}
	write("3", false, true)
	snapshot(1)
	s.handle(&events.Mute{JID: j, Action: &waSyncAction.MuteAction{Muted: proto.Bool(true)}})
	write("4", false, true)
	snapshot(0)
	s.handle(&events.Mute{JID: j, Action: &waSyncAction.MuteAction{Muted: proto.Bool(false)}})
	write("5", false, true)
	snapshot(1)
	if _, err := s.thread(request{JID: j.String(), Flag: true}); err != nil {
		t.Fatal(err)
	}
	snapshot(1)
	if err := s.markReadThrough(s.ctx, j, "5", time.Now()); err != nil {
		t.Fatal(err)
	}
	snapshot(0)
	s.handle(&events.Archive{JID: j, Action: &waSyncAction.ArchiveChatAction{Archived: proto.Bool(true)}})
	write("6", false, true)
	snapshot(0)
	s.handle(&events.Archive{JID: j, Action: &waSyncAction.ArchiveChatAction{Archived: proto.Bool(false)}})
	write("7", false, true)
	snapshot(1)
	e.alertCommand("disable")
	write("8", false, true)
	snapshot(0)
	if _, err := e.action(request{Op: "watchAlerts"}); err == nil {
		t.Fatal("page can watch native alerts")
	}
}
func TestAlertWakeAndLogout(t *testing.T) {
	e, s := local(t)
	s.handle(&events.PairSuccess{})
	e.alertCommand("start")
	ch := make(chan object, 1)
	go func() { ch <- e.alertCommand("watch") }()
	s.notifyAlerts()
	select {
	case state := <-ch:
		if state["alerts"] == nil {
			t.Fatal(state)
		}
	case <-time.After(time.Second):
		t.Fatal("late wake")
	}
	go func() { ch <- e.alertCommand("watch") }()
	s.handle(&events.LoggedOut{})
	select {
	case state := <-ch:
		if state["unlinked"] != true {
			t.Fatal(state)
		}
	case <-time.After(time.Second):
		t.Fatal("blocked after logout")
	}
}
func TestAlertIncomingCallDoesNotLeakNameOrAnswer(t *testing.T) {
	e, s := local(t)
	s.handle(&events.PairSuccess{})
	e.alertCommand("start")
	c := &offerFixture{phase: mc.CallPhaseRinging}
	s.ring(c, types.NewJID("123", types.DefaultUserServer), "private name", 0)
	ch := make(chan object, 1)
	go func() { ch <- e.alertCommand("watch") }()
	select {
	case v := <-ch:
		b, _ := json.Marshal(v)
		if v["incoming"] == nil || strings.Contains(string(b), "private name") || c.answers > 0 || c.sinks > 0 || c.players > 0 {
			t.Fatal("incoming alert payload or authorization")
		}
	case <-time.After(time.Second):
		t.Fatal("no incoming alert")
	}
	c.end("missed")
	go func() { ch <- e.alertCommand("watch") }()
	select {
	case v := <-ch:
		if v["incoming"] != nil {
			t.Fatal("stale call alert")
		}
	case <-time.After(time.Second):
		t.Fatal("missed call alert did not clear")
	}
}

func TestNotificationRevision(t *testing.T) {
	e, s := local(t)
	s.handle(&events.PairSuccess{})
	e.alertCommand("start")
	j := types.NewJID("100", types.DefaultUserServer)
	if err := s.upsert(j, "Display", 0, 0, false); err != nil {
		t.Fatal(err)
	}
	write := func(id string) object {
		if err := s.save(j.String(), id, time.Now().Unix(), false, "private", "sample", "text", nil, true); err != nil {
			t.Fatal(err)
		}
		return e.alertCommand("start")["alerts"].([]object)[0]
	}
	run := func(row object, act string) object {
		raw, _ := json.Marshal(notificationAction{Ticket: row["ticket"].(string), Version: row["version"].(string), Action: act})
		return e.alertCommand(string(raw))
	}
	a := write("a")
	if run(a, "preview")["text"] != "sample" {
		t.Fatal("preview missing")
	}
	b := write("b")
	if len(run(a, "read")) > 0 || len(run(a, "preview")) > 0 || len(run(b, "reply")) > 0 || len(run(b, "logout")) > 0 {
		t.Fatal("invalid action accepted")
	}
	private, _ := json.Marshal(notificationAction{Ticket: b["ticket"].(string), Version: b["version"].(string), Action: "read", SkipRead: true})
	if len(e.alertCommand(string(private))) != 0 || run(b, "preview")["text"] != "sample" {
		t.Fatal("private notification action acknowledged a message")
	}
	if run(b, "read")["ok"] != true || len(run(b, "read")) > 0 || len(run(b, "preview")) > 0 {
		t.Fatal("read revision")
	}
}

func TestAlertCorrectedPreview(t *testing.T) {
	e, s := local(t)
	s.handle(&events.PairSuccess{})
	e.alertCommand("start")
	j := types.NewJID("410", types.DefaultUserServer)
	jid := j.String()
	if err := s.upsert(j, "Test", 0, 0, false); err != nil {
		t.Fatal(err)
	}
	save := func(id, body, kind string) {
		t.Helper()
		if err := s.save(jid, id, time.Now().Unix(), false, "", body, kind, nil, true); err != nil {
			t.Fatal(err)
		}
	}
	snapshot := func() object {
		t.Helper()
		rows := e.alertCommand("start")["alerts"].([]object)
		if len(rows) != 1 {
			t.Fatal(rows)
		}
		return rows[0]
	}
	action := func(row object, verb string) object {
		raw, _ := json.Marshal(notificationAction{Ticket: row["ticket"].(string), Version: row["version"].(string), Action: verb})
		return e.alertCommand(string(raw))
	}
	save("first", "before", "text")
	first := snapshot()
	if err := s.edit(jid, "first", time.Now().Unix(), 1, false, "", "corrected", "text", nil); err != nil {
		t.Fatal(err)
	}
	edited := snapshot()
	if first["ticket"] != edited["ticket"] || first["version"] == edited["version"] || first["event"] == nil || first["event"] != edited["event"] {
		t.Fatal("edit failed to rotate only the action revision")
	}
	if len(action(first, "preview")) != 0 || len(action(first, "read")) != 0 || action(edited, "preview")["text"] != "corrected" {
		t.Fatal("invalid preview or old read still active")
	}
	save("second", "another", "text")
	second := snapshot()
	if second["event"] == edited["event"] || second["ticket"] != edited["ticket"] {
		t.Fatal("new arrival should ring on same tag")
	}
	save("second", "private", "ephemeral")
	if len(e.alertCommand("start")["alerts"].([]object)) > 0 || len(action(second, "preview")) > 0 || len(action(second, "read")) > 0 {
		t.Fatal("restricted message is still actionable")
	}
}
func TestAlertHiddenCannotOpen(t *testing.T) {
	e, s := local(t)
	s.handle(&events.PairSuccess{})
	e.alertCommand("start")
	j := types.NewJID("411", types.DefaultUserServer)
	if err := s.upsert(j, "Test", 0, 0, false); err != nil {
		t.Fatal(err)
	}
	if err := s.save(j.String(), "x", time.Now().Unix(), false, "", "body", "text", nil, true); err != nil {
		t.Fatal(err)
	}
	key := e.alertCommand("start")["alerts"].([]object)[0]["ticket"].(string)
	for _, hide := range []bool{true, false} {
		if _, err := s.selectionAction(s.ctx, request{Op: "hide", JID: j.String(), ID: "x", Flag: hide}); err != nil {
			t.Fatal(err)
		}
		if e.alertCommand(key)["expired"] != true || len(e.alertCommand("start")["alerts"].([]object)) != 0 {
			t.Fatal("stale alert after hide or restore", hide)
		}
	}
}

func TestAndroidAlertBatch(t *testing.T) {
	e, s := local(t)
	s.handle(&events.PairSuccess{})
	e.alertCommand("start")
	stamp := time.Now().Unix()
	first := types.NewJID("15551231001", types.DefaultUserServer)
	room := types.NewJID("12345", types.GroupServer)
	for _, j := range []types.JID{first, room} {
		if err := s.upsert(j, "Example", 0, 0, false); err != nil {
			t.Fatal(err)
		}
	}
	save := func(j types.JID, id, body, kind string, at int64) {
		t.Helper()
		if err := s.save(j.String(), id, at, false, "Sender", body, kind, nil, true); err != nil {
			t.Fatal(err)
		}
	}
	save(first, "a", "hello", "text", stamp-20)
	save(room, "b", "טיול", "photo", stamp)
	save(room, "late", "older", "text", stamp-50)
	e.alertCommand("refreshAndroid")
	snapshot := e.alertCommand("watchAndroid")
	rows := snapshot["alerts"].([]object)
	if len(rows) != 2 || rows[0]["jid"] != room.String() || rows[0]["time"] != stamp*1000 {
		t.Fatal("wrong catch-up order")
	}
	keys := []alertKey{}
	for _, r := range rows {
		keys = append(keys, alertKey{Ticket: r["ticket"].(string), Version: r["version"].(string)})
		if r["text"] != nil || r["sender"] != nil || r["name"] != nil {
			t.Fatal("content in private snapshot")
		}
	}
	read := func(k []alertKey) object {
		raw, _ := json.Marshal(notificationAction{Action: "previews", Keys: k})
		return e.alertCommand(string(raw))
	}
	out := read(keys)
	group := out[keys[0].Ticket].(object)
	if len(out) != 2 || group["sender"] != "Sender" || group["group"] != true || group["text"] != "טיול" || group["kind"] != "photo" || group["portrait"] != nil {
		t.Fatal("missing group details or fetched a photo")
	}
	if out[keys[1].Ticket].(object)["sender"] != "" || s.client.IsConnected() {
		t.Fatal("unexpected sender or connection")
	}
	if len(read(append(append(keys, keys...), keys...))) != 0 {
		t.Fatal("unbounded batch")
	}
	save(room, "c", "hidden", "once", stamp+1)
	if got := read(keys); len(got) != 1 || got[keys[0].Ticket] != nil {
		t.Fatal("stale revision returned")
	}
	updated := e.alertCommand("start")["alerts"].([]object)[0]
	keys[0].Version = updated["version"].(string)
	if read(keys)[keys[0].Ticket] != nil {
		t.Fatal("restricted content")
	}
	save(first, "d", "GENIE-ASSISTANT invalid", "text", stamp+2)
	keys[1].Version = e.alertCommand("start")["alerts"].([]object)[0]["version"].(string)
	if read(keys)[keys[1].Ticket].(object)["text"] != "" {
		t.Fatal("invitation in alert")
	}
	e.alertCommand("disable")
	if len(read(keys)) != 0 {
		t.Fatal("stopped delivery still exposes content")
	}
}
