package organization

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	modelPromptLimit = 64 << 10
	modelReplyLimit  = 256 << 10
	modelHeaderLimit = 16 << 10
	modelTimeLimit   = 30 * time.Second
)

var errModelUnavailable = errors.New("model unavailable")

// invoke accepts a policy-selected provider. The caller authorizes the operation
// before passing it here. Never return model server diagnostics or local paths.
func invoke(ctx context.Context, p Provider, text string) (string, error) {
	if ctx.Err() != nil || len(p.Socket) > 100 || strings.IndexByte(p.Socket, 0) >= 0 ||
		!filepath.IsAbs(p.Socket) || filepath.Clean(p.Socket) != p.Socket ||
		len(p.Model) > 128 || strings.TrimSpace(p.Model) == "" || !utf8.ValidString(p.Model) ||
		len(text) > modelPromptLimit || strings.TrimSpace(text) == "" || !utf8.ValidString(text) {
		return "", errModelUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, modelTimeLimit)
	defer cancel()
	payload, err := json.Marshal(map[string]any{
		"model":    p.Model,
		"stream":   false,
		"messages": []map[string]string{{"role": "user", "content": text}},
	})
	if err != nil {
		return "", errModelUnavailable
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://localhost/v1/chat/completions", bytes.NewReader(payload))
	if err != nil {
		return "", errModelUnavailable
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	// A single RoundTrip cannot follow redirects. No proxy, DNS resolution,
	// shared connections between roots, or fallback to another model.
	transport := &http.Transport{
		DialContext: func(_ context.Context, _, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "unix", p.Socket)
		},
		DisableKeepAlives:      true,
		DisableCompression:     true,
		MaxResponseHeaderBytes: modelHeaderLimit,
	}
	resp, err := transport.RoundTrip(req)
	if err != nil {
		return "", errModelUnavailable
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK || resp.ContentLength > modelReplyLimit {
		return "", errModelUnavailable
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, modelReplyLimit+1))
	if err != nil || len(data) > modelReplyLimit || !utf8.Valid(data) || ctx.Err() != nil {
		return "", errModelUnavailable
	}
	var out struct {
		Error   *json.RawMessage
		Choices []struct {
			Message struct {
				Role         string
				Content      string
				ToolCalls    []json.RawMessage `json:"tool_calls"`
				FunctionCall *json.RawMessage  `json:"function_call"`
			}
		}
	}
	if json.Unmarshal(data, &out) != nil || out.Error != nil || len(out.Choices) != 1 {
		return "", errModelUnavailable
	}
	m := out.Choices[0].Message
	if (m.Role != "" && m.Role != "assistant") || strings.TrimSpace(m.Content) == "" || len(m.ToolCalls) != 0 || m.FunctionCall != nil {
		return "", errModelUnavailable
	}
	return m.Content, nil
}
