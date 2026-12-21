//go:build !android

package whatsapp

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/proto/waWa6"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

func wakeFixture(t *testing.T) (*Engine, string) {
	t.Helper()
	e, s := local(t)
	owner, _ := types.ParseJID("15550100000:2@s.whatsapp.net")
	if _, err := s.db.Exec("INSERT INTO whatsmeow_device(jid,registration_id,noise_key,identity_key,signed_pre_key,signed_pre_key_id,signed_pre_key_sig,adv_key,adv_details,adv_account_sig,adv_account_sig_key,adv_device_sig) VALUES(?,1,zeroblob(32),zeroblob(32),zeroblob(32),1,zeroblob(64),zeroblob(32),zeroblob(32),zeroblob(64),zeroblob(32),zeroblob(64))", owner.String()); err != nil {
		t.Fatal(err)
	}
	e.Close()
	binding := sha256.Sum256([]byte(friendHash(owner)))
	return OpenBrowser(e.dir), hex.EncodeToString(binding[:])
}

func TestBrowserWakeLifecycle(t *testing.T) {
	e, binding := wakeFixture(t)
	refused := func(w *browserWake) error { t.Fatal("unexpected dial"); return nil }
	if got := string(e.browserWake(strings.Repeat("0", 64), 1000, refused)); got != `{"status":"unlinked"}` {
		t.Fatal(got)
	}
	for _, budget := range []int{-1, 0, 15001} {
		if got := string(e.browserWake(binding, budget, refused)); got != "{}" {
			t.Fatal(got)
		}
	}
	active, s := local(t)
	if string(active.browserWake(binding, 1000, refused)) != "{}" {
		t.Fatal("preempted active session")
	}
	active.CancelBrowserWake()
	if s.ctx.Err() != nil || active.current.Load() != s {
		t.Fatal("cancelled foreground")
	}
	active.Close()
	if got := string(active.browserWake(binding, 1000, refused)); got != `{"status":"unlinked"}` {
		t.Fatal(got)
	}
	got := e.browserWake(binding, 1000, func(w *browserWake) error {
		c := w.s.client
		if c.GetClientPayload().GetConnectReason() != waWa6.ClientPayload_PUSH || c.EnableAutoReconnect ||
			!c.SynchronousAck || !c.EnableDecryptedEventBuffer || !c.ManualHistorySyncDownload || !c.DisableManualHistorySyncReceipt {
			t.Fatal("wrong wake options")
		}
		if !w.handle(&events.Connected{}) || w.s.reads.wake != nil || w.s.phase != "connecting" {
			t.Fatal("foreground startup")
		}
		if string(e.browserWake(binding, 1000, refused)) != "{}" {
			t.Fatal("duplicate connection")
		}
		e.CancelBrowserWake()
		return w.s.ctx.Err()
	})
	if string(got) != `{"status":"offline"}` || e.current.Load() != nil {
		t.Fatalf("cancelled wake %s", got)
	}
	got = e.browserWake(binding, 100, func(w *browserWake) error { return nil })
	if string(got) != `{"status":"timeout"}` || e.current.Load() != nil {
		t.Fatalf("timeout %s", got)
	}
	got = e.browserWake(binding, 1000, func(w *browserWake) error { return errors.New("private transport data") })
	if string(got) != `{"status":"offline"}` || e.current.Load() != nil {
		t.Fatalf("failed %s", got)
	}
}

func TestBrowserWakeOnlyNewEligible(t *testing.T) {
	e, binding := wakeFixture(t)
	direct := types.NewJID("15550100001", types.DefaultUserServer)
	group := types.NewJID("9001", types.GroupServer)
	now := time.Now().Unix()
	text := func(j types.JID, id string, ts int64) *events.Message {
		m := sample(j, id, ts, &e2e.Message{Conversation: proto.String(id)})
		m.Info.PushName = "Sample"
		return m
	}
	run := func(callback func(w *browserWake)) object {
		t.Helper()
		out := e.browserWake(binding, 2000, func(w *browserWake) error {
			callback(w)
			w.handle(&events.OfflineSyncCompleted{})
			return nil
		})
		var v object
		if e.current.Load() != nil || json.Unmarshal(out, &v) != nil {
			t.Fatalf("wake %s", out)
		}
		return v
	}
	first := run(func(w *browserWake) {
		if !w.handle(text(direct, "hello", now)) {
			t.Fatal("failed to store")
		}
	})
	detail, ok := first["detail"].(object)
	if !ok || len(first) != 2 || !browserAlertToken.MatchString(first["ticket"].(string)) || detail["name"] != "Sample" || detail["text"] != "hello" || detail["group"] != false {
		t.Fatal(first)
	}
	replay := run(func(w *browserWake) {
		var unread int
		if err := w.s.db.QueryRow("SELECT unread FROM conversations WHERE jid=?", direct.String()).Scan(&unread); err != nil || unread != 1 {
			t.Fatal("lost unread")
		}
		w.handle(text(direct, "hello", now))
		w.handle(text(direct, "past", now-600))
		w.handle(text(direct, "future", now+120))
	})
	if replay["status"] != "empty" {
		t.Fatal(replay)
	}
	next := run(func(w *browserWake) {
		if err := w.s.upsert(group, "Lab", 0, 0, false); err != nil {
			t.Fatal(err)
		}
		w.handle(text(direct, "again", now))
		w.handle(text(group, "שלום", now))
	})
	detail, ok = next["detail"].(object)
	if !ok || detail["group"] != true || detail["name"] != "Lab" || detail["sender"] != "Sample" || detail["text"] != "שלום" {
		t.Fatal(next)
	}
	for _, guard := range []string{
		"UPDATE conversations SET unread=0", "UPDATE conversations SET archived=1", "INSERT INTO chat_flags(jid,muted) VALUES('15550100001@s.whatsapp.net',1)", "UPDATE messages SET kind='deleted'", "INSERT INTO post_flags(jid,id,hidden) SELECT jid,id,1 FROM messages",
	} {
		v := run(func(w *browserWake) {
			if _, err := w.s.db.Exec("UPDATE conversations SET archived=0; DELETE FROM chat_flags; DELETE FROM post_flags"); err != nil {
				t.Fatal(err)
			}
			if !w.handle(text(direct, "fresh-"+guard, now)) {
				t.Fatal("insert")
			}
			if _, err := w.s.db.Exec(guard); err != nil {
				t.Fatal(err)
			}
		})
		if v["status"] != "empty" {
			t.Fatalf("%s: %v", guard, v)
		}
	}
	v := run(func(w *browserWake) {
		w.handle(sample(direct, "private", now, &e2e.Message{ViewOnceMessage: &e2e.FutureProofMessage{Message: &e2e.Message{Conversation: proto.String("hidden")}}}))
		own := text(direct, "outgoing", now)
		own.Info.IsFromMe = true
		w.handle(own)
		restored := text(direct, "backfill", now)
		restored.UnavailableRequestID = "earlier"
		w.handle(restored)
	})
	if v["status"] != "empty" {
		t.Fatal(v)
	}
	v = run(func(w *browserWake) {
		if _, err := w.s.db.Exec("CREATE TRIGGER fail BEFORE INSERT ON messages BEGIN SELECT RAISE(ABORT,'test'); END;"); err != nil {
			t.Fatal(err)
		}
		if w.handle(text(direct, "failure", now)) {
			t.Fatal("acknowledged failed write")
		}
	})
	if v["status"] != "offline" {
		t.Fatal(v)
	}
}

