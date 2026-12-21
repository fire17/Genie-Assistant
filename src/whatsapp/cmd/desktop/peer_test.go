package main

import (
	"bytes"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestDesktopPeerAssets(t *testing.T) {
	bundle, err := os.OpenRoot("../../../../docs")
	if err != nil {
		t.Fatal(err)
	}
	defer bundle.Close()
	h := &host{addr: "127.0.0.1:3210", assets: bundle}
	origin := "http://" + h.addr
	for _, tc := range []struct {
		path, origin, site, mime string
		status                   int
	}{
		{peerModule, origin, "same-origin", "text/javascript; charset=utf-8", 200},
		{peerWasm, "", "same-origin", "application/wasm", 200},
		{peerModule, "https://outside.invalid", "same-origin", "", 403},
		{peerWasm, origin, "cross-site", "", 403},
		{peerWasm, "", "", "", 403},
		{"/device/app.js", origin, "same-origin", "", 403},
		{"/device/../index.html", origin, "same-origin", "", 403},
		{"/request", origin, "same-origin", "", 403},
	} {
		req := httptest.NewRequest("GET", origin+tc.path, nil)
		req.Header.Set("Origin", tc.origin)
		req.Header.Set("Sec-Fetch-Site", tc.site)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != tc.status || rec.Header().Get("Content-Type") != tc.mime {
			t.Fatal(tc, rec.Code, rec.Header())
		}
		if tc.status == 200 {
			data, err := bundle.ReadFile(tc.path[1:])
			if err != nil || !bytes.Equal(rec.Body.Bytes(), data) || rec.Header().Get("Cross-Origin-Resource-Policy") != "same-origin" {
				t.Fatal("incorrect bundled asset", tc.path, err)
			}
		} else if rec.Body.Len() != 0 {
			t.Fatal("unexpected data", tc.path)
		}
	}
	if h.seen.Load() != 0 {
		t.Fatal("static requests must not extend the desktop session")
	}
}

func TestDesktopPeerPolicy(t *testing.T) {
	page, err := os.ReadFile("../../../../docs/demo/index.html")
	if err != nil {
		t.Fatal(err)
	}
	html := desktopPage(page, "127.0.0.1:3210")
	head, _, _ := bytes.Cut(html, []byte("</head>"))
	for _, want := range []string{
		"script-src 'unsafe-inline' 'wasm-unsafe-eval' http://127.0.0.1:3210/device/irohman_web.js;",
		"connect-src 'self' ws://127.0.0.1:3210/audio https://api.open-meteo.com https://geocoding-api.open-meteo.com https://api.github.com/users/ https://dns.iroh.link/pkarr/ https://*.relay.n0.iroh.link. wss://*.relay.n0.iroh.link.;",
		"default-src 'none';", "base-uri 'none';", "form-action 'none'",
	} {
		if !strings.Contains(string(head), want) {
			t.Fatal("missing desktop policy", want)
		}
	}
	if !bytes.Contains(html, bridge) {
		t.Fatal("missing authenticated desktop bridge")
	}
}
