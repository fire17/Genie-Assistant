// SPDX-License-Identifier: AGPL-3.0-or-later
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"testing"

	"go.mau.fi/mautrix-meta/pkg/instameow/slidetypes"
	"go.mau.fi/mautrix-meta/pkg/messagix/httpclient"
)

// Synthetic API responses use Instameow's real decoders. No credentials,
// remote endpoint, user data or mock login is needed to test the adapter.
type igFixture struct {
	t                             *testing.T
	mailbox                       slidetypes.Mailbox
	room                          slidetypes.ThreadInfoResponse
	reads, lists, changes, closed int
	send                          *slidetypes.SendTextRequest
	result                        *slidetypes.SendTextResponse
	err                           error
}

func (f *igFixture) GetMailbox(context.Context) (*slidetypes.MailboxResponse, error) {
	f.lists++
	return &slidetypes.MailboxResponse{Mailbox: &f.mailbox}, nil
}
func (f *igFixture) PaginateMailbox(_ context.Context, q *slidetypes.PaginateMailboxRequest) (*slidetypes.PaginateMailboxResponse, error) {
	if q.Cursor != "more-rooms" || q.ViewerFBID != 7 || q.Folder != "INBOX" {
		f.t.Fatal("invalid page request")
	}
	var r slidetypes.PaginateMailboxResponse
	if err := json.Unmarshal([]byte(`{"fetch__SlideMailbox":{"threads_by_folder":{"edges":[{"node":{"as_ig_direct_thread":{"id":"12","thread_title":"Requests","last_activity_timestamp_ms":"20","system_folder":"PENDING"}}}]}}}`), &r); err != nil {
		f.t.Fatal(err)
	}
	return &r, nil
}
func (f *igFixture) GetThread(_ context.Context, q *slidetypes.GetThreadInfoRequest) (*slidetypes.ThreadInfoResponse, error) {
	if q.ThreadFBID != "10" {
		f.t.Fatal("unrecognized target")
	}
	f.reads++
	return &f.room, nil
}
func (f *igFixture) PaginateMessages(_ context.Context, q *slidetypes.PaginateMessagesRequest) (*slidetypes.PaginateMessagesResponse, error) {
	if q.ThreadID != "10" || q.AfterCursor == nil || *q.AfterCursor != "more-posts" {
		f.t.Fatal("unexpected history request")
	}
	var r slidetypes.PaginateMessagesResponse
	if err := json.Unmarshal([]byte(`{"fetch__SlideThread":{"as_ig_direct_thread":{"id":"10","slide_messages":{"edges":[{"node":{"id":"old","timestamp_ms":"40","text_body":"older"}},{"node":{"id":"one","timestamp_ms":"50","text_body":"overlap"}}]}}}}`), &r); err != nil {
		f.t.Fatal(err)
	}
	return &r, nil
}
func (f *igFixture) SendMessage(_ context.Context, q *slidetypes.SendTextRequest) (*slidetypes.SendTextResponse, error) {
	f.send = q
	return f.result, f.err
}

func makeIG(t *testing.T) (*instagram, *igFixture) {
	f := &igFixture{t: t}
	if err := json.Unmarshal([]byte(`{
  "threads_by_folder":{"edges":[
    {"node":{"as_ig_direct_thread":null}},
    {"node":{"as_ig_direct_thread":{"id":"11","thread_title":"Group","is_group":true,"last_activity_timestamp_ms":"30"}}},
    {"node":{"as_ig_direct_thread":{"id":"10","thread_id":"123","thread_key":"42",
        "users":[{"full_name":"River","username":"river","interop_messaging_user_fbid":"42"}],
        "slide_read_receipts":[{"participant_fbid":"7","watermark_timestamp_ms":"49"}],
        "slide_messages":{"edges":[{"node":{"id":"two","timestamp_ms":"90","igd_snippet":"Latest","sender_fbid":"42"}}]}
    }}}
  ],"page_info":{"has_next_page":true,"end_cursor":"more-rooms"}},
  "pinned_threads_v2":[{"as_ig_direct_thread":{"id":"10","thread_title":"Duplicate"}}]
 }`), &f.mailbox); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal([]byte(`{"get_slide_thread_nullable":{"as_ig_direct_thread":{"id":"10","slide_messages":{
 "edges":[
  {"node":{"id":"two","thread_fbid":"10","timestamp_ms":"90","sender_fbid":"42","sender":{"name":"River"},"content":{"__typename":"SlideMessageText","text_body":"שלום"}}},
  {"node":{"id":"one","timestamp_ms":"50","sender_fbid":"7","text_body":"first"}},
  {"node":{"id":"one","timestamp_ms":"50","sender_fbid":"7","text_body":"duplicate"}},
  {"node":{"id":"other","thread_fbid":"11","timestamp_ms":"70","text_body":"foreign"}}
 ],"page_info":{"has_next_page":true,"end_cursor":"more-posts"}}}}}`), &f.room); err != nil {
		t.Fatal(err)
	}
	ctx, stop := context.WithCancel(t.Context())
	ig := &instagram{api: f, ctx: ctx, cancel: stop, own: 7, changed: func() { f.changes++ }, disconnect: func() { f.closed++ }}
	ig.setHead(&f.mailbox, 0)
	t.Cleanup(ig.Close)
	return ig, f
}

