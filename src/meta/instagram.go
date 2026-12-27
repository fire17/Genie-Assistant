// SPDX-License-Identifier: AGPL-3.0-or-later
package main

import (
	"cmp"
	"context"
	"errors"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/rs/zerolog"
	"go.mau.fi/mautrix-meta/pkg/instameow"
	"go.mau.fi/mautrix-meta/pkg/instameow/slidetypes"
	"go.mau.fi/mautrix-meta/pkg/messagix/cookies"
	"go.mau.fi/mautrix-meta/pkg/messagix/dgw"
	"go.mau.fi/mautrix-meta/pkg/messagix/httpclient"
	"go.mau.fi/mautrix-meta/pkg/messagix/methods"
	"go.mau.fi/mautrix-meta/pkg/messagix/types"
)

// The socket is a change signal, not a second source of messages. Only
// validated mailbox and history reads may populate the on-device chat feed.
type igAPI interface {
	GetMailbox(context.Context) (*slidetypes.MailboxResponse, error)
	PaginateMailbox(context.Context, *slidetypes.PaginateMailboxRequest) (*slidetypes.PaginateMailboxResponse, error)
	GetThread(context.Context, *slidetypes.GetThreadInfoRequest) (*slidetypes.ThreadInfoResponse, error)
	PaginateMessages(context.Context, *slidetypes.PaginateMessagesRequest) (*slidetypes.PaginateMessagesResponse, error)
	SendMessage(context.Context, *slidetypes.SendTextRequest) (*slidetypes.SendTextResponse, error)
}

type instagram struct {
	api        igAPI
	own        int64 // Interop Messaging FBID, distinct from the public Instagram ID.
	ctx        context.Context
	cancel     context.CancelFunc
	changed    func()
	disconnect func()
	once       sync.Once
	rev        atomic.Uint64
	terminal   atomic.Pointer[error]

	// Serialize graph calls (including index refresh), never the event handler.
	mu      sync.Mutex
	pages   []igPage
	head    igStamp
	history []igHistory
}

type igStamp struct {
	rev uint64
	at  time.Time
}

func (s igStamp) fresh(rev uint64) bool {
	return s.rev == rev && time.Since(s.at) < 15*time.Second
}

type igPage struct {
	chats []Chat
	next  string
}

type igHistory struct {
	jid      string
	before   int64
	stamp    igStamp
	messages []Message
	next     string
}

func newInstagram(ctx context.Context, _ string, session map[string]string, changed func()) (Client, error) {
	jar := &cookies.Cookies{Platform: types.Instagram}
	values := make(map[cookies.MetaCookieName]string)
	for _, set := range [][]cookies.MetaCookieName{cookies.IGRequiredCookies, cookies.IGOptionalCookies} {
		for _, name := range set {
			if value := session[string(name)]; value != "" {
				values[name] = value
			}
		}
	}
	jar.UpdateValues(values)
	if len(jar.GetMissingCookieNames()) != 0 || jar.GetUserID() <= 0 {
		return nil, ErrAuth
	}
	expected := jar.Get(cookies.IGCookieDSUserID)
	lifetime, stop := context.WithCancel(ctx)
	ig := &instagram{ctx: lifetime, cancel: stop, changed: changed}
	client := instameow.NewClient(instameow.ClientParams{
		Cookies: jar, Log: zerolog.Nop(), DisableTyping: true, EventHandler: ig.event,
	})
	ig.api = client
	ig.disconnect = func() {
		client.Disconnect()
		client.GetHTTP().GetHTTPClient().CloseIdleConnections()
	}
	startup, finish := context.WithTimeout(lifetime, 25*time.Second)
	defer finish()
	viewer, mailbox, err := client.LoadIndex(startup)
	if err != nil {
		ig.Close()
		return nil, igError(err)
	}
	ig.own = client.GetOwnFBID()
	if viewer == nil || viewer.ID != expected || jar.Get(cookies.IGCookieDSUserID) != expected || ig.own <= 0 || !client.IsAuthenticated() {
		ig.Close()
		return nil, ErrAuth
	}
	if mailbox == nil || startup.Err() != nil {
		ig.Close()
		return nil, ErrOffline
	}
	ig.setHead(mailbox, 0)
	go ig.listen(client)
	return ig, nil
}

