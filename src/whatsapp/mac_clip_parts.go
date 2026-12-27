package whatsapp

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"sync"
	"time"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
)

// One foreground selection, downloaded and authenticated once. Native
// memory holds the remaining bytes only until consumption, abort or expiry.
// JNI and both wire transports see at most one part per call.
type macClipParts struct {
	mu     sync.Mutex
	active *pendingClip
}

type macClipKey struct {
	owner, binding string
	q              macPhotoQuery
	session        <-chan struct{}
	privacy        uint64
}

type pendingClip struct {
	key      macClipKey
	deadline time.Time
	expiry   *time.Timer
	offset   int
	data     []byte
	digest   [sha256.Size]byte
}

func (p *macClipParts) discard() {
	if x := p.active; x != nil {
		x.expiry.Stop()
		clear(x.data)
		p.active = nil
	}
}

func (p *macClipParts) close(owner, binding string, q macPhotoQuery) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if x := p.active; x != nil && x.key.owner == owner && x.key.binding == binding && x.key.q == q {
		p.discard()
	}
}

func (p *macClipParts) next(ctx context.Context, c previewProvider, msg *e2e.Message, key macClipKey, offset int, current func() bool) []byte {
	fail := []byte(key.q.id + "\nfailed\n")
	p.mu.Lock()
	defer p.mu.Unlock()
	x := p.active
	if offset == 0 {
		if x != nil || ctx.Err() != nil {
			return fail
		}
		deadline, ok := ctx.Deadline()
		if !ok {
			return fail
		}
		data, _ := selectedClip(ctx, c, msg, true)
		if len(data) == 0 {
			return fail
		}
		x = &pendingClip{key: key, data: data, deadline: deadline, digest: sha256.Sum256(data)}
		p.active = x
		x.expiry = time.AfterFunc(time.Until(deadline), func() {
			p.mu.Lock()
			defer p.mu.Unlock()
			if p.active == x {
				p.discard()
			}
		})
	}
	if x == nil || x.key != key || x.offset != offset {
		return fail
	}
	if !current() || !time.Now().Before(x.deadline) {
		p.discard()
		return fail
	}
	n := min(len(x.data)-offset, MacClipPart)
	last := offset+n == len(x.data)
	tag := "part"
	if last {
		tag = "last"
	}
	out := make([]byte, 0, 42+sha256.Size+n)
	out = append(out, key.q.id+"\n"+tag+"\n"...)
	out = binary.BigEndian.AppendUint32(out, uint32(offset))
	if last {
		out = append(out, x.digest[:]...)
	}
	out = append(out, x.data[offset:offset+n]...)
	clear(x.data[offset : offset+n])
	x.offset += n
	if last {
		p.discard()
	}
	return out
}
