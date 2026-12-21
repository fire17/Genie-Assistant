//go:build js && wasm

package whatsapp

import (
	"database/sql"
	"errors"
	"strings"
	"syscall/js"

	wa "github.com/polymorfa/hypermeow"
)

// The browser adapter registers a SQLite driver backed by origin-private storage.
// The same migrations and sqlstore dialect run on every platform.
func openChatDatabase(string) (*sql.DB, error) {
	return sql.Open("genie-opfs", "chat.db")
}

func wipeChatDatabase(string) error {
	if !js.Global().Get("genieStore").Call("wipe").Bool() {
		return errors.New("could not erase local database")
	}
	return nil
}

var phoneClientType, phoneClientDisplay = browserClient()

func browserClient() (wa.PairClientType, string) {
	ua := js.Global().Get("navigator").Get("userAgent").String()
	switch {
	case strings.Contains(ua, "Edg/"):
		return wa.PairClientEdge, "Edge (Web)"
	case strings.Contains(ua, "Chrome/") || strings.Contains(ua, "CriOS/"):
		return wa.PairClientChrome, "Chrome (Web)"
	case strings.Contains(ua, "Firefox/") || strings.Contains(ua, "FxiOS/"):
		return wa.PairClientFirefox, "Firefox (Web)"
	case strings.Contains(ua, "Safari/") || strings.Contains(ua, "AppleWebKit/"):
		return wa.PairClientSafari, "Safari (Web)"
	default:
		return wa.PairClientOtherWebClient, "Genie (Web)"
	}
}
