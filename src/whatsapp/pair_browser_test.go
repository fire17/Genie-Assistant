package whatsapp

import (
	"testing"

	wa "github.com/polymorfa/hypermeow"
)

func TestBrowserPairClient(t *testing.T) {
	for _, tc := range []struct {
		ua      string
		client  wa.PairClientType
		display string
	}{
		{"(iPhone; CPU iPhone OS like Mac OS X) AppleWebKit/1 Mobile/1", wa.PairClientSafari, "Safari (iOS)"},
		{"(Macintosh; Intel Mac OS X) AppleWebKit/1 Mobile/1 Safari/1", wa.PairClientSafari, "Safari (iOS)"},
		{"(iPhone) AppleWebKit/1 CriOS/1 Mobile/1 Safari/1", wa.PairClientChrome, "Chrome (iOS)"},
		{"(iPad) AppleWebKit/1 FxiOS/1 Mobile/1 Safari/1", wa.PairClientFirefox, "Firefox (iOS)"},
		{"(Macintosh; Intel Mac OS X) AppleWebKit/1 Safari/1", wa.PairClientSafari, "Safari (Mac OS)"},
		{"(Linux; Android) AppleWebKit/1 Chrome/1 Mobile Safari/1", wa.PairClientChrome, "Chrome (Android)"},
		{"(Windows NT) AppleWebKit/1 Chrome/1 Safari/1 Edg/1", wa.PairClientEdge, "Edge (Windows)"},
		{"(X11; Linux) Firefox/1", wa.PairClientFirefox, "Firefox (Linux)"},
		{"unrecognized", wa.PairClientOtherWebClient, "Genie (Unknown)"},
	} {
		if client, display := browserClient(tc.ua); client != tc.client || display != tc.display {
			t.Errorf("wanted %s/%s, got %s/%s", tc.client, tc.display, client, display)
		}
	}
}
