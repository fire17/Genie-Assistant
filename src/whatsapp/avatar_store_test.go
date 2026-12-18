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
	if _, err := s.db.Exec("UPDATE chat_avatars SET expires=?", time.Now().Add(-time.Second).UnixMilli()); err != nil {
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
