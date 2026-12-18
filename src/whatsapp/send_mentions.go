package whatsapp

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

// Marks refer to UTF-16 offsets in the visible draft. Literal @text never
// grants permission to notify a participant, even if it resembles a phone.
type mentionMark struct {
	Start int    `json:"start"`
	End   int    `json:"end"`
	JID   string `json:"jid"`
}
type mentionChoice struct {
	JID      string `json:"jid"`
	Name     string `json:"name"`
	Identity string `json:"identity"`
}
type mentionSnapshot struct {
	account, version, recipient, quoted string
	people                              []mentionChoice
	msg                                 *e2e.Message
}
type mentionState struct {
	sync.Mutex
	ticket   string
	expiry   *time.Timer
	until    time.Time
	draft    request
	snapshot mentionSnapshot
	busy     bool
}

func (m *mentionState) clear() {
	if m.expiry != nil {
		m.expiry.Stop()
		m.expiry = nil
	}
	m.ticket, m.draft, m.snapshot = "", request{}, mentionSnapshot{}
}
func (m *mentionState) cancel(id string) {
	m.Lock()
	defer m.Unlock()
	if id != "" && m.ticket == id {
		m.clear()
	}
}

func mentionTarget(jid string) (string, string) {
	number, server, _ := strings.Cut(jid, "@")
	if number == "" || strings.Trim(number, "0123456789") != "" {
		return "", ""
	}
	switch server {
	case types.DefaultUserServer:
		return number, "+" + number
	case types.HiddenUserServer:
		return number, "WhatsApp ID · " + number
	}
	return "", ""
}

func (s *session) mentionRoster(ctx context.Context, r request, c groupProvider) (object, error) {
	if !forwardJID.MatchString(r.JID) {
		return nil, invalid
	}
	data, err := s.groupAction(ctx, request{JID: r.JID, Op: "group"}, c)
	if err != nil || data["error"] != nil {
		return data, err
	}
	if data["announce"] == true && data["admin"] != true {
		return object{"error": "restricted"}, nil
	}
	members := []mentionChoice{}
	seen := map[string]bool{}
	for _, row := range data["members"].([]object) {
		id := row["jid"].(string)
		_, identity := mentionTarget(id)
		if identity == "" || row["self"] == true {
			continue
		}
		if seen[id] {
			return nil, invalid
		}
		seen[id] = true
		name := strings.Join(strings.Fields(cardText(row["name"].(string))), " ")
		members = append(members, mentionChoice{id, first(name, identity), identity})
	}
	return object{"members": members, "recipient": cardText(data["subject"].(string)), "version": data["version"]}, nil
}

// Return byte ranges after checking every UTF-16 boundary, including astral
// emoji. Draft persistence uses the same validation without a network lookup.
func mentionRanges(r request) ([][2]int, error) {
	if !strings.HasSuffix(r.JID, "@g.us") || len(r.Tags) == 0 || len(r.Text) > 65536 || !utf8.ValidString(r.Text) {
		return nil, invalid
	}
	units := 0
	positions := map[int]int{}
	for pos, ch := range r.Text {
		positions[units] = pos
		units += utf16.RuneLen(ch)
	}
	positions[units] = len(r.Text)
	bounds := make([][2]int, 0, len(r.Tags))
	last := 0
	for _, mark := range r.Tags {
		from, ok := positions[mark.Start]
		to, valid := positions[mark.End]
		if !ok || !valid || from < last || to <= from+1 || r.Text[from] != '@' {
			return nil, invalid
		}
		if number, _ := mentionTarget(mark.JID); number == "" {
			return nil, invalid
		}
		if prev, _ := utf8.DecodeLastRuneInString(r.Text[:from]); from > 0 && !unicode.IsSpace(prev) {
			return nil, invalid
		}
		if next, _ := utf8.DecodeRuneInString(r.Text[to:]); unicode.IsLetter(next) || unicode.IsNumber(next) || unicode.IsMark(next) || next == '_' {
			return nil, invalid
		}
		bounds = append(bounds, [2]int{from, to})
		last = to
	}
	return bounds, nil
}

