// The primary phone pushes independently resumable pages. The network
// endpoint can only learn its own cursor, never read a stored message.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
)

// Old receivers reject unknown JSON fields. A read-only feature probe
// returns the existing grant only to a phone already approved for history.
const archiveTotalsProbe = `{"v":1,"feature":"total"}`

const archiveClipProbe = `{"v":1,"feature":"clip16"}`
const archivePortraitProbe = `{"v":1,"feature":"portraits"}`
const archiveMediaProbe = `{"v":1,"feature":"media"}`
const archiveSelfProbe = `{"v":1,"feature":"self"}`
const archiveTailProbe = `{"v":1,"feature":"tail"}`

type archivePreview struct {
	At   int64  `json:"at"`
	Kind string `json:"kind"`
	Mine bool   `json:"mine"`
}

type archivePage struct {
	Grant, Revision     string
	Page                int64
	Total               *int64
	Last, Reset, Append bool
	Chats               []archiveChat
}

type archiveChat struct {
	ID       string           `json:"id"`
	Source   string           `json:"source"`
	Name     string           `json:"name"`
	At       int64            `json:"at"`
	Unread   int64            `json:"unread"`
	Pinned   bool             `json:"pinned"`
	PinRank  int64            `json:"pinRank,omitempty"`
	Archived bool             `json:"archived"`
	Fav      bool             `json:"fav"`
	IsSelf   bool             `json:"isSelf,omitempty"`
	Group    *bool            `json:"group,omitempty"`
	Preview  *archivePreview  `json:"preview,omitempty"`
	Messages []archiveMessage `json:"messages"`
}

type archiveMessage struct {
	ID     string `json:"id"`
	At     int64  `json:"at"`
	Mine   bool   `json:"mine"`
	Text   string `json:"text"`
	Sender string `json:"sender,omitempty"`
	Order  int64  `json:"order,omitempty"`
}

func parseArchive(raw []byte) (*archivePage, bool) {
	if !validSnapshotEncoding(raw) {
		return nil, false
	}
	s := snapshotJSON{json.NewDecoder(bytes.NewReader(raw))}
	s.UseNumber()
	ok := s.object(6, "reset append total", func(key string) bool {
		switch key {
		case "v":
			return s.next() == json.Number("1")
		case "grant", "revision":
			id, _ := s.next().(string)
			return deviceID.MatchString(id)
		case "page", "total":
			return s.integer(1<<53 - 1)
		case "last", "reset", "append":
			_, ok := s.next().(bool)
			return ok
		case "chats":
			return s.list(200, s.archiveChat)
		}
		return false
	})
	var page archivePage
	if !ok || json.Unmarshal(raw, &page) != nil || page.Reset && page.Append || page.Page != 0 && (page.Reset || page.Append) {
		return nil, false
	}
	for _, chat := range page.Chats {
		if chat.IsSelf && (!validEndpoint(chat.ID) || chat.Group == nil || *chat.Group) {
			return nil, false
		}
	}
	return &page, true
}

func (m *mailbox) hasArchive() bool {
	return m.state.SnapshotGrant != "" && len(m.state.ArchiveKey) == 32 && m.state.androidID() != ""
}

func (m *mailbox) syncArchive(w http.ResponseWriter, r *http.Request, digest string) {
	if !m.hasArchive() {
		w.WriteHeader(412)
		return
	}
	if r.ContentLength < 0 || r.ContentLength > maxSnapshot || r.URL.Path == "/archive-progress" && r.ContentLength != 0 {
		w.WriteHeader(400)
		return
	}
	if r.ContentLength == 0 && r.URL.Path == "/archive" {
		io.WriteString(w, m.state.SnapshotGrant)
		return
	}
	a, err := m.openArchive()
	if err != nil {
		w.WriteHeader(503)
		return
	}
	if r.URL.Path == "/archive-progress" {
		if a.state.Source == "" {
			w.WriteHeader(204)
			return
		}
		done := 0
		if a.state.Complete {
			done = 1
		}
		fmt.Fprintf(w, "%s %d %d", a.state.Source, a.state.Next, done)
		return
	}
	if a.writing {
		w.WriteHeader(409)
		return
	}
	a.writing = true
	m.mu.Unlock()
	raw, e := io.ReadAll(http.MaxBytesReader(w, r.Body, maxSnapshot))
	page, ok := parseArchive(raw)
	m.mu.Lock()
	a.writing = false
	switch {
	case m.archive != a || m.state.DeviceHash != digest || !m.hasArchive():
		w.WriteHeader(412)
	case e != nil || int64(len(raw)) != r.ContentLength:
		w.WriteHeader(400)
	case string(raw) == archivePortraitProbe || string(raw) == archiveSelfProbe || string(raw) == archiveTotalsProbe || string(raw) == archiveTailProbe || string(raw) == archiveMediaProbe || string(raw) == archiveClipProbe:
		io.WriteString(w, m.state.SnapshotGrant)
	case !ok:
		w.WriteHeader(400)
	case page.Grant != m.state.SnapshotGrant:
		w.WriteHeader(412)
	default:
		w.WriteHeader(a.ingest(page, raw))
	}
}

func (m *mailbox) archiveStatus(reply dict) {
	if !m.hasArchive() {
		return
	}
	a, err := m.openArchive()
	if err != nil {
		reply["archiveError"] = true
		return
	}
	a.status(reply)
}

func (a *phoneArchive) status(reply dict) {
	s := a.state
	if s.Rev != "" {
		reply["archiveRev"] = s.Rev
		reply["archiveListRev"] = s.ListRev
		reply["archiveEpoch"] = s.Epoch
		reply["archiveAt"] = s.At
	}
	reply["archiveCount"] = s.Chats
	reply["archiveMessages"] = s.Messages
	reply["archiveComplete"] = s.Complete
	reply["archiveAppend"] = s.Append
	if s.Complete {
		// The committed unique row count is authoritative, even with an
		// older phone or an archive that fitted in the first page.
		reply["archiveTotal"] = s.Messages
	} else if s.Total != nil && *s.Total >= s.Messages {
		reply["archiveTotal"] = *s.Total
	}
}