func TestIGMailboxAndHistory(t *testing.T) {
	ig, f := makeIG(t)
	ctx := t.Context()
	rows, more, err := ig.ListBefore(ctx, 0)
	if err != nil || !more || len(rows) != 2 || rows[0].JID != "10" || rows[0].Name != "River" || rows[0].Text != "Latest" || rows[0].Unread != 1 || !rows[1].Group || f.lists != 0 {
		t.Fatal(rows, more, err)
	}
	rows[0].Name = "mutated"
	again, _ := ig.List(ctx)
	if again[0].Name != "River" {
		t.Fatal("caller modified cache")
	}
	older, more, err := ig.ListBefore(ctx, 30)
	if err != nil || more || len(older) != 1 || older[0].JID != "12" || older[0].CanSend {
		t.Fatal(older, more, err)
	}
	if _, err := ig.Send(ctx, "12", "no"); !errors.Is(err, ErrUnsupported) || f.send != nil {
		t.Fatal("message request silently accepted")
	}
	if _, err := ig.Thread(ctx, "12", 50); !errors.Is(err, ErrInvalid) {
		t.Fatal("cross-thread cursor was accepted")
	}
	rows2, err := ig.Thread(ctx, "10", 0)
	want := []Message{{ID: "one", At: 50, Text: "first", Mine: true}, {ID: "two", At: 90, Sender: "River", Text: "שלום"}}
	if err != nil || !reflect.DeepEqual(rows2, want) {
		t.Fatal(rows2, err)
	}
	rows2[0].ID = "modified"
	if got, _ := ig.Thread(ctx, "10", 0); !reflect.DeepEqual(got, want) || f.reads != 1 {
		t.Fatal("cache mutation or repeat fetch", got)
	}
	if got, err := ig.Thread(ctx, "10", 50); err != nil || len(got) != 1 || got[0].ID != "old" {
		t.Fatal(got, err)
	}
	if err := ig.event(ctx, &slidetypes.Delta{}); err != nil {
		t.Fatal(err)
	}
	_, _ = ig.List(ctx)
	_, _ = ig.Thread(ctx, "10", 0)
	if f.changes != 1 || f.reads != 2 || f.lists != 1 {
		t.Fatal("live delta did not invalidate both caches")
	}
}

func TestIGSendAndConsent(t *testing.T) {
	ig, f := makeIG(t)
	ctx := t.Context()
	if _, err := ig.Send(ctx, "123", "no"); !errors.Is(err, ErrInvalid) || f.send != nil {
		t.Fatal("unlisted destination")
	}
	f.result = &slidetypes.SendTextResponse{Message: slidetypes.SentMessage{ID: "sent"}}
	if id, err := ig.Send(ctx, "10", "שליחה"); id != "sent" || err != nil {
		t.Fatal(id, err)
	}
	q := f.send
	if q == nil || q.Text.Value != "שליחה" || q.IGThreadIGID == nil || *q.IGThreadIGID != "10" || len(q.RecipientIGIDs) != 0 || q.OfflineThreadingID == "" || f.changes != 1 {
		t.Fatal("bad message addressing")
	}
	f.result = nil
	if _, err := ig.Send(ctx, "10", "next"); err != ErrUncertain {
		t.Fatal("missing receipt treated as sent")
	}
	f.err = context.DeadlineExceeded
	if _, err := ig.Send(ctx, "10", "slow"); err != ErrUncertain {
		t.Fatal("timeout treated as final")
	}
	if err := ig.event(ctx, &slidetypes.AuthError{Error: fmt.Errorf("checkpoint: %w", httpclient.ErrChallengeRequired)}); err != ErrChallenge {
		t.Fatal(err)
	}
	if _, err := ig.List(ctx); err != ErrChallenge {
		t.Fatal("stale data after challenge")
	}
	ig.Close()
	ig.Close()
	if f.closed != 1 {
		t.Fatal("not closed exactly once")
	}
	if _, err := newInstagram(ctx, "", nil, nil); err != ErrAuth {
		t.Fatal("empty session")
	}
	if igError(httpclient.ErrTokenInvalidated) != ErrAuth || igError(errors.New("opaque upstream error")) != ErrOffline {
		t.Fatal("unclassified provider error")
	}
}

func TestIGPrivateMedia(t *testing.T) {
	var m slidetypes.Message
	if err := json.Unmarshal([]byte(`{"content":{"__typename":"SlideMessageRavenImageContent"},"igd_snippet":"hidden"}`), &m); err != nil {
		t.Fatal(err)
	}
	if igText(&m) != "◉ Instagram" {
		t.Fatal("private attachment exposed")
	}
}
