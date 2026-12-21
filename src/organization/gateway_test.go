package organization

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"io"
	"log"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
func file(t *testing.T, dir, name string, body []byte) {
	t.Helper()
	must(t, os.WriteFile(filepath.Join(dir, name), body, 0600))
}
func put(t *testing.T, dir string, d Document) {
	t.Helper()
	b, err := json.Marshal(d)
	must(t, err)
	file(t, dir, "policy.json", b)
}

type fixture struct {
	dir     string
	doc     Document
	clients map[string]tls.Certificate
	roots   *x509.CertPool
	g       *Gateway
}

func newFixture(t *testing.T, network string) *fixture {
	t.Helper()
	f := &fixture{dir: t.TempDir(), clients: map[string]tls.Certificate{}, roots: x509.NewCertPool()}
	must(t, os.Chmod(f.dir, 0700))
	b, err := os.ReadFile("example.json")
	must(t, err)
	must(t, json.Unmarshal(b, &f.doc))
	d := &f.doc
	d.Network = network
	d.Expires = time.Now().Add(time.Hour).Unix()
	now := time.Now()
	ca := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "test root " + network}, IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign, NotBefore: now.Add(-time.Minute), NotAfter: now.Add(time.Hour)}
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	must(t, err)
	raw, err := x509.CreateCertificate(rand.Reader, ca, ca, pub, priv)
	must(t, err)
	ca, err = x509.ParseCertificate(raw)
	must(t, err)
	f.roots.AddCert(ca)
	for i, name := range []string{"analyst", "guest", "admin", "owner", "unbound"} {
		pub, key, err := ed25519.GenerateKey(rand.Reader)
		must(t, err)
		leaf := &x509.Certificate{Subject: pkix.Name{CommonName: "owner"}, SerialNumber: big.NewInt(int64(i + 10)), NotBefore: ca.NotBefore, NotAfter: ca.NotAfter, KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth}}
		wire, err := x509.CreateCertificate(rand.Reader, leaf, ca, pub, priv)
		must(t, err)
		f.clients[name] = tls.Certificate{Certificate: [][]byte{wire}, PrivateKey: key}
		if name != "unbound" {
			d.Members[name] = Member{Devices: []string{digest(wire)}}
		}
	}
	file(t, f.dir, "text-brief", []byte("marker-"+network))
	put(t, f.dir, *d)
	must(t, Init(f.dir))
	f.g, err = Open(f.dir)
	must(t, err)
	t.Cleanup(func() { f.g.Close() })
	return f
}
func (f *fixture) server(t *testing.T) *httptest.Server {
	srv := httptest.NewUnstartedServer(f.g)
	srv.Config.ErrorLog = log.New(io.Discard, "", 0)
	srv.TLS = &tls.Config{ClientAuth: tls.RequireAndVerifyClientCert, ClientCAs: f.roots, MinVersion: tls.VersionTLS13, SessionTicketsDisabled: true}
	srv.StartTLS()
	t.Cleanup(srv.Close)
	return srv
}
func web(srv *httptest.Server, cert tls.Certificate, raw string) (int, string) {
	tr := srv.Client().Transport.(*http.Transport).Clone()
	defer tr.CloseIdleConnections()
	tr.TLSClientConfig.GetClientCertificate = func(*tls.CertificateRequestInfo) (*tls.Certificate, error) { return &cert, nil }
	client := &http.Client{Transport: tr, Timeout: 5 * time.Second}
	resp, err := client.Post(srv.URL+"/v1/access", "application/json", strings.NewReader(raw))
	if err != nil {
		return 0, ""
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	if resp.Header.Get("Cache-Control") != "no-store" {
		return -1, ""
	}
	return resp.StatusCode, string(data)
}
func check(t *testing.T, s *httptest.Server, c tls.Certificate, want int, raw string) string {
	t.Helper()
	code, body := web(s, c, raw)
	if code != want || code != 200 && body != "" {
		t.Fatalf("got %d, want %d, response %q", code, want, body)
	}
	return body
}

const readA = `{"network":"north","revision":1,"resource":"brief","action":"content.read"}`
const suspendA = `{"network":"north","revision":1,"action":"members.manage","space":"design","target":"analyst","suspend":true,"generation":0}`

func TestIsolatedRoots(t *testing.T) {
	a, b := newFixture(t, "north"), newFixture(t, "south")
	sa, sb := a.server(t), b.server(t)
	readB := strings.Replace(readA, "north", "south", 1)
	for _, pair := range []struct {
		fixture *fixture
		s       *httptest.Server
		raw     string
	}{{a, sa, readA}, {b, sb, readB}} {
		out := check(t, pair.s, pair.fixture.clients["analyst"], 200, pair.raw)
		if !strings.Contains(out, "marker-"+pair.fixture.doc.Network) {
			t.Fatal(out)
		}
	}
	check(t, sb, a.clients["analyst"], 0, readB)
	check(t, sa, tls.Certificate{}, 0, readA)
	check(t, sa, a.clients["analyst"], 403, readB)
	for _, name := range []string{"owner", "admin", "unbound"} {
		check(t, sa, a.clients[name], 403, readA)
	}
	for _, extra := range []string{`"member":"analyst"`, `"action":"members.manage"`, `"Class":"internal"`, `"roles":[]`, `"space":"research"`, `"url":"unused"`, `"revision":1`} {
		check(t, sa, a.clients["guest"], 400, readA[:len(readA)-1]+","+extra+"}")
	}
	check(t, sa, a.clients["guest"], 400, strings.Replace(readA, "brief", "../control.json", 1))
	check(t, sa, a.clients["guest"], 403, strings.Replace(readA, "content.read", "data.export", 1))
	check(t, sa, a.clients["guest"], 403, strings.Replace(readA, "brief", "missing", 1))
	audit, err := os.ReadFile(filepath.Join(a.dir, "audit.jsonl"))
	must(t, err)
	if bytes.Contains(audit, []byte("marker-")) || bytes.Contains(audit, []byte("brief")) || bytes.Contains(audit, []byte("south")) || !bytes.Contains(audit, []byte("deny")) {
		t.Fatal("unexpected audit shape")
	}
}

func TestScopedSuspension(t *testing.T) {
	a := newFixture(t, "north")
	s := a.server(t)
	admin, owner, analyst := a.clients["admin"], a.clients["owner"], a.clients["analyst"]
	check(t, s, a.clients["guest"], 403, suspendA)
	check(t, s, admin, 403, strings.Replace(suspendA, "design", "research", 1))
	check(t, s, admin, 403, strings.Replace(suspendA, "analyst", "owner", 1))
	check(t, s, admin, 200, suspendA)
	check(t, s, admin, 409, suspendA)
	check(t, s, analyst, 403, readA)
	check(t, s, a.clients["guest"], 200, readA)
	must(t, a.g.Close())
	var err error
	a.g, err = Open(a.dir)
	must(t, err)
	s = a.server(t)
	check(t, s, analyst, 403, readA)
	listing := check(t, s, admin, 200, `{"network":"north","revision":1,"action":"members.manage","space":"design"}`)
	if !strings.Contains(listing, `"paused":["analyst"]`) {
		t.Fatal(listing)
	}
	check(t, s, owner, 200, strings.ReplaceAll(strings.ReplaceAll(suspendA, "true", "false"), ":0", ":1"))
	check(t, s, analyst, 200, readA)
	check(t, s, owner, 200, strings.ReplaceAll(suspendA, "design", "root"))
	check(t, s, admin, 403, strings.ReplaceAll(strings.ReplaceAll(strings.ReplaceAll(suspendA, "true", "false"), "design", "root"), ":0", ":3"))
	// Root-level pauses are exact too. Disabling a member across
	// every space is a distinct change to the network policy.
	check(t, s, analyst, 200, readA)
}

func TestPolicyContinuity(t *testing.T) {
	a := newFixture(t, "north")
	s := a.server(t)
	user := a.clients["analyst"]
	if Init(a.dir) == nil {
		t.Fatal("reset a live root")
	}
	if other, e := Open(a.dir); e == nil {
		other.Close()
		t.Fatal("second writer")
	}
	file(t, a.dir, "policy.json", []byte("{"))
	if a.g.Reload() == nil {
		t.Fatal("invalid snapshot accepted")
	}
	check(t, s, user, 503, readA)
	for _, change := range []func(*Document){
		func(d *Document) { d.Owner = "analyst" },
		func(d *Document) { d.Network = "south"; d.Revision++ },
		func(d *Document) { d.Expires = time.Now().Unix(); d.Revision++ },
	} {
		copy := a.doc
		change(&copy)
		put(t, a.dir, copy)
		if a.g.Reload() == nil {
			t.Fatal("unsafe snapshot accepted")
		}
	}
	a.doc.Revision++
	put(t, a.dir, a.doc)
	must(t, a.g.Reload())
	check(t, s, user, 403, readA)
	check(t, s, user, 200, strings.Replace(readA, ":1", ":2", 1))
	must(t, a.g.Close())
	a.doc.Revision--
	put(t, a.dir, a.doc)
	if g, e := Open(a.dir); e == nil {
		g.Close()
		t.Fatal("rollback after restart")
	}
	must(t, os.Remove(filepath.Join(a.dir, "control.json")))
	if g, e := Open(a.dir); e == nil {
		g.Close()
		t.Fatal("missing guard")
	}
	if Init(a.dir) == nil {
		t.Fatal("re-initialization with prior log")
	}
}

func TestGatewayModelBoundary(t *testing.T) {
	a := newFixture(t, "north")
	path, err := os.MkdirTemp("/tmp", "gn-")
	must(t, err)
	defer os.RemoveAll(path)
	calls := atomic.Int32{}
	started := make(chan struct{})
	release := make(chan struct{})
	var remote atomic.Int32
	for _, name := range []string{"onsite", "vendor"} {
		route := a.doc.Providers[name]
		route.Socket = filepath.Join(path, name)
		a.doc.Providers[name] = route
		l, err := net.Listen("unix", route.Socket)
		must(t, err)
		worker := http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			body, _ := io.ReadAll(r.Body)
			if !bytes.Contains(body, []byte("marker-north")) {
				t.Error("missing text")
			}
			if name == "vendor" {
				remote.Add(1)
			} else if calls.Add(1) == 3 {
				close(started)
				<-release
			}
			io.WriteString(w, `{"choices":[{"message":{"content":"synthetic reply","role":"assistant"}}]}`)
		})}
		go worker.Serve(l)
		defer worker.Close()
	}
	defer close(release)
	a.doc.Revision = 2
	put(t, a.dir, a.doc)
	must(t, a.g.Reload())
	s := a.server(t)
	user := a.clients["analyst"]
	local := `{"network":"north","revision":2,"action":"model.local","resource":"brief","provider":"onsite"}`
	external := strings.NewReplacer("local", "external", "onsite", "vendor").Replace(local)
	check(t, s, user, 403, external)
	check(t, s, user, 403, strings.Replace(local, "onsite", "vendor", 1))
	check(t, s, a.clients["guest"], 403, local)
	for _, raw := range []string{local, `{"network":"north","revision":2,"action":"workflow.run","resource":"brief","event":"0123456789abcdef0123456789abcdef"}`} {
		if !strings.Contains(check(t, s, user, 200, raw), "synthetic reply") {
			t.Fatal("no reply")
		}
	}
	result := make(chan int, 1)
	go func() { code, _ := web(s, user, local); result <- code }()
	select {
	case <-started:
	case <-time.After(3 * time.Second):
		t.Fatal("no dispatch")
	}
	check(t, s, a.clients["admin"], 200, strings.Replace(suspendA, ":1", ":2", 1))
	select {
	case code := <-result:
		if code != 503 && code != 403 {
			t.Fatal("reply escaped suspension", code)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("job not cancelled")
	}
	if remote.Load() != 0 || calls.Load() != 3 {
		t.Fatal("unwanted provider request")
	}
	a.doc.Revision++
	root := a.doc.Spaces["root"]
	root.LocalOnly = false
	a.doc.Spaces["root"] = root
	put(t, a.dir, a.doc)
	must(t, a.g.Reload())
	raw := strings.Replace(external, ":2", ":3", 1)
	check(t, s, user, 403, raw)
	check(t, s, a.clients["owner"], 200, strings.ReplaceAll(strings.ReplaceAll(strings.ReplaceAll(suspendA, "true", "false"), ":1", ":3"), ":0", ":1"))
	check(t, s, user, 200, raw)
	if remote.Load() != 1 {
		t.Fatal("expected one authorized cloud proxy invocation")
	}
}

