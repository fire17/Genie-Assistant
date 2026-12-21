package whatsapp

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"encoding/base64"
	"encoding/json"
	"io"
	"regexp"
	"strings"
	"time"

	wa "github.com/polymorfa/hypermeow"
	waBinary "github.com/polymorfa/hypermeow/binary"
)

type browserPushClient interface {
	GetServerPushNotificationConfig(context.Context) (*waBinary.Node, error)
	RegisterForPushNotifications(context.Context, wa.PushConfig) error
}

var browserPushURL = regexp.MustCompile(`^https://(web\.push\.apple\.com/|fcm\.googleapis\.com/fcm/send/|updates\.push\.services\.mozilla\.com/wpush/v2/)([A-Za-z0-9_:=.+/-]{16,})$`)

// These objects cross a JS boundary. Do not merge duplicate or case-folded
// fields, or forward arbitrary options from the host into the provider.
func pushFields(data []byte) map[string]json.RawMessage {
	dec := json.NewDecoder(bytes.NewReader(data))
	if t, err := dec.Token(); err != nil || t != json.Delim('{') {
		return nil
	}
	fields := make(map[string]json.RawMessage)
	for dec.More() {
		t, err := dec.Token()
		key, ok := t.(string)
		var value json.RawMessage
		if err != nil || !ok || fields[key] != nil || dec.Decode(&value) != nil {
			return nil
		}
		fields[key] = value
	}
	if t, err := dec.Token(); err != nil || t != json.Delim('}') {
		return nil
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil
	}
	return fields
}

func pushString(data json.RawMessage) string {
	var v string
	if json.Unmarshal(data, &v) != nil {
		return ""
	}
	return v
}

func pushBytes(text string, size int) []byte {
	data, err := base64.RawURLEncoding.Strict().DecodeString(text)
	if err != nil || len(data) != size || base64.RawURLEncoding.EncodeToString(data) != text {
		return nil
	}
	return data
}

func browserPushConfig(raw json.RawMessage) *wa.WebPushConfig {
	fields := pushFields(raw)
	if exp, ok := fields["expirationTime"]; ok {
		var ms int64
		if string(exp) != "null" && (json.Unmarshal(exp, &ms) != nil || ms <= time.Now().UnixMilli()) {
			return nil
		}
		delete(fields, "expirationTime")
	}
	endpoint := pushString(fields["endpoint"])
	keys := pushFields(fields["keys"])
	matches := browserPushURL.FindStringSubmatch(endpoint)
	if len(fields) != 2 || len(keys) != 2 || matches == nil || len(matches[2]) > 2048 ||
		strings.Contains(endpoint, "/.") || strings.Contains(endpoint[8:], "//") {
		return nil
	}
	auth := pushBytes(pushString(keys["auth"]), 16)
	p256dh := pushBytes(pushString(keys["p256dh"]), 65)
	if _, err := ecdh.P256().NewPublicKey(p256dh); err != nil || auth == nil {
		return nil
	}
	return &wa.WebPushConfig{Endpoint: endpoint, Auth: auth, P256DH: p256dh}
}

// The authenticated server settings supply the application server key. This
// is a separate public key from the browser's subscription encryption key.
func browserPushKey(reply *waBinary.Node) string {
	if reply == nil || reply.Tag != "iq" || reply.Attrs["type"] != "result" {
		return ""
	}
	settings := reply.GetChildrenByTag("settings")
	if len(settings) != 1 {
		return ""
	}
	text, ok := settings[0].Attrs["webserverkey"].(string)
	if !ok || (len(text) != 87 && len(text) != 88) {
		return ""
	}
	for _, format := range []*base64.Encoding{base64.RawURLEncoding, base64.URLEncoding, base64.StdEncoding, base64.RawStdEncoding} {
		data, err := format.Strict().DecodeString(text)
		if err != nil || format.EncodeToString(data) != text {
			continue
		}
		if _, err = ecdh.P256().NewPublicKey(data); err == nil {
			return base64.RawURLEncoding.EncodeToString(data)
		}
	}
	return ""
}

// BrowserPush never starts a session or stores a subscription. Recheck the
// same account and live server key on registration, even after a cached probe.
func (e *Engine) BrowserPush(data []byte) []byte {
	const unavailable = `{"error":"unavailable"}`
	s := e.current.Load()
	if s == nil || s.ctx == nil || s.client == nil || len(data) > 4096 ||
		!s.client.IsLoggedIn() || !s.client.IsConnected() {
		return []byte(unavailable)
	}
	result := e.browserPush(s, s.client, data)
	if result == nil {
		return []byte(unavailable)
	}
	out, _ := json.Marshal(result)
	return out
}

func (e *Engine) browserPush(s *session, client browserPushClient, data []byte) object {
	params := pushFields(data)
	account, op := pushString(params["account"]), pushString(params["op"])
	var cfg *wa.WebPushConfig
	var expected string
	switch op {
	case "browserPushKey":
		if len(params) != 2 {
			return nil
		}
	case "browserPushRegister":
		expected = pushString(params["key"])
		cfg = browserPushConfig(params["value"])
		if len(params) != 4 || cfg == nil || len(expected) != 87 {
			return nil
		}
	default:
		return nil
	}
	ctx, cancel := context.WithTimeout(s.ctx, 10*time.Second)
	defer cancel()
	active := func() bool {
		s.mu.Lock()
		defer s.mu.Unlock()
		current, _ := s.friendAccount()
		return ctx.Err() == nil && e.current.Load() == s && s.phase == "online" &&
			current != "" && current == account
	}
	if !active() {
		return nil
	}
	reply, err := client.GetServerPushNotificationConfig(ctx)
	if err != nil {
		return nil
	}
	key := browserPushKey(reply)
	if key == "" || !active() {
		return nil
	}
	if cfg == nil {
		return object{"key": key}
	}
	if expected != key || client.RegisterForPushNotifications(ctx, cfg) != nil || !active() {
		return nil
	}
	return object{"ok": true}
}
