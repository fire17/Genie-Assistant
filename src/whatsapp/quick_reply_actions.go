package whatsapp

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"strconv"

	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/types"
	"google.golang.org/protobuf/proto"
)

// Bind the tap to the exact card, including question text, as it was shown.
// The page never receives the wire IDs or constructs the answer payload.
func quickReplyRevision(jid, id, body string, data []byte) string {
	h := sha256.New()
	fields, _ := json.Marshal([3]string{jid, id, body})
	h.Write(fields)
	h.Write(data)
	return hex.EncodeToString(h.Sum(nil))
}

func exactButtonRequest(data []byte, r request) bool {
	var wire map[string]json.RawMessage
	if json.Unmarshal(data, &wire) != nil || r.ID == "" || r.JID == "" || len(r.ID) > 256 ||
		wire["op"] == nil || wire["jid"] == nil || wire["id"] == nil {
		return false
	}
	if r.Op == "refreshButtons" {
		return len(wire) == 3
	}
	return r.Op == "quickReply" && len(wire) == 5 && wire["revision"] != nil && len(r.Revision) == 64 &&
		r.Offset >= 0 && r.Offset < maxQuickReplies && string(wire["offset"]) == strconv.Itoa(r.Offset)
}

type replySource struct {
	chat, author types.JID
	text         string
	data         []byte
}

// Read the current card and original sender together. Both the recipient and
// the quote come from this linked account, never from the supplied label.
func (s *session) replySource(ctx context.Context, r request) (replySource, error) {
	var src replySource
	j, err := types.ParseJID(r.JID)
	if r.ID == "" || err != nil || !supported(j) || j.ToNonAD().String() != r.JID {
		return src, invalid
	}
	var author string
	err = s.db.QueryRowContext(ctx, `SELECT m.body,m.media,coalesce(p.peer,'') FROM messages m
 JOIN conversations c ON c.jid=m.jid LEFT JOIN message_peers p ON p.jid=m.jid AND p.id=m.id
 WHERE m.jid=? AND m.id=? AND m.mine=0 AND m.kind='text' AND coalesce(length(m.media),0)<=?
 AND NOT EXISTS(SELECT 1 FROM post_flags f WHERE f.jid=m.jid AND f.id=m.id AND f.hidden=1)`, r.JID, r.ID, maxEnvelope).Scan(&src.text, &src.data, &author)
	if err != nil {
		return src, invalid
	}
	src.chat = j
	src.author = j
	if j.Server == types.GroupServer {
		src.author, err = types.ParseJID(author)
		if err != nil || !supported(src.author) || src.author.Server == types.GroupServer || src.author.ToNonAD().String() != author {
			return src, invalid
		}
	}
	return src, nil
}

// A history replay can supply missing choices only for the same incoming
// question. A group participant cannot supply buttons on someone else's card.
func (s *session) acceptButtonSource(jid, id string, author types.JID, body string, edit bool) bool {
	var conflict bool
	err := s.db.QueryRowContext(s.ctx, `SELECT EXISTS(
 SELECT 1 FROM messages m LEFT JOIN message_peers p ON p.jid=m.jid AND p.id=m.id
 WHERE m.jid=? AND m.id=? AND (m.mine=1 OR p.peer!=? OR (m.kind='text' AND NOT ? AND m.body!=?)))`,
		jid, id, author.ToNonAD().String(), edit, body).Scan(&conflict)
	return err == nil && !conflict
}

// Older builds saved the question but not the choices. Request just this
// one incoming message on demand. The ordinary sync path handles the reply.
func (s *session) refreshButtons(ctx context.Context, r request, peer historyPeer) (object, error) {
	src, err := s.replySource(ctx, r)
	if err != nil || r.Op != "refreshButtons" || len(src.data) > 0 || !peer.IsLoggedIn() {
		return nil, invalid
	}
	var edited bool
	if err = s.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM changes WHERE jid=? AND id=?)", r.JID, r.ID).Scan(&edited); err != nil || edited {
		return nil, invalid
	}
	msg := s.client.BuildUnavailableMessageRequest(src.chat, src.author, r.ID)
	if _, err = peer.SendPeerMessage(ctx, msg); err != nil {
		return nil, err
	}
	return object{"requested": true}, nil
}

func (s *session) answerButton(ctx context.Context, r request, c receiptSender) (object, error) {
	if r.Op != "quickReply" {
		return nil, invalid
	}
	key := [2]string{r.JID, r.ID}
	if _, busy := s.answering.LoadOrStore(key, true); busy {
		return nil, invalid
	}
	defer s.answering.Delete(key)
	src, err := s.replySource(ctx, r)
	if err != nil || quickReplyRevision(r.JID, r.ID, src.text, src.data) != r.Revision {
		return object{"error": "changed"}, nil
	}
	options := parseQuickReplies(src.data)
	if r.Offset < 0 || r.Offset >= len(options) {
		return nil, invalid
	}
	quoted := src.text
	if runes := []rune(quoted); len(runes) > 500 {
		quoted = string(runes[:500]) + "…"
	}
	info := &e2e.ContextInfo{StanzaID: &r.ID, Participant: proto.String(src.author.String()), QuotedMessage: &e2e.Message{Conversation: &quoted}}
	msg, err := quickReplyMessage(src.data, r.Offset, info)
	if err != nil {
		return nil, err
	}
	result, err := s.sendWithReceipts(ctx, c, src.chat, msg)
	if err != nil || result.ID == "" {
		return object{"error": "uncertain"}, nil
	}
	// Acknowledged replies must not be sent again because local caching failed.
	label := options[r.Offset].Label
	err = s.save(r.JID, result.ID, result.Timestamp.Unix(), true, "", label, "text", nil, false)
	if err == nil {
		err = s.saveSentQuote(r.JID, result.ID, r.ID, quoted)
	}
	s.rev.Add(1)
	return object{"id": result.ID, "at": result.Timestamp.UnixMilli(), "cached": err == nil}, nil
}
