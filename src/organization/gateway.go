package organization

import (
	"context"
	"crypto/x509"
	"encoding/json"
	"io"
	"maps"
	"mime"
	"net/http"

	"regexp"
	"slices"
	"time"
	"unicode/utf8"
)

// The caller chooses an operation and resource, never the actor, data class,
// URL, model name or destination of the built-in workflow.
type operation struct {
	Event      string  `json:"event,omitempty"`
	Network    string  `json:"network"`
	Revision   uint64  `json:"revision"`
	Action     string  `json:"action"`
	Resource   string  `json:"resource,omitempty"`
	Provider   string  `json:"provider,omitempty"`
	Space      string  `json:"space,omitempty"`
	Target     string  `json:"target,omitempty"`
	Suspend    *bool   `json:"suspend,omitempty"`
	Generation *uint64 `json:"generation,omitempty"`
}

var eventID = regexp.MustCompile(`^[0-9a-f]{32}$`)

type flight struct {
	epoch context.Context
	q     Request
	cert  *x509.Certificate
}

func respond(w http.ResponseWriter, code int, v any) {
	w.WriteHeader(code)
	if v != nil {
		_ = json.NewEncoder(w).Encode(v)
	}
}

// One bounded, private decision log per authority. No message bodies,
// credentials, filenames, untrusted input or model output in audit records.
// A full or unavailable audit sink fails closed until the operator rotates it.
func (g *Gateway) record(q Request, stage string, target string) bool {
	info, err := g.audit.Stat()
	if err != nil || !regular(info) || info.Size() >= 16<<20 {
		return false
	}
	b, err := json.Marshal(map[string]any{"time": time.Now().UTC(), "network": g.state.Network, "revision": g.state.Revision,
		"member": q.Member, "space": q.Space, "action": q.Action, "provider": q.Provider, "class": q.Class, "stage": stage, "target": target})
	if err != nil {
		return false
	}
	if _, err = g.audit.Write(append(b, '\n')); err != nil {
		return false
	}
	return g.audit.Sync() == nil
}

func (g *Gateway) permitted(f *flight) bool {
	now := time.Now()
	if g.policy == nil || f.epoch != g.epoch || now.Before(f.cert.NotBefore) || !now.Before(f.cert.NotAfter) {
		return false
	}
	if f.q.Action != Manage {
		for _, h := range g.state.Holds {
			if h.Member == f.q.Member && f.q.Space == h.Space {
				return false
			}
		}
	}
	return g.policy.Access(f.q, now).Allowed
}

// Operators can pause data in one exact space. Pausing an entire member
// requires a policy revision, never implicit propagation to child spaces.
func (g *Gateway) visibleMember(q Request, member string) bool {
	if q.Member == g.policy.doc.Owner {
		return true
	}
	for _, label := range labels {
		test := Request{Network: q.Network, Member: member, Space: q.Space, Class: label, Action: Read}
		if g.policy.Decide(test, time.Now()).Allowed {
			return true
		}
	}
	return false
}

func (g *Gateway) manage(q Request, op operation) (int, any) {
	reject := func(code int) (int, any) {
		if !g.record(q, "deny-management", "") {
			return 503, nil
		}
		return code, nil
	}
	if op.Target == "" && op.Suspend == nil && op.Generation == nil {
		if !g.record(q, "inspect", "") {
			return 503, nil
		}
		paused := []string{}
		for _, h := range g.state.Holds {
			if h.Space == q.Space && g.visibleMember(q, h.Member) {
				paused = append(paused, h.Member)
			}
		}
		return 200, map[string]any{"generation": g.state.Generations[q.Space], "paused": paused}
	}
	if op.Suspend == nil || op.Generation == nil || op.Target == q.Member || op.Target == g.policy.doc.Owner || !exists(g.policy.doc.Members, op.Target) || !g.visibleMember(q, op.Target) {
		return reject(403)
	}
	next := g.state
	next.Holds = slices.Clone(next.Holds)
	idx := slices.IndexFunc(next.Holds, func(h hold) bool { return h.Space == q.Space && h.Member == op.Target })
	if !*op.Suspend && (idx < 0 || next.Holds[idx].Issuer != q.Member && q.Member != g.policy.doc.Owner) {
		return reject(403)
	}
	if *op.Generation != g.state.Generations[q.Space] {
		return reject(409)
	}
	stage := "resume"
	if *op.Suspend {
		if idx >= 0 || len(next.Holds) >= 4096 {
			return reject(409)
		}
		next.Holds = append(next.Holds, hold{Member: op.Target, Issuer: q.Member, Space: q.Space})
		stage = "suspend"
	} else {
		next.Holds = slices.Delete(next.Holds, idx, idx+1)
	}
	next.Generations = maps.Clone(next.Generations)
	if next.Generations == nil {
		next.Generations = make(map[string]uint64)
	}
	next.Generations[q.Space]++
	if !g.record(q, "authorize-"+stage, op.Target) {
		return 503, nil
	}
	if g.persist(next) != nil {
		g.disable()
		return 503, nil
	}
	if *op.Suspend {
		for f, cancel := range g.active {
			if f.q.Member == op.Target && f.q.Space == q.Space {
				cancel()
			}
		}
	}
	if !g.record(q, stage, op.Target) {
		return 503, nil
	}
	return 200, map[string]any{"generation": next.Generations[q.Space]}
}

