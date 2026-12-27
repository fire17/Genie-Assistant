// The native endpoint supplies both identities. The peer controls only the
// bounded operation and its bytes. It cannot address the private command pipe.
package main

import (
	"bytes"
	"encoding/hex"
	"fmt"
	"net/http"
	"strings"
)

func validEndpoint(id string) bool {
	if len(id) != 64 || strings.ToLower(id) != id {
		return false
	}
	_, err := hex.DecodeString(id)
	return err == nil
}

type frameReply struct {
	bytes.Buffer
	headers http.Header
	status  int
}

func (f *frameReply) Header() http.Header  { return f.headers }
func (f *frameReply) WriteHeader(code int) { f.status = code }

func (m *mailbox) remote(in input) dict {
	denied := dict{"bytes": []byte("403\n")}
	if !validEndpoint(in.JID) || len(in.Bytes) > maxPhoto || len(in.Text) > 40 {
		return denied
	}
	browser := in.Op == "phone.browserFrame"
	if browser {
		switch in.Text {
		case "request", "confirm", "confirm-v3", "directory", "unlink":
		default:
			return denied
		}
	}
	path, receipt, suffix := strings.Cut(in.Text, " ")
	if suffix != (path == "ack") {
		return denied
	}
	switch path {
	case "ack":
		if len(receipt) != 32 {
			return denied
		}
		if _, err := hex.DecodeString(receipt); err != nil {
			return denied
		}
		fallthrough
	case "pull", "unlink", "request", "options", "snapshot-stop", "snapshot-enable", "archive-progress", "relay-stop", "photo-stop", "media-stop":
		if len(in.Bytes) != 0 {
			return denied
		}
	case "photo-pull", "photo-result", "media-pull", "media-result":
		if len(in.Bytes) > maxPreviewPacket || (path == "photo-pull" || path == "media-pull") && len(in.Bytes) != photoScopeSize {
			return denied
		}
	case "relay-pull", "relay-result":
		if len(in.Bytes) > maxRelayProof {
			return denied
		}
	case "reset-ack":
		if !deviceID.Match(in.Bytes) {
			return denied
		}
	case "directory":
		if len(in.Bytes) > maxReport {
			return denied
		}
	case "offer", "personal":
		if len(in.Bytes) > 256 {
			return denied
		}
	case "confirm-v3":
		if in.Op != "phone.frame" && !browser || len(in.Bytes) < 75 || len(in.Bytes) > 240 {
			return denied
		}
	case "confirm":
		if len(in.Bytes) > 160 {
			return denied
		}
	case "sync", "inbox":
		if len(in.Bytes) > maxSettings {
			return denied
		}
	case "snapshot", "archive":
		if len(in.Bytes) > maxSnapshot {
			return denied
		}
	case "push":
	default:
		return denied
	}
	// Use the same validation, conflict resolution and authorization as LAN.
	// This request is an in-memory value and never passed to an HTTP client.
	req, err := http.NewRequest("POST", "https://device.invalid/"+path, bytes.NewReader(in.Bytes))
	if err != nil {
		return denied
	}
	if suffix {
		req.Header.Set("X-Genie-Photo", receipt)
	}
	res := frameReply{headers: make(http.Header), status: 200}
	m.mu.Lock()
	defer m.mu.Unlock()
	if !m.state.Internet || m.state.Address != in.ID || in.ID == in.JID {
		return denied
	}
	peer := hash([]byte(in.JID))
	if path == "confirm-v3" {
		if !m.confirmQuick(peer, in.Bytes, browser) {
			return denied
		}
		return dict{"bytes": []byte("200\nlinked")}
	}
	m.exchange(&res, req, peer, browser)
	// Refuse this capability without tearing down other authorized streams.
	// A revoked or unknown peer always gets a terminal rejection.
	idx := m.state.position(peer)
	authorized := idx >= 0 && m.state.Members[idx].Browser == browser || !browser && m.state.DeviceHash == peer
	if res.status == http.StatusForbidden && authorized && m.state.Internet {
		res.status = http.StatusPreconditionFailed
	}
	id := res.headers.Get("X-Genie-Photo")
	if id != "" {
		id = " " + id
	}
	head := []byte(fmt.Sprintf("%d%s\n", res.status, id))
	return dict{"bytes": append(head, res.Bytes()...)}
}
