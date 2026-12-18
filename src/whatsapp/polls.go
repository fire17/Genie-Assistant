package whatsapp

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"unicode/utf8"

	wa "github.com/polymorfa/hypermeow"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
)

const pollSchema = "CREATE TABLE IF NOT EXISTS poll_votes(jid TEXT,id TEXT,actor TEXT,stamp INTEGER,choices TEXT,PRIMARY KEY(jid,id,actor));" +
	"CREATE TRIGGER IF NOT EXISTS clear_poll AFTER UPDATE OF kind ON messages WHEN NEW.kind IN ('deleted','masked','once','ephemeral') BEGIN DELETE FROM poll_votes WHERE jid=NEW.jid AND id=NEW.id; END;"

type pollCard struct {
	Options []string `json:"options"`
	Maximum int      `json:"max"`
	Counts  []int    `json:"counts,omitempty"`
	Mine    []bool   `json:"mine,omitempty"`
	Voters  int      `json:"voters"`
}

func validPollText(s string, n int) bool {
	return strings.TrimSpace(s) != "" && utf8.RuneCountInString(s) <= n && !strings.ContainsAny(s, "\x00\r\n")
}
func (p pollCard) valid() bool {
	if len(p.Options) < 2 || len(p.Options) > 12 || p.Maximum < 0 || p.Maximum > len(p.Options) {
		return false
	}
	seen := map[string]bool{}
	for _, v := range p.Options {
		key := strings.ToLower(strings.TrimSpace(v))
		if seen[key] || !validPollText(v, 100) {
			return false
		}
		seen[key] = true
	}
	return true
}
func (p pollCard) accept(choices []string) bool {
	if len(choices) > len(p.Options) || p.Maximum > 0 && len(choices) > p.Maximum {
		return false
	}
	for i, v := range choices {
		if !slices.Contains(p.Options, v) || slices.Contains(choices[:i], v) {
			return false
		}
	}
	return true
}

// Store only fields used for display, never the creation secret.
func pollPayload(m *e2e.Message) []byte {
	for _, c := range []*e2e.PollCreationMessage{m.GetPollCreationMessage(), m.GetPollCreationMessageV2(), m.GetPollCreationMessageV3(), m.GetPollCreationMessageV5(), m.GetPollCreationMessageV6()} {
		if c == nil {
			continue
		}
		if !validPollText(c.GetName(), 255) || len(c.Options) > 12 {
			return nil
		}
		p := pollCard{Maximum: int(c.GetSelectableOptionsCount())}
		for _, v := range c.Options {
			p.Options = append(p.Options, v.GetOptionName())
		}
		if !p.valid() {
			return nil
		}
		raw, _ := json.Marshal(p)
		return raw
	}
	return nil
}
func (s *session) saveBallot(jid, id, actor string, stamp int64, choices [][]byte) {
	if id == "" || actor == "" || stamp <= 0 || len(choices) > 12 {
		return
	}
	for _, v := range choices {
		if len(v) != 32 {
			return
		}
	}
	data, _ := json.Marshal(choices)
	// Keep an empty ballot as a tombstone. History can arrive out of order.
	res, err := s.db.ExecContext(s.ctx, `INSERT INTO poll_votes(jid,id,actor,stamp,choices)
 SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM messages WHERE jid=? AND id=? AND kind IN ('deleted','masked','once','ephemeral'))
 ON CONFLICT(jid,id,actor) DO UPDATE SET stamp=excluded.stamp,choices=excluded.choices WHERE excluded.stamp>poll_votes.stamp`, jid, id, actor, stamp, string(data), jid, id)
	if err == nil {
		if n, _ := res.RowsAffected(); n > 0 {
			s.rev.Add(1)
		}
	}
}
func (s *session) incomingBallot(j types.JID, m *events.Message, msg *e2e.Message) {
	update := msg.GetPollUpdateMessage()
	key := update.GetPollCreationMessageKey()
	if key.GetID() == "" || key.GetRemoteJID() != "" && key.GetRemoteJID() != j.String() {
		return
	}
	ev := *m
	ev.Message = msg
	vote, err := s.client.DecryptPollVote(s.ctx, &ev)
	if err != nil {
		return
	}
	actor := m.Info.Sender.ToNonAD().String()
	if m.Info.IsFromMe {
		actor = "self"
	}
	ts := update.GetSenderTimestampMS()
	if ts <= 0 {
		ts = m.Info.Timestamp.UnixMilli()
	}
	s.saveBallot(j.String(), key.GetID(), actor, ts, vote.GetSelectedOptions())
}