func (ig *instagram) Close() {
	ig.once.Do(func() {
		ig.cancel()
		ig.disconnect()
	})
}

func igError(err error) error {
	switch {
	case errors.Is(err, httpclient.ErrChallengeRequired), errors.Is(err, httpclient.ErrCheckpointRequired), errors.Is(err, httpclient.ErrConsentRequired), errors.Is(err, httpclient.ErrAccountSuspended):
		return ErrChallenge
	case errors.Is(err, httpclient.ErrTokenInvalidated), errors.Is(err, instameow.ErrInboxMissingViewer), errors.Is(err, instameow.ErrUserIDMissing), dgw.IsUnauthorized(err):
		return ErrAuth
	default:
		return ErrOffline
	}
}

func (ig *instagram) check(ctx context.Context) error {
	if failure := ig.terminal.Load(); failure != nil {
		return *failure
	}
	if ig.ctx.Err() != nil || ctx.Err() != nil {
		return ErrOffline
	}
	return nil
}

func (ig *instagram) invalidate() {
	ig.rev.Add(1)
	if ig.ctx.Err() == nil && ig.changed != nil {
		ig.changed()
	}
}

func (ig *instagram) event(_ context.Context, event slidetypes.ClientEvent) error {
	if ig.ctx.Err() != nil {
		return ig.ctx.Err()
	}
	var err error
	switch v := event.(type) {
	case *slidetypes.Delta:
		ig.invalidate()
	case *slidetypes.AuthError:
		err = igError(v.Error)
	case *slidetypes.Disconnected:
		if dgw.IsUnauthorized(v.Error) || errors.Is(v.Error, instameow.ErrUserIDMissing) {
			err = ErrAuth
		}
	}
	if err != nil && ig.terminal.CompareAndSwap(nil, &err) {
		ig.invalidate()
		ig.cancel()
	}
	return err
}

// Instameow retries transient socket losses itself. A stale sequence number
// ends Connect, requiring a fresh snapshot before starting another stream.
func (ig *instagram) listen(client *instameow.Client) {
	for ig.ctx.Err() == nil {
		client.Connect(ig.ctx)
		for delay := time.Second; ; delay = min(delay*2, time.Minute) {
			select {
			case <-ig.ctx.Done():
				return
			case <-time.After(delay):
			}
			ig.mu.Lock()
			ctx, done := context.WithTimeout(ig.ctx, 20*time.Second)
			box, err := client.GetMailbox(ctx)
			done()
			ok := err == nil && box.GetMailbox() != nil && box.Mailbox.UQSeqID > 0
			if ok {
				client.SetSeqID(box.Mailbox.UQSeqID, time.Now())
				ig.setHead(box.Mailbox, ig.rev.Add(1))
			}
			ig.mu.Unlock()
			if ok {
				if ig.ctx.Err() == nil && ig.changed != nil {
					ig.changed()
				}
				break
			}
		}
	}
}

func (ig *instagram) setHead(mailbox *slidetypes.Mailbox, rev uint64) {
	ig.pages = []igPage{ig.page(mailbox.ThreadsByFolder, mailbox.PinnedThreadsV2)}
	ig.head = igStamp{rev, time.Now()}
}

func (ig *instagram) List(ctx context.Context) ([]Chat, error) {
	chats, _, err := ig.ListBefore(ctx, 0)
	return chats, err
}

