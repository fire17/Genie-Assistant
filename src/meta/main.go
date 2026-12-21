// SPDX-License-Identifier: AGPL-3.0-or-later
// Companion for a single account. Its only interface is the parent's two
// private pipes. No sockets for IPC, command-line secrets or chat logs.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"os"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

type session struct {
	Provider string            `json:"provider"`
	Cookies  map[string]string `json:"cookies"`
	CacheKey []byte            `json:"cacheKey"`
}

type request struct {
	Ticket int64  `json:"ticket"`
	Op     string `json:"op"`
	JID    string `json:"jid"`
	Text   string `json:"text"`
	Before int64  `json:"before"`
}

type paged interface {
	ListBefore(context.Context, int64) ([]Chat, bool, error)
}

type output struct {
	mu  sync.Mutex
	dst io.Writer
}

func (o *output) send(ticket int64, data map[string]any) {
	data["ticket"] = ticket
	encoded, err := json.Marshal(data)
	if err != nil || len(encoded) > 2<<20 {
		encoded, _ = json.Marshal(map[string]any{"ticket": ticket, "error": "invalid"})
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	_, _ = o.dst.Write(append(encoded, '\n'))
}

func errorCode(err error, sending bool) string {
	for _, kind := range []error{ErrAuth, ErrChallenge, ErrInvalid, ErrUnsupported, ErrUncertain, ErrOffline} {
		if errors.Is(err, kind) {
			return kind.Error()
		}
	}
	if sending {
		return "uncertain"
	}
	return "connection"
}
func limited(value string, max int) string {
	if len(value) <= max {
		return value
	}
	for max > 0 && !utf8.RuneStart(value[max]) {
		max--
	}
	return value[:max] + "…"
}

type inbox struct {
	client Client
	dest   map[string]bool
}

func (b *inbox) list(ctx context.Context, before int64) (map[string]any, error) {
	var chats []Chat
	var more bool
	var err error
	if p, ok := b.client.(paged); ok {
		chats, more, err = p.ListBefore(ctx, before)
	} else if before == 0 {
		chats, err = b.client.List(ctx)
	}
	if err != nil {
		return nil, err
	}
	visible := make([]Chat, 0, min(len(chats), 250))
	var cursor int64
	for _, c := range chats {
		if c.JID == "" || len(c.JID) > 255 || c.At < 0 {
			continue
		}
		if len(visible) >= 250 {
			more = true
			break
		}
		if len(b.dest) >= 4096 {
			if _, known := b.dest[c.JID]; !known {
				more = false
				break
			}
		}
		c.Name = limited(c.Name, 320)
		c.Address = limited(c.Address, 320)
		c.Text = limited(c.Text, 600)
		b.dest[c.JID] = c.CanSend
		visible = append(visible, c)
		cursor = c.At
	}
	if !more || before > 0 && cursor >= before {
		cursor = 0
	}
	return map[string]any{"chats": visible, "more": cursor > 0, "before": cursor}, nil
}
func (b *inbox) handle(ctx context.Context, r request) (map[string]any, error) {
	if r.Before < 0 {
		return nil, ErrInvalid
	}
	if r.Op == "list" {
		return b.list(ctx, r.Before)
	}
	canSend, known := b.dest[r.JID]
	if !known {
		return nil, ErrInvalid
	}
	switch r.Op {
	case "thread":
		rows, err := b.client.Thread(ctx, r.JID, r.Before)
		if err != nil {
			return nil, err
		}
		messages := make([]Message, 0, min(len(rows), 40))
		var cursor int64
		for _, m := range rows[max(0, len(rows)-40):] {
			if m.ID == "" || m.At < 0 || r.Before > 0 && m.At >= r.Before {
				continue
			}
			m.Text = limited(m.Text, 8192)
			m.Sender = limited(m.Sender, 320)
			messages = append(messages, m)
			if cursor == 0 || m.At < cursor {
				cursor = m.At
			}
		}
		if len(messages) < 20 {
			cursor = 0
		}
		return map[string]any{"messages": messages, "more": cursor > 0, "before": cursor}, nil
	case "send":
		if !canSend {
			return nil, ErrUnsupported
		}
		if strings.TrimSpace(r.Text) == "" || utf8.RuneCountInString(r.Text) > 4096 {
			return nil, ErrInvalid
		}
		id, err := b.client.Send(ctx, r.JID, r.Text)
		if err != nil {
			return nil, err
		}
		if id == "" {
			return nil, ErrUncertain
		}
		return map[string]any{"id": id, "sent": true}, nil
	default:
		return nil, ErrInvalid
	}
}

func connect(ctx context.Context, s session, notify func()) (Client, error) {
	if len(s.CacheKey) != 32 {
		return nil, ErrInvalid
	}
	switch s.Provider {
	case "instagram":
		return newInstagram(ctx, ".", s.Cookies, notify)
	case "messenger":
		return newMessenger(ctx, ".", s.Cookies, notify, s.CacheKey)
	default:
		return nil, ErrInvalid
	}
}

func serve(in io.Reader, out *output, open func(context.Context, session, func()) (Client, error)) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	lines := make(chan []byte, 16)
	go func() {
		defer close(lines)
		defer cancel()
		scanner := bufio.NewScanner(in)
		for scanner.Scan() {
			select {
			case lines <- append([]byte(nil), scanner.Bytes()...):
			default:
				return
			}
		}
	}()
	var s session
	if json.Unmarshal(<-lines, &s) != nil {
		return
	}
	changes := make(chan struct{}, 1)
	client, err := open(ctx, s, func() {
		select {
		case changes <- struct{}{}:
		default:
		}
	})
	s = session{}
	if err != nil {
		out.send(0, map[string]any{"error": errorCode(err, false)})
		return
	}
	defer client.Close()
	box := inbox{client: client, dest: make(map[string]bool)}
	// The login result is useful only if the inbox is actually accessible.
	initCtx, stop := context.WithTimeout(ctx, 25*time.Second)
	first, err := box.list(initCtx, 0)
	stop()
	if err != nil {
		out.send(0, map[string]any{"error": errorCode(err, false)})
		return
	}
	out.send(0, map[string]any{"ready": true})
	var wake <-chan time.Time
	for {
		select {
		case <-ctx.Done():
			return
		case <-changes:
			if wake == nil {
				wake = time.After(750 * time.Millisecond)
			}
		case <-wake:
			wake = nil
			first = nil
			out.send(0, map[string]any{"changed": true})
		case line, ok := <-lines:
			if !ok || ctx.Err() != nil {
				return
			}
			var r request
			if json.Unmarshal(line, &r) != nil || r.Ticket <= 0 {
				return
			}
			if r.Op == "list" && r.Before == 0 && first != nil {
				out.send(r.Ticket, first)
				first = nil
				continue
			}
			task, stop := context.WithTimeout(ctx, 25*time.Second)
			data, err := box.handle(task, r)
			stop()
			if err != nil {
				data = map[string]any{"error": errorCode(err, r.Op == "send")}
			}
			out.send(r.Ticket, data)
		}
	}
}

func main() {
	// Keep library diagnostics, including panic text, out of the IPC protocol.
	log.SetOutput(io.Discard)
	dst := os.Stdout
	os.Stdout = os.Stderr
	serve(os.Stdin, &output{dst: dst}, connect)
}
