package whatsapp

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"image"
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
	avatarMaxBytes  = 128 << 10
	avatarBudget    = 2 << 20
	avatarTTL       = 10 * time.Minute
	avatarRetention = 7 * 24 * time.Hour
	avatarMissTTL   = 90 * time.Second
	avatarRetry     = 12 * time.Second
)

// Resolve a voice note to the paired account or its actual author. Never
// accept a participant number from the page or use a sender's display name.
func (s *session) avatarSubject(ctx context.Context, key string) (types.JID, error) {
	if key == "self" {
		if self := s.client.Store.GetJID().ToNonAD(); phoneJID(self) {
			return self, nil
		}
		return types.JID{}, invalid
	}
	raw, voice := strings.CutPrefix(key, "voice:")
	var id string
	if voice {
		raw, id, _ = strings.Cut(raw, ":")
		if id == "" {
			return types.JID{}, invalid
		}
	}
	j, err := types.ParseJID(raw)
	if err != nil || !supported(j) || j.ToNonAD().String() != raw || (voice && j.Server != types.GroupServer) {
		return types.JID{}, invalid
	}
	var exists int
	if s.db.QueryRowContext(ctx, "SELECT 1 FROM conversations WHERE jid=?", raw).Scan(&exists) != nil {
		return types.JID{}, invalid
	}
	if !voice {
		return j, nil
	}
	row, err := s.selected(ctx, j, id)
	if err != nil || row.mine || row.kind != "audio" || row.sender.IsEmpty() || !groupIdentity.MatchString(row.sender.User) {
		return types.JID{}, invalid
	}
	return s.address(row.sender), nil
}

func (s *session) avatar(ctx context.Context, r request) (object, error) {
	j, err := s.avatarSubject(ctx, r.JID)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	// Messages from the same group author share one bounded thumbnail. Their
	// page keys are per-message, so avoid a separate HD request for each note.
	voice := strings.HasPrefix(r.JID, "voice:")
	detail := r.Phase == "detail" || (r.Phase == "cached" && r.Flag)
	if voice && detail {
		return object{}, nil
	}
	var fetch func(context.Context, types.JID, bool) ([]byte, error)
	if r.Phase != "cached" {
		fetch = func(ctx context.Context, j types.JID, community bool) ([]byte, error) {
			return s.fetchAvatar(ctx, j, community, !detail)
		}
	}
	if detail {
		return s.pictures.detail(ctx, j, fetch), nil
	}
	result := s.pictures.get(ctx, j, fetch)
	if voice {
		delete(result, "upgrade")
	}
	return result, nil
}

// Request both sizes under the linked account's normal visibility rules.
// Hidden, unset and removed pictures all keep the same initials fallback.
func (s *session) fetchAvatar(ctx context.Context, j types.JID, community, preview bool) ([]byte, error) {
	if !s.client.IsLoggedIn() {
		return nil, invalid
	}
	pic, err := s.client.GetProfilePictureInfo(ctx, j, &wa.GetProfilePictureParams{Preview: preview, IsCommunity: community})
	if err != nil || pic == nil {
		return nil, err
	}
	return readPortrait(ctx, pic.URL, http.DefaultTransport, !preview)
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
	return readPortrait(ctx, raw, transport, false)
}

