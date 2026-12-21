package organization

import (
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// Keep the socket path below the macOS limit even for long subtest names.
func stubModel(t *testing.T, handler http.HandlerFunc) Provider {
	t.Helper()
	dir, err := os.MkdirTemp("/tmp", "model-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(dir) })
	path := filepath.Join(dir, "model.sock")
	ln, err := net.Listen("unix", path)
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: handler}
	done := make(chan error, 1)
	go func() { done <- server.Serve(ln) }()
	t.Cleanup(func() {
		server.Close()
		if err := <-done; err != http.ErrServerClosed {
			t.Errorf("server: %v", err)
		}
	})
	return Provider{Kind: "local", Model: "test/model", Socket: path}
}

const modelOK = `{"choices":[{"message":{"role":"assistant","content":"ok"}}]}`

func TestInvokeSendsOnlyOneUserTurnToPinnedSocket(t *testing.T) {
	const prompt = "שלום 👋\n\"model\":\"other\""
	var calls atomic.Int32
	p := stubModel(t, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.Method != "POST" || r.URL.RequestURI() != "/v1/chat/completions" ||
			r.Header.Get("Content-Type") != "application/json" || r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
			t.Error("unexpected HTTP request")
		}
		want := map[string]any{"model": "test/model", "stream": false, "messages": []any{map[string]any{"role": "user", "content": prompt}}}
		var got map[string]any
		if json.NewDecoder(r.Body).Decode(&got) != nil || !reflect.DeepEqual(got, want) {
			t.Error("unexpected payload")
		}
		io.WriteString(w, modelOK)
	})
	if reply, err := invoke(t.Context(), p, prompt); err != nil || reply != "ok" || calls.Load() != 1 {
		t.Fatalf("reply=%q err=%v calls=%d", reply, err, calls.Load())
	}
}

func TestInvokeRejectsWithoutDialing(t *testing.T) {
	var calls atomic.Int32
	p := stubModel(t, func(http.ResponseWriter, *http.Request) { calls.Add(1) })
	for _, prompt := range []string{" ", "\xff", strings.Repeat("a", modelPromptLimit+1)} {
		if reply, err := invoke(t.Context(), p, prompt); err != errModelUnavailable || reply != "" {
			t.Fatal("accepted invalid prompt")
		}
	}
	for _, socket := range []string{"https://example.invalid", "relative.sock", p.Socket + "\x00alias", p.Socket + ".missing"} {
		p.Socket = socket
		if reply, err := invoke(t.Context(), p, "test"); err != errModelUnavailable || reply != "" {
			t.Fatal("invalid or missing socket exposed diagnostics or triggered fallback")
		}
	}
	if calls.Load() != 0 {
		t.Fatal("invalid input reached model")
	}
}

func TestInvokeIsolatesSocketsWithSameModelName(t *testing.T) {
	// The HTTP origin and model names are identical in both deployments.
	// The selected Unix socket is the only routing information.
	for _, marker := range []string{"north", "south"} {
		t.Run(marker, func(t *testing.T) {
			t.Parallel()
			p := stubModel(t, func(w http.ResponseWriter, r *http.Request) {
				body, err := io.ReadAll(r.Body)
				if err != nil || !strings.Contains(string(body), marker) {
					t.Error("wrong workspace reached model")
				}
				io.WriteString(w, strings.Replace(modelOK, "ok", marker, 1))
			})
			for i := 0; i < 3; i++ {
				if reply, err := invoke(t.Context(), p, marker); err != nil || reply != marker {
					t.Fatal("workspace response mismatch")
				}
			}
		})
	}
}

func TestInvokeRejectsModelFailuresWithoutRetry(t *testing.T) {
	for _, tc := range []struct {
		name   string
		status int
		body   string
	}{
		{"redirect", 307, modelOK},
		{"unavailable", 503, "private model diagnostics"},
		{"oversized headers", 200, modelOK},
		{"oversized chunked body", 200, modelOK + strings.Repeat(" ", modelReplyLimit)},
		{"trailing", 200, modelOK + "{}"},
		{"invalid UTF-8", 200, strings.Replace(modelOK, "ok", "\xff", 1)},
		{"error", 200, `{"error":"private","choices":[{"message":{"content":"ignore"}}]}`},
		{"empty", 200, `{"choices":[]}`},
		{"tool", 200, `{"choices":[{"message":{"content":"ignore","tool_calls":[{}]}}]}`},
		{"function", 200, `{"choices":[{"message":{"content":"ignore","function_call":{}}}]}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var calls atomic.Int32
			p := stubModel(t, func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				if tc.status == 307 {
					w.Header().Set("Location", "/other")
				}
				if tc.name == "oversized headers" {
					w.Header().Set("X-Large", strings.Repeat("a", modelHeaderLimit+1))
				}
				w.WriteHeader(tc.status)
				w.(http.Flusher).Flush()
				io.WriteString(w, tc.body)
			})
			if reply, err := invoke(t.Context(), p, "test"); err != errModelUnavailable || reply != "" || calls.Load() != 1 {
				t.Fatalf("unexpected response or retry, calls=%d", calls.Load())
			}
		})
	}
}

func TestInvokeCancelsStalledModel(t *testing.T) {
	for _, mode := range []string{"cancel", "deadline"} {
		t.Run(mode, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 500*time.Millisecond)
			defer cancel()
			closed := make(chan struct{})
			p := stubModel(t, func(w http.ResponseWriter, r *http.Request) {
				io.Copy(io.Discard, r.Body)
				w.WriteHeader(200)
				w.(http.Flusher).Flush()
				if mode == "cancel" {
					cancel()
				}
				<-r.Context().Done()
				close(closed)
			})
			if reply, err := invoke(ctx, p, "test"); err != errModelUnavailable || reply != "" || ctx.Err() == nil {
				t.Fatal("stalled model did not stop on cancellation")
			}
			select {
			case <-closed:
			case <-time.After(2 * time.Second):
				t.Fatal("model connection remained open")
			}
		})
	}
}