// Called after closing the main cursor (one SQLite connection per account).
func (s *session) pollResults(jid string, out []object) {
	for _, row := range out {
		p, ok := row["poll"].(*pollCard)
		if !ok {
			continue
		}
		rows, err := s.db.QueryContext(s.ctx, "SELECT actor='self',choices FROM poll_votes WHERE jid=? AND id=?", jid, row["id"])
		if err != nil {
			continue
		}
		p.Mine = make([]bool, len(p.Options))
		p.Counts = make([]int, len(p.Options))
		index := map[string]int{}
		for i, h := range wa.HashPollOptions(p.Options) {
			index[string(h)] = i
		}
		for rows.Next() {
			var mine bool
			var data string
			var choices [][]byte
			if rows.Scan(&mine, &data) != nil || json.Unmarshal([]byte(data), &choices) != nil || len(choices) == 0 || len(choices) > len(index) || p.Maximum > 0 && len(choices) > p.Maximum {
				continue
			}
			var mask uint
			for _, h := range choices {
				i, exists := index[string(h)]
				if !exists || mask&(1<<i) != 0 {
					mask = 0
					break
				}
				mask |= 1 << i
			}
			if mask == 0 {
				continue
			}
			p.Voters++
			for i := range p.Options {
				if mask&(1<<i) != 0 {
					p.Counts[i]++
					if mine {
						p.Mine[i] = true
					}
				}
			}
		}
		rows.Close()
	}
}

type pollClient interface {
	IsLoggedIn() bool
	BuildPollCreation(string, []string, int) *e2e.Message
	BuildPollVote(context.Context, *types.MessageInfo, []string) (*e2e.Message, error)
	SendMessage(context.Context, types.JID, *e2e.Message, ...wa.SendRequestExtra) (wa.SendResponse, error)
}

func exactPollApproval(data []byte, r request) bool {
	var wire map[string]json.RawMessage
	if json.Unmarshal(data, &wire) != nil || r.Phase != "confirmed" {
		return false
	}
	for k := range wire {
		switch k {
		case "op", "phase", "jid", "id", "name", "text", "options", "flag":
		default:
			return false
		}
	}
	return r.Options != nil
}
func (s *session) pollAction(ctx context.Context, r request, c pollClient) (object, error) {
	j, err := types.ParseJID(r.JID)
	if err != nil || j.String() != r.JID || !supported(j) || r.Phase != "confirmed" || !validPollText(r.Text, 255) || r.Options == nil {
		return nil, invalid
	}
	if !c.IsLoggedIn() {
		return object{"error": "offline"}, nil
	}
	var msg *e2e.Message
	switch r.Op {
	case "createPoll":
		p := pollCard{Options: r.Options}
		if !r.Flag {
			p.Maximum = 1
		}
		if !p.valid() || r.ID != "" {
			return nil, invalid
		}
		msg = c.BuildPollCreation(r.Text, p.Options, p.Maximum)
	case "votePoll":
		x, err := s.selected(ctx, j, r.ID)
		if err != nil || x.kind != "poll" || x.body != r.Text {
			return nil, invalid
		}
		var data []byte
		var p pollCard
		if s.db.QueryRowContext(ctx, "SELECT media FROM messages WHERE jid=? AND id=? AND kind='poll'", r.JID, r.ID).Scan(&data) != nil || json.Unmarshal(data, &p) != nil || !p.valid() || !p.accept(r.Options) {
			return nil, invalid
		}
		sender := x.sender
		if x.mine {
			sender = s.client.Store.GetJID().ToNonAD()
		}
		if sender.IsEmpty() {
			return nil, invalid
		}
		info := types.MessageInfo{ID: r.ID, MessageSource: types.MessageSource{Chat: j, Sender: sender, IsFromMe: x.mine, IsGroup: j.Server == types.GroupServer}}
		msg, err = c.BuildPollVote(ctx, &info, r.Options)
		if err != nil {
			return object{"error": "missing_poll"}, nil
		}
	default:
		return nil, invalid
	}
	res, err := s.sendWithReceipts(ctx, c, j, msg)
	if err != nil {
		return object{"error": "uncertain"}, nil
	}
	if r.Op == "createPoll" {
		err = s.save(r.JID, res.ID, res.Timestamp.Unix(), true, "", r.Text, "poll", pollPayload(msg), false)
		s.rev.Add(1)
	} else {
		ts := msg.GetPollUpdateMessage().GetSenderTimestampMS()
		if ts <= 0 {
			ts = res.Timestamp.UnixMilli()
		}
		s.saveBallot(r.JID, r.ID, "self", ts, wa.HashPollOptions(r.Options))
	}
	return object{"id": res.ID, "cached": err == nil}, nil
}
