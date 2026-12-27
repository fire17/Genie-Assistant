package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
)

type stubGoogle func(*http.Request) (*http.Response, error)

func (f stubGoogle) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestPrivateMail(t *testing.T) {
	var g gmail
	defer g.reset()
	if g.command(input{Op: "gmail.open", Bytes: []byte(`{"installed":{"client_id":"bogus"}}`)})["error"] == nil {
		t.Fatal("bad app")
	}
	v := g.command(input{Op: "gmail.open", Bytes: []byte(`{"installed":{"client_id":"fake.apps.googleusercontent.com","client_secret":"unit-only","auth_uri":"https://example.invalid"}}`)})
	u, err := url.Parse(v["url"].(string))
	if err != nil || u.Host != "accounts.google.com" || strings.Contains(u.String(), "unit-only") || u.Query().Get("scope") != gmailScope || u.Query().Get("code_challenge_method") != "S256" {
		t.Fatal("bad OAuth URL")
	}
	// Local callbacks only. All Google API requests are intercepted below.
	cb := func(state string) int {
		c := &http.Client{Transport: &http.Transport{Proxy: nil}}
		defer c.CloseIdleConnections()
		r, err := c.Get(u.Query().Get("redirect_uri") + "?code=example&state=" + state)
		if err != nil {
			t.Fatal(err)
		}
		defer r.Body.Close()
		return r.StatusCode
	}
	if cb("wrong") != 403 || g.command(input{Op: "gmail.poll"})["state"] != "waiting" || cb(u.Query().Get("state")) != 200 {
		t.Fatal("desktop callback")
	}
	g.client.Transport = stubGoogle(func(r *http.Request) (*http.Response, error) {
		var data string
		switch r.URL.String() {
		case tokenEndpoint:
			if r.Method != "POST" || r.ParseForm() != nil {
				t.Fatal("token method")
			}
			sum := sha256.Sum256([]byte(r.PostForm.Get("code_verifier")))
			if base64.RawURLEncoding.EncodeToString(sum[:]) != u.Query().Get("code_challenge") {
				t.Fatal("PKCE")
			}
			data = `{"access_token":"test-access","refresh_token":"test-refresh","expires_in":3600}`
		default:
			if r.Method != "GET" || r.URL.Host != "gmail.googleapis.com" || r.Header.Get("Authorization") != "Bearer test-access" {
				t.Error("unexpected request")
				return nil, invalidMail
			}
			switch strings.TrimPrefix(r.URL.Path, "/gmail/v1/users/me/") {
			case "profile":
				data = `{"emailAddress":"sample@example.invalid"}`
			case "threads":
				data = `{"threads":[{"id":"abc1"},{"id":"bad/id"}]}`
			case "threads/abc1":
				data = `{"id":"abc1","messages":[{"id":"111","labelIds":["DRAFT"],"snippet":"not included"},{"id":"222","labelIds":["INBOX","UNREAD","STARRED"],"snippet":"test &amp; preview","internalDate":"500","payload":{"mimeType":"multipart/alternative","headers":[{"name":"subject","value":"hello"}],"parts":[{"mimeType":"text/html","body":{"data":"PGI-"}},{"mimeType":"text/plain","body":{"data":"aGVsbG8"}}]}}]}`
			default:
				t.Error("unknown destination")
				return nil, invalidMail
			}
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	})
	ok := g.command(input{Op: "gmail.poll"})
	if ok["state"] != "ready" || bytes.Contains(ok["bytes"].([]byte), []byte("test-access")) {
		t.Fatal("persistence")
	}
	if g.command(input{Op: "gmail.thread", JID: "gmail.abc1"})["error"] == nil {
		t.Fatal("unlisted thread")
	}
	mailbox := g.command(input{Op: "gmail.list"})
	row := mailbox["chats"].([]dict)[0]
	if row["writable"] != false || row["unread"] != 1 || row["text"] != "test & preview" || mailbox["partial"] != true {
		t.Fatal("projection")
	}
	t1 := g.command(input{Op: "gmail.thread", JID: "gmail.abc1"})
	messages := t1["messages"].([]dict)
	if len(messages) != 1 || messages[0]["text"] != "hello" {
		t.Fatal("plain text only")
	}
	visible, _ := json.Marshal([]dict{mailbox, t1})
	if bytes.Contains(visible, []byte("test-access")) || bytes.Contains(visible, []byte("test-refresh")) {
		t.Fatal("secret in response")
	}
	for _, op := range []string{"gmail.send", "google.markRead", "send", "phone.share"} {
		if g.command(input{Op: op, JID: "gmail.abc1"})["error"] == nil {
			t.Fatal("write access")
		}
	}
	g.command(input{Op: "gmail.close"})
	if g.access != "" || len(g.known) > 0 || g.config.Address != "" {
		t.Fatal("retention")
	}
}
