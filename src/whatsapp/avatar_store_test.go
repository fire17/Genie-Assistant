package whatsapp

import (
	"bytes"
	"context"
	"database/sql"
	"strconv"
	"testing"
	"time"

	wa "github.com/polymorfa/hypermeow"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

func TestAvatarRestoreOffline(t *testing.T) {
	e, s := local(t)
	owner := types.NewJID("100", types.DefaultUserServer)
	j := types.NewJID("101", types.DefaultUserServer)
	if err := s.upsert(j, "Visible", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	s.handle(&events.PairSuccess{ID: owner})
	photo := syntheticAvatar(t, 32)
	query := request{Op: "avatar", Phase: "cached", JID: j.String()}
	if r, err := e.action(query); err != nil || r["error"] != "miss" || len(s.pictures.entries) != 0 {
		t.Fatal("offline miss initiated a fetch")
	}
	s.pictures.get(t.Context(), j, func(context.Context, types.JID, bool) ([]byte, error) { return photo, nil })
	if _, err := s.db.Exec("UPDATE chat_avatars SET expires=?", time.Now().Add(time.Minute).UnixMilli()); err != nil {
		t.Fatal(err)
	}
	// Reopen the actual private SQLite file, without starting a live client.
	e.Close()
	db, err := sql.Open("sqlite3", e.dir+"/chat.db?_foreign_keys=on")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var a avatarCache
	a.bind(t.Context(), db, owner)
	r := a.get(t.Context(), j, nil)
	if r["bytes"] == nil || !bytes.Equal(photo, r["bytes"].([]byte)) || r["ttl"].(int) > 61 {
		t.Fatal("thumbnail lost or expiry extended")
	}
	if out := a.get(t.Context(), j, func(context.Context, types.JID, bool) ([]byte, error) {
		t.Fatal("network used on cache hit")
		return nil, nil
	}); out["bytes"] == nil {
		t.Fatal("cache bypassed")
	}
	a.bind(t.Context(), db, types.NewJID("200", types.DefaultUserServer))
	if a.get(t.Context(), j, nil)["bytes"] != nil {
		t.Fatal("account leak")
	}
	a.bind(t.Context(), db, owner)
	if a.get(t.Context(), j, nil)["bytes"] != nil {
		t.Fatal("prior link data survived account change")
	}
}

func TestAvatarInboxAndInvalidation(t *testing.T) {
	e, s := local(t)
	owner := types.NewJID("100", types.DefaultUserServer)
	j := types.NewJID("101", types.DefaultUserServer)
	if err := s.upsert(j, "Visible", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	s.handle(&events.PairSuccess{ID: owner})
	photo := syntheticAvatar(t, 40)
	seed := func() {
		t.Helper()
		s.pictures.persist(t.Context(), j, &avatarEntry{image: photo, until: time.Now().Add(avatarTTL)})
		s.pictures.bind(t.Context(), s.db, owner)
		if len(s.pictures.entries) != 1 {
			t.Fatal("missing restored preview")
		}
	}
	empty := func() {
		t.Helper()
		var n int
		if err := s.db.QueryRow("SELECT count(*) FROM chat_avatars").Scan(&n); err != nil || n != 0 || len(s.pictures.entries) != 0 {
			t.Fatal("avatar survived invalidation", err, n)
		}
	}
	seed()
	for _, q := range []request{{Op: "list"}, {Op: "list", Text: "Visible", Phase: "cached"}, {Op: "list", Phase: "cached"}} {
		out, err := e.action(q)
		if err != nil {
			t.Fatal(err)
		}
		r := out["chats"].([]object)[0]
		if (r["avatar"] != nil) != (q.Phase == "cached" && q.Text == "") {
			t.Fatal("incorrect thumbnail scope")
		}
	}
	s.handle(&events.Picture{JID: j, Remove: true})
	empty()
	seed()
	s.handle(&events.PrivacySettings{ProfileChanged: true})
	empty()
	seed()
	s.handle(&events.Blocklist{})
	empty()
	seed()
	if _, err := s.db.Exec("UPDATE chat_avatars SET expires=?", time.Now().Add(avatarTTL-avatarRetention-time.Second).UnixMilli()); err != nil {
		t.Fatal(err)
	}
	s.pictures.bind(t.Context(), s.db, owner)
	empty()
	// Eviction from memory cannot let a later privacy denial revive a disk hit.
	seed()
	clear(s.pictures.entries)
	s.pictures.get(t.Context(), j, func(context.Context, types.JID, bool) ([]byte, error) { return nil, wa.ErrProfilePictureUnauthorized })
	s.pictures.bind(t.Context(), s.db, owner)
	empty()
	seed()
	s.handle(&events.LoggedOut{})
	empty()
}

func TestAvatarPersistentLimits(t *testing.T) {
	_, s := local(t)
	owner := types.NewJID("100", types.DefaultUserServer)
	a := &s.pictures
	a.bind(t.Context(), s.db, owner)
	now := time.Now()
	img := syntheticAvatar(t, 32)
	var chats []object
	for round := range 2 {
		n := avatarCount + 8
		if round == 1 {
			img = append(img, make([]byte, avatarMaxBytes-len(img))...)
			n = avatarBudget/avatarMaxBytes + 4
		}
		for i := range n {
			j := types.NewJID(strconv.Itoa(1000+i), types.DefaultUserServer)
			if err := s.upsert(j, "Synthetic", 1, 0, false); err != nil {
				t.Fatal(err)
			}
			a.persist(t.Context(), j, &avatarEntry{image: img, until: now.Add(time.Minute + time.Duration(i+round*1000)*time.Millisecond)})
		}
		var count, size int
		if err := s.db.QueryRow("SELECT count(*),sum(length(image)) FROM chat_avatars").Scan(&count, &size); err != nil || count != min(avatarCount, avatarBudget/len(img)) || size > avatarBudget {
			t.Fatal("storage exceeded", count, size, err)
		}
		a.bind(t.Context(), s.db, owner)
		chats = []object{}
		for j := range a.entries {
			chats = append(chats, object{"jid": j.String()})
		}
		chats[0]["archived"] = true
		a.inbox(t.Context(), chats)
		if chats[0]["avatar"] != nil {
			t.Fatal("archived avatar prefetched")
		}
		var loaded int
		for _, c := range chats {
			if c["avatar"] != nil {
				loaded++
			}
		}
		if loaded != min(inboxAvatarCount, inboxAvatarBudget/len(img)) {
			t.Fatal("inbox batch", loaded)
		}
	}
}

func TestAvatarRetryClockResolution(t *testing.T) {
	for left, want := range map[time.Duration]int{
		time.Nanosecond:               1,
		avatarRetry:                   12,
		avatarRetry - time.Nanosecond: 12,
		avatarRetry + time.Nanosecond: 13,
		avatarRetention:               600,
	} {
		if got := avatarSeconds(left); got != want {
			t.Fatalf("%v remaining = %d seconds, want %d", left, got, want)
		}
	}
}

func TestAvatarUpgradeAndRefresh(t *testing.T) {
	e, s := local(t)
	owner := types.NewJID("100", types.DefaultUserServer)
	j := types.NewJID("101", types.DefaultUserServer)
	s.handle(&events.PairSuccess{ID: owner})
	// Sixteen chats ahead of this one have no pictures.
	for i := range 17 {
		id := types.NewJID(strconv.Itoa(101+i), types.DefaultUserServer)
		if err := s.upsert(id, "Synthetic", int64(i+1), 0, false); err != nil {
			t.Fatal(err)
		}
	}
	oldPhoto, newPhoto := syntheticAvatar(t, 32), syntheticAvatar(t, 64)
	// Open a legacy database with the old 10-minute freshness timestamp.
	stamp := time.Now().Add(-2 * time.Hour).UnixMilli()
	if _, err := s.db.Exec("DROP TABLE chat_avatar_blocks"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec("INSERT INTO chat_avatars VALUES(?,?,?,?,?)", j.String(), owner.String(), false, stamp, oldPhoto); err != nil {
		t.Fatal(err)
	}
	if err := s.prepareMessages(); err != nil {
		t.Fatal(err)
	}
	a := &s.pictures
	a.bind(t.Context(), s.db, owner)
	cached := func() object {
		t.Helper()
		out, err := e.action(request{Op: "avatar", JID: j.String(), Phase: "cached"})
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	check := func(out object, expected []byte, stale bool) {
		t.Helper()
		img, _ := out["bytes"].([]byte)
		if !bytes.Equal(img, expected) || (out["stale"] == true) != stale || out["ttl"].(int) < 1 || out["ttl"].(int) > 600 {
			t.Fatal("expected local thumbnail, stale =", stale)
		}
	}
	out, err := e.action(request{Op: "list", Phase: "cached"})
	if err != nil {
		t.Fatal(err)
	}
	if out["hasAvatars"] != true || !a.inbox(t.Context(), nil) {
		t.Fatal("no cache hint beyond first page")
	}
	check(out["chats"].([]object)[16]["avatar"].(object), oldPhoto, true)
	check(cached(), oldPhoto, true)
	if !a.next.IsZero() {
		t.Fatal("local read scheduled a fetch")
	}
	result := a.get(t.Context(), j, func(context.Context, types.JID, bool) ([]byte, error) {
		check(cached(), oldPhoto, true)
		return nil, context.DeadlineExceeded
	})
	check(result, oldPhoto, true)
	var after int64
	if err := s.db.QueryRow("SELECT expires FROM chat_avatars WHERE jid=?", j.String()).Scan(&after); err != nil || after != stamp {
		t.Fatal("failed refresh renewed old thumbnail")
	}
	if result["ttl"].(int) > int(avatarRetry/time.Second) {
		t.Fatal("retry not bounded")
	}
	a.bind(t.Context(), s.db, owner)
	check(a.get(t.Context(), j, func(context.Context, types.JID, bool) ([]byte, error) { return newPhoto, nil }), newPhoto, false)
	a.bind(t.Context(), s.db, owner)
	check(cached(), newPhoto, false)
}

func TestAvatarRevalidationDenialAndRace(t *testing.T) {
	_, s := local(t)
	owner := types.NewJID("100", types.DefaultUserServer)
	j := types.NewJID("101", types.DefaultUserServer)
	s.handle(&events.PairSuccess{ID: owner})
	if err := s.upsert(j, "Chat", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	a := &s.pictures
	photo := syntheticAvatar(t, 32)
	seed := func() {
		t.Helper()
		a.persist(t.Context(), j, &avatarEntry{image: photo, until: time.Now().Add(-time.Hour)})
		a.bind(t.Context(), s.db, owner)
		if r := a.get(t.Context(), j, nil); r["stale"] != true {
			t.Fatal("old photo absent")
		}
	}
	empty := func() {
		t.Helper()
		a.bind(t.Context(), s.db, owner)
		if r := a.get(t.Context(), j, nil); r["bytes"] != nil {
			t.Fatal("revoked picture returned after restart")
		}
	}
	for _, err := range []error{wa.ErrProfilePictureUnauthorized, wa.ErrProfilePictureNotSet, wa.ErrIQForbidden, nil} {
		seed()
		before := a.revision.Load()
		got := a.get(t.Context(), j, func(context.Context, types.JID, bool) ([]byte, error) { return nil, err })
		if got["bytes"] != nil || got["missing"] != true || a.revision.Load() != before+1 {
			t.Fatal("denial did not invalidate displayed photo")
		}
		empty()
	}
	seed()
	got := a.get(t.Context(), j, func(context.Context, types.JID, bool) ([]byte, error) {
		s.handle(&events.Picture{JID: j, Remove: true})
		return photo, nil
	})
	if got["bytes"] != nil {
		t.Fatal("late network result restored a revoked thumbnail")
	}
	empty()
}

func TestAvatarChangedAliasesAndBlocks(t *testing.T) {
	_, s := local(t)
	owner := types.NewJID("100", types.DefaultUserServer)
	j := types.NewJID("101", types.DefaultUserServer)
	alias := types.NewJID("111", types.HiddenUserServer)
	other := types.NewJID("201", types.DefaultUserServer)
	s.handle(&events.PairSuccess{ID: owner})
	a := &s.pictures
	a.alias = func(id types.JID) types.JID {
		if id == alias {
			return j
		}
		if id == j {
			return alias
		}
		return id
	}
	for _, id := range []types.JID{j, alias, other} {
		if err := s.upsert(id, "Synthetic", 1, 0, false); err != nil {
			t.Fatal(err)
		}
		a.persist(t.Context(), id, &avatarEntry{image: syntheticAvatar(t, 32), until: time.Now().Add(-time.Hour)})
	}
	a.bind(t.Context(), s.db, owner)
	s.handle(&events.Picture{JID: alias, Remove: true})
	ids, _ := s.state()["avatarChanged"].([]string)
	if len(ids) != 2 || ids[0] != alias.String() || ids[1] != j.String() {
		t.Fatal("missing alias invalidation")
	}
	if len(a.entries) != 1 || a.entries[other] == nil {
		t.Fatal("unrelated photo changed")
	}
	s.handle(&events.Blocklist{Changes: []events.BlocklistChange{{JID: j, Action: events.BlocklistChangeActionBlock}}})
	if s.state()["avatarChanged"] != nil {
		t.Fatal("partial delta after global change")
	}
	a.bind(t.Context(), s.db, owner)
	for _, id := range []types.JID{j, alias} {
		if out := a.get(t.Context(), id, func(context.Context, types.JID, bool) ([]byte, error) {
			t.Fatal("queried a blocked profile")
			return nil, nil
		}); out["missing"] != true {
			t.Fatal("known block ignored")
		}
	}
	s.handle(&events.Blocklist{Changes: []events.BlocklistChange{{JID: alias, Action: events.BlocklistChangeActionUnblock}}})
	a.bind(t.Context(), s.db, owner)
	if len(a.blocked) != 0 || len(a.entries) != 0 || a.inbox(t.Context(), nil) {
		t.Fatal("unblocking should require a fresh lookup")
	}
}

func TestAvatarProgressive(t *testing.T) {
	_, s := local(t)
	owner := types.NewJID("100", types.DefaultUserServer)
	j := types.NewJID("101", types.DefaultUserServer)
	if err := s.upsert(j, "Visible", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	s.handle(&events.PairSuccess{ID: owner})
	mini, sharp := syntheticAvatar(t, 64), syntheticAvatar(t, 480)
	a := &s.pictures
	ctx := t.Context()
	a.get(ctx, j, func(context.Context, types.JID, bool) ([]byte, error) { return mini, nil })
	a.detail(ctx, j, func(context.Context, types.JID, bool) ([]byte, error) { return sharp, nil })
	a.bind(ctx, s.db, owner)
	if !bytes.Equal(a.get(ctx, j, nil)["bytes"].([]byte), mini) {
		t.Fatal("startup mini replaced")
	}
	fail := func(context.Context, types.JID, bool) ([]byte, error) {
		t.Fatal("unexpected download")
		return nil, nil
	}
	if !bytes.Equal(a.detail(ctx, j, fail)["bytes"].([]byte), sharp) {
		t.Fatal("portrait not restored")
	}
	s.pictureChanged(&events.Picture{JID: j})
	var count int
	if err := s.db.QueryRow("SELECT count(*) FROM chat_portraits").Scan(&count); err != nil || count != 0 {
		t.Fatal("portrait survived removal", err)
	}
}

func TestAvatarDetailRefreshAndDenial(t *testing.T) {
	e, s := local(t)
	owner := types.NewJID("100", types.DefaultUserServer)
	j := types.NewJID("101", types.DefaultUserServer)
	if err := s.upsert(j, "Visible", 1, 0, false); err != nil {
		t.Fatal(err)
	}
	s.handle(&events.PairSuccess{ID: owner})
	a, ctx := &s.pictures, t.Context()
	mini, sharp := syntheticAvatar(t, 60), syntheticAvatar(t, 480)
	fetch := func(context.Context, types.JID, bool) ([]byte, error) { return mini, nil }
	a.get(ctx, j, fetch)
	a.detail(ctx, j, func(context.Context, types.JID, bool) ([]byte, error) { return sharp, nil })
	offline := func(want []byte) {
		t.Helper()
		out, err := e.action(request{Op: "avatar", JID: j.String(), Phase: "cached", Flag: true})
		img, _ := out["bytes"].([]byte)
		if err != nil || !bytes.Equal(img, want) {
			t.Error("wrong offline detail", err, len(img), len(want))
		}
	}
	expire := func() {
		t.Helper()
		if _, err := s.db.Exec("UPDATE chat_avatars SET expires=?", time.Now().Add(-time.Hour).UnixMilli()); err != nil {
			t.Fatal(err)
		}
		a.bind(ctx, s.db, owner)
	}
	expire()
	offline(sharp)
	a.get(ctx, j, fetch)
	if out := a.detail(ctx, j, func(context.Context, types.JID, bool) ([]byte, error) {
		t.Error("unchanged miniature caused redownload")
		return sharp, nil
	}); !bytes.Equal(out["bytes"].([]byte), sharp) {
		t.Fatal("lost portrait")
	}
	expire()
	mini = syntheticAvatar(t, 64)
	a.get(ctx, j, fetch)
	offline(nil)
	before := a.revision.Load()
	if out := a.detail(ctx, j, func(context.Context, types.JID, bool) ([]byte, error) { return nil, wa.ErrProfilePictureUnauthorized }); out["missing"] != true || a.revision.Load() != before+1 {
		t.Fatal("denial not broadcast")
	}
	if got := a.get(ctx, j, fetch); got["missing"] != true || got["bytes"] != nil {
		t.Error("revoked portrait immediately restored")
	}
	offline(nil)
}