func readPortrait(ctx context.Context, raw string, transport http.RoundTripper, detail bool) ([]byte, error) {
	maxInput, edge := avatarMaxBytes, 512
	if detail {
		maxInput, edge = 512<<10, 1024
	}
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
	switch res.StatusCode {
	case http.StatusUnauthorized, http.StatusForbidden:
		return nil, wa.ErrProfilePictureUnauthorized
	case http.StatusNotFound, http.StatusGone:
		return nil, wa.ErrProfilePictureNotSet
	case http.StatusTooManyRequests:
		return nil, wa.ErrIQRateOverLimit
	}
	if res.StatusCode != http.StatusOK || res.ContentLength > int64(maxInput) {
		return nil, invalid
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, int64(maxInput+1)))
	if err != nil || len(body) > maxInput {
		return nil, invalid
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(body))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > edge || cfg.Height > edge {
		return nil, invalid
	}
	// Re-encoding strips metadata and prevents arbitrary CDN content crossing
	// into the renderer. Signed URLs stay native and are never cached.
	pic, err := jpeg.Decode(bytes.NewReader(body))
	if err != nil {
		return nil, invalid
	}
	if side := max(cfg.Width, cfg.Height); side > 512 {
		w, h := max(1, 512*cfg.Width/side), max(1, 512*cfg.Height/side)
		dst := image.NewRGBA(image.Rect(0, 0, w, h))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				dst.Set(x, y, pic.At(x*cfg.Width/w, y*cfg.Height/h))
			}
		}
		pic = dst
	}
	var clean bytes.Buffer
	if jpeg.Encode(&clean, pic, &jpeg.Options{Quality: 90}) != nil {
		return nil, invalid
	}
	if detail && clean.Len() > avatarMaxBytes {
		clean.Reset()
		if jpeg.Encode(&clean, pic, &jpeg.Options{Quality: 75}) != nil {
			return nil, invalid
		}
	}
	if clean.Len() > avatarMaxBytes {
		return nil, invalid
	}
	return clean.Bytes(), nil
}

type avatarEntry struct {
	pending chan struct{}
	image   []byte
	until   time.Time // fresh through this time; never moved by failed refreshes
	retry   time.Time
	missing bool
}

func (entry *avatarEntry) expires() time.Time {
	if len(entry.image) > 0 {
		return entry.until.Add(avatarRetention - avatarTTL)
	}
	return entry.until
}

type avatarChange struct {
	rev uint64
	ids []string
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
	delta       atomic.Pointer[avatarChange]
	blocked     map[types.JID]bool
	alias       func(types.JID) types.JID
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
			a.invalidate(j.String())
		}
	}
	a.communities = parents
}

// Writers hold mu. The polling path reads the delta without waiting for
// SQLite, and only attaches it to the revision that produced it.
func (a *avatarCache) invalidate(ids ...string) {
	rev := a.revision.Add(1)
	if len(ids) == 0 {
		a.delta.Store(nil)
		return
	}
	a.delta.Store(&avatarChange{rev, ids})
}
func (s *session) pictureAlias(j types.JID) types.JID {
	if s.client == nil || s.client.Store.LIDs == nil {
		return j
	}
	if j.Server == types.DefaultUserServer {
		if lid, err := s.client.Store.LIDs.GetLIDForPN(s.ctx, j); err == nil && !lid.IsEmpty() {
			return lid.ToNonAD()
		}
	}
	return s.address(j)
}
func (a *avatarCache) aliases(j types.JID) []types.JID {
	j = j.ToNonAD()
	if a.alias != nil {
		if alias := a.alias(j); alias != j && supported(alias) {
			return []types.JID{j, alias}
		}
	}
	return []types.JID{j}
}
func (a *avatarCache) removePicture(j types.JID, notify bool) {
	var ids []string
	for _, id := range a.aliases(j) {
		if e := a.entries[id]; e != nil && len(e.image) > 0 {
			notify = true
		}
		a.forget(id)
		ids = append(ids, id.String())
	}
	if notify {
		a.invalidate(ids...)
	}
}
func (s *session) pictureChanged(v *events.Picture) {
	if !supported(v.JID) {
		return
	}
	a := &s.pictures
	a.mu.Lock()
	defer a.mu.Unlock()
	a.removePicture(v.JID, true)
	s.rev.Add(1)
}

// Both lookup sizes share a negative result. Otherwise the revision sent to
// clear a denied portrait can immediately requeue its successful miniature.
func (a *avatarCache) denyPicture(j types.JID, entry *avatarEntry, now time.Time) {
	a.removePicture(j, false)
	// Leave a racing refresh's channel intact. Its completion checks identity.
	if entry.pending != nil {
		entry = &avatarEntry{}
	}
	*entry = avatarEntry{missing: true, until: now.Add(avatarMissTTL)}
	a.entries[j] = entry
}

func avatarDenied(err error) bool {
	return errors.Is(err, wa.ErrProfilePictureUnauthorized) || errors.Is(err, wa.ErrProfilePictureNotSet) ||
		errors.Is(err, wa.ErrIQForbidden) || errors.Is(err, wa.ErrIQNotAuthorized) || errors.Is(err, wa.ErrIQNotFound) || errors.Is(err, wa.ErrIQGone)
}

