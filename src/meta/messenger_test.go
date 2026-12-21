// SPDX-License-Identifier: AGPL-3.0-or-later
package main

import (
	"bytes"
	"context"
	"errors"
	"os"
	"sync"
	"testing"
	"time"

	"go.mau.fi/mautrix-meta/pkg/messagix"
	"go.mau.fi/mautrix-meta/pkg/messagix/httpclient"
	"go.mau.fi/mautrix-meta/pkg/messagix/socket"
	"go.mau.fi/mautrix-meta/pkg/messagix/table"
	"go.mau.fi/whatsmeow/proto/waCommon"
	"go.mau.fi/whatsmeow/proto/waConsumerApplication"
	"go.mau.fi/whatsmeow/proto/waMsgApplication"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
)

func testMessenger(t *testing.T) *messengerClient {
	t.Helper()
	m := newMessengerIndex(7, func() {})
	m.ctx, m.cancel = context.WithCancel(t.Context())
	m.onWeb(m.ctx, &messagix.ConnectedEvent{})
	m.execute = func(context.Context, ...socket.Task) (*table.LSTable, error) {
		t.Fatalf("unexpected web message request")
		return nil, ErrInvalid
	}
	return m
}

func TestMessengerRequiresAuthenticatedAccount(t *testing.T) {
	if _, err := newMessenger(t.Context(), t.TempDir(), nil, nil, nil); !errors.Is(err, ErrAuth) {
		t.Fatal(err)
	}
	if messengerError(httpclient.ErrCheckpointRequired) != ErrChallenge || messengerError(httpclient.ErrTokenInvalidated) != ErrAuth {
		t.Fatal("invalid session status")
	}
	m := testMessenger(t)
	m.onWeb(m.ctx, &messagix.TransientDisconnectEvent{})
	if _, e := m.List(m.ctx); e != ErrOffline {
		t.Fatal(e)
	}
	m.onWeb(m.ctx, &messagix.ReconnectedEvent{})
	if _, e := m.List(m.ctx); e != nil {
		t.Fatal(e)
	}
	m.onWeb(m.ctx, &messagix.PermanentErrorEvent{})
	if _, e := m.List(m.ctx); e != ErrAuth {
		t.Fatal(e)
	}
}
func TestMessengerTimeline(t *testing.T) {
	m := testMessenger(t)
	m.apply(&table.LSTable{
		LSVerifyContactRowExists: []*table.LSVerifyContactRowExists{{ContactId: 23, Name: "Test sender"}},
		LSDeleteThenInsertThread: []*table.LSDeleteThenInsertThread{
			{ThreadKey: 23, ThreadType: table.ONE_TO_ONE, LastActivityTimestampMs: 12},
			{ThreadKey: 45, ThreadName: "Test group", ThreadType: table.GROUP_THREAD, LastActivityTimestampMs: 10},
			{ThreadKey: 46, ThreadType: table.ONE_TO_ONE, FolderName: "spam", LastActivityTimestampMs: 16},
		},
		LSUpsertMessage: []*table.LSUpsertMessage{{ThreadKey: 45, SenderId: 23, MessageId: "first", Text: "Example", TimestampMs: 10}},
	})
	m.onWeb(m.ctx, &table.LSTable{LSInsertMessage: []*table.LSInsertMessage{
		{ThreadKey: 45, SenderId: 7, MessageId: "second", Text: "ניסיון", TimestampMs: 15},
		{ThreadKey: 45, SenderId: 7, MessageId: "second", Text: "ניסיון", TimestampMs: 15},
		{ThreadKey: 45, SenderId: 23, MessageId: "temporary", Text: "temporary", EphemeralDurationInSec: 120, TimestampMs: 16},
	}})
	list, err := m.List(m.ctx)
	if err != nil || len(list) != 2 || list[0].JID != "45" || !list[0].Group || list[0].Text != "ניסיון" || list[1].Name != "Test sender" || !list[0].CanSend {
		t.Fatal(list, err)
	}
	posts, err := m.Thread(m.ctx, "45", 0)
	if err != nil || len(posts) != 2 || posts[0].Sender != "Test sender" || !posts[1].Mine {
		t.Fatal(posts, err)
	}
	m.apply(&table.LSTable{
		LSEditMessage:      []*table.LSEditMessage{{MessageID: "first", Text: "Edited"}},
		LSDeleteMessage:    []*table.LSDeleteMessage{{ThreadKey: 45, MessageId: "second"}},
		LSMarkThreadReadV2: []*table.LSMarkThreadReadV2{{ThreadKey: 45, LastReadWatermarkTimestampMs: 16}},
	})
	posts, err = m.Thread(m.ctx, "45", 0)
	if err != nil || len(posts) != 1 || posts[0].Text != "Edited" {
		t.Fatal(posts, err)
	}
	if m.threads[45].chat.Unread != 0 {
		t.Fatal("lost read watermark")
	}
	if _, e := m.Thread(m.ctx, "46", 0); e != ErrInvalid {
		t.Fatal("spam exposed")
	}
	if _, e := m.Send(m.ctx, "045", "test"); e != ErrInvalid {
		t.Fatal("ambiguous id")
	}
}

