//go:build !android

package whatsapp

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

func TestBrowserAlertPreview(t *testing.T) {
	engine, s := local(t)
	const direct = "7001@lid"
	const group = "8132@g.us"
	const ticket = "0123456789abcdef0123456789abcdef"
	const version = "abcdeabcdeabcdeabcdeabcdeabcde12"
	const input = `{"op":"browserAlertPreview","ticket":"` + ticket + `","version":"` + version + `"}`
	run := func(sql string, args ...any) {
		t.Helper()
		if _, err := s.db.Exec(sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	blank := func(raw string) {
		t.Helper()
		if string(engine.BrowserAlertPreview([]byte(raw))) != "{}" {
			t.Fatal("unexpected preview")
		}
	}
	check := func(name, sender, text, kind string, isGroup bool) {
		t.Helper()
		raw := engine.BrowserAlertPreview([]byte(input))
		var got object
		if json.Unmarshal(raw, &got) != nil || len(got) != 6 || got["name"] != name || got["sender"] != sender ||
			got["text"] != text || got["kind"] != kind || got["group"] != isGroup || got["time"] != float64(5000) {
			t.Fatalf("wrong synthetic notification: %s", raw)
		}
	}
	seed := func(jid, text, kind string, mine bool) {
		t.Helper()
		run("DELETE FROM chat_alerts")
		run("INSERT OR REPLACE INTO messages VALUES(?, 'message', 5, ?, '7001', ?, ?, NULL)", jid, mine, text, kind)
		run("INSERT INTO chat_alerts VALUES(?,?,?,'message')", jid, ticket, version)
	}
	run(`INSERT INTO conversations(jid,name,ts,unread) VALUES ('7001@lid','7001',5,1),('8132@g.us','Workshop',5,1)`)
	seed(direct, "Hello", "text", false)
	blank(input)
	owner, _ := types.ParseJID("15550100101:2@s.whatsapp.net")
	s.client.Store.ID = &owner
	s.handle(&events.PairSuccess{})
	blank(input)
	s.alerts.enabled.Store(true)
	check("", "", "Hello", "text", false)
	run(`INSERT INTO whatsmeow_device(jid,registration_id,noise_key,identity_key,signed_pre_key,signed_pre_key_id,signed_pre_key_sig,adv_key,adv_details,adv_account_sig,adv_account_sig_key,adv_device_sig)
 VALUES(?,1,zeroblob(32),zeroblob(32),zeroblob(32),1,zeroblob(64),zeroblob(32),zeroblob(32),zeroblob(64),zeroblob(32),zeroblob(64))`, owner.String())
	run("INSERT INTO whatsmeow_lid_map VALUES ('7001','15550100001')")
	run("INSERT INTO whatsmeow_contacts(our_jid,their_jid,full_name) VALUES(?,'15550100001@s.whatsapp.net','דוגמה 🌷')", owner.String())
	check("דוגמה 🌷", "", "Hello", "text", false)
	for _, raw := range []string{
		strings.Replace(input, version, ticket, 1), strings.Replace(input, ticket, version, 1),
		strings.Replace(input, "ticket", "Ticket", 1), strings.Replace(input, "Preview", "", 1),
		strings.TrimSuffix(input, "}") + `,"action":"read"}`,
		strings.TrimSuffix(input, "}") + `,"ticket":"` + ticket + `"}`,
		input + input,
	} {
		blank(raw)
	}
	seed(group, "כיתוב לוידאו", "video", false)
	run("INSERT INTO message_peers VALUES('8132@g.us','message','7001@lid')")
	check("Workshop", "דוגמה 🌷", "כיתוב לוידאו", "video", true)
	run("DELETE FROM message_peers")
	run("UPDATE messages SET sender='7001@lid'")
	check("Workshop", "", "כיתוב לוידאו", "video", true)
	seed(group, strings.Repeat("🌷", 340), "photo", false)
	check("Workshop", "", strings.Repeat("🌷", 320), "photo", true)
	seed(group, "private coordinates", "location", false)
	check("Workshop", "", "", "location", true)
	seed(group, "🎙 Voice message", "audio", false)
	check("Workshop", "", "🎙 Voice message", "audio", true)
	seed(group, "GCF1.I.test", "text", false)
	check("Workshop", "", "", "text", true)
	for _, kind := range []string{"masked", "once", "ephemeral", "deleted", "unavailable", "other"} {
		seed(group, "hidden", kind, false)
		blank(input)
	}
	seed(group, "outgoing", "text", true)
	blank(input)
	seed(group, "incoming", "text", false)
	run("UPDATE messages SET body='edited' WHERE jid=?", group)
	blank(input)
	for _, guard := range []string{
		"UPDATE conversations SET unread=0 WHERE jid='8132@g.us'",
		"UPDATE conversations SET archived=1 WHERE jid='8132@g.us'",
		"INSERT INTO post_flags(jid,id,hidden) VALUES('8132@g.us','message',1)",
		"INSERT INTO chat_flags(jid,muted) VALUES('8132@g.us',1)",
	} {
		run(guard)
		seed(group, "hidden", "text", false)
		blank(input)
		run("UPDATE conversations SET archived=0,unread=1; DELETE FROM post_flags; DELETE FROM chat_flags")
	}
	check("Workshop", "", "hidden", "text", true)
	if s.client.IsConnected() {
		t.Fatal("preview connected")
	}
	engine.Close()
	blank(input)
	if engine.current.Load() != nil {
		t.Fatal("preview started a session")
	}
}
