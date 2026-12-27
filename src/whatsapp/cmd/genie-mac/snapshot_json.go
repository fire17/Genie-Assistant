package main

import (
	"bytes"
	"encoding/json"
	"io"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// The local reader receives the original bytes, so require exact keys, types
// and bounds. Struct decoding can silently merge duplicate or mixed-case keys.
type snapshotJSON struct{ *json.Decoder }

func validSnapshotEncoding(raw []byte) bool {
	return len(raw) <= maxSnapshot && utf8.Valid(raw) && validSurrogates(raw)
}
func parseSnapshot(raw []byte) (string, bool) {
	if !validSnapshotEncoding(raw) {
		return "", false
	}
	s := snapshotJSON{json.NewDecoder(bytes.NewReader(raw))}
	s.UseNumber()
	var grant string
	ok := s.object(3, "", func(key string) bool {
		switch key {
		case "v":
			return s.next() == json.Number("1")
		case "grant":
			grant, _ = s.next().(string)
			return deviceID.MatchString(grant)
		case "chats":
			return s.list(200, s.chat)
		}
		return false
	})
	if !ok {
		return "", false
	}
	_, err := s.Token()
	return grant, err == io.EOF
}

// Go substitutes U+FFFD for isolated UTF-16 escapes that Swift rejects.
// Preserve legitimate replacement characters and escaped backslashes.
func validSurrogates(raw []byte) bool {
	high := false
	for len(raw) > 0 {
		i := bytes.IndexByte(raw, '\\')
		if i < 0 || i+1 == len(raw) {
			break
		}
		if high && i != 0 {
			return false
		}
		raw = raw[i+1:]
		if raw[0] != 'u' {
			if high {
				return false
			}
			raw = raw[1:]
			continue
		}
		if len(raw) < 5 {
			return false
		}
		u, err := strconv.ParseUint(string(raw[1:5]), 16, 16)
		if err != nil || high != (0xdc00 <= u && u <= 0xdfff) {
			return false
		}
		high = 0xd800 <= u && u <= 0xdbff
		raw = raw[5:]
	}
	return !high
}

func (s snapshotJSON) next() any {
	token, err := s.Token()
	if err != nil {
		return nil
	}
	return token
}

func (s snapshotJSON) object(required int, optional string, field func(string) bool) bool {
	if s.next() != json.Delim('{') {
		return false
	}
	seen := make(map[string]bool, required)
	for s.More() {
		key, ok := s.next().(string)
		if !ok || seen[key] || !field(key) {
			return false
		}
		seen[key] = true
	}
	for _, name := range strings.Fields(optional) {
		delete(seen, name)
	}
	return len(seen) == required && s.next() == json.Delim('}')
}

func (s snapshotJSON) list(limit int, item func(map[string]bool) bool) bool {
	if s.next() != json.Delim('[') {
		return false
	}
	ids := map[string]bool{}
	for s.More() {
		if len(ids) >= limit || !item(ids) {
			return false
		}
	}
	return s.next() == json.Delim(']')
}

func (s snapshotJSON) id(ids map[string]bool) bool {
	id, _ := s.next().(string)
	if len(id) == 0 || len(id) > 160 || strings.IndexFunc(id, func(r rune) bool { return r < 33 || r > 126 }) >= 0 || ids[id] {
		return false
	}
	ids[id] = true
	return true
}

func (s snapshotJSON) text(key string) bool {
	val, ok := s.next().(string)
	body := key == "text"
	if !ok || len(val) > 16384 || !body && len(val) > 1024 || key != "sender" && strings.TrimSpace(val) == "" {
		return false
	}
	for _, r := range val {
		if unicode.IsControl(r) && !(body && (r == '\t' || r == '\r' || r == '\n')) {
			return false
		}
	}
	return true
}

func (s snapshotJSON) integer(max int64) bool {
	token, ok := s.next().(json.Number)
	n, err := token.Int64()
	return ok && err == nil && n >= 0 && n <= max
}

const lastMillis = 253402300799999

func (s snapshotJSON) chat(ids map[string]bool) bool {
	return s.chatFields(ids, false)
}

func (s snapshotJSON) archiveChat(ids map[string]bool) bool {
	return s.chatFields(ids, true)
}

func (s snapshotJSON) chatFields(ids map[string]bool, archive bool) bool {
	return s.object(9, "group preview pinRank isSelf", func(key string) bool {
		switch key {
		case "id":
			return s.id(ids)
		case "source":
			return s.next() == "whatsapp"
		case "name":
			return s.text(key)
		case "at":
			return s.integer(lastMillis)
		case "unread":
			return s.integer(2147483647)
		case "pinned", "archived", "fav":
			_, ok := s.next().(bool)
			return ok
		case "isSelf":
			return archive && s.next() == true
		case "pinRank":
			return archive && s.integer(1<<53-1)
		case "group":
			_, ok := s.next().(bool)
			return archive && ok
		case "preview":
			return archive && s.object(3, "", func(field string) bool {
				switch field {
				case "at":
					return s.integer(lastMillis)
				case "mine":
					_, ok := s.next().(bool)
					return ok
				case "kind":
					kind, _ := s.next().(string)
					return kind == "other" || kind == "photo"
				}
				return false
			})
		case "messages":
			return s.list(100, func(set map[string]bool) bool { return s.message(set, archive) })
		}
		return false
	})
}

func (s snapshotJSON) message(ids map[string]bool, archive bool) bool {
	return s.object(4, "sender order", func(key string) bool {
		switch key {
		case "id":
			return s.id(ids)
		case "at":
			return s.integer(lastMillis)
		case "mine":
			_, ok := s.next().(bool)
			return ok
		case "order":
			return archive && s.integer(2147483647)
		case "text", "sender":
			return s.text(key)
		}
		return false
	})
}
