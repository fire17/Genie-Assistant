//go:build !android

package whatsapp

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"sync/atomic"
	"time"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/proto/waWa6"
	"github.com/polymorfa/hypermeow/store"
	"github.com/polymorfa/hypermeow/store/sqlstore"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

// OpenBrowser allows a foreground reconnect to recover a redelivery if iOS
// stopped a push after decryption and before the chat transaction committed.
func OpenBrowser(dir string) *Engine {
	return &Engine{dir: dir, recoverBrowser: func(s *session) {
		var pending int
		if s.db.QueryRowContext(s.ctx, "SELECT 1 FROM whatsmeow_event_buffer WHERE our_jid=? AND plaintext IS NOT NULL LIMIT 1",
			s.client.Store.GetJID().String()).Scan(&pending) == nil {
			s.client.SynchronousAck = true
			s.client.EnableDecryptedEventBuffer = true
			s.client.Store.EventBuffer = wakeBuffer{EventBuffer: s.client.Store.EventBuffer}
		}
	}}
}

type wakeBuffer struct {
	store.EventBuffer
	cold bool
}

// Hypermeow can atomically buffer a message with its session update and
// clear the temporary bytes after the handler succeeds. Never buffer private
// envelopes, unknown payloads or arbitrary protocol data. Leave history
// downloads to the normal app by rolling back before acknowledging the event.
func (b wakeBuffer) PutBufferedEvent(ctx context.Context, hash [32]byte, data []byte, stamp time.Time) error {
	if !b.cold {
		return nil
	}
	if len(data) > maxEnvelope {
		return context.Canceled // let the full client handle large envelopes
	}
	var msg e2e.Message
	if proto.Unmarshal(data, &msg) != nil {
		return nil
	}
	env := unwrap(&msg)
	if env.msg.GetProtocolMessage().GetHistorySyncNotification() != nil {
		return context.Canceled
	}
	if env.private != "" || env.msg == nil {
		return nil
	}
	switch _, kind := content(env.msg); kind {
	case "text", "photo", "video", "audio", "sticker", "file", "poll", "location", "contact":
		return b.EventBuffer.PutBufferedEvent(ctx, hash, data, stamp)
	}
	return nil
}

type browserWakeKey struct{}

type browserWake struct {
	s        *session
	start    int64
	batch    atomic.Bool
	complete chan struct{}
}

// The service worker first acquires the same exclusive Web Lock and OPFS
// pool used by the foreground worker. No registration, migration, history
// repair, pairing, logout, or clearing account data is allowed here.
func (e *Engine) BrowserWake(binding string, budgetMS int) []byte {
	return e.browserWake(binding, budgetMS, func(w *browserWake) error {
		return w.s.client.ConnectContext(w.s.ctx)
	})
}

// CancelBrowserWake is nonblocking, including during the websocket dial.
// The original caller owns shutdown and releases the Web Lock after return.
func (e *Engine) CancelBrowserWake() {
	if s := e.current.Load(); s != nil && s.ctx.Value(browserWakeKey{}) != nil {
		s.cancel()
	}
}

func (e *Engine) browserWake(binding string, budgetMS int, connect func(*browserWake) error) []byte {
	if len(binding) != 64 || budgetMS <= 0 || budgetMS > 15000 || !e.mu.TryLock() {
		return []byte("{}")
	}
	defer e.mu.Unlock()
	if e.current.Load() != nil {
		return []byte("{}")
	}
	ctx, cancel := context.WithTimeout(context.WithValue(context.Background(), browserWakeKey{}, true), time.Duration(budgetMS)*time.Millisecond)
	defer cancel()
	db, err := openChatDatabase(e.dir)
	if err != nil {
		return []byte(`{"status":"storage"}`)
	}
	db.SetMaxOpenConns(1)
	defer db.Close()
	devices, err := sqlstore.NewWithDB(db, "sqlite3", nil).GetAllDevices(ctx)
	if err != nil {
		return []byte(`{"status":"storage"}`)
	}
	if len(devices) != 1 {
		return []byte(`{"status":"unlinked"}`)
	}
	device := devices[0]
	self := device.GetJID()
	sum := sha256.Sum256([]byte(friendHash(self)))
	if self.Server != types.DefaultUserServer || self.IsEmpty() || hex.EncodeToString(sum[:]) != binding {
		return []byte(`{"status":"unlinked"}`)
	}
	s := &session{ctx: ctx, cancel: cancel, db: db, client: wa.NewClient(device, nil),
		linked: true, phase: "connecting", pairChanged: make(chan struct{}), activityChanged: make(chan struct{}, 1),
		alerts: alertState{changed: make(chan struct{}, 1)}}
	e.current.Store(s)
	defer e.close(s, false)
	w := &browserWake{s: s, complete: make(chan struct{}, 1)}
	if db.QueryRowContext(ctx, "SELECT (SELECT coalesce(max(rowid),0) FROM messages) FROM chat_migrations WHERE version=1").Scan(&w.start) != nil {
		return []byte(`{"status":"storage"}`)
	}
	s.alerts.enabled.Store(true)
	s.pendingNames.Store(true) // leave coalesced repair to the full inbox
	s.nextMuteCheck(1)
	s.pictures.db, s.pictures.owner, s.pictures.alias = db, self.String(), s.pictureAlias
	s.client.GetClientPayload = func() *waWa6.ClientPayload {
		payload := device.GetClientPayload()
		payload.ConnectReason = waWa6.ClientPayload_PUSH.Enum()
		return payload
	}
	s.client.BackgroundEventCtx = ctx
	s.client.DisableLoginAutoReconnect = true
	s.client.EnableAutoReconnect = false
	s.client.ManualHistorySyncDownload = true
	s.client.DisableManualHistorySyncReceipt = true
	s.client.SynchronousAck = true
	s.client.EnableDecryptedEventBuffer = true
	device.EventBuffer = wakeBuffer{EventBuffer: device.EventBuffer, cold: true}
	s.client.SetForceActiveDeliveryReceipts(true)
	s.client.AddEventHandlerWithSuccessStatus(w.handle)
	err = connect(w)
	if err == nil {
		// The provider normally sends OfflineSyncCompleted. Some connections
		// deliver only live messages. In that case allow a short interval for
		// a following revoke, read receipt or second message in the batch.
		timer := time.NewTimer(time.Second)
		timer.Stop()
		defer timer.Stop()
	wait:
		for {
			select {
			case <-ctx.Done():
				break wait
			case <-w.complete:
				break wait
			case <-s.alerts.changed:
				timer.Reset(250 * time.Millisecond)
			case <-timer.C:
				if !w.batch.Load() {
					break wait
				}
			}
		}
	}
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		return []byte(`{"status":"timeout"}`)
	}
	if err != nil || ctx.Err() != nil || device.GetJID() != self {
		return []byte(`{"status":"offline"}`)
	}
	return e.wakePreview(w, time.Now())
}

