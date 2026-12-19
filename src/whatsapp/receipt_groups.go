package whatsapp

import (
	"context"
	"crypto/sha256"
	"sort"
	"strings"
	"sync"
	"time"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
)

// Never infer an audience from the number of people who have replied, or
// from today's membership when displaying an older message. Keep only a
// digest of the sorted, group-scoped actor keys and a count per send.
type receiptAudience struct {
	count int
	hash  [sha256.Size]byte
}

type receiptGroupCache struct {
	mu         sync.Mutex
	generation uint64
	observed   time.Time
	groups     map[types.JID]receiptAudience
}

func (c *receiptGroupCache) invalidate(j types.JID) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.generation++
	if j.IsEmpty() {
		c.groups = nil
	} else {
		delete(c.groups, j)
	}
}

func (c *receiptGroupCache) version() uint64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.generation
}

func (c *receiptGroupCache) get(j types.JID) receiptAudience {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.groups[j]
}

// Use the same joined-group sync the app already performs. No extra
// membership query on the send path, no durable list of pending readers.
func (s *session) cacheReceiptGroups(version uint64, groups []*types.GroupInfo) {
	next := make(map[types.JID]receiptAudience)
	self, lid := s.client.Store.GetJID(), s.client.Store.GetLID()
	for _, g := range groups {
		if g == nil || g.JID.Server != types.GroupServer || g.IsParent || g.IsIncognito || g.Suspended ||
			len(g.Participants) < 2 || g.ParticipantCount > 0 && g.ParticipantCount != len(g.Participants) {
			continue
		}
		keys := make([]string, 0, len(g.Participants)-1)
		for _, p := range g.Participants {
			if participantIs(p, self) || participantIs(p, lid) {
				continue
			}
			peer := p.JID
			if p.PhoneNumber.Server == types.DefaultUserServer && p.PhoneNumber.User != "" {
				peer = p.PhoneNumber
			}
			if !supported(peer) || peer.Server == types.GroupServer {
				keys = nil
				break
			}
			keys = append(keys, receiptKey(g.JID, peer.ToNonAD()))
		}
		// A complete roster has exactly one entry for this account.
		if len(keys) != len(g.Participants)-1 {
			continue
		}
		sort.Strings(keys)
		next[g.JID] = receiptAudience{len(keys), sha256.Sum256([]byte(strings.Join(keys, "")))}
	}
	c := &s.receiptGroups
	c.mu.Lock()
	defer c.mu.Unlock()
	if version == c.generation {
		c.groups = next
		c.observed = time.Now()
	}
}

// A live send mirrored from another linked device skips sendWithReceipts.
// Only use a full roster that was already known when the send occurred.
// Reconnection and membership changes invalidate these snapshots.
func (c *receiptGroupCache) mirrored(j types.JID, sent time.Time) receiptAudience {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.observed.IsZero() || !sent.After(c.observed) || sent.After(time.Now()) {
		return receiptAudience{}
	}
	return c.groups[j]
}

type receiptSender interface {
	SendMessage(context.Context, types.JID, *e2e.Message, ...wa.SendRequestExtra) (wa.SendResponse, error)
}

func (s *session) sendWithReceipts(ctx context.Context, c receiptSender, j types.JID, msg *e2e.Message) (wa.SendResponse, error) {
	if j.Server != types.GroupServer || msg.GetPollUpdateMessage() != nil {
		return c.SendMessage(ctx, j, msg)
	}
	audience := s.receiptGroups.get(j)
	sent, err := c.SendMessage(ctx, j, msg)
	if sent.PHashMismatch {
		s.receiptGroups.invalidate(j)
	} else if err == nil && sent.ID != "" && audience.count > 0 && s.receiptGroups.get(j) == audience {
		s.rememberAudience(j, sent.ID, audience)
	}
	return sent, err
}

func (s *session) rememberAudience(j types.JID, id string, audience receiptAudience) {
	if audience.count == 0 {
		return
	}
	if _, err := s.db.ExecContext(s.ctx, `INSERT OR IGNORE INTO chat_receipt_audiences(jid,id,expected,digest)
    SELECT jid,?,?,? FROM conversations WHERE jid=?`, id, audience.count, audience.hash[:], j.String()); err == nil {
		// A device may acknowledge before the send callback or its mirror.
		s.confirmGroupReceipts(j.String(), id)
	}
}

func (s *session) confirmGroupReceipts(jid, id string) {
	var keys string
	var digest []byte
	var status int
	// Only materialise the actor keys when a new aggregate milestone is possible.
	// Acquiring a matching number of receipts from the wrong devices isn't enough.
	err := s.db.QueryRowContext(s.ctx, `
 SELECT digest, min(r.status), (
    SELECT group_concat(actor,'') FROM (
      SELECT actor FROM chat_receipts WHERE jid=?1 AND id=?2 AND actor<>'' ORDER BY actor))
 FROM chat_receipt_audiences a JOIN chat_receipts r USING (jid,id)
 WHERE a.jid=?1 AND a.id=?2 AND r.actor<>''
 HAVING count(*)=a.expected AND min(r.status)>coalesce(
  (SELECT status FROM chat_receipts WHERE jid=?1 AND id=?2 AND actor=''),2)`, jid, id).Scan(&digest, &status, &keys)
	if err == nil && len(digest) == sha256.Size && sha256.Sum256([]byte(keys)) == [sha256.Size]byte(digest) {
		s.saveReceipt(jid, id, "", status, 0, 0, 0)
	}
}
