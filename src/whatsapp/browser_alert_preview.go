//go:build !android

package whatsapp

import (
	"context"
	"encoding/json"
	"regexp"
	"time"
)

var browserAlertToken = regexp.MustCompile("^[a-f0-9]{32}$")

// BrowserAlertPreview only resolves an exact pending revision. It never
// starts a session, expires mutes, marks messages read or dispatches a
// native notification action. No second copy of the preview is stored.
func (e *Engine) BrowserAlertPreview(raw []byte) []byte {
	empty := []byte("{}")
	if len(raw) > 256 {
		return empty
	}
	fields := pushFields(raw)
	ticket, version := pushString(fields["ticket"]), pushString(fields["version"])
	if len(fields) != 3 || pushString(fields["op"]) != "browserAlertPreview" ||
		!browserAlertToken.MatchString(ticket) || !browserAlertToken.MatchString(version) {
		return empty
	}
	s := e.current.Load()
	if s == nil || s.ctx == nil || s.db == nil {
		return empty
	}
	owner := func() string {
		s.mu.Lock()
		defer s.mu.Unlock()
		if !s.linked || s.client == nil || s.client.Store == nil || s.ctx.Err() != nil ||
			!s.alerts.enabled.Load() || e.current.Load() != s {
			return ""
		}
		return s.client.Store.GetJID().String()
	}
	account := owner()
	if account == "" {
		return empty
	}
	ctx, cancel := context.WithTimeout(s.ctx, 2*time.Second)
	defer cancel()
	result := s.alertPreviews(ctx, account, []alertKey{{Ticket: ticket, Version: version}}, false)
	if result[ticket] == nil || ctx.Err() != nil || owner() != account {
		return empty
	}
	out, _ := json.Marshal(result[ticket])
	return out
}
