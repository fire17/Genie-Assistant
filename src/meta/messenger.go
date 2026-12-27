// SPDX-License-Identifier: AGPL-3.0-or-later
package main

import (
	"context"
	"errors"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/rs/zerolog"
	"go.mau.fi/mautrix-meta/pkg/messagix"
	"go.mau.fi/mautrix-meta/pkg/messagix/cookies"
	"go.mau.fi/mautrix-meta/pkg/messagix/httpclient"
	"go.mau.fi/mautrix-meta/pkg/messagix/methods"
	"go.mau.fi/mautrix-meta/pkg/messagix/socket"
	"go.mau.fi/mautrix-meta/pkg/messagix/table"
	"go.mau.fi/mautrix-meta/pkg/messagix/types"
	"go.mau.fi/whatsmeow"
)

type messengerClient struct {
	ctx                           context.Context
	cancel                        context.CancelFunc
	changed                       func()
	self                          int64
	cursor                        string
	execute                       func(context.Context, ...socket.Task) (*table.LSTable, error)
	web                           *messagix.Client
	mu                            sync.Mutex
	online, invalid, secureOnline bool
	secure                        *whatsmeow.Client
	ready                         chan struct{}
	threads                       map[int64]*messengerThread
	names                         map[int64]string
	blockedContacts               map[int64]bool
	encryptedIDs                  map[int64]int64
	disk                          *messengerCache
	stopped                       chan struct{}
}

type messengerThread struct {
	chat                          Chat
	kind                          table.ThreadType
	blocked, disappearing, hidden bool
	verified                      bool
	alertInbox                    bool
	muteUntil                     int64
	lastRead                      int64
	messages                      []messengerPost
	fetched                       int64
	receive                       chan struct{}
}

type messengerPost struct {
	Message
	From      int64
	Encrypted bool
}

func newMessengerIndex(self int64, changed func()) *messengerClient {
	return &messengerClient{self: self, changed: changed, ready: make(chan struct{}), stopped: make(chan struct{}),
		threads: make(map[int64]*messengerThread), names: make(map[int64]string), blockedContacts: make(map[int64]bool), encryptedIDs: make(map[int64]int64)}
}

func messengerError(err error) error {
	switch {
	case errors.Is(err, httpclient.ErrChallengeRequired), errors.Is(err, httpclient.ErrConsentRequired), errors.Is(err, httpclient.ErrCheckpointRequired):
		return ErrChallenge
	case errors.Is(err, httpclient.ErrTokenInvalidated), errors.Is(err, httpclient.ErrAccountSuspended):
		return ErrAuth
	default:
		return ErrOffline
	}
}

// The inbox request must authenticate the very account that just signed in.
// Never report a connection from a cookie, a saved key, or a web redirect alone.
func newMessenger(ctx context.Context, dir string, values map[string]string, changed func(), cacheKey []byte) (Client, error) {
	jar := &cookies.Cookies{Platform: types.Facebook}
	auth := make(map[cookies.MetaCookieName]string)
	for _, key := range []cookies.MetaCookieName{cookies.FBCookieCUser, cookies.FBCookieXS, cookies.MetaCookieDatr, cookies.FBCookieSB, cookies.FBCookieFR} {
		if v := values[string(key)]; v != "" {
			auth[key] = v
		}
	}
	jar.UpdateValues(auth)
	uid := jar.GetUserID()
	if uid <= 0 || len(jar.GetMissingCookieNames()) != 0 {
		return nil, ErrAuth
	}
	m := newMessengerIndex(uid, changed)
	m.web = messagix.NewClient(jar, zerolog.Nop(), &messagix.Config{})
	boot, done := context.WithTimeout(ctx, 28*time.Second)
	defer done()
	user, initial, err := m.web.LoadMessagesPage(boot)
	if err != nil {
		return nil, messengerError(err)
	}
	if user == nil || user.GetFBID() != uid || jar.GetUserID() != uid {
		return nil, ErrAuth
	}
	m.ctx, m.cancel = context.WithCancel(ctx)
	m.execute = m.web.ExecuteTasks
	m.cursor = m.web.GetCursor(1)
	m.disk = loadMessengerCache(dir, uid, cacheKey)
	m.restoreSecureMessages()
	m.apply(initial)
	m.web.SetEventHandler(m.onWeb)
	if err = m.web.Connect(m.ctx); err != nil {
		m.cancel()
		return nil, messengerError(err)
	}
	select {
	case <-boot.Done():
		m.cancel()
		return nil, ErrOffline
	case <-m.ready:
	}
	m.mu.Lock()
	invalid := m.invalid
	m.mu.Unlock()
	if invalid {
		m.cancel()
		return nil, ErrAuth
	}
	go m.secureSession(dir)
	return m, nil
}

