// SPDX-License-Identifier: AGPL-3.0-or-later
package main

import (
	"encoding/json"
	"testing"

	"go.mau.fi/mautrix-meta/pkg/instameow/slidetypes"
	"go.mau.fi/mautrix-meta/pkg/messagix/table"
)

func TestMessengerAlertPolicy(t *testing.T) {
	m := testMessenger(t)
	row := &table.LSDeleteThenInsertThread{ThreadKey: 23, ThreadType: table.ONE_TO_ONE, FolderName: "inbox", LastActivityTimestampMs: 40, UnreadMessageCount: 1, SnippetSenderContactId: 23, Snippet: "hello"}
	full := &table.LSTable{LSDeleteThenInsertThread: []*table.LSDeleteThenInsertThread{row}}
	check := func(want bool) {
		t.Helper()
		rows, err := m.List(m.ctx)
		if err != nil || len(rows) != 1 || rows[0].AlertAllowed != want {
			t.Fatalf("expected alertAllowed=%t, got %+v %v", want, rows, err)
		}
	}
	m.apply(full)
	check(false) // No authenticated message behind this snippet yet.
	m.apply(&table.LSTable{LSInsertMessage: []*table.LSInsertMessage{{ThreadKey: 23, SenderId: 23, MessageId: "in", Text: "hello", TimestampMs: 40}}})
	check(true)
	for _, expected := range []bool{false, true} {
		payload, err := json.Marshal(Chat{AlertAllowed: expected})
		var fields map[string]any
		if err != nil || json.Unmarshal(payload, &fields) != nil || fields["alertAllowed"] != expected {
			t.Fatal("missing alert permission")
		}
	}
	mute := func(until int64) {
		t.Helper()
		if !m.apply(&table.LSTable{LSUpdateThreadMuteSetting: []*table.LSUpdateThreadMuteSetting{{ThreadKey: 23, MuteExpireTimeMS: until}}}) {
			t.Fatal("ignored mute update")
		}
	}
	mute(-1)
	check(false)
	mute(45)
	check(false) // It arrived while muted, even though the mute has since expired.
	mute(30)
	check(true)
	row.MuteExpireTimeMs = -1
	m.apply(full)
	check(false)
	mute(0)
	check(true)
	row.MuteExpireTimeMs = 0
	row.GroupNotificationSettings = 4
	m.apply(full)
	check(false)
	row.GroupNotificationSettings = 0
	row.FolderName = ""
	m.apply(full)
	check(false)
	row.FolderName = "inbox"
	row.Snippet = "unknown"
	m.apply(full)
	check(false)
	row.Snippet = "hello"
	m.apply(full)
	check(true)
	m.apply(&table.LSTable{LSMarkThreadRead: []*table.LSMarkThreadRead{{ThreadKey: 23, LastReadWatermarkTimestampMs: 40}}})
	check(false)
	m.apply(&table.LSTable{LSInsertMessage: []*table.LSInsertMessage{{ThreadKey: 23, SenderId: 7, MessageId: "out", Text: "answer", TimestampMs: 50}}})
	check(false)
}

func TestMessengerHiddenMessagesStayPrivate(t *testing.T) {
	m := testMessenger(t)
	m.apply(&table.LSTable{
		LSDeleteThenInsertThread:  []*table.LSDeleteThenInsertThread{{ThreadKey: 23, ThreadType: table.ONE_TO_ONE, FolderName: "inbox", LastActivityTimestampMs: 40, UnreadMessageCount: 1, SnippetSenderContactId: 23, Snippet: "private"}},
		LSUpsertMessage:           []*table.LSUpsertMessage{{ThreadKey: 23, SenderId: 23, MessageId: "hidden", Text: "private", TimestampMs: 40, MessageHiddenState: int64(1)}},
		LSInsertMessage:           []*table.LSInsertMessage{{ThreadKey: 23, SenderId: 23, MessageId: "expired", Text: "private", TimestampMs: 42, EphemeralDurationInSec: 30}},
		LSDeleteThenInsertMessage: []*table.LSDeleteThenInsertMessage{{ThreadKey: 23, SenderId: 23, MessageId: "unsent", Text: "private", TimestampMs: 44, UnsentTimestampMs: 45}},
	})
	rows, err := m.List(m.ctx)
	if err != nil || len(rows) != 1 || rows[0].Text != "" || rows[0].AlertAllowed || len(m.threads[23].messages) != 0 {
		t.Fatalf("hidden content escaped: %+v %v", rows, err)
	}
}

func TestIGAlertPolicy(t *testing.T) {
	ig, f := makeIG(t)
	row := f.mailbox.ThreadsByFolder.Edges[2].Node.AsIGDirectThread
	check := func(want bool) {
		t.Helper()
		c := ig.chat(row)
		if c.AlertAllowed != want {
			t.Fatalf("expected alertAllowed=%t got %+v", want, c)
		}
	}
	check(false)
	muted := true
	row.IsMuted = &muted
	check(false)
	muted = false
	check(true)
	row.SystemFolder = "PENDING"
	check(false)
	row.SystemFolder = "SPAM"
	check(false)
	row.SystemFolder = "INBOX"
	row.Users[0].FriendshipStatus.IsRestricted = true
	check(false)
	row.Users[0].FriendshipStatus.IsRestricted = false
	blocked := true
	row.Users[0].FriendshipStatus.Blocking = &blocked
	check(false)
	blocked = false
	check(true)
	head := row.SlideMessages.Edges[0].Node
	head.SenderFBID = 7
	check(false)
	head.SenderFBID = 42
	row.MarkedAsUnread = true
	receipts := row.SlideReadReceipts
	row.SlideReadReceipts = nil
	check(false)
	row.SlideReadReceipts = receipts
	for _, privacy := range []string{`"content":{"__typename":"SlideMessageRavenImageContent"}`, `"expiration_timestamp_ms":"120"`, `"view_expiration_timestamp_ms":"120"`} {
		var private slidetypes.Message
		if err := json.Unmarshal([]byte(`{"id":"hidden","timestamp_ms":"94","sender_fbid":"42","igd_snippet":"private",`+privacy+`}`), &private); err != nil {
			t.Fatal(err)
		}
		row.SlideMessages.Edges[0].Node = &private
		check(false)
		if c := ig.chat(row); c.Text != "◉ Instagram" {
			t.Fatal("private media leaked")
		}
	}
}
