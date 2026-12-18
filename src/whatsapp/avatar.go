package whatsapp

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"image/jpeg"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

const (
	avatarMaxBytes = 128 << 10
	avatarBudget   = 2 << 20
	avatarTTL      = 10 * time.Minute
	avatarMissTTL  = 90 * time.Second
	avatarRetry    = 12 * time.Second
)

// Only linked conversations can request pictures. A page can never pass a
// download URL, token, or an arbitrary number to the image loader.
func (s *session) avatar(ctx context.Context, r request) (object, error) {
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.ToNonAD().String() != r.JID {
		return nil, invalid
	}
	var exists int
	if s.db.QueryRowContext(ctx, "SELECT 1 FROM conversations WHERE jid=?", r.JID).Scan(&exists) != nil {
		return nil, invalid
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	if r.Phase == "cached" {
		return s.pictures.get(ctx, j, nil), nil
	}
	return s.pictures.get(ctx, j, s.fetchAvatar), nil
}

// Request only a preview under the linked account's normal visibility rules.
// Hidden, unset and removed pictures all keep the same initials fallback.
func (s *session) fetchAvatar(ctx context.Context, j types.JID, community bool) ([]byte, error) {
	if !s.client.IsLoggedIn() {
		return nil, invalid
	}
	pic, err := s.client.GetProfilePictureInfo(ctx, j, &wa.GetProfilePictureParams{Preview: true, IsCommunity: community})
	if err != nil || pic == nil {
		return nil, err
	}
	return readAvatar(ctx, pic.URL, http.DefaultTransport)
}

func avatarURL(u *url.URL) bool {
	if u == nil || u.Scheme != "https" || u.User != nil || u.Port() != "" || u.Fragment != "" || len(u.String()) > 8192 {
		return false
	}
	host := strings.ToLower(u.Host)
	return host == "pps.whatsapp.net" || host == "mmg.whatsapp.net" || host == "mmg-fallback.whatsapp.net" ||
		strings.HasSuffix(host, ".cdn.whatsapp.net") || strings.HasSuffix(host, ".fbcdn.net")
}

func readAvatar(ctx context.Context, raw string, transport http.RoundTripper) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, raw, nil)
	if err != nil || !avatarURL(req.URL) {
		return nil, invalid
	}
	client := http.Client{Timeout: 5 * time.Second, Transport: transport, CheckRedirect: func(next *http.Request, via []*http.Request) error {
		if len(via) > 2 || !avatarURL(next.URL) {
			return invalid
		}
		next.Header.Del("Referer")
		return nil
	}}
	res, err := client.Do(req)
	if err != nil {
		return nil, invalid
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusTooManyRequests {
		return nil, wa.ErrIQRateOverLimit
	}
	if res.StatusCode != http.StatusOK || res.ContentLength > avatarMaxBytes {
		return nil, invalid
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, avatarMaxBytes+1))
	if err != nil || len(body) > avatarMaxBytes {
		return nil, invalid
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(body))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > 512 || cfg.Height > 512 {
		return nil, invalid
	}
	// Re-encoding strips metadata and prevents arbitrary CDN content crossing
	// into the renderer. Signed URLs stay native and are never cached.
	pic, err := jpeg.Decode(bytes.NewReader(body))
	if err != nil {
		return nil, invalid
	}
	var clean bytes.Buffer
	if jpeg.Encode(&clean, pic, &jpeg.Options{Quality: 90}) != nil || clean.Len() > avatarMaxBytes {
		return nil, invalid
	}
	return clean.Bytes(), nil
}

type avatarEntry struct {
	pending chan struct{}
	image   []byte
	until   time.Time
}
type avatarCache struct {
	db          *sql.DB
	owner       string
	mu          sync.Mutex
	entries     map[types.JID]*avatarEntry
	communities map[types.JID]bool
	slots       chan struct{}
	next        time.Time
	backoff     time.Time
	revision    atomic.Uint64
}

func (s *session) markCommunities(groups []*types.GroupInfo) {
	parents := make(map[types.JID]bool)
	for _, g := range groups {
		if g != nil && g.IsParent {
			parents[g.JID] = true
		}
	}
	a := &s.pictures
	a.mu.Lock()
	defer a.mu.Unlock()
	for j := range a.entries {
		if parents[j] != a.communities[j] {
			a.forget(j)
			a.revision.Add(1)
		}
	}
	a.communities = parents
}

