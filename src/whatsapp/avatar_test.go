package whatsapp

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/jpeg"
	"io"
	"net/http"
	"sync/atomic"
	"testing"
	"time"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

type avatarTransport func(*http.Request) *http.Response

func (f avatarTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r), nil }

func syntheticAvatar(t *testing.T, size int) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewGray(image.Rect(0, 0, size, size)), nil); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestAvatarSourceAndBounds(t *testing.T) {
	const ok = "https://pps.whatsapp.net/synthetic"
	data := append(syntheticAvatar(t, 60), []byte("must not travel")...)
	var calls int
	mock := avatarTransport(func(r *http.Request) *http.Response {
		calls++
		if r.URL.String() != ok || r.Method != http.MethodGet {
			t.Fatal("unexpected request")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(data)), ContentLength: -1}
	})
	for _, bad := range []string{"http://pps.whatsapp.net/image", "https://pps.whatsapp.net.evil.invalid/x", "https://127.0.0.1/", "https://user@pps.whatsapp.net/", "https://pps.whatsapp.net:9999/x", "data:,opaque", "//pps.whatsapp.net/file"} {
		if _, err := readAvatar(t.Context(), bad, mock); err == nil {
			t.Fatal("untrusted URL")
		}
	}
	if calls != 0 {
		t.Fatal("must reject before transport")
	}
	img, err := readAvatar(t.Context(), ok, mock)
	if err != nil || bytes.Contains(img, []byte("must not travel")) {
		t.Fatal("unvalidated avatar")
	}
	if cfg, err := jpeg.DecodeConfig(bytes.NewReader(img)); err != nil || cfg.Width != 60 {
		t.Fatal("invalid JPEG")
	}
	for _, body := range [][]byte{[]byte("<html>"), syntheticAvatar(t, 513), img[:len(img)/2], append(img, make([]byte, avatarMaxBytes)...)} {
		data = body
		if _, err := readAvatar(t.Context(), ok, mock); err == nil {
			t.Fatal("unsafe image accepted")
		}
	}
	data = syntheticAvatar(t, 640)
	detail, err := readPortrait(t.Context(), ok, mock, true)
	if err != nil {
		t.Fatal(err)
	}
	if cfg, err := jpeg.DecodeConfig(bytes.NewReader(detail)); err != nil || cfg.Width != 512 || cfg.Height != 512 {
		t.Fatal("oversized detail")
	}
	calls = 0
	redirect := avatarTransport(func(r *http.Request) *http.Response {
		calls++
		return &http.Response{StatusCode: 302, Body: http.NoBody, Header: http.Header{"Location": {"https://untrusted.invalid/x"}}}
	})
	if _, err := readAvatar(t.Context(), ok, redirect); err == nil || calls != 1 {
		t.Fatal("redirect escaped host policy")
	}
}

func TestAvatarScopeAndInvalidation(t *testing.T) {
	e, s := local(t)
	j := types.NewJID("1234", types.DefaultUserServer)
	query := request{Op: "avatar", JID: j.String()}
	if _, err := e.action(query); err == nil {
		t.Fatal("unpaired access")
	}
	s.mu.Lock()
	s.linked = true
	s.mu.Unlock()
	if _, err := e.action(query); err == nil {
		t.Fatal("unknown conversation")
	}
	for _, j := range []types.JID{j, types.NewJID("300", types.HiddenUserServer), types.NewJID("500-600", types.GroupServer)} {
		if err := s.upsert(j, "Test", 1, 0, false); err != nil {
			t.Fatal(err)
		}
		pic := syntheticAvatar(t, 32)
		s.pictures.mu.Lock()
		if s.pictures.entries == nil {
			s.pictures.entries = make(map[types.JID]*avatarEntry)
		}
		s.pictures.entries[j] = &avatarEntry{image: pic, until: time.Now().Add(avatarTTL)}
		s.pictures.mu.Unlock()
		payload, _ := json.Marshal(request{Op: "avatar", JID: j.String()})
		var result struct {
			Mime, Bytes string
			TTL         int
		}
		if json.Unmarshal(e.Request(payload), &result) != nil || result.Bytes != base64.StdEncoding.EncodeToString(pic) || result.Mime != "image/jpeg" || result.TTL <= 0 {
			t.Fatal("bridge lost image")
		}
		before := s.pictures.revision.Load()
		s.handle(&events.Picture{JID: j, Remove: true})
		if s.pictures.entries[j] != nil || s.state()["avatarRev"] != before+1 {
			t.Fatal("picture change not observed")
		}
	}
}