func TestMessengerHistoryAndConfirmedSend(t *testing.T) {
	m := testMessenger(t)
	m.apply(&table.LSTable{LSDeleteThenInsertThread: []*table.LSDeleteThenInsertThread{{ThreadKey: 23, ThreadType: table.ONE_TO_ONE, LastActivityTimestampMs: 44}}})
	m.execute = func(ctx context.Context, tasks ...socket.Task) (*table.LSTable, error) {
		task := tasks[0].(*socket.FetchMessagesTask)
		if task.ThreadKey != 23 || task.Direction != 0 {
			t.Fatal(task)
		}
		return &table.LSTable{LSInsertMessage: []*table.LSInsertMessage{{ThreadKey: 23, TimestampMs: 44, SenderId: 23, MessageId: "A", Text: "hello"}}}, nil
	}
	posts, err := m.Thread(m.ctx, "23", 0)
	if err != nil || len(posts) != 1 || posts[0].Text != "hello" {
		t.Fatal(posts, err)
	}
	m.execute = func(ctx context.Context, tasks ...socket.Task) (*table.LSTable, error) {
		task := tasks[0].(*socket.SendMessageTask)
		if task.ThreadId != 23 || task.Text != "answer" || task.SendType != table.TEXT {
			t.Fatal(task)
		}
		return &table.LSTable{LSReplaceOptimsiticMessage: []*table.LSReplaceOptimsiticMessage{{OfflineThreadingId: "other", MessageId: "B"}, {OfflineThreadingId: messengerID(task.Otid), MessageId: "C"}}}, nil
	}
	if id, e := m.Send(m.ctx, "23", "answer"); id != "C" || e != nil {
		t.Fatal(id, e)
	}
	m.execute = func(context.Context, ...socket.Task) (*table.LSTable, error) { return &table.LSTable{}, nil }
	if _, e := m.Send(m.ctx, "23", "unknown"); e != ErrUncertain {
		t.Fatal(e)
	}
	posts, err = m.Thread(m.ctx, "23", 0)
	if err != nil || len(posts) != 2 || posts[1].ID != "C" || !posts[1].Mine {
		t.Fatal(posts, err)
	}
	posts, err = m.Thread(m.ctx, "23", posts[1].At)
	if err != nil || len(posts) != 1 || posts[0].ID != "A" {
		t.Fatal(posts, err)
	}
}

func testFBMessage() *events.FBMessage {
	peer := types.NewJID("22", types.MessengerServer)
	return &events.FBMessage{Info: types.MessageInfo{ID: "first", Timestamp: time.UnixMilli(80), MessageSource: types.MessageSource{Chat: peer, Sender: peer}}, Message: messengerSecureBody("Synthetic secure message")}
}
func TestMessengerEncryptedDevice(t *testing.T) {
	m := testMessenger(t)
	dir := t.TempDir()
	key := make([]byte, 32)
	m.disk = loadMessengerCache(dir, m.self, key)
	m.apply(&table.LSTable{
		LSVerifyHybridThreadExists: []*table.LSVerifyHybridThreadExists{{ThreadKey: 11, ThreadJID: 22, ThreadType: table.ENCRYPTED_OVER_WA_ONE_TO_ONE}},
		LSDeleteThenInsertThread:   []*table.LSDeleteThenInsertThread{{ThreadKey: 11, ThreadType: table.ONE_TO_ONE, LastActivityTimestampMs: 66, ThreadName: "Sample"}},
	})
	m.onSecure(testFBMessage())
	list, err := m.List(m.ctx)
	if err != nil || len(list) != 1 || list[0].JID != "22" || list[0].CanSend {
		t.Fatal(err, list)
	}
	if _, e := m.Send(m.ctx, "22", "should not send"); e != ErrUnsupported {
		t.Fatal(e)
	}
	m.saveMessages()
	sealed, err := os.ReadFile(m.disk.file)
	if err != nil || bytes.Contains(sealed, []byte("Synthetic secure message")) {
		t.Fatal("cache protection", err)
	}
	fresh := testMessenger(t)
	fresh.disk = loadMessengerCache(dir, m.self, key)
	fresh.restoreSecureMessages()
	if fresh.threads[22] == nil || fresh.threads[22].verified {
		t.Fatal("cache incorrectly granted permission")
	}
	rows, e := fresh.Thread(fresh.ctx, "22", 0)
	if e != nil || len(rows) != 1 || rows[0].Text != "Synthetic secure message" {
		t.Fatal(rows, e)
	}
	other := testMessenger(t)
	other.disk = loadMessengerCache(dir, 991, key)
	other.restoreSecureMessages()
	if len(other.threads) != 0 {
		t.Fatal("cross-account cache")
	}
	target := "first"
	revoke := testFBMessage()
	revoke.Message = &waConsumerApplication.ConsumerApplication{Payload: &waConsumerApplication.ConsumerApplication_Payload{Payload: &waConsumerApplication.ConsumerApplication_Payload_ApplicationData{
		ApplicationData: &waConsumerApplication.ConsumerApplication_ApplicationData{ApplicationContent: &waConsumerApplication.ConsumerApplication_ApplicationData_Revoke{
			Revoke: &waConsumerApplication.ConsumerApplication_RevokeMessage{Key: &waCommon.MessageKey{ID: &target}}}},
	}}}
	m.onSecure(revoke)
	m.saveMessages()
	if _, err = os.Stat(m.disk.file); !os.IsNotExist(err) {
		t.Fatal("revocation not persisted")
	}
	temporary := testFBMessage()
	seconds := uint32(120)
	temporary.FBApplication = &waMsgApplication.MessageApplication{Metadata: &waMsgApplication.MessageApplication_Metadata{Ephemeral: &waMsgApplication.MessageApplication_Metadata_ChatEphemeralSetting{ChatEphemeralSetting: &waMsgApplication.MessageApplication_EphemeralSetting{EphemeralExpiration: &seconds}}}}
	m.onSecure(temporary)
	if len(m.threads[22].messages) != 0 {
		t.Fatal("ephemeral retained")
	}
}

