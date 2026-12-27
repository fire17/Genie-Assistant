package whatsapp

import (
	"context"
	"errors"
	"time"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/socket"
	"go.mau.fi/util/exhttp"
)

// The transport keeps its normal first reconnect and keepalive logic. On
// Android and the native Mac, hand failed retries to one interruptible, bounded timer so
// a network transition or opening the app can skip a long delay.
type mobileRecovery struct {
	engine *Engine
	dial   func() error
	// All mutable fields are protected by session.mu.
	timer                                      *time.Timer
	delay                                      time.Duration
	waiting, dialing, blocked, networkRestored bool
}

func (s *session) manageRecovery(e *Engine) {
	s.recovery = &mobileRecovery{engine: e, dial: s.openTransport}
	s.client.InitialAutoReconnect = false
	s.client.AutoReconnectHook = func(err error) bool {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.retryFailureLocked(err)
		return false
	}
	context.AfterFunc(s.ctx, func() {
		s.mu.Lock()
		s.stopRetryLocked(true)
		s.mu.Unlock()
	})
}

// A network event must never open a store, sign in, restart a healthy
// connection/call, or revive a failed login. Only wake a pending retry.
func (e *Engine) NetworkAvailable(available bool) {
	wasPaused := e.paused.Swap(!available)
	if s := e.current.Load(); s != nil && s.recovery != nil {
		s.mu.Lock()
		if wasPaused && available && s.recovery.dialing {
			s.recovery.networkRestored = true
		}
		if s.recovery.waiting {
			s.scheduleLocked(0)
		}
		s.mu.Unlock()
	}
}

func (s *session) stopRetryLocked(block bool) {
	r := s.recovery
	if r == nil {
		return
	}
	if r.timer != nil {
		r.timer.Stop()
		r.timer = nil
	}
	r.waiting, r.blocked, r.delay, r.networkRestored = false, block, 0, false
}

func transientDialError(err error) bool {
	var status socket.ErrWithStatusCode
	if errors.As(err, &status) {
		return status.StatusCode == 408 || (status.StatusCode >= 500 && status.StatusCode <= 504)
	}
	return errors.Is(err, socket.ErrDialFailed) || exhttp.IsNetworkError(err)
}

func (s *session) retryFailureLocked(err error) {
	r := s.recovery
	if !s.linked || r.blocked || s.ctx.Err() != nil || err == nil || errors.Is(err, wa.ErrAlreadyConnected) {
		return
	}
	s.transitionLocked("offline", "", true)
	if !transientDialError(err) {
		s.stopRetryLocked(true)
		return
	}
	r.delay = min(2*time.Minute, max(2*time.Second, r.delay*2))
	s.scheduleLocked(r.delay)
}

func (s *session) scheduleLocked(delay time.Duration) {
	r := s.recovery
	if !s.linked || r.dialing || r.blocked || s.ctx.Err() != nil {
		return
	}
	if r.timer != nil {
		r.timer.Stop()
		r.timer = nil
	}
	r.waiting = true
	if r.engine.paused.Load() {
		s.transitionLocked("offline", "", true)
		return
	}
	var timer *time.Timer
	timer = time.AfterFunc(delay, func() {
		s.mu.Lock()
		if r.timer != timer || !s.linked || s.ctx.Err() != nil || r.engine.paused.Load() {
			s.mu.Unlock()
			return
		}
		r.timer, r.waiting, r.dialing = nil, false, true
		s.mu.Unlock()
		err := r.dial()
		s.mu.Lock()
		r.dialing = false
		s.retryFailureLocked(err)
		if r.networkRestored && r.waiting {
			s.scheduleLocked(0)
		}
		r.networkRestored = false
		s.mu.Unlock()
	})
	r.timer = timer
}