func TestAvatarVoiceAuthor(t *testing.T) {
	e, s := local(t)
	me := types.NewJID("1001", types.DefaultUserServer)
	me.Device = 7
	peer := types.NewJID("1002", types.HiddenUserServer)
	group := types.NewJID("500-600", types.GroupServer)
	key := "voice:" + group.String() + ":"
	s.client.Store.ID = &me
	lookup := func(id string) (object, error) {
		return e.action(request{Op: "avatar", Phase: "cached", JID: id})
	}
	if _, err := lookup("self"); err == nil {
		t.Fatal("unpaired account")
	}
	s.handle(&events.PairSuccess{ID: me})
	if err := s.upsert(group, "Group", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"note", "second", "outgoing", "text", "missing", "invalid"} {
		kind := "audio"
		if id == "text" {
			kind = "text"
		}
		if err := s.save(group.String(), id, 1, id == "outgoing", "Display", "", kind, nil, false); err != nil {
			t.Fatal(err)
		}
		if id != "missing" {
			author := peer
			if id == "invalid" {
				author = group
			}
			if _, err := s.db.Exec("INSERT INTO message_peers VALUES(?,?,?)", group.String(), id, author.String()); err != nil {
				t.Fatal(err)
			}
		}
	}
	selfPhoto, peerPhoto := syntheticAvatar(t, 40), syntheticAvatar(t, 48)
	for jid, data := range map[types.JID][]byte{me.ToNonAD(): selfPhoto, peer: peerPhoto} {
		s.pictures.get(t.Context(), jid, func(context.Context, types.JID, bool) ([]byte, error) { return data, nil })
	}
	for alias, want := range map[string][]byte{"self": selfPhoto, key + "note": peerPhoto, key + "second": peerPhoto} {
		r, err := lookup(alias)
		data, _ := r["bytes"].([]byte)
		if err != nil || !bytes.Equal(data, want) || (alias != "self" && r["upgrade"] != nil) {
			t.Fatal("incorrect voice portrait", alias)
		}
	}
	if r, err := e.action(request{Op: "avatar", JID: key + "second", Phase: "detail"}); err != nil || len(r) != 0 {
		t.Fatal("per-note detail request")
	}
	for _, alias := range []string{me.ToNonAD().String(), peer.String(), key, key + "outgoing", key + "text", key + "missing", key + "invalid", "voice:999@g.us:note", "voice:" + peer.String() + ":note"} {
		if _, err := lookup(alias); err == nil {
			t.Fatal("unauthorized portrait", alias)
		}
	}
	if _, err := s.db.Exec("INSERT INTO post_flags(jid,id,hidden) VALUES(?,?,1)", group.String(), "note"); err != nil {
		t.Fatal(err)
	}
	if _, err := lookup(key + "note"); err == nil {
		t.Fatal("hidden voice note")
	}
	s.handle(&events.Picture{JID: peer, Remove: true})
	if r, err := lookup(key + "second"); err != nil || r["error"] != "miss" {
		t.Fatal("removed portrait survived in alias cache")
	}
	s.clearPictures(events.BlocklistChange{JID: peer, Action: events.BlocklistChangeActionBlock})
	if r, err := e.action(request{Op: "avatar", JID: key + "second"}); err != nil || r["missing"] != true {
		t.Fatal("blocked author")
	}
	s.client.Store.ID = nil
	if _, err := lookup("self"); err == nil {
		t.Fatal("returned previous profile without account identity")
	}
}

func TestAvatarCacheAndConcurrency(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	var s session
	j := types.NewJID("123-456", types.GroupServer)
	var count atomic.Int32
	gate := make(chan struct{})
	fetch := func(ctx context.Context, target types.JID, parent bool) ([]byte, error) {
		count.Add(1)
		if target != j || parent {
			t.Error("wrong avatar target")
		}
		<-gate
		return nil, wa.ErrProfilePictureUnauthorized
	}
	results := make(chan object, 6)
	for range 6 {
		go func() { results <- s.pictures.get(ctx, j, fetch) }()
	}
	close(gate)
	for range 6 {
		select {
		case r := <-results:
			if r["bytes"] != nil || r["ttl"] == nil {
				t.Fatal("private profile image should remain hidden")
			}
		case <-ctx.Done():
			t.Fatal("cache did not complete")
		}
	}
	if count.Load() != 1 {
		t.Fatal("re-requested a private image")
	}
	s.markCommunities([]*types.GroupInfo{{JID: j, GroupParent: types.GroupParent{IsParent: true}}})
	if s.pictures.entries[j] != nil {
		t.Fatal("stale community metadata")
	}
	got := s.pictures.get(ctx, j, func(ctx context.Context, target types.JID, parent bool) ([]byte, error) {
		if !parent {
			t.Fatal("community flag missing")
		}
		s.pictureChanged(&events.Picture{JID: j, Remove: true})
		return []byte("late result"), nil
	})
	if got["bytes"] != nil || s.pictures.entries[j] != nil {
		t.Fatal("expired avatar reappeared")
	}
}

func TestAvatarCacheEviction(t *testing.T) {
	a := avatarCache{entries: make(map[types.JID]*avatarEntry)}
	picture := make([]byte, avatarMaxBytes)
	for i := range 160 {
		a.entries[types.NewJID(string(rune(100+i)), types.GroupServer)] = &avatarEntry{image: picture, until: time.Now().Add(avatarTTL)}
	}
	a.prune()
	if len(a.entries)*avatarMaxBytes > avatarBudget {
		t.Fatal("cache budget exceeded")
	}
}

func TestAvatarBackoffAndCancellation(t *testing.T) {
	var a avatarCache
	j := types.NewJID("123", types.DefaultUserServer)
	other := types.NewJID("456", types.DefaultUserServer)
	calls := 0
	fetch := func(context.Context, types.JID, bool) ([]byte, error) {
		calls++
		return nil, wa.ErrIQRateOverLimit
	}
	a.get(t.Context(), j, fetch)
	if out := a.get(t.Context(), other, fetch); calls != 1 || out["ttl"] == nil {
		t.Fatal("server limit should pause other avatar requests too")
	}
	var stopped avatarCache
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if out := stopped.get(ctx, j, fetch); calls != 1 || len(out) != 0 || len(stopped.entries) != 0 {
		t.Fatal("cancelled session should neither fetch nor retain an avatar")
	}
}