func (w *browserWake) handle(event any) bool {
	s := w.s
	if s.ctx.Err() != nil {
		return false
	}
	switch v := event.(type) {
	case *events.Connected:
		// Never run the foreground Connected handler: it dispatches queued
		// reads and starts unrelated group, contact and pin synchronization.
		return true
	case *events.OfflineSyncPreview:
		// Do not preview an incomplete announced batch. A later event may
		// revoke the message or mark it read on another device.
		w.batch.Store(true)
	case *events.OfflineSyncCompleted:
		select {
		case w.complete <- struct{}{}:
		default:
		}
	case *events.PairSuccess, *events.LoggedOut, *events.StreamReplaced, *events.Disconnected, *events.ConnectFailure, *events.TemporaryBan, *events.ClientOutdated:
		s.cancel()
		return false
	case *events.Message:
		s.incoming(v)
		if j := s.address(v.Info.Chat); supported(j) && v.Info.ID != "" {
			env := unwrap(v.Message)
			if text, _ := content(env.msg); (text != "" || env.private != "") && !env.edited && !v.IsEdit && v.Info.Edit == types.EditAttributeEmpty {
				var one int
				if s.db.QueryRowContext(s.ctx, "SELECT 1 FROM messages WHERE jid=? AND id=?", j.String(), v.Info.ID).Scan(&one) != nil {
					s.cancel()
					return false
				}
			}
		}
	default:
		s.handle(event)
	}
	return s.ctx.Err() == nil
}

// A previous unread row is never evidence about a new push. Restrict the
// candidate to live inserts from this connection, including after a delayed
// reconnect. Revalidate its exact version with the normal private preview gate.
func (e *Engine) wakePreview(w *browserWake, now time.Time) []byte {
	s := w.s
	var ticket, version string
	err := s.db.QueryRowContext(s.ctx, `SELECT a.ticket,a.version FROM messages m JOIN chat_alerts a USING(jid,id)
JOIN conversations c USING(jid) LEFT JOIN chat_flags f USING(jid) LEFT JOIN post_flags p ON p.jid=m.jid AND p.id=m.id
WHERE m.rowid>? AND m.ts BETWEEN ? AND ? AND m.mine=0 AND c.unread>0 AND c.archived=0
AND coalesce(f.muted,0)=0 AND coalesce(p.hidden,0)=0
AND m.kind IN ('text','poll','photo','video','file','audio','sticker','location','contact')
ORDER BY m.ts DESC,m.rowid DESC LIMIT 1`, w.start, now.Add(-5*time.Minute).Unix(), now.Add(30*time.Second).Unix()).Scan(&ticket, &version)
	if err == sql.ErrNoRows {
		return []byte(`{"status":"empty"}`)
	}
	if err != nil {
		return []byte(`{"status":"storage"}`)
	}
	input, _ := json.Marshal(object{"op": "browserAlertPreview", "ticket": ticket, "version": version})
	detail := e.BrowserAlertPreview(input)
	if len(detail) <= 2 || s.ctx.Err() != nil {
		return []byte(`{"status":"empty"}`)
	}
	result, _ := json.Marshal(object{"ticket": ticket, "detail": json.RawMessage(detail)})
	return result
}