func (s *session) pictureChanged(v *events.Picture) {
	if !supported(v.JID) {
		return
	}
	j := s.address(v.JID)
	if v.JID.Server == types.DefaultUserServer && s.client != nil && s.client.Store.LIDs != nil {
		if lid, err := s.client.Store.LIDs.GetLIDForPN(s.ctx, j); err == nil && !lid.IsEmpty() {
			j = lid.ToNonAD()
		}
	}
	a := &s.pictures
	a.mu.Lock()
	defer a.mu.Unlock()
	a.forget(v.JID.ToNonAD())
	if j != v.JID.ToNonAD() {
		a.forget(j)
	}
	a.revision.Add(1)
	s.rev.Add(1)
}

// Only positive thumbnails can outlive a session. At most three requests
// can use the network, and bursty scrolls are paced.
func (a *avatarCache) get(ctx context.Context, j types.JID, fetch func(context.Context, types.JID, bool) ([]byte, error)) object {
	a.mu.Lock()
	if a.entries == nil {
		a.entries = make(map[types.JID]*avatarEntry)
	}
	entry := a.entries[j]
	if fetch == nil {
		defer a.mu.Unlock()
		if entry != nil && len(entry.image) > 0 {
			if out := a.result(ctx, j, entry); out["bytes"] != nil {
				return out
			}
		}
		return object{"error": "miss"}
	}
	if a.slots == nil {
		a.slots = make(chan struct{}, 3)
	}
	if entry != nil && entry.pending != nil {
		wait := entry.pending
		a.mu.Unlock()
		select {
		case <-ctx.Done():
			return object{}
		case <-wait:
		}
		a.mu.Lock()
		defer a.mu.Unlock()
		return a.result(ctx, j, entry)
	}
	if entry != nil && time.Now().Before(entry.until) {
		defer a.mu.Unlock()
		return a.result(ctx, j, entry)
	}
	if time.Now().Before(a.backoff) {
		a.mu.Unlock()
		return object{"ttl": 90}
	}
	start := a.next
	if start.Before(time.Now()) {
		start = time.Now()
	}
	// Bounds queue length as well as query rate.
	if time.Until(start) > 3*time.Second {
		a.mu.Unlock()
		return object{"ttl": 4}
	}
	a.next = start.Add(160 * time.Millisecond)
	entry = &avatarEntry{pending: make(chan struct{})}
	a.entries[j] = entry
	community := a.communities[j]
	a.mu.Unlock()

	data, err := a.run(ctx, start, func() ([]byte, error) { return fetch(ctx, j, community) })
	a.mu.Lock()
	defer a.mu.Unlock()
	close(entry.pending)
	entry.pending = nil
	if a.entries[j] != entry {
		return object{}
	}
	if ctx.Err() != nil {
		delete(a.entries, j)
		return object{}
	}
	ttl := avatarTTL
	switch {
	case errors.Is(err, wa.ErrIQRateOverLimit):
		ttl = avatarMissTTL
		a.backoff = time.Now().Add(ttl)
	case errors.Is(err, wa.ErrProfilePictureUnauthorized), errors.Is(err, wa.ErrProfilePictureNotSet), err == nil && len(data) == 0:
		a.deleteStored(j)
		ttl = avatarMissTTL
	case err != nil:
		ttl = avatarRetry
	default:
		entry.image = data
	}
	entry.until = time.Now().Add(ttl)
	a.prune()
	if a.entries[j] == entry && len(entry.image) > 0 {
		a.persist(ctx, j, entry)
	}
	return a.result(ctx, j, entry)
}

func (a *avatarCache) run(ctx context.Context, start time.Time, fn func() ([]byte, error)) ([]byte, error) {
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-time.After(time.Until(start)):
	}
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case a.slots <- struct{}{}:
	}
	defer func() { <-a.slots }()
	a.mu.Lock()
	blocked := time.Now().Before(a.backoff)
	a.mu.Unlock()
	if blocked || ctx.Err() != nil {
		return nil, invalid
	}
	return fn()
}

func (a *avatarCache) result(ctx context.Context, j types.JID, entry *avatarEntry) object {
	if ctx.Err() != nil || a.entries[j] != entry || time.Now().After(entry.until) {
		return object{}
	}
	out := object{"ttl": 1 + int(time.Until(entry.until)/time.Second)}
	if len(entry.image) > 0 {
		out["mime"], out["bytes"] = "image/jpeg", entry.image
	}
	return out
}

func (a *avatarCache) prune() {
	for {
		var oldest *avatarEntry
		var key types.JID
		var size int
		for jid, entry := range a.entries {
			if entry.pending != nil {
				continue
			}
			if time.Now().After(entry.until) {
				delete(a.entries, jid)
				continue
			}
			size += len(entry.image)
			if oldest == nil || entry.until.Before(oldest.until) {
				oldest = entry
				key = jid
			}
		}
		if oldest == nil || len(a.entries) <= avatarCount && size <= avatarBudget {
			return
		}
		delete(a.entries, key)
	}
}
