package whatsapp

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/proto/waCompanionReg"

	"github.com/polymorfa/hypermeow/proto/waWa6"
	"github.com/polymorfa/hypermeow/store"
	"github.com/polymorfa/hypermeow/store/sqlstore"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	waLog "github.com/polymorfa/hypermeow/util/log"
	mc "github.com/purpshell/meowcaller"
	"google.golang.org/protobuf/proto"
)

const companionName = "Genie Chat"

func init() {
	store.DeviceProps.RequireFullSync = proto.Bool(true)
	identifyCompanion(store.DeviceProps, store.BaseClientPayload.UserAgent, runtime.GOOS == "android")
}

// WhatsApp owns the pre-approval label. Advertise the actual device class
// (including the QR client type derived from it) and name in registration.
func identifyCompanion(props *waCompanionReg.DeviceProps, agent *waWa6.ClientPayload_UserAgent, android bool) {
	props.Os = proto.String(companionName)
	agent.Device = proto.String(companionName)
	if android {
		props.PlatformType = waCompanionReg.DeviceProps_ANDROID_PHONE.Enum()
		agent.DeviceType = waWa6.ClientPayload_UserAgent_PHONE.Enum()
	} else {
		props.PlatformType = waCompanionReg.DeviceProps_DESKTOP.Enum()
		agent.DeviceType = waWa6.ClientPayload_UserAgent_DESKTOP.Enum()
	}
}

// Discard every account-specific cursor and pending receipt with its messages.
const clearChatData = `
 DELETE FROM mac_reply_seen; DELETE FROM mac_archive_cursor; DELETE FROM mac_archive_chats; DELETE FROM mac_archive_queue; DELETE FROM mac_archive_known;
 DELETE FROM chat_drafts; DELETE FROM poll_votes; DELETE FROM sticker_favorites;
 DELETE FROM chat_receipts; DELETE FROM chat_receipt_audiences; DELETE FROM read_out;
 DELETE FROM pending_self_reads; DELETE FROM incoming_played;
 DELETE FROM message_peers; DELETE FROM chat_setting; DELETE FROM chat_flags;
 DELETE FROM synced_calls; DELETE FROM synced_status;
 DELETE FROM post_flags; DELETE FROM incoming_calls; DELETE FROM outgoing_calls;
 DELETE FROM reactions; DELETE FROM changes; DELETE FROM messages; DELETE FROM conversations;`

type request struct {
	Tail         *string // Newest mounted message for sync. Empty means an open, empty room.
	ActivityJIDs []string
	Account      string
	Tags         []mentionMark
	Name         string
	Place        *placeSpec
	Swipe        *swipeMark
	Sticker      string
	ForwardItems []forwardRef
	Revision     string
	Options      []string
	CheckIDs     []string
	Members      []groupContact
	findOptions
	uploadSpec
	Op, Phone, JID, Text, Before, ID, Phase, PhoneCode string
	Offset                                             int
	Flag, Combined                                     bool
}
type session struct {
	macReply              *macReplyPermit
	answering             sync.Map
	receiptGroups         receiptGroupCache
	mentionSend           mentionState
	activity              threadActivity
	activityChanged       chan struct{}
	typingMu              sync.Mutex
	typing                typingSignal
	placeShare            placeReview
	contactShare          contactReview
	forward               forwardState
	broadcasts            statusCache
	callReviews           callReviews
	groupReviews          groupReviews
	playing, documents    notePlayback
	uploads               uploadBuffer
	ctx                   context.Context
	cancel                context.CancelFunc
	db                    *sql.DB
	client                *wa.Client
	calls                 *mc.Client
	mu                    sync.Mutex
	phase, code           string
	qrLink                string // stays out of JSON state and web callbacks
	phoneCode, phoneIssue string // non-sensitive progress, separate from QR
	codeRequested         bool
	linked                bool
	pairChanged           chan struct{}
	pendingNames          atomic.Bool
	contactRev            atomic.Uint64
	rev                   atomic.Uint64
	privacyRev            atomic.Uint64
	pictures              avatarCache
	alerts                alertState
	recovery              *mobileRecovery
	voice
	stateSend sync.Mutex
	reads     readDispatcher
	muteDue   atomic.Int64
}
type Engine struct {
	macClips       macClipParts
	dir            string
	mu             sync.Mutex
	current        atomic.Pointer[session]
	recoverBrowser func(*session)
	managedNetwork bool
	paused         atomic.Bool
}