func TestMessengerConcurrentEventsAndBoundedWindow(t *testing.T) {
	m := testMessenger(t)
	m.disk = loadMessengerCache(t.TempDir(), m.self, make([]byte, 32))
	go m.cacheLoop()
	var wg sync.WaitGroup
	for count := range 3 {
		wg.Go(func() {
			for i := range 101 {
				evt := testFBMessage()
				evt.Info.ID = messengerID(int64(count*101 + i + 1))
				evt.Info.Timestamp = time.UnixMilli(int64(count*101 + i + 1))
				m.onSecure(evt)
				if _, err := m.List(m.ctx); err != nil {
					t.Error(err)
				}
			}
		})
	}
	wg.Wait()
	m.cancel()
	select {
	case <-m.disk.stopped:
	case <-time.After(time.Second):
		t.Fatal("cache loop leaked")
	}
	if len(m.threads[22].messages) != messengerWindow {
		t.Fatal("unbounded history")
	}
}

func TestMessengerCutoverAndPermissions(t *testing.T) {
	m := testMessenger(t)
	m.apply(&table.LSTable{
		LSVerifyHybridThreadExists: []*table.LSVerifyHybridThreadExists{{
			ThreadKey: 77, ThreadJID: 88, ThreadType: table.ENCRYPTED_OVER_WA_GROUP,
			IsGroupThread: true, LastActivityTimestampMS: 62, LastReadWatermarkTimestampMS: 60,
		}},
		LSCreateOpenToE2EEThreadLink: []*table.LSCreateOpenToE2EEThreadLink{{OpenThreadID: 66, ArmadilloThreadID: 77}},
		LSDeleteThenInsertThread: []*table.LSDeleteThenInsertThread{
			{ThreadKey: 66, ThreadType: table.GROUP_THREAD, FolderName: "e2ee_cutover", LastActivityTimestampMs: 31},
			{ThreadKey: 55, ThreadType: table.ONE_TO_ONE, LastActivityTimestampMs: 44},
		},
		LSVerifyContactRowExists: []*table.LSVerifyContactRowExists{{ContactId: 55, IsBlocked: true}},
	})
	chats, err := m.List(m.ctx)
	if err != nil || len(chats) != 2 || chats[0].JID != "88" || !chats[0].Group || chats[0].Unread != 1 || chats[0].CanSend || chats[1].CanSend {
		t.Fatal(err, chats)
	}
	for _, id := range []string{"55", "66", "77", "88"} {
		if _, err := m.Send(m.ctx, id, "no downgrade"); err != ErrUnsupported {
			t.Fatal(id, err)
		}
	}
	m.apply(&table.LSTable{LSVerifyContactRowExists: []*table.LSVerifyContactRowExists{{ContactId: 55, IsBlocked: false}}})
	chats, err = m.List(m.ctx)
	if err != nil || !chats[1].CanSend {
		t.Fatal(err, chats)
	}
}

func TestMessengerInboxPaging(t *testing.T) {
	m := testMessenger(t)
	batch := &table.LSTable{}
	for i := int64(1); i <= 211; i++ {
		batch.LSDeleteThenInsertThread = append(batch.LSDeleteThenInsertThread, &table.LSDeleteThenInsertThread{ThreadKey: i, ThreadType: table.ONE_TO_ONE, LastActivityTimestampMs: max(11, i)})
	}
	m.apply(batch)
	page, more, err := m.ListBefore(m.ctx, 0)
	if err != nil || len(page) != 200 || !more || page[199].At != 12 {
		t.Fatal(err, len(page), more)
	}
	page, more, err = m.ListBefore(m.ctx, page[199].At)
	if err != nil || len(page) != 11 || more || page[0].At != 11 {
		t.Fatal(err, len(page), more)
	}
}