func TestBrowserWakeLiveAndInterruptedBatch(t *testing.T) {
	e, binding := wakeFixture(t)
	j := types.NewJID("15550100001", types.DefaultUserServer)
	post := func(w *browserWake, id string) {
		if !w.handle(sample(j, id, time.Now().Unix(), &e2e.Message{Conversation: proto.String(id)})) {
			t.Fatal("insert")
		}
	}
	live := e.browserWake(binding, 1500, func(w *browserWake) error {
		post(w, "live")
		return nil
	})
	if !bytes.Contains(live, []byte(`"text":"live"`)) {
		t.Fatalf("no live fallback: %s", live)
	}
	incomplete := e.browserWake(binding, 400, func(w *browserWake) error {
		w.handle(&events.OfflineSyncPreview{Messages: 2})
		post(w, "batch")
		return nil
	})
	if string(incomplete) != `{"status":"timeout"}` {
		t.Fatalf("partial sync: %s", incomplete)
	}
}

func TestBrowserWakeRedelivery(t *testing.T) {
	e, binding := wakeFixture(t)
	data := func(m *e2e.Message) []byte {
		b, err := proto.Marshal(m)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	body := &e2e.Message{Conversation: proto.String("sample")}
	hash := [32]byte{1}
	e.browserWake(binding, 1000, func(w *browserWake) error {
		b, ctx := w.s.client.Store.EventBuffer, w.s.ctx
		raw := data(&e2e.Message{EphemeralMessage: &e2e.FutureProofMessage{Message: body}})
		if err := b.PutBufferedEvent(ctx, hash, raw, time.Now()); err != nil {
			t.Fatal(err)
		}
		if row, err := b.GetBufferedEvent(ctx, hash); err != nil || row != nil {
			t.Fatal("private event cached")
		}
		raw = data(&e2e.Message{ProtocolMessage: &e2e.ProtocolMessage{HistorySyncNotification: &e2e.HistorySyncNotification{}}})
		if !errors.Is(b.PutBufferedEvent(ctx, hash, raw, time.Now()), context.Canceled) {
			t.Fatal("unexpected history download")
		}
		if err := b.PutBufferedEvent(ctx, hash, data(body), time.Now()); err != nil {
			t.Fatal(err)
		}
		e.CancelBrowserWake()
		return nil
	})
	out := e.browserWake(binding, 1000, func(w *browserWake) error {
		s := w.s
		e.recoverBrowser(s)
		b := s.client.Store.EventBuffer
		if row, err := b.GetBufferedEvent(s.ctx, hash); err != nil || row == nil || !bytes.Equal(row.Plaintext, data(body)) {
			t.Fatal("missing buffer")
		}
		if err := b.ClearBufferedEventPlaintext(s.ctx, hash); err != nil {
			t.Fatal(err)
		}
		if row, err := b.GetBufferedEvent(s.ctx, hash); err != nil || row.Plaintext != nil {
			t.Fatal("uncleared buffer")
		}
		if err := b.PutBufferedEvent(s.ctx, [32]byte{2}, data(body), time.Now()); err != nil {
			t.Fatal(err)
		}
		if row, err := b.GetBufferedEvent(s.ctx, [32]byte{2}); err != nil || row != nil {
			t.Fatal("buffered unrelated foreground message")
		}
		w.handle(&events.OfflineSyncCompleted{})
		return nil
	})
	if string(out) != `{"status":"empty"}` {
		t.Fatalf("recovery %s", out)
	}
}