func Open(dir string) *Engine { return &Engine{dir: dir} }
func (e *Engine) start() (*session, error) {
	ctx, cancel := context.WithCancel(context.Background())
	s := &session{ctx: ctx, cancel: cancel, phase: "idle", pairChanged: make(chan struct{}), alerts: alertState{changed: make(chan struct{}, 1)}}
	s.activityChanged = make(chan struct{}, 1)
	s.uploads.dir = e.dir
	db, err := openChatDatabase(e.dir)
	if err != nil {
		cancel()
		return nil, err
	}
	db.SetMaxOpenConns(1)
	s.db = db
	ok := false
	defer func() {
		if !ok {
			cancel()
			db.Close()
		}
	}()
	if err = s.prepareMessages(); err != nil {
		return nil, err
	}
	if err = s.restoreQuoteTargets(); err != nil {
		return nil, err
	}
	store := sqlstore.NewWithDB(db, "sqlite3", nil)
	if err = store.Upgrade(ctx); err != nil {
		return nil, err
	}
	device, err := store.GetFirstDevice(ctx)
	if err != nil {
		return nil, err
	}
	s.client = wa.NewClient(device, pairFailureSink{waLog.Noop, s})
	if device.ID != nil && e.recoverBrowser != nil {
		e.recoverBrowser(s)
	}
	// A delivered message gets its normal grey ticks even when Genie
	// hasn't published online presence. Reading is signalled separately.
	s.client.SetForceActiveDeliveryReceipts(true)
	s.pictures.alias = s.pictureAlias
	s.client.SetMediaHTTPClient(previewHTTPClient())
	// Hypermeow cannot reconnect before registration. Otherwise it converts
	// a failed initial dial into a disconnect that looks like QR expiry.
	s.client.InitialAutoReconnect = device.ID != nil
	if runtime.GOOS == "android" || e.managedNetwork {
		s.manageRecovery(e)
	}
	s.client.EmitAppStateEventsOnFullSync = true
	s.nextMuteCheck(1)
	s.calls = mc.NewClient(s.client, mc.WithOfferGate(s.acceptOffer))
	s.calls.OnIncomingCall(s.offered)
	s.client.AddEventHandler(s.handle)
	s.linked = device.ID != nil
	if !s.linked {
		if _, err = db.Exec(clearChatData); err != nil {
			return nil, err
		}
	} else {
		s.pictures.bind(ctx, db, device.GetJID())
		s.phase = "connecting"
	}
	ok = true
	e.current.Store(s)
	if s.linked {
		go func() {
			_ = s.repairConversations()
			s.restoreStatuses()
			if s.ctx.Err() == nil {
				s.connect()
			}
		}()
	}
	return s, nil
}

// The linked-device handshake includes the WhatsApp client version. Resolve
// it only after opt-in, retaining the pinned build on transient failures.
var versionOnce sync.Once

func (s *session) version() {
	// Browser builds supply the public client revision at build time.
	// WhatsApp Web does not expose its HTML version page through CORS.
	if runtime.GOOS == "js" {
		return
	}
	versionOnce.Do(func() {
		ctx, cancel := context.WithTimeout(s.ctx, 4*time.Second)
		defer cancel()
		if v, err := wa.GetLatestVersion(ctx, nil); err == nil && v != nil {
			store.SetWAVersion(*v)
		}
	})
}
func (s *session) openTransport() error {
	s.version()
	return s.client.ConnectContext(s.ctx)
}

