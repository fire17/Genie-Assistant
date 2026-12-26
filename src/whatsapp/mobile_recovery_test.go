package whatsapp

import (
	"context"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/socket"
)

func mobileFixture(t *testing.T, dial func() error) (*Engine, *session) {
	ctx, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	e := Open("")
	s := &session{ctx: ctx, cancel: cancel, linked: true, phase: "connecting", pairChanged: make(chan struct{}), client: &wa.Client{}}
	s.manageRecovery(e)
	s.recovery.dial = dial
	e.current.Store(s)
	return e, s
}

func TestMobileRecoveryPauseWakeAndBoundedRetries(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var attempts atomic.Int32
		e, s := mobileFixture(t, func() error { attempts.Add(1); return socket.ErrDialFailed })
		e.NetworkAvailable(false)
		s.connect()
		time.Sleep(time.Hour)
		if attempts.Load() != 0 || s.recovery.timer != nil || s.phase != "offline" {
			t.Fatal("offline still scheduled work")
		}
		e.NetworkAvailable(true)
		synctest.Wait()
		if attempts.Load() != 1 {
			t.Fatal("network return didn't wake pending connection")
		}
		for _, seconds := range []int{2, 4, 8, 16, 32, 64, 120, 120} {
			s.mu.Lock()
			delay := s.recovery.delay
			s.mu.Unlock()
			if delay != time.Duration(seconds)*time.Second {
				t.Fatal("delay", delay)
			}
			time.Sleep(delay)
			synctest.Wait()
		}
		if attempts.Load() != 9 {
			t.Fatal("extra timers", attempts.Load())
		}
		e.NetworkAvailable(true) // Activity resumed with an unchanged network
		synctest.Wait()
		if attempts.Load() != 10 {
			t.Fatal("did not bypass backoff", attempts.Load())
		}
		e.NetworkAvailable(false)
		time.Sleep(time.Hour)
		if attempts.Load() != 10 || s.recovery.timer != nil {
			t.Fatal("timer survived loss")
		}
		s.cancel()
		synctest.Wait()
		e.NetworkAvailable(true)
		synctest.Wait()
		if attempts.Load() != 10 {
			t.Fatal("revived a cancelled account")
		}
	})
}

func TestMobileRecoveryNoDuplicateDial(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var attempts atomic.Int32
		gate := make(chan struct{})
		e, s := mobileFixture(t, func() error {
			attempts.Add(1)
			if attempts.Load() == 1 {
				<-gate
				return socket.ErrDialFailed
			}
			return nil
		})
		if s.client.AutoReconnectHook(socket.ErrDialFailed) {
			t.Fatal("parallel transport retry still active")
		}
		e.NetworkAvailable(true)
		synctest.Wait()
		e.NetworkAvailable(false)
		for range 30 {
			e.NetworkAvailable(true)
		}
		synctest.Wait()
		if attempts.Load() != 1 {
			t.Fatal("concurrent connection attempts", attempts.Load())
		}
		close(gate)
		synctest.Wait()
		if attempts.Load() != 2 {
			t.Fatal("missed network restored during stale request")
		}
		s.set("online", "")
		e.NetworkAvailable(false)
		e.NetworkAvailable(true)
		time.Sleep(time.Hour)
		if attempts.Load() != 2 || s.phase != "online" {
			t.Fatal("restarted a healthy connection")
		}
	})
}

func TestMobileRecoveryRejectsPermanentErrors(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var attempts atomic.Int32
		e, s := mobileFixture(t, func() error { attempts.Add(1); return socket.ErrWithStatusCode{StatusCode: 403} })
		s.linked = false
		s.connect()
		e.NetworkAvailable(true)
		synctest.Wait()
		if attempts.Load() != 0 {
			t.Fatal("unregistered account connected")
		}
		s.linked = true
		s.connect()
		synctest.Wait()
		e.NetworkAvailable(false)
		e.NetworkAvailable(true)
		time.Sleep(time.Hour)
		if attempts.Load() != 1 || s.recovery.waiting || !s.recovery.blocked {
			t.Fatal("retried permanent refusal")
		}
	})
}