func (ig *instagram) ListBefore(ctx context.Context, before int64) ([]Chat, bool, error) {
	ig.mu.Lock()
	defer ig.mu.Unlock()
	if err := ig.check(ctx); err != nil {
		return nil, false, err
	}
	i := 0
	if before == 0 {
		rev := ig.rev.Load()
		if !ig.head.fresh(rev) {
			box, err := ig.api.GetMailbox(ctx)
			if err != nil || box.GetMailbox() == nil {
				return nil, false, igError(err)
			}
			ig.setHead(box.Mailbox, rev)
		}
	} else {
		// Keep native cursors inside this account. The UI only echoes the last
		// timestamp. Never treat arbitrary input as a GraphQL pagination token.
		for ; i < len(ig.pages); i++ {
			chats := ig.pages[i].chats
			if len(chats) > 0 && chats[len(chats)-1].At == before {
				break
			}
		}
		if i == len(ig.pages) || i >= 127 {
			return nil, false, ErrInvalid
		}
		cursor := ig.pages[i].next
		if cursor == "" {
			return []Chat{}, false, nil
		}
		i++
		if i == len(ig.pages) {
			req := slidetypes.MakePaginateMailboxRequest(ig.own, cursor, "INBOX", nil)
			box, err := ig.api.PaginateMailbox(ctx, req)
			if err != nil || box == nil || box.Mailbox == nil {
				return nil, false, igError(err)
			}
			page := ig.page(box.Mailbox.ThreadsByFolder, nil)
			if page.next == cursor {
				page.next = ""
			}
			ig.pages = append(ig.pages, page)
		}
	}
	p := ig.pages[i]
	more := p.next != "" && len(p.chats) > 0 && p.chats[len(p.chats)-1].At > 0 && p.chats[len(p.chats)-1].At != before && i < 127
	return slices.Clone(p.chats), more, nil
}

func (ig *instagram) page(folder slidetypes.Edged[slidetypes.Node[slidetypes.WrappedThreadInfo]], pinned []slidetypes.WrappedThreadInfo) igPage {
	page := igPage{chats: make([]Chat, 0, len(folder.Edges)+len(pinned))}
	seen := make(map[string]bool)
	add := func(w slidetypes.WrappedThreadInfo) {
		t := w.AsIGDirectThread
		if t == nil || t.ID == "" || seen[t.ID] {
			return
		}
		seen[t.ID] = true
		page.chats = append(page.chats, ig.chat(t))
	}
	for _, node := range folder.Edges {
		add(node.Node)
	}
	for _, item := range pinned {
		add(item)
	}
	if folder.PageInfo.HasNextPage {
		page.next = folder.PageInfo.EndCursor
	}
	slices.SortStableFunc(page.chats, func(a, b Chat) int { return cmp.Compare(b.At, a.At) })
	return page
}

