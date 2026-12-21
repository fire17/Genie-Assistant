// Package organization implements the local policy boundary of one Genie
// network. A process has exactly one authority. Personal app state is never
// used to bootstrap managed access, including after a policy failure.
package organization

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	Read     = "content.read"
	Export   = "data.export"
	Local    = "model.local"
	External = "model.external"
	Workflow = "workflow.run"
	Manage   = "members.manage"
)

var (
	id          = regexp.MustCompile(`^[a-z][a-z0-9_-]{0,62}$`)
	fingerprint = regexp.MustCompile(`^[a-f0-9]{64}$`)
	actions     = []string{Read, Export, Local, External, Workflow, Manage}
	labels      = []string{"internal", "restricted"}
	invalid     = errors.New("invalid policy or request")
)

type Document struct {
	Schema    int                 `json:"schema"`
	Network   string              `json:"network"`
	Mode      string              `json:"mode"`
	Revision  uint64              `json:"revision"`
	Expires   int64               `json:"expires,omitempty"`
	Owner     string              `json:"owner"`
	Members   map[string]Member   `json:"members,omitempty"`
	Spaces    map[string]Space    `json:"spaces"`
	Groups    map[string]Group    `json:"groups,omitempty"`
	Roles     map[string]Role     `json:"roles,omitempty"`
	Grants    []Grant             `json:"grants,omitempty"`
	Providers map[string]Provider `json:"providers,omitempty"`
	Resources map[string]Resource `json:"resources,omitempty"`
}

type Member struct {
	Devices  []string `json:"devices,omitempty"`
	Disabled bool     `json:"disabled,omitempty"`
}
type Space struct {
	Parent string `json:"parent,omitempty"`
	// An explicit allowlist at every level. Omitted means no inference.
	Providers []string `json:"providers,omitempty"`
	LocalOnly bool     `json:"local_only,omitempty"`
	Deny      []string `json:"deny,omitempty"`
}
type Group struct {
	Members  []string `json:"members,omitempty"`
	Includes []string `json:"includes,omitempty"`
}
type Role struct {
	Allow   []string `json:"allow,omitempty"`
	Deny    []string `json:"deny,omitempty"`
	Classes []string `json:"classes,omitempty"`
}
type Grant struct {
	Member  string `json:"member,omitempty"`
	Group   string `json:"group,omitempty"`
	Space   string `json:"space"`
	Role    string `json:"role"`
	Subtree bool   `json:"subtree,omitempty"`
	Expires int64  `json:"expires,omitempty"`
}
type Resource struct {
	Space string `json:"space"`
	Class string `json:"class"`
}
type Provider struct {
	Kind   string `json:"kind"`
	Model  string `json:"model"`
	Socket string `json:"socket"`
}

type Policy struct {
	doc             Document
	devices         map[string]string
	parents         map[string][]string
	memberships     map[string][]string
	direct, grouped map[string][]Grant
}

// Reject duplicate keys, nulls, trailing input and case aliases before Go's
// struct decoder can merge two values. Schema keys and IDs are lowercase.
func decode(data []byte, dst any) error {
	if !utf8.Valid(data) || len(data) == 0 || len(data) > 2<<20 {
		return invalid
	}
	d := json.NewDecoder(bytes.NewReader(data))
	d.UseNumber()
	var scan func(int) error
	scan = func(depth int) error {
		t, err := d.Token()
		if err != nil || t == nil || depth > 12 {
			return invalid
		}
		switch t {
		case json.Delim('{'), json.Delim('['):
			keys := make(map[string]bool)
			for d.More() {
				if t == json.Delim('{') {
					k, err := d.Token()
					name, ok := k.(string)
					if err != nil || !ok || !id.MatchString(name) || keys[name] {
						return invalid
					}
					keys[name] = true
				}
				if err := scan(depth + 1); err != nil {
					return err
				}
			}
			if _, err := d.Token(); err != nil {
				return invalid
			}
		}
		return nil
	}
	if scan(0) != nil {
		return invalid
	}
	if _, err := d.Token(); err != io.EOF {
		return invalid
	}
	d = json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if err := d.Decode(dst); err != nil {
		return invalid
	}
	return nil
}

