package main

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func storageHost(t *testing.T, dir, addr, token string) *host {
	t.Helper()
	root, err := openPeerStorage(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { root.Close() })
	return &host{peers: root, addr: addr, token: token}
}

func storageRequest(t *testing.T, h *host, body string, status int, want string) {
	t.Helper()
	req := httptest.NewRequest("POST", "http://"+h.addr+"/peer-storage", strings.NewReader(body))
	req.Header.Set("Origin", "http://"+h.addr)
	req.Header.Set("X-Genie-Session", h.token)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != status || rec.Body.String() != want || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("got status %d, %d bytes, expected %d, %d bytes", rec.Code, rec.Body.Len(), status, len(want))
	}
}

func TestPeerStorageRelaunch(t *testing.T) {
	dir := t.TempDir()
	h := storageHost(t, dir, "127.0.0.1:2101", "first")
	key := strings.Repeat("a", 64)
	items := map[string]string{
		"identity":  `"synthetic"`,
		"gh:" + key: `{"posts":[]}`,
		"contacts":  `["` + key + `"]`,
		"p:" + key:  `{"key":"` + key + `","posts":[]}`,
	}
	for name, value := range items {
		storageRequest(t, h, `{"key":"`+name+`"}`, 200, "null")
		storageRequest(t, h, `{"key":"`+name+`","value":`+value+`}`, 200, "null")
	}
	storageRequest(t, h, `{"key":"identity","value":"updated"}`, 200, "null")
	items["identity"] = `"updated"`
	h.peers.Close()
	entries, err := os.ReadDir(filepath.Join(dir, "chat-peers"))
	if err != nil || len(entries) != len(items) {
		t.Fatal("unexpected files", err)
	}
	for _, entry := range entries {
		fi, err := entry.Info()
		if err != nil || runtime.GOOS != "windows" && fi.Mode().Perm() != 0600 {
			t.Fatal("private permissions", err)
		}
	}
	h = storageHost(t, dir, "127.0.0.1:2102", "second")
	for name, value := range items {
		read := `{"key":"` + name + `"}`
		storageRequest(t, h, read, 200, value)
		for range 2 {
			storageRequest(t, h, `{"key":"`+name+`","value":null}`, 200, "null")
		}
		storageRequest(t, h, read, 200, "null")
	}
}

func TestPeerStorageBoundaries(t *testing.T) {
	h := storageHost(t, t.TempDir(), "127.0.0.1:2102", "second")
	origin := "http://" + h.addr
	storageRequest(t, h, `{"key":"identity","value":"original"}`, 200, "null")
	for _, tc := range []struct{ method, addr, origin, token string }{
		{"GET", h.addr, origin, h.token},
		{"POST", "outside.invalid", origin, h.token},
		{"POST", h.addr, "https://outside.invalid", h.token},
		{"POST", h.addr, "", h.token},
		{"POST", h.addr, origin, ""},
		{"POST", h.addr, origin, "first"},
	} {
		req := httptest.NewRequest(tc.method, "http://"+tc.addr+"/peer-storage", strings.NewReader(`{"key":"identity"}`))
		req.Header.Set("Origin", tc.origin)
		req.Header.Set("X-Genie-Session", tc.token)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != 403 || rec.Body.Len() != 0 {
			t.Fatal(tc, rec.Code)
		}
	}
	for _, key := range []string{"", "../chat.db", "identity.json", "p:short", "gh:short", "gh:../identity", "gh:" + strings.Repeat("a", 65), "p:" + strings.Repeat("a", 65), "p:" + strings.Repeat("z", 64)} {
		storageRequest(t, h, `{"key":"`+key+`","value":true}`, 400, "")
	}
	storageRequest(t, h, `{"key":"identity","value":1}{}`, 400, "")
	storageRequest(t, h, `{"key":"identity","value":"`+strings.Repeat("a", maxPeerValue)+`"}`, 413, "")
	storageRequest(t, h, `{"key":"identity"}`, 200, `"original"`)
	if err := h.peers.WriteFile("contacts.json", []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	storageRequest(t, h, `{"key":"contacts"}`, 500, "")
	if runtime.GOOS != "windows" {
		if err := h.peers.Symlink("../chat.db", "p-"+strings.Repeat("a", 64)+".json"); err != nil {
			t.Fatal(err)
		}
		storageRequest(t, h, `{"key":"p:`+strings.Repeat("a", 64)+`"}`, 500, "")
	}
}
