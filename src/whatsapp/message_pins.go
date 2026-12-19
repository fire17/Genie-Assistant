package whatsapp

import (
	"time"

	"github.com/polymorfa/hypermeow/proto/waCommon"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/proto/waWeb"
	"github.com/polymorfa/hypermeow/types"
)

// A pin inside a conversation is independent of the inbox rank of that chat.
// Retain only a target ID and clocks. Keeping unpins and expired clocks blocks
// stale history pages from bringing a pin back.
func (s *session) saveMessagePin(j types.JID, key *waCommon.MessageKey, action e2e.PinInChatMessage_Type, sender, fallback int64, duration uint32) {
	if action != e2e.PinInChatMessage_PIN_FOR_ALL && action != e2e.PinInChatMessage_UNPIN_FOR_ALL {
		return
	}
	if key.GetID() == "" || !s.pinPeer(j, key) {
		return
	}
	stamp := receiptMillis(sender)
	if stamp == 0 {
		stamp = receiptMillis(fallback)
	}
	if stamp == 0 {
		return
	}
	var until int64
	on := action == e2e.PinInChatMessage_PIN_FOR_ALL
	if on && duration > 0 {
		until = stamp + int64(duration)*1000
	}
	s.writeMessagePin(j.String(), key.GetID(), stamp, on, until)
}

func (s *session) writeMessagePin(jid, id string, stamp int64, on bool, until int64) bool {
	// An unpin wins a clock tie. A duplicate pin can fill in a missing
	// lifetime but cannot extend a lifetime already supplied by WhatsApp.
	res, err := s.db.ExecContext(s.ctx, `INSERT INTO chat_setting(jid,kind,id,stamp,flag,until) VALUES(?,'message_pin',?,?,?,?)
 ON CONFLICT(jid,kind,id) DO UPDATE SET stamp=excluded.stamp,flag=excluded.flag,until=excluded.until
 WHERE excluded.stamp>stamp OR (excluded.stamp=stamp AND flag=1 AND
 (excluded.flag=0 OR (excluded.until>0 AND (until=0 OR excluded.until<until))))`, jid, id, stamp, on, until)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n > 0
}

func (s *session) pinPeer(j types.JID, key *waCommon.MessageKey) bool {
	remote := key.GetRemoteJID()
	if remote == "" || remote == j.String() {
		return true
	}
	peer, err := types.ParseJID(remote)
	return err == nil && supported(peer) && s.address(peer) == j
}

// History can carry the pin on the original message, including on a record
// without a decodable message body, or as a separate pin event.
func (s *session) historyMessagePins(j types.JID, web *waWeb.WebMessageInfo) {
	if (web.GetPinInChat() == nil && len(web.GetMessageAddOns()) == 0) || !s.pinPeer(j, web.GetKey()) {
		return
	}
	if p := web.GetPinInChat(); p != nil {
		key := p.GetKey()
		if key.GetID() == "" {
			key = web.GetKey()
		}
		s.saveMessagePin(j, key, e2e.PinInChatMessage_Type(p.GetType()), p.GetSenderTimestampMS(), p.GetServerTimestampMS(), p.GetMessageAddOnContextInfo().GetMessageAddOnDurationInSecs())
	}
	for _, a := range web.GetMessageAddOns() {
		if a.GetMessageAddOnType() != waWeb.MessageAddOn_PIN_IN_CHAT {
			continue
		}
		m := a.GetMessageAddOn()
		p := m.GetPinInChatMessage()
		if p == nil {
			continue
		}
		key := p.GetKey()
		if key.GetID() == "" {
			key = web.GetKey()
		}
		stamp := p.GetSenderTimestampMS()
		if stamp == 0 {
			stamp = a.GetSenderTimestampMS()
		}
		duration := a.GetAddOnContextInfo().GetMessageAddOnDurationInSecs()
		if duration == 0 {
			duration = m.GetMessageContextInfo().GetMessageAddOnDurationInSecs()
		}
		s.saveMessagePin(j, key, p.GetType(), stamp, a.GetServerTimestampMS(), duration)
	}
}

func (s *session) messagePins(jid string) ([]object, error) {
	// Resolve previews from current visible rows only. Never copy private
	// payloads, removed messages or old versions of edited text into pin state.
	rows, err := s.db.QueryContext(s.ctx, `SELECT c.id,c.until,m.kind,CASE WHEN m.kind='text' THEN substr(m.body,1,120) ELSE '' END
 FROM chat_setting c JOIN messages m ON m.jid=c.jid AND m.id=c.id
 LEFT JOIN post_flags f ON f.jid=c.jid AND f.id=c.id
 WHERE c.jid=? AND c.kind='message_pin' AND c.flag=1 AND (c.until=0 OR c.until>?)
 AND coalesce(f.hidden,0)=0 AND m.kind IN ('text','photo','video','sticker','audio','file','poll','location','contact')
 ORDER BY c.stamp DESC,c.id DESC`, jid, time.Now().UnixMilli())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	pins := []object{}
	for rows.Next() {
		var id, kind, body string
		var until int64
		if err = rows.Scan(&id, &until, &kind, &body); err != nil {
			return nil, err
		}
		pins = append(pins, object{"id": id, "until": until, "kind": kind, "text": body})
	}
	return pins, rows.Err()
}
