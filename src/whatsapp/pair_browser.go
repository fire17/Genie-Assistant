package whatsapp

import (
	"strings"

	wa "github.com/polymorfa/hypermeow"
)

// Phone-code registration validates Browser (OS) independently of the QR
// handshake. Report only the browser family and OS, never the raw user agent.
// Home Screen WebKit can omit Safari/ and iPad can identify as Macintosh.
func browserClient(ua string) (wa.PairClientType, string) {
	has := func(token string) bool { return strings.Contains(ua, token) }
	os := "Unknown"
	switch {
	case has("iPhone"), has("iPad"), has("iPod"), has("Macintosh") && has("Mobile/"):
		os = "iOS"
	case has("Android"):
		os = "Android"
	case has("Mac OS X"), has("Macintosh"):
		os = "Mac OS"
	case has("Windows"):
		os = "Windows"
	case has("CrOS"):
		os = "Chrome OS"
	case has("Linux"):
		os = "Linux"
	}

	client, name := wa.PairClientOtherWebClient, "Genie"
	switch {
	case has("Edg/"), has("EdgiOS/"), has("EdgA/"):
		client, name = wa.PairClientEdge, "Edge"
	case has("OPR/"):
		client, name = wa.PairClientOpera, "Opera"
	case has("Chrome/"), has("CriOS/"):
		client, name = wa.PairClientChrome, "Chrome"
	case has("Firefox/"), has("FxiOS/"):
		client, name = wa.PairClientFirefox, "Firefox"
	case has("Safari/"), has("AppleWebKit/"):
		client, name = wa.PairClientSafari, "Safari"
	}
	return client, name + " (" + os + ")"
}
