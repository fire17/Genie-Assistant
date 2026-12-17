package main

import (
	wa "genie/whatsapp"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLocalOnly(t *testing.T) {
	h := &host{engine: wa.Open(t.TempDir()), addr: "127.0.0.1:3210", token: "test-session"}
	defer h.engine.Close()
	for _, test := range []struct {
		addr, origin, key string
		status            int
	}{
		{h.addr, "http://" + h.addr, h.token, 200},
		{h.addr, "https://outside.invalid", h.token, 403},
		{"other.invalid", "http://" + h.addr, h.token, 403},
		{h.addr, "http://" + h.addr, "", 403},
		{h.addr, "", h.token, 403},
	} {
		req := httptest.NewRequest(http.MethodPost, "http://"+test.addr+"/request", strings.NewReader("{\"op\":\"state\"}"))
		req.Header.Set("Origin", test.origin)
		req.Header.Set("X-Genie-Session", test.key)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != test.status {
			t.Fatal(test, rec.Code)
		}
		if rec.Code == 200 && !strings.Contains(rec.Body.String(), "idle") {
			t.Fatal(rec.Body.String())
		}
	}
}