func (ig *instagram) chat(t *slidetypes.ThreadInfo) Chat {
	group := t.IsGroup || t.ThreadSubtype == slidetypes.ThreadSubtypeGroup || len(t.Users) > 1
	c := Chat{JID: t.ID, Address: t.ID, Name: t.ThreadTitle, Group: group, At: max(0, t.LastActivityTimestampMS.UnixMilli()),
		CanSend: t.SystemFolder != "PENDING" && t.SystemFolder != "SPAM" && t.CreatorBroadcastThreadData == nil && t.TakedownData == nil}
	var names []string
	for _, u := range t.Users {
		if u == nil || u.InteropMessagingUserFBID == ig.own {
			continue
		}
		if !group && u.FriendshipStatus.Blocking != nil && *u.FriendshipStatus.Blocking {
			c.CanSend = false
		}
		if name := cmp.Or(u.FullName, u.Username); name != "" && len(names) < 4 {
			names = append(names, name)
		}
	}
	if len(names) > 0 && (!group || c.Name == "") {
		c.Name = strings.Join(names, ", ")
	}
	c.Name = cmp.Or(c.Name, "Instagram")
	var read int64
	for _, r := range t.SlideReadReceipts {
		if r.ParticipantFBID == ig.own {
			read = max(read, r.WatermarkTimestampMS.UnixMilli())
		}
	}
	var last int64
	var latest *slidetypes.Message
	if t.SlideMessages != nil {
		for _, edge := range t.SlideMessages.Edges {
			m := edge.Node
			if m == nil || m.ThreadFBID != "" && m.ThreadFBID != t.ID {
				continue
			}
			when := m.TimestampMS.UnixMilli()
			if when > last || c.Text == "" {
				last = when
				latest = m
				c.At = max(c.At, when)
				c.Text = igText(m)
				c.Mine = m.SenderFBID == ig.own
			}
			if read > 0 && when > read && m.SenderFBID != ig.own {
				c.Unread++
			}
		}
	}
	// A manual unread flag or a newer thread activity is not a new message.
	// The single-thread response can omit IsMuted. Never treat nil as false.
	if latest != nil && c.CanSend && !c.Mine && c.Unread > 0 && last == c.At &&
		t.IsMuted != nil && !*t.IsMuted && t.HiddenChatInfo == nil && latest.SenderFBID > 0 &&
		!latest.IsReported && !igPrivate(latest) {
		for _, u := range t.Users {
			if u != nil && u.InteropMessagingUserFBID == latest.SenderFBID {
				c.AlertAllowed = !u.FriendshipStatus.IsRestricted && (u.FriendshipStatus.Blocking == nil || !*u.FriendshipStatus.Blocking)
				break
			}
		}
	}
	if t.MarkedAsUnread && c.Unread == 0 {
		c.Unread = 1
	}
	return c
}

func igPrivate(m *slidetypes.Message) bool {
	if m.ViewExpirationTimestampMS.UnixMilli() > 0 || m.ExpirationTimestampMS.UnixMilli() > 0 {
		return true
	}
	switch m.Content.Content.(type) {
	case *slidetypes.MessageContentRavenImage, *slidetypes.MessageContentRavenVideo:
		return true
	}
	return false
}

func igText(m *slidetypes.Message) string {
	if igPrivate(m) {
		return "◉ Instagram"
	}
	switch body := m.Content.Content.(type) {
	case *slidetypes.MessageContentText:
		if body != nil {
			return cmp.Or(body.TextBody, m.TextBody, m.IGDSnippet, "Instagram")
		}
	}
	if text := cmp.Or(m.TextBody, m.IGDSnippet); text != "" {
		return text
	}
	switch m.Content.Content.(type) {
	case *slidetypes.MessageContentImage:
		return "📷 Instagram"
	case *slidetypes.MessageContentVideo:
		return "🎬 Instagram"
	case *slidetypes.MessageContentAudio:
		return "🎙 Instagram"
	case *slidetypes.MessageContentSticker:
		return "🏷 Instagram"
	case *slidetypes.MessageContentFile:
		return "📎 Instagram"
	default:
		return "Instagram"
	}
}

func (ig *instagram) known(jid string) (Chat, bool) {
	for _, p := range ig.pages {
		for _, c := range p.chats {
			if c.JID == jid {
				return c, true
			}
		}
	}
	return Chat{}, false
}