func (g *Gateway) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	if r.TLS == nil || len(r.TLS.VerifiedChains) == 0 || len(r.TLS.VerifiedChains[0]) == 0 {
		respond(w, 403, nil)
		return
	}
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if r.RequestURI != "/v1/access" || r.Method != http.MethodPost || err != nil || media != "application/json" || r.Header.Get("Origin") != "" || r.Header.Get("Content-Encoding") != "" {
		respond(w, 400, nil)
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4096))
	var op operation
	if err != nil || decode(raw, &op) != nil || !slices.Contains(actions, op.Action) || !id.MatchString(op.Network) || op.Revision == 0 ||
		op.Provider != "" && !id.MatchString(op.Provider) ||
		op.Action == Workflow && !eventID.MatchString(op.Event) || op.Action != Workflow && op.Event != "" ||
		op.Action == Manage && (op.Resource != "" || op.Provider != "" || !id.MatchString(op.Space)) ||
		op.Action != Manage && (!id.MatchString(op.Resource) || op.Space != "" || op.Target != "" || op.Suspend != nil || op.Generation != nil) {
		respond(w, 400, nil)
		return
	}
	slots := g.slots
	if op.Action == Manage {
		slots = g.admins
	}
	select {
	case slots <- struct{}{}:
		defer func() { <-slots }()
	default:
		respond(w, 429, nil)
		return
	}
	code, out := g.execute(r.Context(), r.TLS.VerifiedChains[0][0], op)
	respond(w, code, out)
}

func (g *Gateway) execute(ctx context.Context, cert *x509.Certificate, op operation) (int, any) {
	g.mu.Lock()
	p := g.policy
	if p == nil {
		g.mu.Unlock()
		return 503, nil
	}
	q := Request{Network: op.Network, Member: p.devices[digest(cert.Raw)], Action: op.Action, Provider: op.Provider}
	asset, found := p.doc.Resources[op.Resource]
	q.Space, q.Class = asset.Space, asset.Class
	if op.Action == Manage {
		q.Space = op.Space
		found = exists(p.doc.Spaces, q.Space)
	}
	f := &flight{epoch: g.epoch, q: q, cert: cert}
	if !found || op.Revision != p.doc.Revision || !g.permitted(f) {
		// No existence oracle in the response. Log only canonical, known IDs.
		if !exists(p.doc.Providers, q.Provider) {
			q.Provider = ""
		}
		if !exists(p.doc.Spaces, q.Space) {
			q.Space = ""
		}
		ok := g.record(q, "deny", "")
		g.mu.Unlock()
		if !ok {
			return 503, nil
		}
		return 403, nil
	}
	if op.Action == Manage {
		defer g.mu.Unlock()
		return g.manage(q, op)
	}
	if !g.record(q, "authorize-read", "") {
		g.mu.Unlock()
		return 503, nil
	}
	deadline := cert.NotAfter
	if p.doc.Expires > 0 && p.doc.Expires < deadline.Unix() {
		deadline = time.Unix(p.doc.Expires, 0)
	}
	job, cancel := context.WithDeadline(ctx, deadline)
	g.active[f] = cancel
	stop := context.AfterFunc(f.epoch, cancel)
	g.mu.Unlock()
	defer func() {
		stop()
		cancel()
		g.mu.Lock()
		delete(g.active, f)
		g.mu.Unlock()
	}()

	// A fixed prefix and a validated single segment prevent arbitrary file
	// selection. Only the operator can create these regular UTF-8 files.
	b, err := g.readRegular("text-"+op.Resource, modelPromptLimit)
	if err != nil || !utf8.Valid(b) {
		return 503, nil
	}
	result := string(b)
	if op.Action == Local || op.Action == External || op.Action == Workflow {
		provider := q.Provider
		if op.Action == Workflow {
			provider = "onsite"
			result = "Summarize the following document as plain text.\n\n" + result
		}
		if len(result) > modelPromptLimit {
			return 413, nil
		}
		g.mu.Lock()
		if job.Err() != nil || !g.permitted(f) {
			g.mu.Unlock()
			return 403, nil
		}
		inference := q
		inference.Provider = provider
		if !g.record(inference, "authorize-inference", "") {
			g.mu.Unlock()
			return 503, nil
		}
		if op.Action == Workflow {
			code := g.reserve(q, op.Event)
			if code != 0 {
				g.mu.Unlock()
				return code, nil
			}
		}
		if job.Err() != nil || !g.permitted(f) {
			g.mu.Unlock()
			return 403, nil
		}
		g.mu.Unlock()
		result, err = invoke(job, p.doc.Providers[provider], result)
		if err != nil {
			return 503, nil
		}
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if job.Err() != nil || !g.permitted(f) {
		return 403, nil
	}
	if !g.record(q, "authorize-result", "") {
		return 503, nil
	}
	if job.Err() != nil || !g.permitted(f) {
		return 403, nil
	}
	return 200, map[string]any{"network": q.Network, "revision": p.doc.Revision, "class": q.Class, "text": result}
}

// Reserve an event before any model I/O. Retries (including after a crash
// or reload) cannot replay it under the original actor. Never evict old
// entries automatically, even when the outcome of delivery is unknown.
func (g *Gateway) reserve(q Request, event string) int {
	key := digest([]byte(q.Member + "/" + event))
	if slices.Contains(g.state.Events, key) {
		if !g.record(q, "duplicate-event", "") {
			return 503
		}
		return 409
	}
	if len(g.state.Events) >= 4096 {
		return 503
	}
	next := g.state
	next.Events = append(slices.Clone(next.Events), key)
	if g.persist(next) != nil {
		g.disable()
		return 503
	}
	return 0
}
