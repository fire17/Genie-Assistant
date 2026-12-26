package whatsapp

import (
	"context"
	"strings"
	"time"

	"github.com/polymorfa/hypermeow/appstate"
)

// Resolve at read time. History often arrives before the address book or
// the LID map, even on a link that has already stored thousands of chats.
// The first bound parameter is the full linked device JID, including its
// device number. Both contacts and aliases live in the same SQLite database.
// Only static column expressions are passed here. Never match by name or
// interpret an opaque LID as a phone number.
func contactSQL(jid, fallback string) string {
	return strings.NewReplacer("@peer", jid, "@fallback", fallback).Replace(`CASE WHEN @peer LIKE '%@lid' OR @peer LIKE '%@s.whatsapp.net' THEN
 (SELECT coalesce(nullif(trim(d.full_name),''),nullif(trim(a.full_name),''),
   nullif(trim(d.first_name),''),nullif(trim(a.first_name),''),
   CASE WHEN trim(@fallback,' +()-0123456789.')<>'' THEN @fallback END,
   nullif(trim(d.push_name),''),nullif(trim(a.push_name),''),
   nullif(trim(d.business_name),''),nullif(trim(a.business_name),''),@fallback)
  FROM (SELECT 1)
  LEFT JOIN whatsmeow_contacts d ON d.our_jid=?1 AND d.their_jid=@peer
  LEFT JOIN whatsmeow_contacts a ON a.our_jid=?1 AND a.their_jid=
   CASE WHEN @peer LIKE '%@lid' THEN
    (SELECT pn||'@s.whatsapp.net' FROM whatsmeow_lid_map WHERE lid=substr(@peer,1,instr(@peer,'@')-1))
   ELSE
    (SELECT lid||'@lid' FROM whatsmeow_lid_map WHERE pn=substr(@peer,1,instr(@peer,'@')-1))
   END)
 ELSE @fallback END`)
}

// Keep the contact patch cursor on reconnect. Never reset an already
// paired device or request the phone's native address book.
func (s *session) syncContacts() {
	ctx, cancel := context.WithTimeout(s.ctx, 45*time.Second)
	defer cancel()
	if s.client.FetchAppState(ctx, appstate.WAPatchCriticalUnblockLow, false, false) == nil {
		s.contactChange()
	}
}

// Coalesce a burst of contact events before refreshing visible pages.
func (s *session) contactChange() {
	if !s.pendingNames.CompareAndSwap(false, true) {
		return
	}
	go func() {
		select {
		case <-s.ctx.Done():
			return
		case <-time.After(180 * time.Millisecond):
		}
		s.pendingNames.Store(false)
		_ = s.repairConversations()
		s.contactRev.Add(1)
		s.notifyAlerts()
		s.rev.Add(1)
	}()
}
