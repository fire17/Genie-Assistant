//go:build js && wasm

package whatsapp

import (
	"database/sql"
	"errors"
	"syscall/js"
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

var phoneClientType, phoneClientDisplay = browserClient(js.Global().Get("navigator").Get("userAgent").String())
