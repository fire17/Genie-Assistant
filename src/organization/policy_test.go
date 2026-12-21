package organization

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"
)

// A diamond of group memberships and a branch with both a parent and a
// sibling. The same people may be present in another, unrelated network.
func policyFixture() Document {
	return Document{
		Schema: 1, Revision: 1, Mode: "managed", Network: "alpha", Expires: 300, Owner: "owner",
		Members: map[string]Member{
			"owner":  {Devices: []string{strings.Repeat("a", 64)}},
			"editor": {Devices: []string{strings.Repeat("b", 64)}},
		},
		Spaces: map[string]Space{
			"root":  {Providers: []string{"onsite", "vendor"}},
			"north": {Parent: "root", Providers: []string{"onsite", "vendor"}},
			"team":  {Parent: "north", Providers: []string{"onsite", "vendor"}},
			"south": {Parent: "root", Providers: []string{"onsite", "vendor"}},
		},
		Providers: map[string]Provider{
			"onsite": {Kind: "local", Model: "test", Socket: "/run/test/local.sock"},
			"vendor": {Kind: "external", Model: "test", Socket: "/run/test/vendor.sock"},
		},
		Resources: map[string]Resource{"brief": {Space: "team", Class: "internal"}},
		Groups: map[string]Group{
			"leaf":  {Members: []string{"editor"}},
			"left":  {Includes: []string{"leaf"}},
			"right": {Includes: []string{"leaf"}},
			"staff": {Includes: []string{"left", "right"}},
		},
		Roles: map[string]Role{
			"reader": {Allow: []string{Read}, Classes: []string{"internal"}},
			"block":  {Deny: []string{Read}, Classes: []string{"internal"}},
			"admin":  {Allow: []string{Manage}},
		},
		Grants: []Grant{{Group: "staff", Space: "north", Role: "reader", Subtree: true}},
	}
}