func TestUnavailableAuditAndFileBoundary(t *testing.T) {
	a := newFixture(t, "north")
	s := a.server(t)
	path := filepath.Join(a.dir, "text-brief")
	must(t, os.Remove(path))
	must(t, os.Symlink(filepath.Join(a.dir, "policy.json"), path))
	check(t, s, a.clients["analyst"], 503, readA)
	must(t, os.Remove(path))
	file(t, a.dir, "text-brief", []byte("test"))
	must(t, a.g.audit.Truncate(16<<20))
	check(t, s, a.clients["analyst"], 503, readA)
	check(t, s, a.clients["admin"], 503, suspendA)
	if len(a.g.state.Holds) != 0 {
		t.Fatal("changed state with a full audit log")
	}
}

func TestWorkflowReplayAndRecovery(t *testing.T) {
	a := newFixture(t, "north")
	path, err := os.MkdirTemp("/tmp", "gn-")
	must(t, err)
	defer os.RemoveAll(path)
	route := a.doc.Providers["onsite"]
	route.Socket = filepath.Join(path, "worker")
	a.doc.Providers["onsite"] = route
	a.doc.Revision++
	put(t, a.dir, a.doc)
	must(t, a.g.Reload())
	s := a.server(t)
	member := a.clients["analyst"]
	raw := `{"network":"north","revision":2,"resource":"brief","action":"workflow.run","event":"beef0123456789abcdef0123456789ab"}`
	check(t, s, member, 400, strings.Replace(raw, "beef", "", 1))
	check(t, s, member, 400, strings.Replace(raw, "workflow.run", "data.export", 1))
	check(t, s, a.clients["guest"], 403, raw)
	file(t, a.dir, "text-brief", bytes.Repeat([]byte("z"), modelPromptLimit))
	check(t, s, member, 413, raw)
	file(t, a.dir, "text-brief", []byte("sample text"))
	var calls atomic.Int32
	l, err := net.Listen("unix", route.Socket)
	must(t, err)
	worker := http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		io.WriteString(w, `{"choices":[{"message":{"content":"summary"}}]}`)
	})}
	go worker.Serve(l)
	defer worker.Close()
	codes := make(chan int, 2)
	for range 2 {
		go func() { code, _ := web(s, member, raw); codes <- code }()
	}
	one, two := <-codes, <-codes
	if min(one, two) != 200 || max(one, two) != 409 {
		t.Fatalf("concurrent retries: %d %d", one, two)
	}
	must(t, a.g.Close())
	a.g, err = Open(a.dir)
	must(t, err)
	s = a.server(t)
	check(t, s, member, 409, raw)
	if calls.Load() != 1 {
		t.Fatalf("dispatch count %d", calls.Load())
	}
	must(t, worker.Close())
	lost := strings.Replace(raw, "beef", "feed", 1)
	check(t, s, member, 503, lost)
	check(t, s, member, 409, lost)
}