func exists[T any](m map[string]T, k string) bool { _, ok := m[k]; return ok }
func validList(values, allowed []string) bool {
	for _, v := range values {
		if !slices.Contains(allowed, v) {
			return false
		}
	}
	return true
}

// Parse validates the entire snapshot, including disconnected nodes. It
// returns an immutable policy. Group edges run from a subgroup to its parents.
func Parse(data []byte) (*Policy, error) {
	p := &Policy{devices: map[string]string{}, parents: map[string][]string{}, memberships: map[string][]string{}, direct: map[string][]Grant{}, grouped: map[string][]Grant{}}
	d := &p.doc
	if decode(data, d) != nil || d.Schema != 1 || d.Revision == 0 || !id.MatchString(d.Network) || !exists(d.Members, d.Owner) || d.Members[d.Owner].Disabled || !exists(d.Spaces, "root") || d.Expires < 0 {
		return nil, fmt.Errorf("%w: header or owner", invalid)
	}
	switch d.Mode {
	case "managed":
		if d.Expires == 0 {
			return nil, fmt.Errorf("%w: managed policy needs expiry", invalid)
		}
	case "independent":
		if len(d.Members) != 1 || len(d.Spaces) != 1 || len(d.Groups) > 0 {
			return nil, invalid
		}
	default:
		return nil, invalid
	}
	for name, m := range d.Members {
		if len(m.Devices) == 0 || len(m.Devices) > 16 {
			return nil, fmt.Errorf("%w: devices", invalid)
		}
		for _, dev := range m.Devices {
			if !fingerprint.MatchString(dev) || exists(p.devices, dev) {
				return nil, fmt.Errorf("%w: device binding", invalid)
			}
			p.devices[dev] = name
		}
	}
	sockets := map[string]bool{}
	for _, r := range d.Providers {
		if r.Kind != "local" && r.Kind != "external" || strings.TrimSpace(r.Model) == "" || strings.IndexByte(r.Socket, 0) >= 0 || len(r.Model) > 128 ||
			!filepath.IsAbs(r.Socket) || r.Socket != filepath.Clean(r.Socket) || len(r.Socket) > 100 || sockets[r.Socket] {
			return nil, fmt.Errorf("%w: model route", invalid)
		}
		sockets[r.Socket] = true
	}
	for name, s := range d.Spaces {
		if (name == "root") != (s.Parent == "") || !validList(s.Deny, actions) {
			return nil, invalid
		}
		for _, provider := range s.Providers {
			if !exists(d.Providers, provider) {
				return nil, invalid
			}
		}
		for at := name; at != ""; at = d.Spaces[at].Parent {
			if !exists(d.Spaces, at) || len(p.parents[name]) >= 32 {
				return nil, fmt.Errorf("%w: space hierarchy", invalid)
			}
			p.parents[name] = append(p.parents[name], at)
		}
	}
	for _, r := range d.Resources {
		if !exists(d.Spaces, r.Space) || !slices.Contains(labels, r.Class) {
			return nil, fmt.Errorf("%w: resource", invalid)
		}
	}
	for name, g := range d.Groups {
		for _, m := range g.Members {
			if !exists(d.Members, m) {
				return nil, invalid
			}
			p.memberships[m] = append(p.memberships[m], name)
		}
		for _, child := range g.Includes {
			if !exists(d.Groups, child) {
				return nil, invalid
			}
			p.memberships["/"+child] = append(p.memberships["/"+child], name)
		}
	}
	// Bound depth independent of the traversal order, even for diamonds.
	heights := map[string]int{}
	var height func(string, int) int
	height = func(g string, depth int) int {
		if depth > 32 || heights[g] < 0 {
			return 33
		}
		if h := heights[g]; h > 0 {
			return h
		}
		heights[g] = -1
		h := 1
		for _, parent := range p.memberships["/"+g] {
			h = max(h, 1+height(parent, depth+1))
		}
		heights[g] = h
		return h
	}
	for g := range d.Groups {
		if height(g, 1) > 32 {
			return nil, fmt.Errorf("%w: group graph", invalid)
		}
	}
	for _, r := range d.Roles {
		if len(r.Allow)+len(r.Deny) == 0 || !validList(r.Allow, actions) || !validList(r.Deny, actions) || !validList(r.Classes, labels) {
			return nil, invalid
		}
		for _, a := range append(slices.Clone(r.Allow), r.Deny...) {
			if a != Manage && len(r.Classes) == 0 {
				return nil, fmt.Errorf("%w: missing data class", invalid)
			}
		}
	}
	for _, g := range d.Grants {
		if (g.Member == "") == (g.Group == "") || g.Expires < 0 || !exists(d.Spaces, g.Space) || !exists(d.Roles, g.Role) {
			return nil, invalid
		}
		if g.Member != "" {
			if !exists(d.Members, g.Member) {
				return nil, invalid
			}
			p.direct[g.Member] = append(p.direct[g.Member], g)
		} else {
			if !exists(d.Groups, g.Group) {
				return nil, invalid
			}
			p.grouped[g.Group] = append(p.grouped[g.Group], g)
		}
	}
	return p, nil
}

