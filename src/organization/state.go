package organization

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"sync"
	"syscall"
	"time"
)

var unavailable = errors.New("network unavailable")

type hold struct {
	Member string `json:"member"`
	Space  string `json:"space"`
	Issuer string `json:"issuer"`
}
type control struct {
	Network     string            `json:"network"`
	Mode        string            `json:"mode"`
	Revision    uint64            `json:"revision"`
	Digest      string            `json:"digest"`
	Generations map[string]uint64 `json:"generations,omitempty"`
	Events      []string          `json:"events,omitempty"`
	Holds       []hold            `json:"holds,omitempty"`
}

// Gateway manages one private directory on a local filesystem. Operators
// control this directory. Remote administrators cannot install policy files.
type Gateway struct {
	mu          sync.Mutex
	root        *os.Root
	lock, audit *os.File
	state       control
	policy      *Policy
	epoch       context.Context
	cancel      context.CancelFunc
	slots       chan struct{}
	admins      chan struct{}
	active      map[*flight]context.CancelFunc
}

func digest(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}
func regular(info os.FileInfo) bool {
	st, ok := info.Sys().(*syscall.Stat_t)
	return ok && st.Nlink == 1 && info.Mode().IsRegular()
}
func (g *Gateway) readRegular(path string, limit int64) ([]byte, error) {
	info, err := g.root.Lstat(path)
	if err != nil || !regular(info) || info.Size() > limit {
		return nil, unavailable
	}
	f, err := g.root.Open(path)
	if err != nil {
		return nil, unavailable
	}
	defer f.Close()
	if current, err := f.Stat(); err != nil || !os.SameFile(info, current) {
		return nil, unavailable
	}
	b, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil || int64(len(b)) > limit {
		return nil, unavailable
	}
	return b, nil
}

func locked(dir string) (*Gateway, error) {
	dir, err := filepath.Abs(dir)
	if err != nil {
		return nil, unavailable
	}
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() || info.Mode().Perm()&0077 != 0 {
		return nil, unavailable
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, unavailable
	}
	lock, err := root.Open(".")
	if err != nil {
		root.Close()
		return nil, unavailable
	}
	if current, err := lock.Stat(); err != nil || !os.SameFile(info, current) {
		root.Close()
		lock.Close()
		return nil, unavailable
	}
	if syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) != nil {
		lock.Close()
		root.Close()
		return nil, unavailable
	}
	return &Gateway{root: root, lock: lock, slots: make(chan struct{}, 8), admins: make(chan struct{}, 2), active: map[*flight]context.CancelFunc{}}, nil
}

// Init is the only path that initializes a revision guard. An ordinary
// restart with missing state never accepts an arbitrary new authority.
func Init(dir string) error {
	g, err := locked(dir)
	if err != nil {
		return err
	}
	defer g.Close()
	if _, err := g.root.Lstat("control.json"); !os.IsNotExist(err) {
		return unavailable
	}
	if _, err := g.root.Lstat("audit.jsonl"); !os.IsNotExist(err) {
		return unavailable
	}
	return g.load()
}

func Open(dir string) (*Gateway, error) {
	g, err := locked(dir)
	if err != nil {
		return nil, err
	}
	b, err := g.readRegular("control.json", 2<<20)
	if err != nil || decode(b, &g.state) != nil || g.state.Revision == 0 || !fingerprint.MatchString(g.state.Digest) || !id.MatchString(g.state.Network) {
		g.Close()
		return nil, unavailable
	}
	if len(g.state.Events) > 4096 || len(g.state.Holds) > 4096 {
		g.Close()
		return nil, unavailable
	}
	for _, key := range g.state.Events {
		if !fingerprint.MatchString(key) {
			g.Close()
			return nil, unavailable
		}
	}
	for _, h := range g.state.Holds {
		if !id.MatchString(h.Member) || !id.MatchString(h.Space) || !id.MatchString(h.Issuer) {
			g.Close()
			return nil, unavailable
		}
	}
	old, err := g.root.Lstat("audit.jsonl")
	flags := os.O_APPEND | os.O_WRONLY
	if os.IsNotExist(err) {
		flags |= os.O_CREATE | os.O_EXCL
	} else if err != nil || !regular(old) || old.Mode().Perm()&0077 != 0 {
		g.Close()
		return nil, unavailable
	}
	g.audit, err = g.root.OpenFile("audit.jsonl", flags, 0600)
	if err != nil {
		g.Close()
		return nil, unavailable
	}
	info, err := g.audit.Stat()
	if err != nil || !regular(info) || old != nil && !os.SameFile(old, info) || g.load() != nil {
		g.Close()
		return nil, unavailable
	}
	return g, nil
}

func (g *Gateway) persist(next control) error {
	data, err := json.Marshal(next)
	if err != nil || len(data) > 2<<20 {
		return unavailable
	}
	name := ".control-" + rand.Text()
	f, err := g.root.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return unavailable
	}
	defer g.root.Remove(name)
	if _, err = f.Write(data); err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err != nil || e != nil {
		return unavailable
	}
	if err = g.root.Rename(name, "control.json"); err != nil {
		return unavailable
	}
	g.state = next
	if err = g.lock.Sync(); err != nil {
		return unavailable
	}
	return nil
}

func (g *Gateway) load() error {
	raw, err := g.readRegular("policy.json", 2<<20)
	if err != nil {
		return unavailable
	}
	p, err := Parse(raw)
	if err != nil || p.doc.Expires != 0 && time.Now().Unix() >= p.doc.Expires {
		return unavailable
	}
	next := g.state
	if next.Revision > 0 && (next.Network != p.doc.Network || next.Mode != p.doc.Mode || p.doc.Revision < next.Revision ||
		p.doc.Revision == next.Revision && digest(raw) != next.Digest) {
		return unavailable
	}
	if p.doc.Revision > next.Revision {
		next.Network, next.Mode, next.Revision, next.Digest = p.doc.Network, p.doc.Mode, p.doc.Revision, digest(raw)
		if err := g.persist(next); err != nil {
			return err
		}
	}
	g.policy = p
	g.epoch, g.cancel = context.WithCancel(context.Background())
	return nil
}

func (g *Gateway) disable() {
	if g.cancel != nil {
		g.cancel()
	}
	g.policy = nil
}

// Reload invalidates in-flight requests even on parse failure. Recovery
// requires the exact last accepted snapshot or a newer valid revision.
func (g *Gateway) Reload() error {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.lock == nil {
		return unavailable
	}
	g.disable()
	return g.load()
}
func (g *Gateway) Close() error {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.disable()
	if g.lock == nil {
		return nil
	}
	var err error
	if g.audit != nil {
		err = g.audit.Close()
	}
	err = errors.Join(err, g.lock.Close(), g.root.Close())
	g.lock = nil
	return err
}
