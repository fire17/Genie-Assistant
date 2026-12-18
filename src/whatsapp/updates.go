package whatsapp

import (
	"context"
	"crypto/rand"
	"sort"
	"sync"
	"sync/atomic"
	"time"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

// Status updates have their own audience and lifetime. Never insert them into
// messages, search, alerts, media history or the forwarding/quote surfaces.
const statusFeed = "status@broadcast"
const updateLifetime = 24 * time.Hour

type updateKey struct {
	author types.JID
	id     string
}
type statusEntry struct {
	key                     updateKey
	token, name, kind, body string
	created, until          time.Time
	mine                    bool
	media                   *e2e.Message
}
type statusCache struct {
	sync.Mutex
	rev     atomic.Uint64
	byKey   map[updateKey]*statusEntry
	byToken map[string]*statusEntry
	timer   *time.Timer
	next    time.Time
	purge   func()
}

func (c *statusCache) clear() {
	c.Lock()
	defer c.Unlock()
	if c.timer != nil {
		c.timer.Stop()
	}
	c.timer = nil
	c.purge = nil
	c.next = time.Time{}
	c.byKey = nil
	c.byToken = nil
	c.rev.Add(1)
}
func (c *statusCache) expire() {
	c.Lock()
	defer c.Unlock()
	c.timer = nil
	c.next = time.Time{}
	if c.purge != nil {
		c.purge()
	}
	now := time.Now()
	for k, e := range c.byKey {
		if !now.Before(e.until) {
			delete(c.byKey, k)
			if e.token != "" {
				delete(c.byToken, e.token)
				c.rev.Add(1)
			}
		} else {
			c.schedule(e.until)
		}
	}
}
func (c *statusCache) schedule(t time.Time) {
	if c.timer != nil && !t.Before(c.next) {
		return
	}
	if c.timer != nil {
		c.timer.Stop()
	}
	c.next = t
	c.timer = time.AfterFunc(time.Until(t), c.expire)
}

func (s *session) statusMessage(m *events.Message) {
	if m == nil || m.Info.Chat != types.StatusBroadcastJID || m.Message == nil || m.Info.ID == "" {
		return
	}
	now := time.Now()
	created := m.Info.Timestamp
	if created.After(now) {
		created = now
	}
	if !created.Add(updateLifetime).After(now) {
		return
	}
	author := s.address(m.Info.Sender)
	if m.Info.IsFromMe {
		author = s.client.Store.GetJID().ToNonAD()
	}
	if !supported(author) || author.Server == types.GroupServer {
		return
	}
	u := unwrap(m.Message)
	id := m.Info.ID
	masked := u.private != "" || m.IsViewOnce || m.IsViewOnceV2 || m.IsViewOnceV2Extension || m.IsEphemeral || m.SourceWebMsg.GetEphemeralDuration() > 0 || m.SourceWebMsg.GetEphemeralExpirationTimestamp() > 0
	if m.RawMessage != nil && m.RawMessage != m.Message && unwrap(m.RawMessage).private != "" {
		masked = true
	}
	if x := u.msg.GetProtocolMessage(); x != nil {
		if x.GetType() != e2e.ProtocolMessage_REVOKE || x.GetKey().GetID() == "" {
			return
		}
		id = x.GetKey().GetID()
		masked = true
	}
	k := updateKey{author, id}
	entry := &statusEntry{key: k, created: created, until: created.Add(updateLifetime), mine: m.Info.IsFromMe}
	if !masked {
		if u.msg == nil || proto.Size(u.msg) > maxEnvelope {
			return
		}
		switch {
		case u.msg.GetImageMessage() != nil:
			entry.kind = "photo"
			entry.body = u.msg.GetImageMessage().GetCaption()
		case u.msg.GetVideoMessage() != nil:
			entry.kind = "video"
			entry.body = u.msg.GetVideoMessage().GetCaption()
		case u.msg.GetAudioMessage() != nil:
			entry.kind = "audio"
		case u.msg.GetConversation() != "" || u.msg.GetExtendedTextMessage().GetText() != "":
			entry.kind = "text"
			entry.body = first(u.msg.GetConversation(), u.msg.GetExtendedTextMessage().GetText())
		default:
			return
		}
		if entry.kind != "text" {
			entry.media = proto.Clone(u.msg).(*e2e.Message)
		}
		entry.token = rand.Text()
		entry.name = first(s.name(author, ""), m.Info.PushName)
	}
	s.keepStatus(entry, true)
}

// A newly linked account may receive the same status under a LID and
// later a phone JID. Only the account's verified mapping binds the two.
func (s *session) statusAlias(k updateKey) updateKey {
	if k.author.Server == types.HiddenUserServer {
		if pn := s.address(k.author); pn != k.author {
			return updateKey{pn, k.id}
		}
	} else if mappings := s.client.Store.LIDs; mappings != nil && k.author.Server == types.DefaultUserServer {
		if lid, err := mappings.GetLIDForPN(s.ctx, k.author); err == nil && lid.Server == types.HiddenUserServer && !lid.IsEmpty() {
			return updateKey{lid.ToNonAD(), k.id}
		}
	}
	return updateKey{}
}
func (s *session) keepStatus(entry *statusEntry, save bool) {
	k, masked := entry.key, entry.token == ""
	alias := s.statusAlias(k)
	c := &s.broadcasts
	c.Lock()
	defer c.Unlock()
	if s.ctx.Err() != nil || !entry.until.After(time.Now()) {
		return
	}
	if c.byKey == nil {
		c.byKey = make(map[updateKey]*statusEntry)
		c.byToken = make(map[string]*statusEntry)
	}
	// A revocation wins regardless of import order. Repair older persisted
	// rows if their tombstone and payload arrived under different addresses.
	other := c.byKey[alias]
	if !masked && other != nil {
		if other.token == "" {
			s.keepStatusLocked(&statusEntry{key: k, created: other.created, until: other.until, mine: other.mine}, true)
		}
		return
	}
	if masked && alias != (updateKey{}) && (save || other != nil) {
		s.keepStatusLocked(&statusEntry{key: alias, created: entry.created, until: entry.until, mine: entry.mine}, true)
	}
	s.keepStatusLocked(entry, save)
}

func (s *session) keepStatusLocked(entry *statusEntry, save bool) {
	c := &s.broadcasts
	k, masked := entry.key, entry.token == ""
	if old := c.byKey[k]; old != nil {
		if old.token == "" || !masked {
			return
		}
		delete(c.byToken, old.token)
	}
	if save {
		var media []byte
		if entry.media != nil {
			media, _ = proto.Marshal(entry.media)
		}
		_, _ = s.db.ExecContext(s.ctx, `INSERT OR REPLACE INTO synced_status VALUES(?,?,?,?,?,?,?)`, k.author.String(), k.id, entry.created.UnixMilli(), entry.mine, entry.kind, entry.body, media)
	}
	c.purge = s.purgeStatuses
	c.byKey[k] = entry
	if !masked {
		c.byToken[entry.token] = entry
	}
	c.schedule(entry.until)
	c.rev.Add(1)
}

func (s *session) statusList() object {
	c := &s.broadcasts
	c.Lock()
	defer c.Unlock()
	now := time.Now()
	list := make([]*statusEntry, 0, len(c.byToken))
	for _, e := range c.byToken {
		if now.Before(e.until) {
			list = append(list, e)
		}
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].created.Equal(list[j].created) {
			return list[i].token < list[j].token
		}
		return list[i].created.Before(list[j].created)
	})
	out := make([]object, 0, len(list))
	for _, e := range list {
		out = append(out, object{"id": e.token, "jid": e.key.author.String(), "name": e.name, "mine": e.mine, "at": e.created.UnixMilli(), "expires": e.until.UnixMilli(), "kind": e.kind, "text": e.body})
	}
	return object{"updates": out, "revision": c.rev.Load()}
}