func (s *session) mentionMessage(ctx context.Context, r request, c groupProvider) (mentionSnapshot, error) {
	var snap mentionSnapshot
	bounds, err := mentionRanges(r)
	if err != nil || r.Flag {
		return snap, invalid
	}
	data, err := s.mentionRoster(ctx, r, c)
	if err != nil || data["error"] != nil {
		return snap, invalid
	}
	roster := map[string]mentionChoice{}
	for _, m := range data["members"].([]mentionChoice) {
		roster[m.JID] = m
	}
	var text strings.Builder
	var jids []string
	byNumber := map[string]string{}
	last := 0
	for i, b := range bounds {
		m, ok := roster[r.Tags[i].JID]
		if !ok || r.Text[b[0]:b[1]] != "@"+m.Name {
			return snap, invalid
		}
		digits, _ := mentionTarget(m.JID)
		if previous := byNumber[digits]; previous == "" {
			byNumber[digits] = m.JID
			snap.people = append(snap.people, m)
			jids = append(jids, m.JID)
		} else if previous != m.JID {
			return snap, invalid
		}
		text.WriteString(r.Text[last:b[0]])
		text.WriteString("@" + digits)
		last = b[1]
	}
	text.WriteString(r.Text[last:])
	wire := text.String()
	if len(wire) > 65536 {
		return snap, invalid
	}
	// Wire metadata applies to the whole message. Never silently turn a
	// separate literal @number into a second occurrence of a chosen tag.
	for i := 0; i < len(r.Text); i++ {
		if r.Text[i] != '@' {
			continue
		}
		end := i + 1
		for end < len(r.Text) && r.Text[end] >= '0' && r.Text[end] <= '9' {
			end++
		}
		if byNumber[r.Text[i+1:end]] != "" && !slices.ContainsFunc(bounds, func(b [2]int) bool { return i >= b[0] && i < b[1] }) {
			return snap, invalid
		}
	}
	j, _ := types.ParseJID(r.JID)
	outgoing, quoted, err := s.outgoing(ctx, j, request{ID: r.ID, Text: wire})
	if err != nil {
		return snap, err
	}
	info := outgoing.GetExtendedTextMessage().GetContextInfo()
	if info == nil {
		info = &e2e.ContextInfo{}
	}
	info.MentionedJID = jids
	snap.msg = &e2e.Message{ExtendedTextMessage: &e2e.ExtendedTextMessage{Text: &wire, ContextInfo: info}}
	snap.quoted = quoted
	snap.version = data["version"].(string)
	snap.recipient = data["recipient"].(string)
	snap.account = s.client.Store.GetJID().String() + "/" + s.client.Store.GetLID().String()
	return snap, nil
}

func (s *session) reviewMention(ctx context.Context, r request, c groupProvider) (object, error) {
	snap, err := s.mentionMessage(ctx, r, c)
	if err != nil {
		return nil, err
	}
	state := &s.mentionSend
	state.Lock()
	defer state.Unlock()
	if state.busy {
		return object{"error": "busy"}, nil
	}
	ticket := rand.Text()
	const ttl = 5 * time.Minute
	state.clear()
	state.ticket, state.draft, state.snapshot, state.until = ticket, request{JID: r.JID, Text: r.Text, Tags: slices.Clone(r.Tags), ID: r.ID}, snap, time.Now().Add(ttl)
	state.expiry = time.AfterFunc(ttl, func() { state.cancel(ticket) })
	return object{"id": ticket, "jid": r.JID, "recipient": snap.recipient, "members": snap.people, "text": snap.msg.GetExtendedTextMessage().GetText(), "quote": snap.quoted, "author": snap.msg.GetExtendedTextMessage().GetContextInfo().GetParticipant()}, nil
}

func (s *session) sendMention(ctx context.Context, r request, c groupProvider, sender contactSender) (object, error) {
	state := &s.mentionSend
	state.Lock()
	if state.busy || r.ID == "" || state.ticket != r.ID || r.Phase != "confirmed" || !time.Now().Before(state.until) {
		state.Unlock()
		return nil, invalid
	}
	draft, snap := state.draft, state.snapshot
	state.clear()
	state.busy = true
	state.Unlock()
	defer func() { state.Lock(); state.busy = false; state.Unlock() }()
	current, err := s.mentionMessage(ctx, draft, c)
	if err != nil || current.account != snap.account || current.version != snap.version || !slices.Equal(current.people, snap.people) || !proto.Equal(current.msg, snap.msg) {
		return object{"error": "changed"}, nil
	}
	if !sender.IsLoggedIn() || ctx.Err() != nil {
		return object{"error": "offline"}, nil
	}
	j, _ := types.ParseJID(draft.JID)
	sent, err := s.sendWithReceipts(ctx, sender, j, snap.msg)
	if err != nil {
		return object{"error": "uncertain"}, nil
	}
	text := snap.msg.GetExtendedTextMessage().GetText()
	raw := mentionRefs(j, text, snap.msg)
	err = s.save(draft.JID, sent.ID, sent.Timestamp.Unix(), true, "", text, "text", raw, false)
	if err == nil && snap.quoted != "" {
		err = s.saveSentQuote(draft.JID, sent.ID, draft.ID, snap.quoted)
	}
	s.rev.Add(1)
	return object{"id": sent.ID, "cached": err == nil, "at": sent.Timestamp.UnixMilli(), "text": text, "mentions": s.mentionLabels(raw, map[string]string{})}, nil
}

const draftMentionSchema = "CREATE TABLE IF NOT EXISTS draft_mentions(jid TEXT PRIMARY KEY,refs BLOB NOT NULL);CREATE TRIGGER IF NOT EXISTS drop_draft_mentions AFTER DELETE ON chat_drafts BEGIN DELETE FROM draft_mentions WHERE jid=old.jid;END;"

func (s *session) draftTags(ctx context.Context, jid, text string) []mentionMark {
	if !strings.HasSuffix(jid, "@g.us") || !strings.Contains(text, "@") {
		return nil
	}
	var raw []byte
	if s.db.QueryRowContext(ctx, "SELECT refs FROM draft_mentions JOIN chat_drafts USING(jid) WHERE jid=? AND body=?", jid, text).Scan(&raw) != nil {
		return nil
	}
	r := request{JID: jid, Text: text}
	if json.Unmarshal(raw, &r.Tags) != nil {
		return nil
	}
	if _, err := mentionRanges(r); err != nil {
		return nil
	}
	return r.Tags
}
