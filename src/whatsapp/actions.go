package whatsapp

import (
	"context"
	"github.com/polymorfa/hypermeow/appstate"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
	"strings"
	"time"
)

// The view supplies only identifiers. Derive authorship, the quote and the
// message kind from this account's database, never from a rendered bubble.
type selection struct {
	mine       bool
	body, kind string
	at         int64
	sender     types.JID
}

func (s *session) selected(ctx context.Context, j types.JID, id string) (selection, error) {
	var x selection
	var peer string
	err := s.db.QueryRowContext(ctx, `SELECT m.mine,m.body,m.kind,m.ts,COALESCE(p.peer,'')
 FROM messages m LEFT JOIN message_peers p USING(jid,id) WHERE m.jid=? AND m.id=?
 AND NOT EXISTS (SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)`, j.String(), id).Scan(&x.mine, &x.body, &x.kind, &x.at, &peer)
	if err != nil || id == "" || x.kind == "deleted" || x.kind == "masked" || x.kind == "once" || x.kind == "ephemeral" || x.kind == "unavailable" || x.kind == "notice" {
		return x, invalid
	}
	if !x.mine {
		if j.Server != types.GroupServer {
			x.sender = j
		} else if participant, e := types.ParseJID(peer); e == nil && supported(participant) && participant.Server != types.GroupServer {
			x.sender = participant.ToNonAD()
		}
	}
	return x, nil
}

func (s *session) outgoing(ctx context.Context, j types.JID, r request) (*e2e.Message, string, error) {
	if r.ID == "" {
		if r.Flag {
			return &e2e.Message{ExtendedTextMessage: &e2e.ExtendedTextMessage{Text: proto.String(r.Text), ContextInfo: &e2e.ContextInfo{IsForwarded: proto.Bool(true), ForwardingScore: proto.Uint32(1)}}}, "", nil
		}
		return &e2e.Message{Conversation: proto.String(r.Text)}, "", nil
	}
	x, err := s.selected(ctx, j, r.ID)
	if err != nil {
		return nil, "", invalid
	}
	author := x.sender
	if x.mine && s.client.Store.ID != nil {
		author = s.client.Store.ID.ToNonAD()
	}
	if author.IsEmpty() {
		return nil, "", invalid
	}
	label := x.body
	if chars := []rune(label); len(chars) > 500 {
		label = string(chars[:500]) + "…"
	}
	info := &e2e.ContextInfo{StanzaID: proto.String(r.ID), Participant: proto.String(author.String()), QuotedMessage: &e2e.Message{Conversation: proto.String(label)}}
	return &e2e.Message{ExtendedTextMessage: &e2e.ExtendedTextMessage{Text: proto.String(r.Text), ContextInfo: info}}, label, nil
}

func (s *session) selectionAction(ctx context.Context, r request) (object, error) {
	j, err := types.ParseJID(r.JID)
	if err != nil || !supported(j) || j.String() != r.JID {
		return nil, invalid
	}
	var present int
	if s.db.QueryRowContext(ctx, "SELECT 1 FROM conversations WHERE jid=?", r.JID).Scan(&present) != nil {
		return nil, invalid
	}
	if r.Op == "hide" {
		// Local only. Compare the existing state so duplicate, missing or stale
		// selections cannot claim a successful change or create orphan flags.
		if r.ID == "" {
			return nil, invalid
		}
		result, e := s.db.ExecContext(ctx, `INSERT INTO post_flags(jid,id,hidden)
    SELECT m.jid,m.id,?1 FROM messages m LEFT JOIN post_flags p USING(jid,id)
    WHERE m.jid=?2 AND m.id=?3 AND coalesce(p.hidden,0)<>?1
    ON CONFLICT(jid,id) DO UPDATE SET hidden=excluded.hidden`, r.Flag, r.JID, r.ID)
		if e != nil {
			return nil, e
		}
		if n, e := result.RowsAffected(); e != nil || n != 1 {
			return nil, invalid
		}
		s.rev.Add(1)
		if r.Flag {
			return object{}, nil
		}
		// Read just the affected row through the normal privacy filters. Never
		// reuse a copy of the hidden body or acknowledge unrelated messages.
		fresh, e := s.readThread(request{JID: r.JID}, r.ID)
		if e != nil {
			return nil, e
		}
		rows := fresh["messages"].([]object)
		if len(rows) != 1 {
			return nil, invalid
		}
		return object{"restored": rows[0]}, nil
	}
	if !s.client.IsLoggedIn() {
		return object{"error": "offline"}, nil
	}
	switch r.Op {
	case "pin":
		return s.sendSetting(ctx, j, setting{kind: "pin", flag: r.Flag}, appstate.BuildPin(j, r.Flag))
	case "chatmute":
		return s.sendSetting(ctx, j, setting{kind: "mute", flag: r.Flag}, appstate.BuildMute(j, r.Flag, 0))
	case "archive":
		patch, e := s.archivePatch(ctx, j, r.Flag)
		if e != nil {
			return nil, e
		}
		return s.sendSetting(ctx, j, setting{kind: "archive", flag: r.Flag}, patch)
	}
	x, err := s.selected(ctx, j, r.ID)
	if err != nil || (!x.mine && x.sender.IsEmpty()) {
		return nil, invalid
	}
	if r.Op == "star" {
		sender := x.sender
		if x.mine {
			sender = j
		}
		return s.sendSetting(ctx, j, setting{kind: "star", id: r.ID, flag: r.Flag}, appstate.BuildStar(j, sender, r.ID, x.mine, r.Flag))
	}
	var msg *e2e.Message
	switch r.Op {
	case "react":
		if len(r.Text) > 128 || strings.ContainsAny(r.Text, "\r\n\t ") {
			return nil, invalid
		}
		msg = s.client.BuildReaction(j, x.sender, r.ID, r.Text)
	case "revise":
		if !x.mine || x.kind != "text" || len(r.Text) > 65536 || strings.TrimSpace(r.Text) == "" || time.Since(time.Unix(x.at, 0)) >= 15*time.Minute {
			return nil, invalid
		}
		msg = s.client.BuildEdit(j, r.ID, &e2e.Message{Conversation: proto.String(r.Text)})
	case "revoke":
		if !x.mine {
			return nil, invalid
		}
		msg = s.client.BuildRevoke(j, types.EmptyJID, r.ID)
	default:
		return nil, invalid
	}
	res, err := s.client.SendMessage(ctx, j, msg)
	if err != nil {
		return nil, err
	}
	switch r.Op {
	case "react":
		s.reaction(j, r.ID, "", true, r.Text, msg.GetReactionMessage().GetSenderTimestampMS())
	case "revise":
		err = s.edit(r.JID, r.ID, x.at, res.Timestamp.UnixMilli(), true, "", r.Text, "text", nil)
	case "revoke":
		s.revoke(r.JID, r.ID, x.at)
	}
	s.rev.Add(1)
	return object{"cached": err == nil}, nil
}
