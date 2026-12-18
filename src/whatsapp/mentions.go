package whatsapp

import (
	"encoding/json"
	"strings"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
)

// Only group text accompanied by matching wire metadata can render a chip.
// Retain references, never a personalized copy of a contact name or message.
func mentionRefs(room types.JID, body string, m *e2e.Message) []byte {
	info := m.GetExtendedTextMessage().GetContextInfo()
	if room.Server != types.GroupServer || !strings.Contains(body, "@") || len(info.GetMentionedJID()) == 0 {
		return nil
	}
	if remote := info.GetRemoteJID(); remote != "" && remote != room.String() {
		return nil
	}
	ids := map[string]string{}
	for _, jid := range info.GetMentionedJID() {
		j, err := types.ParseJID(jid)
		if err != nil || j.ToNonAD().String() != jid || j.Server != types.DefaultUserServer && j.Server != types.HiddenUserServer || j.User == "" || strings.Trim(j.User, "0123456789") != "" {
			continue
		}
		key := "@" + j.User
		if strings.Contains(body, key) {
			ids[key] = jid
		}
	}
	if len(ids) == 0 {
		return nil
	}
	raw, err := json.Marshal(ids)
	if err != nil || len(raw) > maxEnvelope {
		return nil
	}
	return raw
}
func (s *session) mentionLabels(raw []byte, names map[string]string) map[string]string {
	var refs map[string]string
	if json.Unmarshal(raw, &refs) != nil {
		return nil
	}
	for token, ref := range refs {
		if cached, ok := names[ref]; ok {
			refs[token] = cached
			continue
		}
		j, err := types.ParseJID(ref)
		if err != nil || token != "@"+j.User || (j.Server != types.HiddenUserServer && j.Server != types.DefaultUserServer) {
			delete(refs, token)
			continue
		}
		label := cardText(s.name(s.address(j), ""))
		if label != "" {
			label = "@" + label
		} else {
			label = token
		}
		names[ref] = label
		refs[token] = label
	}
	return refs
}

// The WhatsApp contact store shares the sole SQLite connection with history.
// Resolve labels only once rows are closed and reuse results across a page.
func (s *session) resolveMentions(rows []object) {
	names := map[string]string{}
	for _, row := range rows {
		if raw, ok := row["_mentionRefs"].([]byte); ok {
			delete(row, "_mentionRefs")
			if labels := s.mentionLabels(raw, names); len(labels) > 0 {
				row["mentions"] = labels
			}
		}
	}
}