func TestIndependentRestoreAndModePin(t *testing.T) {
	a := newFixture(t, "north")
	d := Document{Schema: 1, Network: "personal", Mode: "independent", Revision: 1, Owner: "owner",
		Members: map[string]Member{"owner": a.doc.Members["owner"]}, Spaces: map[string]Space{"root": {LocalOnly: true}},
		Roles: a.doc.Roles, Grants: []Grant{{Member: "owner", Space: "root", Role: "reader"}},
		Resources: map[string]Resource{"brief": {Space: "root", Class: "internal"}}}
	dir := t.TempDir()
	must(t, os.Chmod(dir, 0700))
	put(t, dir, d)
	file(t, dir, "text-brief", []byte("offline"))
	must(t, Init(dir))
	for range 2 {
		g, err := Open(dir)
		must(t, err)
		peer := &fixture{g: g, roots: a.roots}
		s := peer.server(t)
		read := strings.Replace(readA, "north", "personal", 1)
		if !strings.Contains(check(t, s, a.clients["owner"], 200, read), "offline") {
			t.Fatal("independent read failed")
		}
		check(t, s, a.clients["analyst"], 403, read)
		must(t, g.Close())
	}
	d.Mode = "managed"
	d.Revision++
	d.Expires = time.Now().Unix() + 600
	put(t, dir, d)
	if g, err := Open(dir); err == nil {
		g.Close()
		t.Fatal("mode changed silently")
	}
	d.Mode = "independent"
	d.Network = "north"
	put(t, a.dir, d)
	if a.g.Reload() == nil {
		t.Fatal("managed workspace downgraded on reload")
	}
}