func (ig *instagram) Thread(ctx context.Context, jid string, before int64) ([]Message, error) {
	ig.mu.Lock()
	defer ig.mu.Unlock()
	if err := ig.check(ctx); err != nil {
		return nil, err
	}
	if _, ok := ig.known(jid); !ok {
		return nil, ErrInvalid
	}
	var cursor string
	rev := ig.rev.Load()
	for i := len(ig.history) - 1; i >= 0; i-- {
		old := ig.history[i]
		if old.jid != jid {
			continue
		}
		if old.before == before && old.stamp.fresh(rev) {
			return slices.Clone(old.messages), nil
		}
		if before != 0 && len(old.messages) > 0 && old.messages[0].At == before {
			if old.next == "" {
				return []Message{}, nil
			}
			cursor = old.next
			break
		}
	}
	var block *slidetypes.SlideMessages
	if before == 0 {
		r, err := ig.api.GetThread(ctx, slidetypes.MakeGetThreadInfoRequest(jid))
		if err != nil || r == nil || r.ThreadInfo.AsIGDirectThread == nil {
			return nil, igError(err)
		}
		data := r.ThreadInfo.AsIGDirectThread
		if data.ID != jid {
			return nil, ErrInvalid
		}
		block = data.SlideMessages
	} else {
		if cursor == "" {
			return nil, ErrInvalid
		}
		r, err := ig.api.PaginateMessages(ctx, &slidetypes.PaginateMessagesRequest{
			ThreadID: jid, AfterCursor: &cursor, FirstN: 20, InitialMessagePageCount: 20,
		})
		if err != nil || r == nil || r.ThreadInfo.AsIGDirectThread == nil {
			return nil, igError(err)
		}
		data := r.ThreadInfo.AsIGDirectThread
		if data.ID != jid {
			return nil, ErrInvalid
		}
		block = data.Messages
	}
	if block == nil {
		return nil, ErrOffline
	}
	h := igHistory{jid: jid, before: before, stamp: igStamp{rev, time.Now()}, messages: make([]Message, 0, len(block.Edges))}
	if block.PageInfo.HasNextPage && block.PageInfo.EndCursor != cursor {
		h.next = block.PageInfo.EndCursor
	}
	seen := make(map[string]bool)
	for _, e := range block.Edges {
		m := e.Node
		if m == nil || m.ThreadFBID != "" && m.ThreadFBID != jid {
			continue
		}
		when := m.TimestampMS.UnixMilli()
		key := cmp.Or(m.ID, m.MessageID)
		if key == "" || seen[key] || when <= 0 || before > 0 && when >= before {
			continue
		}
		seen[key] = true
		post := Message{ID: key, Text: igText(m), At: when, Mine: m.SenderFBID == ig.own}
		if !post.Mine && m.Sender != nil {
			post.Sender = cmp.Or(m.Sender.Name, m.Sender.UserDict.FullName, m.Sender.UserDict.Username)
		}
		h.messages = append(h.messages, post)
	}
	slices.SortStableFunc(h.messages, func(a, b Message) int { return cmp.Compare(a.At, b.At) })
	ig.history = slices.DeleteFunc(ig.history, func(old igHistory) bool { return old.jid == jid && old.before == before })
	if len(ig.history) >= 16 {
		ig.history = slices.Delete(ig.history, 0, 1)
	}
	ig.history = append(ig.history, h)
	return slices.Clone(h.messages), nil
}

func (ig *instagram) Send(ctx context.Context, jid, text string) (string, error) {
	ig.mu.Lock()
	defer ig.mu.Unlock()
	if err := ig.check(ctx); err != nil {
		return "", err
	}
	c, ok := ig.known(jid)
	if !ok || strings.TrimSpace(text) == "" {
		return "", ErrInvalid
	}
	if !c.CanSend {
		return "", ErrUnsupported
	}
	// A thread's IM key is not its GraphQL ID. Never fall back to creating
	// a new DM by username when this thread is no longer accessible.
	attribution := "igd_web_chat_tab:in_thread"
	r, err := ig.api.SendMessage(ctx, &slidetypes.SendTextRequest{
		IGThreadIGID:       &jid,
		OfflineThreadingID: strconv.FormatInt(methods.GenerateEpochID(), 10),
		Text:               slidetypes.SensitiveString{Value: text}, SendAttribution: &attribution,
	})
	if err != nil {
		if e := igError(err); e != ErrOffline {
			return "", e
		}
		return "", ErrUncertain
	}
	if r == nil || (r.Message.ID == "" && r.Message.MessageID == "") {
		return "", ErrUncertain
	}
	ig.invalidate()
	return cmp.Or(r.Message.ID, r.Message.MessageID), nil
}
