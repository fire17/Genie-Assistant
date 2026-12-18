package whatsapp

import (
	"encoding/json"
	"net/url"
	"strings"
	"unicode"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
)

// Store only sender-provided display fields. Never download a URL or a
// high-resolution preview, and never use metadata as a navigation target.
type linkCard struct {
	Matched     string `json:"matched"`
	Title       string `json:"title"`
	Description string `json:"description,omitempty"`
	JPEG        []byte `json:"jpeg,omitempty"`
}
type annotatedText struct {
	Refs json.RawMessage `json:"refs,omitempty"`
	Card *linkCard       `json:"card"`
}

func textPayload(room types.JID, body string, m *e2e.Message) []byte {
	refs := mentionRefs(room, body, m)
	ext := m.GetExtendedTextMessage()
	tag := ext.GetMatchedText()
	if tag == "" || len(tag) > 4096 || !strings.Contains(body, tag) || strings.ContainsAny(tag, "\\<>\"") || strings.IndexFunc(tag, unicode.IsSpace) != -1 || tag != cardText(tag) {
		return refs
	}
	candidate := tag
	if strings.HasPrefix(strings.ToLower(tag), "www.") {
		candidate = "https://" + tag
	}
	parsed, err := url.Parse(candidate)
	if err != nil || parsed.User != nil || parsed.Hostname() == "" || parsed.Scheme != "https" && parsed.Scheme != "http" {
		return refs
	}
	label := func(v string, n int) string {
		if len(v) > 8192 {
			return ""
		}
		runes := []rune(cardText(v))
		if len(runes) > n {
			return string(runes[:n]) + "…"
		}
		return string(runes)
	}
	c := &linkCard{Matched: tag, Title: label(ext.GetTitle(), 200), Description: label(ext.GetDescription(), 500)}
	if c.Title == "" && c.Description == "" {
		return refs
	}
	c.JPEG = cleanForwardThumbnail(ext.GetJPEGThumbnail())
	raw, err := json.Marshal(annotatedText{Refs: refs, Card: c})
	if err != nil || len(raw) > maxEnvelope {
		return refs
	}
	return raw
}

func splitTextPayload(raw []byte) ([]byte, *linkCard) {
	// Older rows have a flat map whose keys are all @numbers.
	var a annotatedText
	if json.Unmarshal(raw, &a) == nil && a.Card != nil {
		return a.Refs, a.Card
	}
	return raw, nil
}