func policyBytes(t *testing.T, d Document) []byte {
	t.Helper()
	b, err := json.Marshal(d)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func policyBuild(t *testing.T, d Document) *Policy {
	t.Helper()
	p, err := Parse(policyBytes(t, d))
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func policyCheck(t *testing.T, p *Policy, q Request, at int64, decide, access bool) {
	t.Helper()
	now := time.Unix(at, 0)
	d, a := p.Decide(q, now), p.Access(q, now)
	if d.Allowed != decide || a.Allowed != access || d.Reason == "" || a.Reason == "" {
		t.Fatalf("%+v at %d: Decide=%+v Access=%+v, want %t and %t", q, at, d, a, decide, access)
	}
}

func TestPolicyMembershipAndExpiry(t *testing.T) {
	d := policyFixture()
	d.Grants = append(d.Grants, Grant{Member: "editor", Space: "south", Role: "admin", Expires: 200})
	p := policyBuild(t, d)
	q := Request{"alpha", "editor", "south", Manage, "", ""}
	policyCheck(t, p, q, 199, true, true)
	policyCheck(t, p, q, 200, false, false)
	policyCheck(t, p, Request{"alpha", "owner", "root", Manage, "", ""}, 299, true, true)
	policyCheck(t, p, Request{"alpha", "owner", "root", Manage, "", ""}, 300, false, false)
	for _, denied := range []Request{
		{"alpha", "owner", "team", Read, "internal", ""},
		{"alpha", "editor", "south", Read, "internal", ""},
		{"alpha", "editor", "team", Manage, "", ""},
		{"alpha", "editor", "south", Manage, "internal", ""},
		{"other", "editor", "team", Read, "internal", ""},
		{"alpha", "missing", "team", Read, "internal", ""},
		{"alpha", "editor", "missing", Read, "internal", ""},
		{"alpha", "editor", "team", "unknown", "internal", ""},
		{"alpha", "editor", "team", Read, "unknown", ""},
		{"alpha", "editor", "team", Read, "restricted", ""},
		{"alpha", "editor", "team", Read, "internal", "onsite"},
	} {
		policyCheck(t, p, denied, 100, false, false)
	}
	m := d.Members["editor"]
	m.Disabled = true
	d.Members["editor"] = m
	policyCheck(t, policyBuild(t, d), q, 100, false, false)
}

func TestPolicySubtreeAndGroupPaths(t *testing.T) {
	q := Request{"alpha", "editor", "team", Read, "internal", ""}
	d := policyFixture()
	d.Grants[0].Subtree = false
	p := policyBuild(t, d)
	policyCheck(t, p, q, 100, false, false)
	policyCheck(t, p, Request{"alpha", "editor", "north", Read, "internal", ""}, 100, true, true)
	d.Grants[0].Subtree = true
	policyCheck(t, policyBuild(t, d), Request{"alpha", "editor", "root", Read, "internal", ""}, 100, false, false)
	d.Groups["left"] = Group{}
	policyCheck(t, policyBuild(t, d), q, 100, true, true)
	d.Groups["right"] = Group{}
	policyCheck(t, policyBuild(t, d), q, 100, false, false)

	for _, block := range []Grant{
		{Group: "left", Role: "block", Space: "root", Subtree: true, Expires: 200},
		{Member: "editor", Role: "block", Space: "team", Expires: 200},
	} {
		d = policyFixture()
		d.Grants = append(d.Grants, Grant{Member: "editor", Role: "reader", Space: "team"}, block)
		for range 2 {
			p = policyBuild(t, d)
			policyCheck(t, p, q, 199, false, false)
			policyCheck(t, p, q, 200, true, true)
			slices.Reverse(d.Grants)
		}
	}
}

func TestPolicyActionCombinations(t *testing.T) {
	// Every subset of actions, including workflow without inference, and
	// inference without read. Only the compound Access result permits use.
	ops := []string{Read, Export, Local, External, Workflow, Manage}
	for mask := 0; mask < 1<<len(ops); mask++ {
		d := policyFixture()
		active := map[string]bool{}
		r := Role{Classes: []string{"internal", "restricted"}}
		for i, op := range ops {
			if mask&(1<<i) != 0 {
				r.Allow = append(r.Allow, op)
				active[op] = true
			}
		}
		if mask == 0 {
			d.Grants = nil
		} else {
			d.Roles["reader"] = r
		}
		p := policyBuild(t, d)
		for _, class := range r.Classes {
			for _, op := range ops {
				q := Request{"alpha", "editor", "team", op, class, ""}
				switch op {
				case Manage:
					q.Class = ""
				case Local:
					q.Provider = "onsite"
				case External:
					q.Provider = "vendor"
				}
				grant := active[op] && !(class == "restricted" && (op == External || op == Export))
				use := grant && (op == Manage || active[Read]) && (op != Workflow || active[Local])
				policyCheck(t, p, q, 100, grant, use)
			}
		}
	}
}

func TestPolicyAncestorRestrictions(t *testing.T) {
	d := policyFixture()
	d.Roles["reader"] = Role{Allow: []string{Read, Local, External, Workflow}, Classes: []string{"internal"}}
	local := Request{"alpha", "editor", "team", Local, "internal", "onsite"}
	external := Request{"alpha", "editor", "team", External, "internal", "vendor"}
	flow := Request{"alpha", "editor", "team", Workflow, "internal", ""}
	for _, provider := range []string{"", "missing", "vendor"} {
		q := local
		q.Provider = provider
		policyCheck(t, policyBuild(t, d), q, 100, false, false)
	}
	for _, level := range []string{"root", "north", "team"} {
		original := d.Spaces[level]
		s := original
		s.LocalOnly = true
		d.Spaces[level] = s
		p := policyBuild(t, d)
		policyCheck(t, p, local, 100, true, true)
		policyCheck(t, p, external, 100, false, false)
		s = original
		s.Providers = []string{"vendor"}
		d.Spaces[level] = s
		p = policyBuild(t, d)
		policyCheck(t, p, external, 100, true, true)
		policyCheck(t, p, local, 100, false, false)
		policyCheck(t, p, flow, 100, true, false)
		s = original
		s.Deny = []string{Read}
		d.Spaces[level] = s
		p = policyBuild(t, d)
		policyCheck(t, p, local, 100, true, false)
		policyCheck(t, p, flow, 100, true, false)
		d.Spaces[level] = original
	}
}

func TestPolicyIndependentIsSingleOwner(t *testing.T) {
	d := policyFixture()
	d.Mode, d.Expires = "independent", 0
	d.Groups, d.Resources = nil, nil
	d.Spaces = map[string]Space{"root": {}}
	d.Grants = []Grant{{Member: "owner", Space: "root", Role: "reader"}}
	second := d.Members["editor"]
	delete(d.Members, "editor")
	policyCheck(t, policyBuild(t, d), Request{"alpha", "owner", "root", Read, "internal", ""}, 9999999, true, true)
	for name, edit := range map[string]func(*Document){
		"second member": func(d *Document) { d.Members["other"] = second },
		"subspace":      func(d *Document) { d.Spaces["branch"] = Space{Parent: "root"} },
		"group":         func(d *Document) { d.Groups = map[string]Group{"team": {}} },
	} {
		var copy Document
		if err := json.Unmarshal(policyBytes(t, d), &copy); err != nil {
			t.Fatal(err)
		}
		edit(&copy)
		if _, err := Parse(policyBytes(t, copy)); err == nil {
			t.Errorf("accepted independent configuration with %s", name)
		}
	}
}

func TestPolicyDepthLimits(t *testing.T) {
	for _, kind := range []string{"space", "group"} {
		d := policyFixture()
		prev := "root"
		for depth := 1; depth <= 33; depth++ {
			name := fmt.Sprintf("g%d", depth)
			if kind == "group" {
				g := Group{}
				if depth > 1 {
					g.Includes = []string{prev}
				}
				d.Groups[name] = g
			} else if depth == 1 {
				continue // root is the first level
			} else {
				d.Spaces[name] = Space{Parent: prev}
			}
			prev = name
			if depth == 32 {
				policyBuild(t, d)
			}
		}
		if _, err := Parse(policyBytes(t, d)); err == nil {
			t.Errorf("accepted overlong %s chain", kind)
		}
	}
}

func TestPolicyRejectsInvalidSnapshot(t *testing.T) {
	for name, edit := range map[string]func(*Document){
		"unsupported schema":      func(d *Document) { d.Schema++ },
		"missing network":         func(d *Document) { d.Network = "" },
		"zero revision":           func(d *Document) { d.Revision = 0 },
		"mode":                    func(d *Document) { d.Mode = "public" },
		"managed without expiry":  func(d *Document) { d.Expires = 0 },
		"unknown owner":           func(d *Document) { d.Owner = "absent" },
		"disabled owner":          func(d *Document) { m := d.Members[d.Owner]; m.Disabled = true; d.Members[d.Owner] = m },
		"invalid device":          func(d *Document) { d.Members["editor"].Devices[0] = "device" },
		"shared device":           func(d *Document) { d.Members["editor"] = d.Members["owner"] },
		"no devices":              func(d *Document) { d.Members["editor"] = Member{} },
		"missing root":            func(d *Document) { delete(d.Spaces, "root") },
		"second root":             func(d *Document) { d.Spaces["other"] = Space{} },
		"space cycle":             func(d *Document) { d.Spaces["north"] = Space{Parent: "team"} },
		"unknown parent":          func(d *Document) { d.Spaces["south"] = Space{Parent: "missing"} },
		"unknown provider":        func(d *Document) { delete(d.Providers, "onsite") },
		"invalid provider kind":   func(d *Document) { d.Providers["onsite"] = Provider{"private", "model", "/run/site.sock"} },
		"missing model":           func(d *Document) { d.Providers["onsite"] = Provider{"local", "  ", "/run/site.sock"} },
		"ambiguous socket":        func(d *Document) { d.Providers["onsite"] = Provider{"local", "test", "/run/x\x00alias"} },
		"noncanonical socket":     func(d *Document) { d.Providers["onsite"] = Provider{"local", "test", "/run/../run/x"} },
		"duplicate socket":        func(d *Document) { d.Providers["vendor"] = d.Providers["onsite"] },
		"detached group cycle":    func(d *Document) { d.Groups["other"] = Group{Includes: []string{"other"}} },
		"group cycle":             func(d *Document) { d.Groups["leaf"] = Group{Includes: []string{"staff"}} },
		"missing group":           func(d *Document) { delete(d.Groups, "left") },
		"missing member":          func(d *Document) { delete(d.Members, "editor") },
		"unknown class":           func(d *Document) { d.Resources["brief"] = Resource{"team", "unknown"} },
		"resource scope":          func(d *Document) { d.Resources["brief"] = Resource{"missing", "internal"} },
		"missing role":            func(d *Document) { delete(d.Roles, "reader") },
		"missing role class":      func(d *Document) { d.Roles["reader"] = Role{Allow: []string{Read}} },
		"unknown action":          func(d *Document) { d.Roles["reader"] = Role{Allow: []string{"*"}, Classes: []string{"internal"}} },
		"grant to both":           func(d *Document) { d.Grants[0].Member = "editor" },
		"grant to neither":        func(d *Document) { d.Grants[0].Group = "" },
		"grant to unknown group":  func(d *Document) { d.Grants[0].Group = "other" },
		"grant to unknown member": func(d *Document) { d.Grants[0] = Grant{Member: "other", Role: "reader", Space: "north"} },
		"negative expiry":         func(d *Document) { d.Grants[0].Expires = -1 },
	} {
		d := policyFixture()
		edit(&d)
		if p, err := Parse(policyBytes(t, d)); err == nil || p != nil {
			t.Errorf("%s produced usable policy", name)
		}
	}
}

func TestPolicyStrictJSON(t *testing.T) {
	raw := string(policyBytes(t, policyFixture()))
	for name, data := range map[string]string{
		"empty":             "",
		"trailing":          raw + "{}",
		"too large":         raw + strings.Repeat(" ", 2<<20),
		"invalid UTF-8":     strings.Replace(raw, "test", "\xff", 1),
		"unknown field":     `{"additional":false,` + raw[1:],
		"field alias":       `{"Mode":"managed",` + raw[1:],
		"duplicate field":   `{"revision":2,` + raw[1:],
		"escaped duplicate": `{"revisio\u006e":2,` + raw[1:],
		"nested duplicate":  strings.Replace(raw, `"subtree":true`, `"subtree":false,"subtree":true`, 1),
		"null":              strings.Replace(raw, `"subtree":true`, `"subtree":null`, 1),
		"too deep":          strings.Repeat("[", 14) + strings.Repeat("]", 14),
		"unfinished":        raw[:len(raw)-1],
	} {
		if p, err := Parse([]byte(data)); err == nil || p != nil {
			t.Errorf("accepted %s", name)
		}
	}
}
