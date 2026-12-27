// The pairing file protects an independent random archive key. SQLite sees
// keyed opaque locators and ciphertext, including encrypted sort metadata.
// A page and its cursor commit together before the phone receives an ACK.
package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"time"

	_ "github.com/mattn/go-sqlite3"
)

type archiveState struct {
	Source, Rev, Epoch                    string
	Next, At, Chats, Messages, Generation int64
	Complete, Append, Reset               bool
}
type archiveHeader struct {
	Chat   archiveChat
	Top    string
	Latest int64
}
type phoneArchive struct {
	db       *sql.DB
	box      cipher.AEAD
	indexKey []byte
	state    archiveState
	writing  bool
	headers  []archiveHeader
	order    threadOrder
}

const archiveSchema = `
CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY, value BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS revisions (tag BLOB PRIMARY KEY) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS pages (n INTEGER PRIMARY KEY, tag BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS chats (c BLOB PRIMARY KEY, gen INTEGER, body BLOB NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS messages (
 c BLOB NOT NULL, k BLOB NOT NULL, gen INTEGER, stamp BLOB NOT NULL, body BLOB NOT NULL,
 PRIMARY KEY(c,k)
) WITHOUT ROWID;`

func (m *mailbox) archiveFile() string {
	return filepath.Join(filepath.Dir(m.file), "phone-history-"+hash(m.state.ArchiveKey)[:32]+".db")
}

func (m *mailbox) closeArchive(remove bool) {
	if m.archive != nil {
		m.archive.db.Close()
		m.archive = nil
	}
	if remove && len(m.state.ArchiveKey) == 32 {
		path := m.archiveFile()
		for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
			_ = os.Remove(path + suffix)
		}
	}
}

func (m *mailbox) openArchive() (*phoneArchive, error) {
	if !m.hasArchive() {
		return nil, errors.New("no history grant")
	}
	if m.archive != nil {
		return m.archive, nil
	}
	block, err := aes.NewCipher(m.state.ArchiveKey)
	if err != nil {
		return nil, err
	}
	box, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	indexKey, err := hkdf.Key(sha256.New, m.state.ArchiveKey, nil, "Genie/Mac/history/index/v1", 32)
	if err != nil {
		return nil, err
	}
	path := m.archiveFile()
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err = f.Close(); err != nil {
		return nil, err
	}
	location := url.URL{Scheme: "file", Path: path, RawQuery: "_busy_timeout=2000&_journal_mode=WAL&_synchronous=FULL"}
	db, err := sql.Open("sqlite3", location.String())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if _, err = db.Exec(archiveSchema); err != nil {
		db.Close()
		return nil, err
	}
	a := &phoneArchive{db: db, box: box, indexKey: indexKey}
	var raw []byte
	err = db.QueryRow("SELECT value FROM meta WHERE id=1").Scan(&raw)
	if err == nil {
		err = a.decode("state", raw, &a.state)
	} else if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	if err != nil {
		db.Close()
		return nil, err
	}
	m.archive = a
	return a, nil
}

func (a *phoneArchive) tag(domain string, raw []byte) []byte {
	mac := hmac.New(sha256.New, a.indexKey)
	mac.Write([]byte(domain))
	mac.Write(raw)
	return mac.Sum(nil)
}
func (a *phoneArchive) encode(context string, v any) []byte {
	// Only statically typed records without floats or user-defined marshalers.
	raw, _ := json.Marshal(v)
	return a.box.Seal(nil, nil, raw, []byte(context))
}
func (a *phoneArchive) decode(context string, raw []byte, v any) error {
	data, err := a.box.Open(nil, nil, raw, []byte(context))
	if err != nil {
		return err
	}
	return json.Unmarshal(data, v)
}

