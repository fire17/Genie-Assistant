// Gmail has a separate process, an ephemeral IPv4 loopback receiver for
// interactive desktop OAuth only, and no write or read-receipt operation.
package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"html"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const gmailScope = "https://www.googleapis.com/auth/gmail.readonly"
const gmailBase = "https://gmail.googleapis.com/gmail/v1/users/me/"
const tokenEndpoint = "https://oauth2.googleapis.com/token"

var invalidMail = errors.New("gmail unavailable")
var threadPattern = regexp.MustCompile("^[a-fA-F0-9]{1,40}$")
var clientPattern = regexp.MustCompile("^[0-9A-Za-z_-]{4,180}\\.apps\\.googleusercontent\\.com$")

type oauthApp struct {
	Client  string `json:"client_id"`
	Secret  string `json:"client_secret"`
	Refresh string `json:"refresh_token,omitempty"`
	Address string `json:"email,omitempty"`
}
type authAttempt struct {
	verifier, state, redirect string
	done                      chan string
	server                    *http.Server
	timer                     *time.Timer
	once                      sync.Once
}
type gmail struct {
	config        oauthApp
	authorization *authAttempt
	client        *http.Client
	access, next  string
	expires       time.Time
	known         map[string]bool
}

func (g *gmail) reset() {
	if a := g.authorization; a != nil {
		a.timer.Stop()
		a.server.Close()
	}
	if g.client != nil {
		g.client.CloseIdleConnections()
	}
	*g = gmail{}
}
func newNonce() string {
	var data [32]byte
	if _, e := rand.Read(data[:]); e != nil {
		return ""
	}
	return base64.RawURLEncoding.EncodeToString(data[:])
}
func (g *gmail) begin(b []byte) dict {
	var data struct {
		Installed oauthApp `json:"installed"`
	}
	if len(b) > 16384 || json.Unmarshal(b, &data) != nil || !clientPattern.MatchString(data.Installed.Client) || !boundedText(data.Installed.Secret, 256) {
		return unavailable
	}
	ln, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		return unavailable
	}
	host := ln.Addr().String()
	a := &authAttempt{newNonce(), newNonce(), "http://" + host + "/", make(chan string, 1), nil, nil, sync.Once{}}
	if a.state == "" || a.verifier == "" {
		ln.Close()
		return unavailable
	}
	g.config = oauthApp{Client: data.Installed.Client, Secret: data.Installed.Secret}
	g.authorization = a
	a.server = &http.Server{ReadHeaderTimeout: 4 * time.Second, WriteTimeout: 5 * time.Second, IdleTimeout: 5 * time.Second, MaxHeaderBytes: 8192}
	a.server.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'none'")
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		if r.Method != "GET" || r.Host != host || r.URL.Path != "/" || r.URL.Query().Get("state") != a.state {
			w.WriteHeader(403)
			return
		}
		code := r.URL.Query().Get("code")
		if len(code) > 4096 || r.URL.Query().Get("error") != "" {
			code = ""
		}
		a.once.Do(func() { a.done <- code })
		io.WriteString(w, "Genie · Return to the Mac app to finish. You can close this tab.")
	})
	srv := a.server
	a.timer = time.AfterFunc(3*time.Minute, func() { a.once.Do(func() { a.done <- "" }); srv.Close() })
	go srv.Serve(ln)
	sum := sha256.Sum256([]byte(a.verifier))
	q := url.Values{"client_id": {g.config.Client}, "redirect_uri": {a.redirect}, "response_type": {"code"}, "scope": {gmailScope}, "state": {a.state}, "access_type": {"offline"}, "prompt": {"consent select_account"}, "code_challenge": {base64.RawURLEncoding.EncodeToString(sum[:])}, "code_challenge_method": {"S256"}}
	return dict{"url": "https://accounts.google.com/o/oauth2/v2/auth?" + q.Encode()}
}
func (g *gmail) request(ctx context.Context, path string, form url.Values, data any) error {
	method, u := "GET", gmailBase+path
	var body io.Reader
	if form != nil {
		method = "POST"
		u = tokenEndpoint
		body = strings.NewReader(form.Encode())
	}
	req, e := http.NewRequestWithContext(ctx, method, u, body)
	if e != nil {
		return invalidMail
	}
	req.Header.Set("Cache-Control", "no-store")
	if form != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	} else {
		req.Header.Set("Authorization", "Bearer "+g.access)
	}
	response, e := g.client.Do(req)
	if e != nil {
		return invalidMail
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return invalidMail
	}
	raw, e := io.ReadAll(io.LimitReader(response.Body, (2<<20)+1))
	if e != nil || len(raw) > 2<<20 || json.Unmarshal(raw, data) != nil {
		return invalidMail
	}
	return nil
}
func (g *gmail) authorize(ctx context.Context, code string) bool {
	if g.access != "" && time.Now().Add(time.Minute).Before(g.expires) {
		return true
	}
	form := url.Values{"client_id": {g.config.Client}, "client_secret": {g.config.Secret}}
	if code != "" {
		form.Set("grant_type", "authorization_code")
		form.Set("code", code)
		form.Set("code_verifier", g.authorization.verifier)
		form.Set("redirect_uri", g.authorization.redirect)
	} else if g.config.Refresh != "" {
		form.Set("grant_type", "refresh_token")
		form.Set("refresh_token", g.config.Refresh)
	} else {
		return false
	}
	var t struct {
		Access  string `json:"access_token"`
		Refresh string `json:"refresh_token"`
		Seconds int    `json:"expires_in"`
		Scope   string
	}
	if g.request(ctx, "", form, &t) != nil || t.Access == "" || t.Seconds < 60 || t.Seconds > 86400 || t.Scope != "" && t.Scope != gmailScope {
		return false
	}
	if code != "" && t.Refresh == "" {
		return false
	}
	if t.Refresh != "" {
		g.config.Refresh = t.Refresh
	}
	g.access = t.Access
	var user struct {
		Email string `json:"emailAddress"`
	}
	if g.request(ctx, "profile", nil, &user) != nil || !boundedText(user.Email, 320) || g.config.Address != "" && user.Email != g.config.Address {
		g.access = ""
		return false
	}
	g.config.Address = user.Email
	g.expires = time.Now().Add(time.Duration(t.Seconds) * time.Second)
	return true
}

