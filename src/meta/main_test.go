// SPDX-License-Identifier: AGPL-3.0-or-later
package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

type demo struct{ calls atomic.Int32 }

func (d *demo) List(context.Context) ([]Chat, error) {
	return []Chat{{JID: "room", CanSend: true, At: 42}, {JID: "news", At: 41}}, nil
}
func (d *demo) Thread(context.Context, string, int64) ([]Message, error) {
	return []Message{{ID: "initial", At: 40, Text: "hello"}, {ID: "follow", At: 48, Text: "next"}}, nil
}
func (d *demo) Send(_ context.Context, _ string, text string) (string, error) {
	d.calls.Add(1)
	if text == "slow" {
		return "", errors.New("synthetic transport diagnostic")
	}
	return "ack", nil
}
func (*demo) Close() {}
func TestSessionBoundary(t *testing.T) {
	for _, id := range []string{"messenger", "instagram"} {
		c, err := connect(context.Background(), session{Provider: id, CacheKey: make([]byte, 32)}, func() {})
		if err != ErrAuth || c != nil {
			t.Fatal("empty sign-in passed")
		}
	}
}
func TestCompanionPipe(t *testing.T) {
	in, tx := io.Pipe()
	rx, out := io.Pipe()
	defer rx.Close()
	ended := make(chan struct{})
	client := new(demo)
	go func() {
		defer close(ended)
		defer out.Close()
		serve(in, &output{dst: out}, func(context.Context, session, func()) (Client, error) { return client, nil })
	}()
	dec := json.NewDecoder(rx)
	send := func(line string) map[string]any {
		t.Helper()
		if _, err := io.WriteString(tx, line+"\n"); err != nil {
			t.Fatal(err)
		}
		var r map[string]any
		if err := dec.Decode(&r); err != nil {
			t.Fatal(err)
		}
		return r
	}
	if send("{}")["ready"] != true {
		t.Fatal("missing ready")
	}
	if len(send(`{"ticket":1,"op":"list"}`)["chats"].([]any)) != 2 {
		t.Fatal("list")
	}
	if len(send(`{"ticket":2,"op":"thread","jid":"room","before":48}`)["messages"].([]any)) != 1 {
		t.Fatal("history boundary")
	}
	for _, op := range []string{
		`{"ticket":3,"op":"send","jid":"news","text":"read only"}`,
		`{"ticket":4,"op":"send","jid":"other","text":"wrong account"}`,
		`{"ticket":5,"op":"send","jid":"room","text":" "}`,
		`{"ticket":6,"op":"send","jid":"room","text":"` + strings.Repeat("x", 4097) + `"}`,
		`{"ticket":7,"op":"connect","jid":"room"}`,
	} {
		if send(op)["error"] == nil {
			t.Fatal("invalid operation accepted")
		}
	}
	if client.calls.Load() != 0 {
		t.Fatal("unauthorized send")
	}
	if send(`{"ticket":8,"op":"send","jid":"room","text":"שלום"}`)["id"] != "ack" {
		t.Fatal("missing confirmed id")
	}
	failure := send(`{"ticket":9,"op":"send","jid":"room","text":"slow"}`)
	if failure["error"] != "uncertain" || len(failure) != 2 || client.calls.Load() != 2 {
		t.Fatal("unexpected retry, diagnostic or receipt")
	}
	tx.Close()
	select {
	case <-ended:
	case <-time.After(time.Second):
		t.Fatal("worker leaked")
	}
}