func (m *messengerClient) Close() {
	m.cancel()
	select {
	case <-m.stopped:
	case <-time.After(1800 * time.Millisecond):
	}
}

func (m *messengerClient) onWeb(_ context.Context, event any) {
	if m.ctx.Err() != nil {
		return
	}
	if t, ok := event.(*table.LSTable); ok {
		changed := m.apply(t)
		if t != nil {
			m.web.PostHandlePublishResponse(t)
		}
		if changed {
			m.changed()
		}
		return
	}
	m.mu.Lock()
	switch event.(type) {
	case *messagix.ConnectedEvent, *messagix.ReconnectedEvent:
		m.online = true
	case *messagix.TransientDisconnectEvent:
		m.online = false
	case *messagix.PermanentErrorEvent:
		m.online = false
		m.invalid = true
	default:
		m.mu.Unlock()
		return
	}
	if m.online || m.invalid {
		select {
		case <-m.ready:
		default:
			close(m.ready)
		}
	}
	m.mu.Unlock()
	m.changed()
}

func messengerID(id int64) string { return strconv.FormatInt(id, 10) }
func messengerParse(v string) int64 {
	n, err := strconv.ParseInt(v, 10, 64)
	if err != nil || n < 1 || v != messengerID(n) {
		return 0
	}
	return n
}
func (m *messengerClient) usable() error {
	if m.invalid {
		return ErrAuth
	}
	if !m.online || m.ctx.Err() != nil {
		return ErrOffline
	}
	return nil
}
func (m *messengerClient) canWrite(t *messengerThread) bool {
	if !t.verified || t.hidden || t.blocked || t.disappearing || (!t.chat.Group && m.blockedContacts[messengerParse(t.chat.JID)]) {
		return false
	}
	switch t.kind {
	case table.ENCRYPTED_OVER_WA_ONE_TO_ONE, table.ENCRYPTED_OVER_WA_GROUP:
		return m.secureOnline && m.secure != nil
	case table.ONE_TO_ONE, table.GROUP_THREAD:
		return true
	default:
		return false
	}
}

// A thread snippet can refer to a different message after a removal, edit
// or reconnect. Authorize only the exact, visible, inbound head we indexed.
// Verification or cached history alone gives no notification permission.
func (m *messengerClient) alertAllowed(t *messengerThread) bool {
	c := t.chat
	if !t.alertInbox || t.muteUntil < 0 || t.muteUntil >= c.At || (t.muteUntil > 0 && t.muteUntil > time.Now().UnixMilli()) {
		return false
	}
	if c.Mine || c.Unread <= 0 || c.At <= t.lastRead || c.Text == "" || len(t.messages) == 0 {
		return false
	}
	last := t.messages[len(t.messages)-1]
	return !last.Mine && last.From > 0 && last.From != m.self && !m.blockedContacts[last.From] &&
		last.At == c.At && messengerTrim(last.Text, 500) == c.Text
}

func (m *messengerClient) List(ctx context.Context) ([]Chat, error) {
	rows, _, err := m.ListBefore(ctx, 0)
	return rows, err
}