// New revisions can be an explicit privacy reset, a delta on a completed
// base, or a replacement which drops unseen rows on its last page.
func (a *phoneArchive) ingest(page *archivePage, raw []byte) int {
	tag := a.tag("page", raw)
	s := a.state
	fresh := page.Revision != s.Source
	if fresh {
		if page.Page != 0 || page.Append && !s.Complete {
			return 409
		}
	} else {
		if page.Page < s.Next {
			var prev []byte
			if err := a.db.QueryRow("SELECT tag FROM pages WHERE n=?", page.Page).Scan(&prev); err != nil {
				return 503
			}
			if bytes.Equal(tag, prev) {
				return 204
			}
			return 409
		}
		if s.Complete || page.Page != s.Next {
			return 409
		}
	}
	tx, err := a.db.Begin()
	if err != nil {
		return 503
	}
	defer tx.Rollback()
	if fresh {
		res, err := tx.Exec("INSERT OR IGNORE INTO revisions VALUES(?)", a.tag("revision", []byte(page.Revision)))
		if err != nil {
			return 503
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return 409
		}
		s.Source, s.Generation, s.Next = page.Revision, s.Generation+1, 0
		s.Reset, s.Append = page.Reset, page.Append
		if !page.Append {
			s.Epoch = snapshotID()
		}
		if _, err = tx.Exec("DELETE FROM pages"); err != nil {
			return 503
		}
		if page.Reset {
			if _, err = tx.Exec("DELETE FROM messages; DELETE FROM chats"); err != nil {
				return 503
			}
			s.Chats, s.Messages = 0, 0
		}
	}
	for _, chat := range page.Chats {
		if err = a.store(tx, &s, chat); err != nil {
			return 503
		}
	}
	if page.Last && !s.Append && !s.Reset {
		for table, count := range map[string]*int64{"chats": &s.Chats, "messages": &s.Messages} {
			res, err := tx.Exec("DELETE FROM "+table+" WHERE gen<>?", s.Generation)
			if err != nil {
				return 503
			}
			n, _ := res.RowsAffected()
			*count -= n
		}
	}
	s.Rev, s.Next, s.Complete, s.At = snapshotID(), page.Page+1, page.Last, time.Now().UnixMilli()
	if _, err = tx.Exec("INSERT INTO pages VALUES(?,?)", page.Page, tag); err != nil {
		return 503
	}
	if _, err = tx.Exec("INSERT OR REPLACE INTO meta VALUES(1,?)", a.encode("state", s)); err != nil {
		return 503
	}
	if tx.Commit() != nil {
		return 503
	}
	a.state = s
	a.headers = nil
	a.order = threadOrder{}
	return 204
}

func (a *phoneArchive) store(tx *sql.Tx, s *archiveState, chat archiveChat) error {
	c := a.tag("chat", []byte(chat.ID))
	var previous []byte
	var gen int64
	var h archiveHeader
	err := tx.QueryRow("SELECT gen,body FROM chats WHERE c=?", c).Scan(&gen, &previous)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		s.Chats++
	case err != nil:
		return err
	case gen == s.Generation || s.Append:
		if err = a.decode("chat"+string(c), previous, &h); err != nil {
			return err
		}
	}
	messages := chat.Messages
	chat.Messages = nil
	chat.At = max(chat.At, h.Chat.At)
	for _, msg := range messages {
		k := a.tag("message"+string(c), []byte(msg.ID))
		ctx := string(c) + string(k)
		stamp := a.encode("stamp"+ctx, postIndex{ID: msg.ID, At: msg.At})
		body := a.encode("message"+ctx, msg)
		result, err := tx.Exec("INSERT OR IGNORE INTO messages VALUES(?,?,?,?,?)", c, k, s.Generation, stamp, body)
		if err != nil {
			return err
		}
		if n, _ := result.RowsAffected(); n > 0 {
			s.Messages++
		} else if _, err = tx.Exec("UPDATE messages SET gen=?,stamp=?,body=? WHERE c=? AND k=?", s.Generation, stamp, body, c, k); err != nil {
			return err
		}
		if msg.At > h.Latest || msg.At == h.Latest && msg.ID > h.Top {
			h.Top, h.Latest = msg.ID, msg.At
		}
	}
	chat.At = max(chat.At, h.Latest)
	h.Chat = chat
	_, err = tx.Exec("INSERT OR REPLACE INTO chats VALUES(?,?,?)", c, s.Generation, a.encode("chat"+string(c), h))
	return err
}
