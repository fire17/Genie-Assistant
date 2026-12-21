package whatsapp

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	wa "github.com/polymorfa/hypermeow"
	waBinary "github.com/polymorfa/hypermeow/binary"
	"github.com/polymorfa/hypermeow/store"
	"github.com/polymorfa/hypermeow/types"
)

type pushFixture struct {
	config                     *waBinary.Node
	lookups                    int
	registered                 *wa.WebPushConfig
	lookupErr, registerErr     error
	afterLookup, afterRegister func()
}

func (f *pushFixture) GetServerPushNotificationConfig(ctx context.Context) (*waBinary.Node, error) {
	f.lookups++
	if f.afterLookup != nil {
		f.afterLookup()
	}
	return f.config, f.lookupErr
}
func (f *pushFixture) RegisterForPushNotifications(ctx context.Context, config wa.PushConfig) error {
	f.registered = config.(*wa.WebPushConfig)
	if f.afterRegister != nil {
		f.afterRegister()
	}
	return f.registerErr
}

func pushPublic(t *testing.T) []byte {
	t.Helper()
	key, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return key.PublicKey().Bytes()
}

func pushSettings(key any) *waBinary.Node {
	return &waBinary.Node{Tag: "iq", Attrs: waBinary.Attrs{"type": "result"}, Content: []waBinary.Node{
		{Tag: "settings", Attrs: waBinary.Attrs{"webserverkey": key}},
	}}
}

func TestBrowserPushServerKey(t *testing.T) {
	key := pushPublic(t)
	want := base64.RawURLEncoding.EncodeToString(key)
	for _, format := range []*base64.Encoding{base64.StdEncoding, base64.URLEncoding, base64.RawStdEncoding, base64.RawURLEncoding} {
		if browserPushKey(pushSettings(format.EncodeToString(key))) != want {
			t.Fatal("key encoding")
		}
	}
	duplicate := pushSettings(want)
	duplicate.Content = append(duplicate.GetChildren(), duplicate.GetChildren()...)
	wrong := pushSettings(want)
	wrong.Attrs["type"] = "error"
	bad := base64.RawURLEncoding.EncodeToString(append([]byte{4}, make([]byte, 64)...))
	for _, row := range []*waBinary.Node{nil, {}, pushSettings(""), pushSettings(bad), pushSettings(1), pushSettings(want + "\n"), duplicate, wrong} {
		if browserPushKey(row) != "" {
			t.Fatal("accepted invalid or ambiguous server key")
		}
	}
}

func TestBrowserPush(t *testing.T) {
	eng := Open(t.TempDir())
	if string(eng.BrowserPush([]byte(`{"op":"browserPushKey"}`))) != `{"error":"unavailable"}` || eng.current.Load() != nil {
		t.Fatal("must not start a link")
	}
	self := types.NewJID("101", types.DefaultUserServer)
	s := &session{client: &wa.Client{Store: &store.Device{ID: &self}}, ctx: t.Context(), linked: true, phase: "online"}
	eng.current.Store(s)
	account := friendHash(self)
	key := base64.RawURLEncoding.EncodeToString(pushPublic(t))
	point := pushPublic(t)
	auth := bytes.Repeat([]byte{3}, 16)
	const endpoint = "https://web.push.apple.com/test_subscription_123"
	encode := func(v any) string {
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	probe := encode(object{"op": "browserPushKey", "account": account})
	register := encode(object{"op": "browserPushRegister", "account": account, "key": key,
		"value": object{"endpoint": endpoint, "expirationTime": nil, "keys": object{
			"auth": base64.RawURLEncoding.EncodeToString(auth), "p256dh": base64.RawURLEncoding.EncodeToString(point)}}})
	f := &pushFixture{config: pushSettings(key)}
	if got := eng.browserPush(s, f, []byte(probe)); len(got) != 1 || got["key"] != key || f.registered != nil {
		t.Fatal("probe failed")
	}
	if got := eng.browserPush(s, f, []byte(register)); len(got) != 1 || got["ok"] != true || f.lookups != 2 ||
		f.registered == nil || f.registered.Endpoint != endpoint || !bytes.Equal(f.registered.Auth, auth) || !bytes.Equal(f.registered.P256DH, point) {
		t.Fatal("wrong registration")
	}
	for _, pair := range [][2]string{
		{account, "stale"}, {`"account":`, `"extra":true,"account":`}, {`"op":`, `"op":"browserPushRegister","op":`},
		{`"auth":`, `"auth":"duplicate","auth":`}, {`"auth":`, `"AUTH":`}, {"null", "1"},
		{base64.RawURLEncoding.EncodeToString(auth), "bad"}, {base64.RawURLEncoding.EncodeToString(point), strings.Repeat("A", 87)},
		{"apple.com/", "apple.com.evil.invalid/"}, {"apple.com/", "apple.com@evil.invalid/"}, {"apple.com/", "apple.com:443/"},
		{"https:", "http:"}, {"apple.com/", "apple.com/../"}, {endpoint, endpoint + "?x"}, {endpoint, endpoint + "#x"},
	} {
		bad := strings.Replace(register, pair[0], pair[1], 1)
		f := &pushFixture{config: pushSettings(key)}
		if bad == register || eng.browserPush(s, f, []byte(bad)) != nil || f.lookups != 0 || f.registered != nil {
			t.Fatal("invalid subscription reached provider")
		}
	}
	for _, f := range []*pushFixture{
		{config: pushSettings(key), lookupErr: errors.New("lookup")},
		{config: pushSettings(base64.RawURLEncoding.EncodeToString(pushPublic(t)))},
		{config: pushSettings(key), afterLookup: func() { eng.current.Store(nil) }},
		{config: pushSettings(key), afterLookup: func() { s.linked = false }},
		{config: pushSettings(key), afterLookup: func() { s.phase = "offline" }},
		{config: pushSettings(key), registerErr: errors.New("server denied")},
		{config: pushSettings(key), afterRegister: func() { eng.current.Store(nil) }},
	} {
		s.linked, s.phase = true, "online"
		eng.current.Store(s)
		if got := eng.browserPush(s, f, []byte(register)); got != nil || (f.registerErr == nil && f.afterRegister == nil && f.registered != nil) {
			t.Fatal("failed or stale registration was accepted")
		}
	}
}