func (m *messengerClient) ListBefore(ctx context.Context, before int64) ([]Chat, bool, error) {
	if before < 0 {
		return nil, false, ErrInvalid
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.usable(); err != nil {
		return nil, false, err
	}
	out := make([]Chat, 0, len(m.threads))
	for id, t := range m.threads {
		if t.hidden || t.chat.At <= 0 || (before > 0 && t.chat.At >= before) {
			continue
		}
		c := t.chat
		c.CanSend = m.canWrite(t)
		c.AlertAllowed = c.CanSend && m.alertAllowed(t)
		if c.Name == "" && !c.Group {
			c.Name = m.names[id]
		}
		if c.Name == "" {
			c.Name = "Messenger · " + c.JID
		}
		c.Address = c.Name
		out = append(out, c)
	}
	slices.SortFunc(out, func(a, b Chat) int {
		if a.At > b.At {
			return -1
		}
		if b.At > a.At {
			return 1
		}
		return strings.Compare(a.JID, b.JID)
	})
	// Include ties so a strict timestamp cursor cannot skip a conversation.
	n := min(len(out), 200)
	for n < len(out) && out[n].At == out[n-1].At {
		n++
	}
	return out[:n], n < len(out), nil
}

func (m *messengerClient) Thread(ctx context.Context, jid string, before int64) ([]Message, error) {
	id := messengerParse(jid)
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.usable(); err != nil {
		return nil, err
	}
	t := m.threads[id]
	if t == nil || t.hidden || before < 0 {
		return nil, ErrInvalid
	}
	// A history request is read-only. Never issue a CreateThreadTask or
	// fall back to the public mailbox for an encrypted conversation.
	if !t.kind.IsWhatsApp() && !t.disappearing && len(t.messages) < messengerWindow && (before > 0 || len(t.messages) == 0) &&
		(len(t.messages) == 0 || t.messages[0].At >= before) && time.Now().UnixMilli() >= t.fetched {
		t.fetched = time.Now().Add(3 * time.Second).UnixMilli()
		task := &socket.FetchMessagesTask{ThreadKey: id, Cursor: m.cursor, SyncGroup: 1, ReferenceTimestampMs: time.Now().UnixMilli()}
		if len(t.messages) > 0 {
			task.ReferenceMessageId = t.messages[0].ID
			task.ReferenceTimestampMs = t.messages[0].At
		}
		wait := t.receive
		err := m.fetchMessages(ctx, task, wait)
		if err != nil {
			return nil, messengerError(err)
		}
		if err = m.usable(); err != nil {
			return nil, err
		}
		if m.threads[id] != t || t.hidden {
			return nil, ErrInvalid
		}
	}
	end := len(t.messages)
	if before > 0 {
		for end > 0 && t.messages[end-1].At >= before {
			end--
		}
	}
	out := make([]Message, 0, min(end, 40))
	for _, p := range t.messages[max(0, end-40):end] {
		msg := p.Message
		if t.chat.Group && !msg.Mine {
			msg.Sender = m.names[p.From]
		}
		out = append(out, msg)
	}
	return out, nil
}

// Caller holds m.mu. Never block the event listener on a network fetch.
func (m *messengerClient) fetchMessages(ctx context.Context, task *socket.FetchMessagesTask, wait <-chan struct{}) error {
	m.mu.Unlock()
	defer m.mu.Lock()
	page, err := m.execute(ctx, task)
	if err == nil {
		m.apply(page)
		// The result can also be a later socket event.
		select {
		case <-wait:
		case <-ctx.Done():
		case <-time.After(1400 * time.Millisecond):
		}
	}
	return err
}

func (m *messengerClient) Send(ctx context.Context, jid, text string) (string, error) {
	id := messengerParse(jid)
	if id == 0 || strings.TrimSpace(text) == "" || len(text) > 16384 {
		return "", ErrInvalid
	}
	m.mu.Lock()
	if err := m.usable(); err != nil {
		m.mu.Unlock()
		return "", err
	}
	t := m.threads[id]
	if t == nil || !m.canWrite(t) {
		m.mu.Unlock()
		return "", ErrUnsupported
	}
	kind, secure := t.kind, m.secure
	m.mu.Unlock()
	var mid string
	var at int64
	if kind.IsWhatsApp() {
		var err error
		mid, at, err = messengerSendSecure(ctx, secure, jid, kind, text)
		if err != nil {
			return "", err
		}
	} else {
		otid := methods.GenerateEpochID()
		task := &socket.SendMessageTask{ThreadId: id, Otid: otid, Source: table.MESSENGER_INBOX_IN_THREAD,
			InitiatingSource: table.FACEBOOK_INBOX, SendType: table.TEXT, SyncGroup: 1, Text: text}
		result, err := m.execute(ctx, task)
		if err != nil {
			return "", ErrUncertain
		}
		mid = messengerSentID(result, otid)
		if mid == "" {
			return "", ErrUncertain
		}
		at, _ = methods.ParseMessageID(mid)
		m.apply(result)
	}
	if at <= 0 {
		at = time.Now().UnixMilli()
	}
	m.mu.Lock()
	if m.threads[id] == t && !t.hidden && !t.disappearing {
		t.add(messengerPost{Message: Message{ID: mid, Text: text, At: at, Mine: true}, From: m.self, Encrypted: kind.IsWhatsApp()})
		if kind.IsWhatsApp() {
			m.saveSoon()
		}
	}
	m.mu.Unlock()
	m.changed()
	return mid, nil
}

func messengerSentID(t *table.LSTable, otid int64) string {
	if t != nil {
		for _, ack := range t.LSReplaceOptimsiticMessage {
			if ack != nil && ack.OfflineThreadingId == messengerID(otid) {
				return ack.MessageId
			}
		}
	}
	return ""
}
