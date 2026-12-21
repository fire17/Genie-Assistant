//go:build !js

package whatsapp

import (
	"database/sql"
	"os"
	"path/filepath"

	wa "github.com/polymorfa/hypermeow"
)

// PairPhone validates the browser identity separately from the Android QR type.
const phoneClientType = wa.PairClientChrome
const phoneClientDisplay = "Chrome (Linux)"

func openChatDatabase(dir string) (*sql.DB, error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	dsn := "?_foreign_keys=on&_busy_timeout=5000&_journal_mode=WAL&_synchronous=NORMAL"
	return sql.Open("sqlite3", filepath.Join(dir, "chat.db")+dsn)
}

func wipeChatDatabase(dir string) error {
	for _, ext := range []string{"", "-shm", "-wal", "-journal"} {
		if err := os.Remove(filepath.Join(dir, "chat.db") + ext); err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	return nil
}
