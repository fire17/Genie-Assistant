package main

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"regexp"
	"strings"
)

// The launch port is ephemeral. Keep peer data in a separate root from the
// WhatsApp database and from files served to unauthenticated browsers.
func openPeerStorage(data string) (*os.Root, error) {
	if err := os.MkdirAll(data, 0700); err != nil {
		return nil, err
	}
	parent, err := os.OpenRoot(data)
	if err != nil {
		return nil, err
	}
	defer parent.Close()
	const dir = "chat-peers"
	if err := parent.Mkdir(dir, 0700); err != nil && !errors.Is(err, os.ErrExist) {
		return nil, err
	}
	if info, err := parent.Lstat(dir); err != nil || !info.IsDir() {
		return nil, os.ErrInvalid
	}
	return parent.OpenRoot(dir)
}

const maxPeerValue = 8 << 20

var peerItemKey = regexp.MustCompile(`^(identity|contacts|(p|gh):[a-f0-9]{64})$`)

func (h *host) peerStorage(w http.ResponseWriter, r *http.Request) {
	if h.peers == nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPeerValue+256))
	if err != nil {
		w.WriteHeader(http.StatusRequestEntityTooLarge)
		return
	}
	var req struct {
		Key   string
		Value json.RawMessage
	}
	if json.Unmarshal(body, &req) != nil || !peerItemKey.MatchString(req.Key) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if len(req.Value) > maxPeerValue {
		w.WriteHeader(http.StatusRequestEntityTooLarge)
		return
	}
	// Use portable filenames even on Windows.
	name := strings.Replace(req.Key, ":", "-", 1) + ".json"
	result := []byte("null")
	switch string(req.Value) {
	case "":
		result, err = readPeerItem(h.peers, name)
	case "null":
		err = h.peers.Remove(name)
		if errors.Is(err, os.ErrNotExist) {
			err = nil
		}
	default:
		err = writePeerItem(h.peers, name, req.Value)
	}
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write(result)
}

func readPeerItem(root *os.Root, name string) ([]byte, error) {
	info, err := root.Lstat(name)
	if errors.Is(err, os.ErrNotExist) {
		return []byte("null"), nil
	}
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxPeerValue {
		return nil, os.ErrInvalid
	}
	value, err := root.ReadFile(name)
	if err != nil || !json.Valid(value) {
		return nil, os.ErrInvalid
	}
	return value, nil
}

func writePeerItem(root *os.Root, name string, value []byte) error {
	tmp := ".save-" + rand.Text()
	f, err := root.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer root.Remove(tmp)
	if _, err = f.Write(value); err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return root.Rename(tmp, name)
}