// Only positive thumbnails can outlive a session. At most three requests
// can use the network, and bursty scrolls are paced.
func (a *avatarCache) get(ctx context.Context, j types.JID, fetch func(context.Context, types.JID, bool) ([]byte, error)) object {
	a.mu.Lock()
	if a.entries == nil {
		a.entries = make(map[types.JID]*avatarEntry)
	}
	entry := a.entries[j]
	if a.blocked[j] {
		a.mu.Unlock()
		if fetch == nil {
			return object{"error": "miss"}
		}
		return object{"missing": true, "ttl": int(avatarMissTTL / time.Second)}
	}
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
	now := time.Now()
	if entry != nil && (!now.Before(entry.expires()) || entry.until.After(now.Add(avatarTTL))) {
		a.forget(j)
		entry = nil
	}
	if entry != nil && (now.Before(entry.until) || now.Before(entry.retry)) {
		defer a.mu.Unlock()
		return a.result(ctx, j, entry)
	}
	if now.Before(a.backoff) {
		if entry != nil {
			entry.retry = a.backoff
			defer a.mu.Unlock()
			return a.result(ctx, j, entry)
		}
		a.mu.Unlock()
		return object{"ttl": 90}
	}
	start := a.next
	if start.Before(time.Now()) {
		start = time.Now()
	}
	// Bounds queue length as well as query rate.
	if time.Until(start) > 3*time.Second {
		if entry != nil {
			entry.retry = now.Add(4 * time.Second)
			defer a.mu.Unlock()
			return a.result(ctx, j, entry)
		}
		a.mu.Unlock()
		return object{"ttl": 4}
	}
	a.next = start.Add(160 * time.Millisecond)
	if entry == nil {
		entry = &avatarEntry{}
		a.entries[j] = entry
	}
	entry.pending = make(chan struct{})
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
	now = time.Now()
	denied := avatarDenied(err) || err == nil && len(data) == 0
	// An explicit denial wins even if a request deadline just elapsed.
	if denied {
		a.denyPicture(j, entry, now)
	} else if ctx.Err() != nil {
		if len(entry.image) == 0 {
			delete(a.entries, j)
		}
		return object{}
	} else if err != nil {
		retry := now.Add(avatarRetry)
		if errors.Is(err, wa.ErrIQRateOverLimit) {
			retry = now.Add(avatarMissTTL)
			a.backoff = retry
		}
		if len(entry.image) > 0 {
			entry.retry = retry
		} else {
			entry.until = retry
		}
	} else {
		entry.image = data
		entry.until = now.Add(avatarTTL)
		entry.retry = time.Time{}
	}
	a.prune()
	if err == nil && !denied && a.entries[j] == entry {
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

// Round partial seconds up, but preserve an exact retry deadline even
// when two consecutive clock reads return the same tick.
func avatarSeconds(left time.Duration) int {
	return int((min(left, avatarTTL) + time.Second - 1) / time.Second)
}

func (a *avatarCache) result(ctx context.Context, j types.JID, entry *avatarEntry) object {
	now := time.Now()
	if ctx.Err() != nil || a.blocked[j] || a.entries[j] != entry || !now.Before(entry.expires()) || entry.until.After(now.Add(avatarTTL)) {
		return object{}
	}
	until := entry.until
	out := object{}
	if entry.missing {
		out["missing"] = true
	}
	if len(entry.image) > 0 && !now.Before(until) {
		out["stale"] = true
		until = entry.expires()
		if now.Before(entry.retry) && entry.retry.Before(until) {
			until = entry.retry
		}
	}
	out["ttl"] = avatarSeconds(until.Sub(now))
	if len(entry.image) > 0 {
		out["upgrade"] = "portrait"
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
				size += len(entry.image)
				continue
			}
			if time.Now().After(entry.expires()) {
				delete(a.entries, jid)
				continue
			}
			size += len(entry.image)
			if oldest == nil || entry.expires().Before(oldest.expires()) {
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