func TestDelegationBoundaries(t *testing.T) {
	a := newFixture(t, "north")
	a.doc.Revision++
	a.doc.Spaces["launch"] = Space{Parent: "design", Deny: []string{Manage}}
	a.doc.Resources["notes"] = Resource{Space: "launch", Class: "internal"}
	file(t, a.dir, "text-notes", []byte("another workspace"))
	put(t, a.dir, a.doc)
	must(t, a.g.Reload())
	s := a.server(t)
	admin, analyst := a.clients["admin"], a.clients["analyst"]
	pause := strings.Replace(suspendA, ":1", ":2", 1)
	check(t, s, admin, 200, pause)
	check(t, s, analyst, 403, strings.Replace(readA, ":1", ":2", 1))
	check(t, s, analyst, 200, strings.NewReplacer(":1", ":2", "brief", "notes").Replace(readA))
	check(t, s, admin, 403, strings.Replace(pause, "design", "launch", 1))
	a.doc.Revision++
	a.doc.Grants = a.doc.Grants[1:]
	put(t, a.dir, a.doc)
	must(t, a.g.Reload())
	probe := strings.Replace(pause, ":2", ":3", 1)
	check(t, s, admin, 403, probe)
	check(t, s, admin, 403, strings.Replace(probe, "analyst", "absent", 1))
	listing := check(t, s, admin, 200, `{"network":"north","revision":3,"action":"members.manage","space":"design"}`)
	if strings.Contains(listing, "analyst") {
		t.Fatal("old hold revealed a private member")
	}
}