// Only the verified player can request media by an opaque per-session ID.
// It rechecks authorization on every poll and range read.
func (s *session) playbackMessage(ctx context.Context, r request) (*e2e.Message, error) {
	if r.JID != statusFeed {
		return s.storedMedia(ctx, r)
	}
	c := &s.broadcasts
	c.Lock()
	defer c.Unlock()
	if e := c.byToken[r.ID]; e != nil && e.media != nil && time.Now().Before(e.until) && ctx.Err() == nil {
		return e.media, nil
	}
	return nil, invalid
}

// Keep the expiring feed across ordinary process replacement. Revoked rows
// retain only a tombstone, and playback tokens never survive a session.
func (s *session) purgeStatuses() {
	_, _ = s.db.ExecContext(s.ctx, "DELETE FROM synced_status WHERE created<=?", time.Now().Add(-updateLifetime).UnixMilli())
}
func (s *session) restoreStatuses() {
	s.purgeStatuses()
	rows, err := s.db.QueryContext(s.ctx, "SELECT jid,id,created,mine,kind,body,media FROM synced_status")
	if err != nil {
		return
	}
	var entries []*statusEntry
	for rows.Next() {
		e := new(statusEntry)
		var jid string
		var at int64
		var media []byte
		if rows.Scan(&jid, &e.key.id, &at, &e.mine, &e.kind, &e.body, &media) != nil {
			continue
		}
		j, err := types.ParseJID(jid)
		if err != nil || !supported(j) {
			continue
		}
		e.key.author = j
		e.created = time.UnixMilli(at)
		e.until = e.created.Add(updateLifetime)
		if e.kind != "" {
			e.token = rand.Text()
		}
		if len(media) > 0 {
			e.media = new(e2e.Message)
			if len(media) > maxEnvelope || proto.Unmarshal(media, e.media) != nil {
				continue
			}
		}
		entries = append(entries, e)
	}
	rows.Close()
	for _, e := range entries {
		if s.ctx.Err() != nil {
			return
		}
		if e.kind != "" {
			e.name = s.name(e.key.author, "")
		}
		s.keepStatus(e, false)
	}
}
