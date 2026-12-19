package whatsapp

import (
	"fmt"
	"testing"
	"time"

	"github.com/polymorfa/hypermeow/proto/waCommon"
	e2e "github.com/polymorfa/hypermeow/proto/waE2E"
	"github.com/polymorfa/hypermeow/proto/waHistorySync"
	"github.com/polymorfa/hypermeow/proto/waWeb"
	"github.com/polymorfa/hypermeow/types"
	"github.com/polymorfa/hypermeow/types/events"
	"google.golang.org/protobuf/proto"
)

func pinEvent(id string, at int64, duration uint32, on bool) *e2e.Message {
	action := e2e.PinInChatMessage_PIN_FOR_ALL
	if !on {
		action = e2e.PinInChatMessage_UNPIN_FOR_ALL
	}
	return &e2e.Message{PinInChatMessage: &e2e.PinInChatMessage{Key: &waCommon.MessageKey{ID: &id}, Type: action.Enum(), SenderTimestampMS: &at},
		MessageContextInfo: &e2e.MessageContextInfo{MessageAddOnDurationInSecs: &duration}}
}

func TestHistoryMessagePins(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.DefaultUserServer)
	jid := j.String()
	now := time.Now().UnixMilli()
	first := &waCommon.MessageKey{ID: proto.String("first"), RemoteJID: &jid}
	second := &waCommon.MessageKey{ID: proto.String("second"), RemoteJID: &jid}
	metadata := &waWeb.WebMessageInfo{Key: first, PinInChat: &waWeb.PinInChat{Key: first, Type: waWeb.PinInChat_PIN_FOR_ALL.Enum(), SenderTimestampMS: proto.Int64(now - 1000), MessageAddOnContextInfo: &waWeb.MessageAddOnContextInfo{MessageAddOnDurationInSecs: proto.Uint32(600)}}}
	attached := &waWeb.WebMessageInfo{Key: second, MessageTimestamp: proto.Uint64(20), Message: &e2e.Message{Conversation: proto.String("second text")}, MessageAddOns: []*waWeb.MessageAddOn{{MessageAddOnType: waWeb.MessageAddOn_PIN_IN_CHAT.Enum(), MessageAddOn: pinEvent("second", now, 0, true), AddOnContextInfo: &waWeb.MessageAddOnContextInfo{MessageAddOnDurationInSecs: proto.Uint32(500)}}}}
	body := &waWeb.WebMessageInfo{Key: first, MessageTimestamp: proto.Uint64(10), Message: &e2e.Message{Conversation: proto.String("first text")}}
	h := &events.HistorySync{Data: &waHistorySync.HistorySync{Conversations: []*waHistorySync.Conversation{{ID: &jid, Pinned: proto.Uint32(2), Messages: []*waHistorySync.HistorySyncMsg{{Message: metadata}, {Message: attached}, {Message: body}}}}}}
	s.history(h)
	s.history(h)
	for _, phase := range []string{"recent", "sync", "pins"} {
		page, err := s.thread(request{JID: jid, Phase: phase})
		if err != nil {
			t.Fatal(err)
		}
		pins := page["pins"].([]object)
		if len(pins) != 2 || pins[0]["id"] != "second" || pins[0]["until"] != now+500000 || pins[1]["text"] != "first text" || pins[1]["until"] != now+599000 {
			t.Fatal(phase, pins)
		}
		if phase == "pins" && len(page) != 1 {
			t.Fatal("pins-only read included history")
		}
	}
	// Out-of-order history and equal-clock duplicates cannot undo an unpin.
	s.handle(sample(j, "unpin", now/1000, pinEvent("second", now, 0, false)))
	s.history(h)
	pins, err := s.messagePins(jid)
	if err != nil || len(pins) != 1 || pins[0]["id"] != "first" {
		t.Fatal(pins, err)
	}
	if len(messagesByID(t, s, j)) != 2 {
		t.Fatal("pin event leaked into timeline")
	}
	var rank int64
	if err = s.db.QueryRow("SELECT until FROM chat_setting WHERE jid=? AND kind='pin'", jid).Scan(&rank); err != nil || rank != -2 {
		t.Fatal("chat rank changed", rank, err)
	}
}

func TestMessagePinPrivacyAndExpiry(t *testing.T) {
	_, s := local(t)
	j := types.NewJID("123", types.GroupServer)
	jid := j.String()
	now := time.Now().UnixMilli()
	for i, kind := range []string{"text", "once", "ephemeral", "masked", "deleted", "notice", "unavailable", "file", "hidden", "expired", "other"} {
		id := kind
		if kind == "hidden" || kind == "expired" || kind == "other" {
			kind = "text"
		}
		m := pinEvent(id, now, 120, true)
		if id == "expired" {
			m = pinEvent(id, now-120001, 120, true)
		}
		if id == "other" {
			m.PinInChatMessage.Key.RemoteJID = proto.String("456@g.us")
		}
		s.handle(sample(j, fmt.Sprint("event", i), now/1000, m))
		if err := s.save(jid, id, 10, false, "", "fixture", kind, nil, false); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.db.Exec("INSERT INTO post_flags(jid,id,hidden) VALUES(?,'hidden',1)", jid); err != nil {
		t.Fatal(err)
	}
	pins, err := s.messagePins(jid)
	if err != nil || len(pins) != 2 || pins[0]["id"] != "text" || pins[1]["id"] != "file" || pins[1]["text"] != "" {
		t.Fatal(pins, err)
	}
	s.revoke(jid, "text", 11)
	s.insert(j, sample(j, "older", 11, pinEvent("expired", now-300000, 600, true)), false)
	pins, err = s.messagePins(jid)
	if err != nil || len(pins) != 1 || pins[0]["id"] != "file" {
		t.Fatal(pins, err)
	}
}

func TestMessagePinBeforeContactMapping(t *testing.T) {
	_, s := local(t)
	lid := types.NewJID("777", types.HiddenUserServer)
	pn := types.NewJID("123", types.DefaultUserServer)
	now := time.Now().UnixMilli()
	s.insert(lid, sample(lid, "action", now/1000, pinEvent("target", now, 600, true)), false)
	s.client.Store.LIDs = &linkedTestMapping{lid: lid, pn: pn}
	s.restoreLinkedHistory()
	s.handle(sample(pn, "target", 1, &e2e.Message{Conversation: proto.String("original")}))
	pins, err := s.messagePins(pn.String())
	if err != nil || len(pins) != 1 || pins[0]["until"] != now+600000 {
		t.Fatal(pins, err)
	}
	s.handle(sample(pn, "remove", now/1000, pinEvent("target", now+2, 0, false)))
	s.restoreLinkedHistory()
	pins, err = s.messagePins(pn.String())
	if err != nil || len(pins) != 0 {
		t.Fatal("old alias revived a pin", pins, err)
	}
}