func TestNetworkDirectoryReplacement(t *testing.T) {
	a := newFixture(t, "north")
	s := a.server(t)
	original := a.dir + "-original"
	must(t, os.Rename(a.dir, original))
	defer func() {
		// Restore the location so the test harness owns all temporary files.
		must(t, os.Rename(a.dir, a.dir+"-replacement"))
		must(t, os.Rename(original, a.dir))
	}()
	must(t, os.Mkdir(a.dir, 0700))
	file(t, a.dir, "text-brief", []byte("foreign content"))
	file(t, a.dir, "control.json", []byte("foreign control"))
	must(t, a.g.Reload())
	if !strings.Contains(check(t, s, a.clients["analyst"], 200, readA), "marker-north") {
		t.Fatal("read a different tenant")
	}
	check(t, s, a.clients["admin"], 200, suspendA)
	b, err := os.ReadFile(filepath.Join(a.dir, "control.json"))
	must(t, err)
	if string(b) != "foreign control" {
		t.Fatal("wrote a different tenant")
	}
}

func TestRejectSharedAuditLog(t *testing.T) {
	a := newFixture(t, "north")
	must(t, a.g.Close())
	log := filepath.Join(a.dir, "audit.jsonl")
	must(t, os.Remove(log))
	target := filepath.Join(t.TempDir(), "other")
	must(t, os.WriteFile(target, []byte("original"), 0600))
	for _, link := range []func(string, string) error{os.Symlink, os.Link} {
		must(t, link(target, log))
		if g, err := Open(a.dir); err == nil {
			g.Close()
			t.Fatal("accepted linked log")
		}
		must(t, os.Remove(log))
	}
}