type mailPart struct {
	Mime     string `json:"mimeType"`
	Filename string
	Headers  []struct{ Name, Value string }
	Body     struct{ Data string }
	Parts    []mailPart
}

func (p mailPart) header(key string) string {
	for _, h := range p.Headers {
		if strings.EqualFold(h.Name, key) {
			return strings.Join(strings.Fields(h.Value), " ")
		}
	}
	return ""
}
func (p mailPart) plain(depth int) string {
	if depth > 6 || p.Filename != "" || strings.HasPrefix(strings.ToLower(p.header("content-disposition")), "attachment") {
		return ""
	}
	if p.Mime == "text/plain" {
		b, e := base64.RawURLEncoding.DecodeString(strings.TrimRight(p.Body.Data, "="))
		if e == nil && len(b) <= 65536 {
			return strings.TrimSpace(strings.ToValidUTF8(string(b), "�"))
		}
	}
	if strings.HasPrefix(p.Mime, "multipart/") {
		for _, child := range p.Parts {
			if s := child.plain(depth + 1); s != "" {
				return s
			}
		}
	}
	return ""
}

type mailRow struct {
	ID, Snippet, InternalDate string
	Labels                    []string `json:"labelIds"`
	Payload                   mailPart
}

func (r mailRow) flag(v string) bool {
	for _, x := range r.Labels {
		if x == v {
			return true
		}
	}
	return false
}
func (r mailRow) at() int64 {
	n, _ := strconv.ParseInt(r.InternalDate, 10, 64)
	if n < 0 || n > 1<<48 {
		return 0
	}
	return n
}
func (g *gmail) thread(ctx context.Context, id string, detail bool) ([]mailRow, error) {
	if !threadPattern.MatchString(id) {
		return nil, invalidMail
	}
	mode := "metadata&metadataHeaders=From&metadataHeaders=Subject"
	if detail {
		mode = "full"
	}
	var response struct {
		ID       string
		Messages []mailRow
	}
	if g.request(ctx, "threads/"+id+"?format="+mode, nil, &response) != nil || response.ID != id {
		return nil, invalidMail
	}
	rows := response.Messages[:0]
	for _, r := range response.Messages {
		if !threadPattern.MatchString(r.ID) || r.flag("DRAFT") || r.flag("SPAM") || r.flag("TRASH") {
			continue
		}
		rows = append(rows, r)
	}
	if len(rows) == 0 {
		return nil, invalidMail
	}
	sort.SliceStable(rows, func(i, j int) bool { return rows[i].at() < rows[j].at() })
	return rows, nil
}
func (g *gmail) list(ctx context.Context, more bool) dict {
	q := url.Values{"labelIds": {"INBOX"}, "maxResults": {"16"}}
	if more {
		if g.next == "" {
			return unavailable
		}
		q.Set("pageToken", g.next)
	}
	var result struct {
		Threads []struct{ ID string }
		Next    string `json:"nextPageToken"`
	}
	if g.request(ctx, "threads?"+q.Encode(), nil, &result) != nil || len(result.Threads) > 16 {
		return unavailable
	}
	all := make([]dict, len(result.Threads))
	var wg sync.WaitGroup
	for worker := 0; worker < min(4, len(all)); worker++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			for ; i < len(all); i += 4 {
				id := result.Threads[i].ID
				rows, err := g.thread(ctx, id, false)
				if err != nil {
					continue
				}
				latest := rows[len(rows)-1]
				subject := latest.Payload.header("Subject")
				if subject == "" {
					subject = latest.Payload.header("From")
				}
				unread := 0
				fav := false
				for _, r := range rows {
					if r.flag("UNREAD") {
						unread++
					}
					fav = fav || r.flag("STARRED")
				}
				all[i] = dict{"jid": "gmail." + id, "provider": "gmail", "name": subject, "at": latest.at(), "unread": unread, "fav": fav, "archived": false, "pinned": false, "text": html.UnescapeString(latest.Snippet), "kind": "text", "writable": false}
			}
		}(worker)
	}
	wg.Wait()
	if ctx.Err() != nil {
		return unavailable
	}
	chats := make([]dict, 0, len(all))
	known := map[string]bool{}
	for _, row := range all {
		if row != nil {
			key := row["jid"].(string)
			if !known[key] {
				chats = append(chats, row)
				known[key] = true
			}
		}
	}
	if len(chats) == 0 && len(all) > 0 {
		return unavailable
	}
	if more {
		for k := range g.known {
			known[k] = true
		}
	}
	g.known = known
	g.next = result.Next
	return dict{"chats": chats, "more": g.next != "", "partial": len(chats) < len(all)}
}
func (g *gmail) command(in input) dict {
	ctx, cancel := context.WithTimeout(context.Background(), 24*time.Second)
	defer cancel()
	if in.Op == "gmail.close" {
		g.reset()
		return dict{"state": "idle"}
	}
	if in.Op == "gmail.open" || in.Op == "gmail.restore" {
		g.reset()
	}
	if g.client == nil {
		g.client = &http.Client{Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	}
	switch in.Op {
	case "gmail.open":
		return g.begin(in.Bytes)
	case "gmail.restore":
		if len(in.Bytes) > 16384 || json.Unmarshal(in.Bytes, &g.config) != nil || !clientPattern.MatchString(g.config.Client) || g.config.Address == "" || g.config.Refresh == "" || !g.authorize(ctx, "") {
			g.reset()
			return unavailable
		}
		return dict{"state": "ready"}
	case "gmail.poll":
		if g.authorization == nil {
			return unavailable
		}
		select {
		case code := <-g.authorization.done:
			g.authorization.timer.Stop()
			g.authorization.server.Shutdown(ctx)
			if code == "" || !g.authorize(ctx, code) {
				g.reset()
				return unavailable
			}
			g.authorization = nil
			saved, _ := json.Marshal(g.config)
			return dict{"state": "ready", "bytes": saved}
		default:
			return dict{"state": "waiting"}
		}
	case "gmail.list", "gmail.thread":
		if g.authorization != nil || g.config.Address == "" || !g.authorize(ctx, "") {
			return unavailable
		}
		if in.Op == "gmail.list" {
			return g.list(ctx, in.Phase == "more")
		}
		if !g.known[in.JID] {
			return unavailable
		}
		rows, err := g.thread(ctx, strings.TrimPrefix(in.JID, "gmail."), true)
		if err != nil {
			return unavailable
		}
		messages := make([]dict, 0, len(rows))
		for _, row := range rows {
			text := row.Payload.plain(0)
			if text == "" {
				text = html.UnescapeString(row.Snippet)
			}
			messages = append(messages, dict{"id": row.ID, "text": text, "mine": row.flag("SENT"), "sender": row.Payload.header("From"), "kind": "text", "at": row.at()})
		}
		return dict{"messages": messages}
	}
	return unavailable
}