func (s *session) connect() {
	if s.recovery != nil {
		s.mu.Lock()
		s.recovery.blocked = false
		s.scheduleLocked(0)
		s.mu.Unlock()
		return
	}
	if s.openTransport() != nil {
		s.set("offline", "")
	}
}
func (s *session) set(phase, code string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	// A late QR disconnect must not erase a more specific phone-code error.
	if phase == "expired" && s.phase == "error" && s.phoneIssue != "" {
		return
	}
	if s.linked && (phase == "expired" || phase == "code" || phase == "error") {
		return
	}
	// The QR library also reports a disconnected socket as a timeout.
	// Only a drop before the first reference can safely restart setup.
	// The lock also protects pairingRef's decision to dispatch PairPhone.
	if phase == "expired" && s.phase == "pairing" && !s.linked && s.ctx.Err() == nil {
		early := !s.codeRequested && s.qrLink == ""
		s.transitionLocked(phase, "", false)
		if early {
			s.phoneIssue = "interrupted"
		} else {
			s.phoneIssue = "awaiting_code"
		}
		return
	}
	s.transitionLocked(phase, code, s.linked)
}

// Wait only on notifications from this linked-device session. Checking the
// phase and subscribing under one lock also covers approval before subscribe.
func (s *session) transitionLocked(phase, code string, linked bool) {
	if phase == s.phase && code == s.code && linked == s.linked {
		return
	}
	if phase != "qr" {
		s.phoneCode, s.phoneIssue = "", ""
		s.qrLink = ""
	}
	if phase != "online" || !linked {
		s.activity = threadActivity{}
		s.typing = typingSignal{}
		s.notifyActivity()
	}
	s.phase, s.code, s.linked = phase, code, linked
	s.notifyPairLocked()
}
func (s *session) notifyPairLocked() {
	close(s.pairChanged)
	s.pairChanged = make(chan struct{})
}
func (s *session) watchPair(phase, phoneCode string) object {
	s.mu.Lock()
	changed := s.pairChanged
	wait := !s.linked && s.phase == phase && (phoneCode == "" || phoneCode == s.phoneCode) && (phase == "pairing" || phase == "code" || phase == "qr")
	s.mu.Unlock()
	if wait {
		select {
		case <-changed:
		case <-s.ctx.Done():
		case <-time.After(12 * time.Second): // reconnect a dropped host callback
		}
	}
	if s.ctx.Err() != nil {
		return object{"phase": "idle"}
	}
	return s.state()
}
func (s *session) handle(event any) {
	if s.ctx.Err() != nil {
		return
	}
	switch v := event.(type) {
	case *events.PairSuccess:
		s.pictures.bind(s.ctx, s.db, v.ID)
		s.mu.Lock()
		s.transitionLocked("connecting", "", true)
		s.mu.Unlock()
	case *events.Connected:
		s.mu.Lock()
		s.stopRetryLocked(false)
		s.transitionLocked("online", "", true)
		s.mu.Unlock()
		go s.groups()
		go s.syncPins()
		go s.syncContacts()
		s.wakeReads()
	case *events.HistorySync:
		s.history(v)
		s.contactChange()
	case *events.Contact, *events.LIDContact, *events.PushName, *events.BusinessName, *events.AppStateSyncComplete:
		s.contactChange()
	case *events.AppState:
		if a := v.GetCallLogAction(); a != nil {
			s.syncCall(a.GetCallLogRecord(), v.GetTimestamp())
		}
	case *events.Pin:
		if v.Action != nil && v.Action.Pinned != nil {
			_ = s.applySetting(v.JID, v.Timestamp, setting{kind: "pin", flag: v.Action.GetPinned()})
		}
	case *events.Star:
		if v.Action != nil && v.Action.Starred != nil {
			_ = s.applySetting(v.ChatJID, v.Timestamp, setting{kind: "star", id: v.MessageID, flag: v.Action.GetStarred()})
		}
	case *events.Archive:
		if v.Action != nil && v.Action.Archived != nil {
			_ = s.applySetting(v.JID, v.Timestamp, setting{kind: "archive", flag: v.Action.GetArchived()})
		}
	case *events.MarkChatAsRead:
		s.peerChatRead(v)
	case *events.Mute:
		s.peerMute(v)
	case *events.Receipt:
		if s.isOwnReceipt(v) {
			s.peerRead(v)
		} else {
			s.receipt(v)
		}
	case *events.ChatPresence:
		s.activityEvent(v, time.Now())
	case *events.Message:
		s.activityEvent(&events.ChatPresence{MessageSource: v.Info.MessageSource, State: types.ChatPresencePaused}, time.Now())
		s.incoming(v)
	case *events.MediaRetry:
		s.mediaRenewed(v)
	case *events.Picture:
		s.pictureChanged(v)
	case *events.PrivacySettings:
		if v.ProfileChanged {
			s.clearPictures()
		}
	case *events.Blocklist:
		s.clearPictures(v.Changes...)
	case *events.GroupInfo:
		if len(v.Join)+len(v.Leave) > 0 || v.Delete != nil || v.Suspended {
			s.receiptGroups.invalidate(v.JID)
		}
		if v.Delete != nil || v.Suspended || s.leftGroup(v.Leave) {
			s.pictureChanged(&events.Picture{JID: v.JID, Remove: true})
		}
	case *events.LoggedOut:
		s.receiptGroups.invalidate(types.EmptyJID)
		s.mu.Lock()
		s.transitionLocked("revoked", "", false)
		s.mu.Unlock()
		s.clearPictures()
		s.end()
		s.cancel()
		s.broadcasts.clear()
		s.playing.stop("")
		s.documents.stop("")
		s.db.Exec(clearChatData)
	case *events.Disconnected, *events.StreamReplaced, *events.ConnectFailure, *events.TemporaryBan, *events.ClientOutdated:
		s.receiptGroups.invalidate(types.EmptyJID)
		s.mu.Lock()
		if _, transient := v.(*events.Disconnected); !transient {
			s.stopRetryLocked(true)
		}
		if s.linked {
			s.transitionLocked("offline", "", true)
		}
		s.loseOffers()
		s.mu.Unlock()
		if _, temporary := v.(*events.Disconnected); !temporary {
			s.end()
		}
	}
}

