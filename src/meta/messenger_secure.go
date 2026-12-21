// SPDX-License-Identifier: AGPL-3.0-or-later
package main

import (
	"context"
	"path/filepath"
	"time"

	_ "github.com/mattn/go-sqlite3"
	"go.mau.fi/mautrix-meta/pkg/messagix/table"
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waCommon"
	"go.mau.fi/whatsmeow/proto/waConsumerApplication"
	"go.mau.fi/whatsmeow/proto/waMsgApplication"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
)

// Register one device for this account. Restoring the same library store
// across app starts is essential: registering on every start exhausts slots.
func (m *messengerClient) device(dir string) (*sqlstore.Container, *whatsmeow.Client) {
	ctx, cancel := context.WithTimeout(m.ctx, 30*time.Second)
	defer cancel()
	db, err := sqlstore.New(ctx, "sqlite3", filepath.Join(dir, "device.db")+"?_foreign_keys=on&_busy_timeout=3000", nil)
	if err != nil {
		return nil, nil
	}
	dev, err := db.GetFirstDevice(ctx)
	if err != nil || dev == nil {
		db.Close()
		return nil, nil
	}
	if dev.ID != nil && (dev.ID.User != messengerID(m.self) || dev.ID.Server != types.MessengerServer) {
		db.Close()
		return nil, nil
	}
	m.web.SetDevice(dev)
	if dev.ID == nil {
		if m.web.RegisterE2EE(ctx, m.self) != nil || dev.ID == nil || dev.Save(ctx) != nil {
			db.Close()
			return nil, nil
		}
	}
	client, err := m.web.PrepareE2EEClient()
	if err != nil {
		db.Close()
		return nil, nil
	}
	return db, client
}

func (m *messengerClient) secureSession(dir string) {
	defer close(m.stopped)
	if m.disk != nil {
		go m.cacheLoop()
	}
	db, client := m.device(dir)
	if client != nil {
		defer db.Close()
		m.mu.Lock()
		m.secure = client
		m.mu.Unlock()
		client.AddEventHandler(m.onSecure)
		if client.ConnectContext(m.ctx) != nil {
			m.changed()
		}
	}
	<-m.ctx.Done()
	if m.disk != nil {
		<-m.disk.stopped
	}
	if client != nil {
		client.Disconnect()
	}
	m.web.Disconnect()
}

func (m *messengerClient) onSecure(event any) {
	m.mu.Lock()
	if m.ctx.Err() != nil || m.invalid {
		m.mu.Unlock()
		return
	}
	switch evt := event.(type) {
	case *events.Connected:
		m.secureOnline = true
	case *events.Disconnected, *events.LoggedOut:
		m.secureOnline = false
	case *events.FBMessage:
		if !m.applySecure(evt) {
			m.mu.Unlock()
			return
		}
		m.saveSoon()
	default:
		m.mu.Unlock()
		return
	}
	m.mu.Unlock()
	m.changed()
}

// Parse only the payload delivered by the registered device. Never request a
// PIN, expose a view-once preview or preserve disappearing content.
func (m *messengerClient) applySecure(evt *events.FBMessage) bool {
	info := evt.Info
	id := messengerParse(info.Chat.User)
	if id == 0 || info.ID == "" || (info.Chat.Server != types.MessengerServer && info.Chat.Server != types.GroupServer) {
		return false
	}
	p := evt.GetConsumerApplication().GetPayload()
	content := p.GetContent()
	t := m.room(id)
	group := info.Chat.Server == types.GroupServer
	t.kind = table.ENCRYPTED_OVER_WA_ONE_TO_ONE
	if group {
		t.kind = table.ENCRYPTED_OVER_WA_GROUP
	}
	t.chat.Group = group
	if t.hidden {
		return false
	}
	if evt.FBApplication.GetMetadata().GetChatEphemeralSetting().GetEphemeralExpiration() > 0 {
		t.disappearing = true
		t.messages = nil
		t.chat.Text = ""
		return true
	}
	if t.disappearing || content.GetViewOnceMessage() != nil {
		return false
	}
	from := messengerParse(info.Sender.User)
	if info.IsFromMe {
		from = m.self
	}
	if from == 0 {
		return false
	}
	if revoke := p.GetApplicationData().GetRevoke(); revoke != nil {
		for _, msg := range t.messages {
			if msg.ID == revoke.GetKey().GetID() && msg.From == from {
				t.remove(msg.ID)
				return true
			}
		}
		return false
	}
	if edit := content.GetEditMessage(); edit != nil {
		for _, msg := range t.messages {
			if msg.ID == edit.GetKey().GetID() && msg.From == from {
				msg.Text = edit.GetMessage().GetText()
				t.add(msg)
				return true
			}
		}
		return false
	}
	text := content.GetMessageText().GetText()
	if text == "" {
		text = content.GetExtendedTextMessage().GetText().GetText()
	}
	if text == "" {
		text = content.GetImageMessage().GetCaption().GetText()
	}
	if text == "" {
		text = content.GetVideoMessage().GetCaption().GetText()
	}
	if text == "" {
		switch {
		case content.GetAudioMessage() != nil:
			text = "🎙"
		case content.GetImageMessage() != nil:
			text = "📷"
		case content.GetVideoMessage() != nil:
			text = "🎬"
		case content.GetDocumentMessage() != nil || content.GetStickerMessage() != nil:
			text = "📎"
		default:
			return false
		}
	}
	t.verified = true
	t.add(messengerPost{Message: Message{ID: info.ID, At: info.Timestamp.UnixMilli(), Text: text, Mine: info.IsFromMe}, From: from, Encrypted: true})
	m.trimThreads()
	return true
}

func messengerSecureBody(text string) *waConsumerApplication.ConsumerApplication {
	return &waConsumerApplication.ConsumerApplication{
		Payload: &waConsumerApplication.ConsumerApplication_Payload{
			Payload: &waConsumerApplication.ConsumerApplication_Payload_Content{
				Content: &waConsumerApplication.ConsumerApplication_Content{
					Content: &waConsumerApplication.ConsumerApplication_Content_MessageText{
						MessageText: &waCommon.MessageText{Text: &text},
					},
				},
			},
		},
	}
}
func messengerSendSecure(ctx context.Context, client *whatsmeow.Client, id string, kind table.ThreadType, text string) (string, int64, error) {
	if client == nil || !client.IsLoggedIn() {
		return "", 0, ErrOffline
	}
	server := types.MessengerServer
	if kind == table.ENCRYPTED_OVER_WA_GROUP {
		server = types.GroupServer
	}
	resp, err := client.SendFBMessage(ctx, types.NewJID(id, server), messengerSecureBody(text), &waMsgApplication.MessageApplication_Metadata{})
	if err != nil || resp.ID == "" {
		return "", 0, ErrUncertain
	}
	return resp.ID, resp.Timestamp.UnixMilli(), nil
}