type Request struct {
	Network, Member, Space, Action, Class, Provider string
}
type Decision struct {
	Allowed bool   `json:"allowed"`
	Reason  string `json:"reason"`
}

func deny(reason string) Decision { return Decision{false, reason} }

// Decide expects a trusted identity and authoritative resource metadata.
// Neither a request payload nor a policy explorer result is a credential.
func (p *Policy) Decide(q Request, now time.Time) Decision {
	d := &p.doc
	if q.Network != d.Network {
		return deny("The resource belongs to another network.")
	}
	if d.Expires != 0 && now.Unix() >= d.Expires {
		return deny("The policy has expired.")
	}
	if !exists(d.Members, q.Member) || d.Members[q.Member].Disabled || !exists(d.Spaces, q.Space) {
		return deny("No active membership or space.")
	}
	if !slices.Contains(actions, q.Action) || (q.Action == Manage && q.Class != "") || (q.Action != Manage && !slices.Contains(labels, q.Class)) {
		return deny("Unknown action or data class.")
	}
	inference := q.Action == Local || q.Action == External
	if inference {
		route, ok := d.Providers[q.Provider]
		if !ok || "model."+route.Kind != q.Action {
			return deny("This model route is unavailable.")
		}
	} else if q.Provider != "" {
		return deny("Unexpected provider.")
	}
	if q.Class == "restricted" && (q.Action == External || q.Action == Export) {
		return deny("Restricted data cannot be exported or sent to a cloud model.")
	}
	for _, s := range p.parents[q.Space] {
		space := d.Spaces[s]
		if slices.Contains(space.Deny, q.Action) {
			return deny("A space policy blocks this action.")
		}
		if q.Action == External && space.LocalOnly {
			return deny("This space or its parent requires on-premises models.")
		}
		if inference && !slices.Contains(space.Providers, q.Provider) {
			return deny("The provider needs approval at every level.")
		}
	}
	allowed := q.Member == d.Owner && q.Action == Manage
	test := func(grants []Grant) bool {
		for _, g := range grants {
			if g.Expires != 0 && now.Unix() >= g.Expires {
				continue
			}
			if g.Space != q.Space && (!g.Subtree || !slices.Contains(p.parents[q.Space], g.Space)) {
				continue
			}
			role := d.Roles[g.Role]
			if q.Action != Manage && !slices.Contains(role.Classes, q.Class) {
				continue
			}
			if slices.Contains(role.Deny, q.Action) {
				return false
			}
			if slices.Contains(role.Allow, q.Action) {
				allowed = true
			}
		}
		return true
	}
	if !test(p.direct[q.Member]) {
		return deny("A direct restriction blocks this action.")
	}
	seen := map[string]bool{}
	var visit func(string) bool
	visit = func(subject string) bool {
		for _, g := range p.memberships[subject] {
			if seen[g] {
				continue
			}
			seen[g] = true
			if !test(p.grouped[g]) || !visit("/"+g) {
				return false
			}
		}
		return true
	}
	if !visit(q.Member) {
		return deny("A group restriction overrides other grants.")
	}
	if allowed {
		if q.Action == Manage && q.Member == d.Owner {
			return Decision{true, "The owner can manage members of this network."}
		}
		return Decision{true, "An active role grants this action in the selected space."}
	}
	if q.Member == d.Owner {
		return deny("Ownership alone grants no access to content.")
	}
	return deny("No active role grants this action here.")
}