var number = regexp.MustCompile("^[1-9][0-9]{6,14}$")

const linkPrefix = "https://wa.me/settings/linked_devices#"

// Validate only links emitted by this client's own QR channel.
func validPairLink(link string) bool {
	payload, ok := strings.CutPrefix(link, linkPrefix)
	if !ok || len(payload) > 2048 || strings.ContainsAny(payload, "#? \r\n\t") {
		return false
	}
	fields := strings.Split(payload, ",")
	if len(fields) != 5 {
		return false
	}
	for _, f := range fields {
		if f == "" {
			return false
		}
	}
	return true
}

func (s *session) acceptQR(link string) bool {
	if !validPairLink(link) {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ctx.Err() != nil || s.linked || (s.phase != "pairing" && s.phase != "qr") {
		return false
	}
	s.qrLink = link
	// Keep rotating references private during code preparation. A combined
	// attempt wakes the page only when the matching code is ready or failed.
	if s.phoneCode != "" {
		return true
	}
	if s.phase == "qr" {
		s.notifyPairLocked()
	} else {
		s.transitionLocked("qr", "", false)
	}
	return true
}

// Only standalone QR and an explicit fallback after a code failure are
// eligible for a launch without copying a code.
func (e *Engine) PairURL() string {
	s := e.current.Load()
	if s == nil {
		return ""
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ctx.Err() != nil || s.linked || s.phase != "qr" || (s.phoneCode != "" && s.phoneCode != "failed") {
		return ""
	}
	return s.qrLink
}

// CombinedHandoff reads both values under one lock. Never put them into a
// page callback or match a code to a reference from a different attempt.
func (e *Engine) CombinedHandoff() (code, link string) {
	s := e.current.Load()
	if s == nil {
		return "", ""
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ctx.Err() != nil || s.linked || s.phase != "qr" || s.phoneCode != "ready" || s.code == "" || s.qrLink == "" {
		return "", ""
	}
	return s.code, s.qrLink
}

// The QR code and the phone code are two ways to approve the same device.
// The phone code is available to Android only, except in explicit code mode.
func (e *Engine) CodeHandoff() string {
	s := e.current.Load()
	if s == nil {
		return ""
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ctx.Err() != nil || s.linked || !(s.phase == "code" || (s.phase == "qr" && s.phoneCode == "ready")) {
		return ""
	}
	return s.code
}

func (s *session) requestCode(phone string, combined bool) {
	if s.ctx.Err() != nil {
		return
	}
	ctx, done := context.WithTimeout(s.ctx, 20*time.Second)
	defer done()
	code, err := s.client.PairPhone(ctx, phone, true, phoneClientType, phoneClientDisplay)
	s.finishCode(combined, code, err)
}

// Pinned hypermeow pair-code.go reports a failed companion notification
// only through this fixed format. Drop the arguments without formatting them.
// Every other method, including Sub, stays on the library's silent logger.
type pairFailureSink struct {
	waLog.Logger
	session *session
}

func (sink pairFailureSink) Errorf(format string, _ ...any) {
	if format != "Failed to handle code pair notification: %s" {
		return
	}
	s := sink.session
	s.mu.Lock()
	defer s.mu.Unlock()
	ready := s.phase == "code" || (s.phase == "qr" && s.phoneCode == "ready")
	if s.ctx.Err() != nil || s.linked || !s.codeRequested || !ready || s.code == "" {
		return
	}
	s.transitionLocked("error", "", false)
	s.phoneIssue = "finish"
}

// Report a category, never a server response, account identifier or credential.
func codeIssue(err error) string {
	if errors.Is(err, context.DeadlineExceeded) {
		return "timeout"
	}
	var iq *wa.IQError
	if errors.As(err, &iq) {
		switch iq.Code {
		case 419, 429:
			return "limited"
		case 400, 401, 403, 406:
			return "rejected"
		}
	}
	return "unavailable"
}
func (s *session) finishCode(combined bool, code string, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ctx.Err() != nil || s.linked {
		return
	}
	if combined {
		if s.phase != "pairing" || s.phoneCode != "pending" || !s.codeRequested || s.qrLink == "" {
			return
		}
		if err != nil || code == "" {
			s.phoneCode, s.phoneIssue = "failed", codeIssue(err)
			code = ""
		} else {
			s.phoneCode = "ready"
		}
		s.transitionLocked("qr", code, false)
	} else if s.phase == "pairing" {
		if err != nil || code == "" {
			s.transitionLocked("error", "", false)
			s.phoneIssue = codeIssue(err)
		} else {
			s.transitionLocked("code", code, false)
		}
	}
}

// The request is authorized only by explicit phone mode or the combined
// Android action. A number on a QR-only request is ignored.
func (r request) pairingNumber() (string, error) {
	if r.Op == "pairQR" && !r.Combined {
		return "", nil
	}
	phone := strings.TrimPrefix(r.Phone, "+")
	if !number.MatchString(phone) {
		return "", invalid
	}
	return phone, nil
}

// Only the first reference of a code-enabled attempt starts a request.
// The listener keeps consuming rotations while that request is in flight.
func (s *session) pairingRef(link, phone string, combined bool) (requestCode bool, err error) {
	if (phone == "" || combined) && !s.acceptQR(link) {
		return false, invalid
	}
	if phone == "" {
		return false, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ctx.Err() != nil || s.linked || s.phase != "pairing" || s.codeRequested {
		return false, nil
	}
	s.codeRequested = true
	return true, nil
}

func (s *session) pair(phone string, combined bool) {
	s.version()
	if s.ctx.Err() != nil {
		return
	}
	qr, err := s.client.GetQRChannel(s.ctx)
	if err != nil {
		s.set("error", "")
		return
	}
	if err = s.client.ConnectContext(s.ctx); err != nil {
		var socket *net.OpError
		if errors.As(err, &socket) || errors.Is(err, context.DeadlineExceeded) {
			s.set("expired", "")
		} else {
			s.set("error", "")
		}
		return
	}
	for {
		var item wa.QRChannelItem
		var ok bool
		select {
		case <-s.ctx.Done():
			return
		case item, ok = <-qr:
			if !ok {
				s.set("expired", "")
				return
			}
		}
		switch item.Event {
		case wa.QRChannelEventCode:
			requestCode, err := s.pairingRef(item.Code, phone, combined)
			if err != nil {
				s.set("error", "")
				return
			}
			if requestCode {
				go s.requestCode(phone, combined)
			}
		case "success":
			return
		case "timeout":
			s.set("expired", "")
			return
		default:
			s.set("error", "")
			return
		}
	}
}
func (e *Engine) close(s *session, wipe bool) error {
	s.end()
	s.cancel()
	s.broadcasts.clear()
	s.playing.stop("")
	s.documents.stop("")
	s.uploads.mu.Lock()
	s.uploads.discard()
	s.uploads.mu.Unlock()
	s.client.Disconnect()
	s.client.RemoveEventHandlers()
	e.current.Store(nil)
	if err := s.db.Close(); err != nil {
		return err
	}
	if wipe {
		return wipeChatDatabase(e.dir)
	}
	return nil
}
func (e *Engine) Close() {
	e.mu.Lock()
	defer e.mu.Unlock()
	if s := e.current.Load(); s != nil {
		e.close(s, false)
	}
}
func (s *session) state() object {
	s.expireMutes()
	s.mu.Lock()
	defer s.mu.Unlock()
	out := object{"phase": s.phase, "linked": s.linked, "rev": s.rev.Load(), "call": s.status()}
	if s.linked {
		if account, lid := s.friendAccount(); account != "" {
			out["account"] = account
			if lid != "" {
				out["accountLid"] = lid
			}
		}
		out["privacyRev"] = s.privacyRev.Load()
		out["contactRev"] = s.contactRev.Load()
		out["visualOnce"] = true
		out["statusRev"] = s.broadcasts.rev.Load()
		rev := s.pictures.revision.Load()
		out["avatarRev"] = rev
		if change := s.pictures.delta.Load(); change != nil && change.rev == rev {
			out["avatarChanged"] = change.ids
		}
	}
	if s.phase == "code" {
		out["code"] = s.code
	}
	if s.phoneCode != "" {
		out["phoneCode"] = s.phoneCode
	}
	if s.phoneIssue != "" {
		out["phoneIssue"] = s.phoneIssue
	}
	return out
}
func (e *Engine) action(r request) (object, error) {
	// Typing must never create, reconnect or wake a session.
	if r.Op == "typing" {
		s := e.current.Load()
		if s == nil || s.client == nil {
			return nil, invalid
		}
		return s.sendTyping(r, s.client, time.Now())
	}
	// This local lookup must never start a client, expire mutes or mark a thread read.
	if r.Op == "friendSignals" {
		return e.friendSignals(r)
	}
	e.mu.Lock()
	s := e.current.Load()
	if s == nil || s.ctx.Err() != nil {
		if s != nil {
			e.close(s, true)
		}
		var err error
		s, err = e.start()
		if err != nil {
			e.mu.Unlock()
			return nil, err
		}
	}
	state := s.state()
	linked := state["linked"].(bool)
	switch r.Op {
	case "watchPair":
		e.mu.Unlock()
		return s.watchPair(r.Phase, r.PhoneCode), nil
	case "state":
		e.mu.Unlock()
		if r.Phase == "chat" {
			focused, rows := s.activitiesFor(r.JID, r.ActivityJIDs, time.Now())
			if focused != nil {
				state["activity"] = focused
			}
			if rows != nil {
				state["activities"] = rows
			}
		}
		return state, nil
	case "pair", "pairQR", "cancel", "logout":
		defer e.mu.Unlock()
		if r.Op == "logout" {
			if linked {
				ctx, done := context.WithTimeout(s.ctx, 12*time.Second)
				defer done()
				if err := s.client.Logout(ctx); err != nil {
					return nil, err
				}
			}
			return object{"phase": "idle"}, e.close(s, true)
		}
		if linked {
			// An approval raced a Cancel tap. Do not tear down an approved device.
			return state, nil
		}
		if r.Op == "cancel" {
			return object{"phase": "idle"}, e.close(s, false)
		}
		phone, err := r.pairingNumber()
		if err != nil {
			return nil, err
		}
		combined := r.Op == "pairQR" && r.Combined
		if state["phase"] != "idle" {
			if err := e.close(s, false); err != nil {
				return nil, err
			}
			var err error
			s, err = e.start()
			if err != nil || s.linked {
				return nil, invalid
			}
		}
		s.mu.Lock()
		s.transitionLocked("pairing", "", false)
		if combined {
			s.phoneCode = "pending"
		}
		s.mu.Unlock()
		go s.pair(phone, combined)
		return s.state(), nil
	}
	e.mu.Unlock()
	if !linked {
		return nil, invalid
	}
	ctx, cancel := context.WithTimeout(s.ctx, 30*time.Second)
	defer cancel()
	switch r.Op {
	case "statusUpdates":
		return s.statusList(), nil
	case "mentionRoster":
		return s.mentionRoster(ctx, r, s.client)
	case "reviewMention":
		return s.reviewMention(ctx, r, s.client)
	case "sendMention":
		return s.sendMention(ctx, r, s.client, s.client)
	case "cancelMention":
		s.mentionSend.cancel(r.ID)
		return object{}, nil
	case "reviewPlace":
		return s.reviewPlace(ctx, r)
	case "cancelPlace":
		s.placeShare.cancel(r.ID)
		return object{}, nil
	case "sendPlace":
		return s.sendPlace(ctx, r, s.client)
	case "reviewContact":
		return s.reviewContact(ctx, r)
	case "sendContact":
		return s.sendContact(ctx, r, s.client)
	case "addressBook":
		return s.addressBook(ctx)
	case "startContact":
		return s.startContact(ctx, r, s.client)
	case "reviewConference", "cancelConference", "describeConference", "dialGroup":
		return s.conference(ctx, r, s.client, s.calls.GroupCallWithOptions)
	case "reviewForward":
		return s.reviewForward(ctx, r)
	case "forwardMedia":
		return s.forwardMedia(s.ctx, r, s.client)
	case "pickGroupPeople":
		return s.groupPeople(ctx, r)
	case "reviewGroup", "createGroup", "cancelGroup", "describeGroup":
		return s.createGroup(ctx, r, s.client)
	case "group", "groupInvite", "groupAdd", "groupRemove", "groupPromote", "groupDemote", "groupSubject", "groupTopic", "groupAnnounce", "groupLock":
		return s.groupAction(ctx, r, s.client)
	case "calls":
		return s.callPage(r)
	case "list":
		out, err := s.list(r)
		if err == nil && r.Phase == "cached" && r.Offset == 0 && r.Text == "" {
			out["hasAvatars"] = s.pictures.inbox(ctx, out["chats"].([]object))
		}
		return out, err
	case "uploadPart", "uploadCancel", "upload", "uploadVisualPart", "uploadVisualOnce":
		if r.Op == "upload" || r.Op == "uploadVisualOnce" {
			ctx = s.ctx
		}
		return s.uploadAction(ctx, r)
	case "channels", "channelPosts":
		return channelAction(ctx, r, s.client)
	case "findPosts":
		return s.findPosts(ctx, r)
	case "quoteWindow":
		return s.quoteWindow(ctx, r)
	case "around":
		return s.around(ctx, r)
	case "saveDraft":
		return s.saveDraft(ctx, r)
	case "thread":
		if r.CheckIDs != nil {
			return s.restrictions(ctx, r)
		}
		return s.thread(r)
	case "reactionPeople":
		return s.reactionPeople(ctx, r)
	case "readThrough", "played":
		return s.visibleRead(ctx, r)
	case "receiptPeople", "sendReadReceipt":
		return s.receiptAction(ctx, r, s.client)
	case "createPoll", "votePoll":
		return s.pollAction(ctx, r, s.client)
	case "stickers", "favoriteSticker", "sendSticker", "sendMadeSticker":
		return s.stickerAction(ctx, r, s.client)
	case "earlier":
		return s.earlier(ctx, r, s.client)
	case "recover":
		return s.recoverMessage(ctx, r)
	case "archive", "pin", "chatmute", "star", "hide", "react", "revise", "revoke":
		defer s.notifyAlerts()
		return s.selectionAction(ctx, r)
	case "avatar":
		return s.avatar(ctx, r)
	case "document":
		if r.Phase == "visual" {
			return s.exportVisual(r)
		}
		return s.openNote(e.dir, r, s.client)
	case "pollDocument":
		return s.mediaStatus(&s.documents, r.ID), nil
	case "closeDocument":
		if r.ID == "" {
			return nil, invalid
		}
		s.documents.stop(r.ID)
		return object{}, nil
	case "documentText":
		return s.downloadDocument(ctx, r, s.client)
	case "preview":
		return s.preview(ctx, r)
	case "openAudio", "openVisual":
		return s.openNote(e.dir, r, s.client)
	case "pollAudio":
		return s.noteStatus(r.ID), nil
	case "closeAudio":
		if r.ID == "" {
			return nil, invalid
		}
		s.playing.stop(r.ID)
		return object{}, nil
	case "media":
		return s.media(ctx, r)
	case "answer", "reject":
		return s.answerOffer(r)
	case "hangup":
		s.stopFor(true, r.ID)
		return s.state(), nil
	case "mute":
		s.muteFor(r.Flag, r.ID)
		return s.state(), nil
	case "retry":
		if state["phase"] == "offline" {
			s.set("connecting", "")
			go s.connect()
		}
		return s.state(), nil
	case "seen":
		defer s.notifyAlerts()
		return s.swipeRead(ctx, r)
	case "fav":
		_, err := s.db.ExecContext(ctx, "UPDATE conversations SET fav=? WHERE jid=?", r.Flag, r.JID)
		s.rev.Add(1)
		return object{}, err
	case "refreshButtons":
		return s.refreshButtons(ctx, r, s.client)
	case "quickReply":
		if !s.client.IsLoggedIn() {
			return nil, invalid
		}
		return s.answerButton(ctx, r, s.client)
	case "send", "dial":
		if !s.client.IsLoggedIn() {
			return nil, invalid
		}
		j, err := types.ParseJID(r.JID)
		if err != nil || !supported(j) || j.String() != r.JID {
			return nil, invalid
		}
		var name string
		if s.db.QueryRowContext(ctx, "SELECT name FROM conversations WHERE jid=?", r.JID).Scan(&name) != nil {
			return nil, invalid
		}
		if r.Op == "dial" {
			return s.dial(j, name)
		}
		return s.deliverText(ctx, s.client, j, r)
	}
	return nil, invalid
}

// Delivery and the local write have independent results. A verified native
// self-send may use the session's own LID on the wire and phone JID in storage.
func (s *session) deliverText(ctx context.Context, sender receiptSender, j types.JID, r request) (object, error) {
	if len(r.Tags) > 0 || strings.TrimSpace(r.Text) == "" || len(r.Text) > 65536 {
		return nil, invalid
	}
	outgoing, quoted, err := s.outgoing(ctx, j, r)
	if err != nil {
		return nil, err
	}
	res, err := s.sendWithReceipts(ctx, sender, j, outgoing)
	if err != nil {
		return nil, err
	}
	// An acknowledged send must never be retried because of a local write error.
	err = s.save(r.JID, res.ID, res.Timestamp.Unix(), true, "", r.Text, "text", nil, false)
	if err == nil && quoted != "" {
		err = s.saveSentQuote(r.JID, res.ID, r.ID, quoted)
	}
	s.rev.Add(1)
	return object{"id": res.ID, "at": res.Timestamp.UnixMilli(), "cached": err == nil}, nil
}

// Request accepts JSON only from the trusted host. Errors are intentionally
// sanitized so library diagnostics can never publish IDs or message bodies.
func (e *Engine) Request(data []byte) []byte {
	var r request
	if json.Unmarshal(data, &r) != nil || (r.Op == "typing" && !exactTypingRequest(data, r)) || ((r.Op == "quickReply" || r.Op == "refreshButtons") && !exactButtonRequest(data, r)) || (r.Op == "uploadVisualOnce" && !exactVisualApproval(data, r)) || (r.Op == "earlier" && !approvedEarlier(data, r)) || (r.Op == "groupInvite" && !exactInviteApproval(data, r)) || ((r.Op == "forwardMedia" || r.Op == "sendContact" || r.Op == "sendPlace" || r.Op == "sendMention") && !exactForwardApproval(data, r)) || ((r.Op == "createPoll" || r.Op == "votePoll") && !exactPollApproval(data, r)) || ((r.Op == "sendSticker" || r.Op == "sendMadeSticker") && !exactStickerApproval(data, r)) || ((r.Op == "createGroup" || r.Op == "dialGroup") && !exactGroupApproval(data, r)) {
		return []byte("{\"error\":\"request\"}")
	}
	out, err := e.action(r)
	if err != nil {
		out = object{"error": r.Op}
	}
	b, _ := json.Marshal(out)
	return b
}
