// SPDX-License-Identifier: AGPL-3.0-or-later
package main

import (
	"slices"
	"strings"
	"unicode/utf8"

	"go.mau.fi/mautrix-meta/pkg/messagix/table"
)

// Keep only the visible part of a Lightspeed sync. Its other tables can
// include sensitive logging, activity, contact, attachment and transport data.
const messengerWindow = 120

func messengerTrim(s string, n int) string {
	if len(s) <= n {
		return s
	}
	for n > 0 && !utf8.RuneStart(s[n]) {
		n--
	}
	return strings.Clone(s[:n]) + "…"
}
func (m *messengerClient) room(id int64) *messengerThread {
	t := m.threads[id]
	if t == nil {
		t = &messengerThread{chat: Chat{JID: messengerID(id)}, receive: make(chan struct{})}
		m.threads[id] = t
	}
	return t
}

func (t *messengerThread) add(p messengerPost) {
	if t.hidden || t.disappearing || p.ID == "" || len(p.ID) > 256 || p.At <= 0 || p.Text == "" {
		return
	}
	p.Text = messengerTrim(p.Text, 16384)
	for i, old := range t.messages {
		if old.ID == p.ID {
			if old.Encrypted && !p.Encrypted {
				return
			}
			if p.Text == old.Text {
				return
			}
			t.messages[i].Text = p.Text
			if i == len(t.messages)-1 && old.At >= t.chat.At {
				t.chat.Text = messengerTrim(p.Text, 500)
			}
			return
		}
	}
	if len(t.messages) >= messengerWindow && p.At < t.messages[0].At {
		return
	}
	isNew := p.At > t.chat.At
	if p.At >= t.chat.At {
		t.chat.At, t.chat.Text, t.chat.Mine = p.At, messengerTrim(p.Text, 500), p.Mine
		if !p.Mine && p.At > t.lastRead {
			if isNew {
				t.chat.Unread++
			} else {
				t.chat.Unread = max(t.chat.Unread, 1)
			}
		}
	}
	i := len(t.messages)
	for i > 0 && t.messages[i-1].At > p.At {
		i--
	}
	t.messages = slices.Insert(t.messages, i, p)
	if len(t.messages) > messengerWindow {
		t.messages = slices.Delete(t.messages, 0, 1)
	}
	close(t.receive)
	t.receive = make(chan struct{})
}

func (t *messengerThread) remove(mid string) {
	for i, p := range t.messages {
		if p.ID == mid {
			t.messages = slices.Delete(t.messages, i, i+1)
			if i == len(t.messages) && t.chat.At <= p.At {
				t.chat.Text = ""
				if i > 0 {
					prev := t.messages[i-1]
					t.chat.Text = messengerTrim(prev.Text, 500)
					t.chat.Mine = prev.Mine
				}
			}
			return
		}
	}
}

func (m *messengerClient) linkSecure(key, id int64, group bool) {
	if key <= 0 || id <= 0 {
		return
	}
	m.encryptedIDs[key] = id
	thread := m.room(id)
	if key != id {
		if old := m.threads[key]; old != nil {
			if thread.chat.Name == "" {
				thread.chat.Name = old.chat.Name
			}
			if old.kind == table.GROUP_THREAD || old.chat.Group {
				group = true
			}
			delete(m.threads, key)
		}
	}
	if group || thread.kind == table.ENCRYPTED_OVER_WA_GROUP {
		thread.kind = table.ENCRYPTED_OVER_WA_GROUP
		thread.chat.Group = true
	} else {
		thread.kind = table.ENCRYPTED_OVER_WA_ONE_TO_ONE
	}
}
func (m *messengerClient) canonical(key int64) int64 {
	if id := m.encryptedIDs[key]; id > 0 {
		return id
	}
	return key
}
func (m *messengerClient) syncThread(row table.ThreadInfo, at, from, unread, muteUntil, groupSettings int64, text string, disabled, disappearing bool) {
	key := row.GetThreadKey()
	if key <= 0 || row.GetThreadType() == table.FOLDER {
		return
	}
	if key != m.canonical(key) && row.GetFolderName() == "e2ee_cutover" {
		return
	}
	t := m.room(m.canonical(key))
	t.verified = true
	// Only complete thread rows carry the folder and notification settings.
	// Unknown group settings must not bypass mention-only restrictions.
	t.alertInbox = row.GetFolderName() == "inbox" && groupSettings == 0
	t.muteUntil = muteUntil
	if t.kind.IsWhatsApp() && (row.GetThreadType() == table.ENCRYPTED_OVER_WA_GROUP || row.GetThreadType() == table.GROUP_THREAD) {
		t.kind = table.ENCRYPTED_OVER_WA_GROUP
	}
	if !t.kind.IsWhatsApp() && row.GetThreadType() != table.UNKNOWN_THREAD_TYPE {
		t.kind = row.GetThreadType()
	}
	t.hidden = false
	switch row.GetFolderName() {
	case "e2ee_cutover", "blocked", "spam", "pending", "archived":
		t.hidden = true
	}
	t.blocked = disabled || row.GetCannotReplyReason() != ""
	t.disappearing = disappearing
	if t.hidden || t.disappearing {
		if t.kind.IsWhatsApp() && len(t.messages) > 0 {
			m.saveSoon()
		}
		t.messages = nil
		t.chat.Text = ""
		t.chat.Unread = 0
		t.chat.At = 0
		return
	}
	t.chat.Group = !t.kind.IsOneToOne()
	if row.GetThreadName() != "" {
		t.chat.Name = messengerTrim(row.GetThreadName(), 384)
	}
	t.lastRead = max(t.lastRead, row.GetLastReadWatermarkTimestampMs())
	if at >= t.chat.At {
		t.chat.At = at
		t.chat.Mine = from == m.self
		if unread >= 0 {
			t.chat.Unread = unread
		}
		if text != "" {
			t.chat.Text = messengerTrim(text, 500)
		}
	}
	if t.lastRead >= t.chat.At {
		t.chat.Unread = 0
	}
}

func (m *messengerClient) apply(batch *table.LSTable) bool {
	if batch == nil {
		return false
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.invalid {
		return false
	}
	for _, x := range batch.GetLSExecuteFirstBlockForSyncTransactionV4() {
		if x != nil && x.DatabaseID == 1 && x.NextCursor != "" {
			m.cursor = x.NextCursor
		}
	}
	changed := false
	contact := func(id int64, name string, blocked bool) {
		if id <= 0 {
			return
		}
		if blocked {
			if len(m.blockedContacts) < 3000 {
				m.blockedContacts[id] = true
			}
		} else {
			delete(m.blockedContacts, id)
		}
		if name != "" && (len(m.names) < 3000 || m.names[id] != "") {
			m.names[id] = messengerTrim(name, 384)
		}
		changed = true
	}
	for _, u := range batch.LSDeleteThenInsertContact {
		if u != nil {
			contact(u.GetFBID(), u.Name, u.BlockedByViewerStatus != 0)
		}
	}
	for _, u := range batch.LSVerifyContactRowExists {
		if u != nil {
			contact(u.GetFBID(), u.Name, u.IsBlocked || u.BlockedByViewerStatus != 0)
		}
	}
	// Never infer an encrypted address from a display name or downgrade it
	// to an ordinary SendMessageTask when the encrypted socket is unavailable.
	for _, v := range batch.LSUpdateThreadAuthorityAndMappingWithOTIDFromJID {
		if v == nil {
			continue
		}
		m.linkSecure(v.ThreadKey, v.ThreadJID, false)
		changed = true
	}
	for _, v := range batch.LSVerifyHybridThreadExists {
		if v == nil || v.ThreadKey <= 0 || v.ThreadJID <= 0 {
			continue
		}
		m.linkSecure(v.ThreadKey, v.ThreadJID, v.IsGroupThread || v.ThreadType == table.ENCRYPTED_OVER_WA_GROUP)
		t := m.threads[v.ThreadJID]
		t.verified = true
		t.lastRead = max(t.lastRead, v.LastReadWatermarkTimestampMS)
		if v.LastActivityTimestampMS > t.chat.At {
			t.chat.At = v.LastActivityTimestampMS
			if t.chat.At > t.lastRead {
				t.chat.Unread = 1
			}
		}
		if t.chat.At <= t.lastRead {
			t.chat.Unread = 0
		}
		changed = true
	}
	for _, v := range batch.LSCreateOpenToE2EEThreadLink {
		if v == nil || v.ArmadilloThreadID <= 0 {
			continue
		}
		id := m.canonical(v.ArmadilloThreadID)
		m.linkSecure(v.ArmadilloThreadID, id, false)
		m.linkSecure(v.OpenThreadID, id, false)
		changed = true
	}
	for _, r := range batch.LSDeleteThenInsertThread {
		if r == nil {
			continue
		}
		m.syncThread(r, r.LastActivityTimestampMs, r.SnippetSenderContactId, r.UnreadMessageCount, r.MuteExpireTimeMs, r.GroupNotificationSettings, r.Snippet, r.DisableComposerInput, r.IsDisappearingMode || r.DisappearingSettingTtl > 0)
		changed = true
	}
	for _, r := range batch.LSUpdateOrInsertThread {
		if r == nil {
			continue
		}
		m.syncThread(r, r.LastActivityTimestampMs, r.SnippetSenderContactId, -1, r.MuteExpireTimeMs, r.GroupNotificationSettings, r.Snippet, r.DisableComposerInput, r.IsDisappearingMode || r.DisappearingSettingTtl > 0)
		changed = true
	}
	for _, r := range batch.LSUpdateThreadMuteSetting {
		if r != nil {
			if t := m.threads[m.canonical(r.ThreadKey)]; t != nil {
				t.muteUntil = r.MuteExpireTimeMS
				changed = true
			}
		}
	}
	for _, r := range batch.LSVerifyThreadExists {
		if r == nil || r.ThreadKey <= 0 {
			continue
		}
		t := m.room(m.canonical(r.ThreadKey))
		if t.kind == table.UNKNOWN_THREAD_TYPE || r.ThreadType.IsWhatsApp() {
			t.kind = r.ThreadType
			t.chat.Group = !t.kind.IsOneToOne()
			if r.FolderName != "" && r.FolderName != "inbox" {
				t.hidden = true
			}
		}
	}
	insert := func(thread, from, at int64, id, text string, redacted bool) {
		t := m.threads[m.canonical(thread)]
		if t == nil || t.hidden || t.kind.IsWhatsApp() {
			return
		}
		changed = true
		if redacted {
			t.remove(id)
			if at == t.chat.At {
				t.chat.Text = ""
			}
			return
		}
		if text == "" {
			text = "📎"
		}
		t.add(messengerPost{Message: Message{ID: id, At: at, Mine: from == m.self, Text: text}, From: from})
	}
	// ToInsert drops MessageHiddenState. Inspect it on the original upsert.
	hidden := func(state any) bool {
		switch state {
		case nil, false, 0, int64(0), float64(0):
			return false
		default:
			return true
		}
	}
	add := func(p *table.LSInsertMessage, private bool) {
		if p != nil {
			insert(p.ThreadKey, p.SenderId, p.TimestampMs, p.MessageId, p.Text, private || hidden(p.ReplyMessageHiddenState) || p.IsUnsent || p.UnsentTimestampMs > 0 || p.EphemeralDurationInSec > 0 || p.EphemeralExpirationTs > 0 || p.MsUntilExpirationTs > 0)
		}
	}
	for _, p := range batch.LSUpsertMessage {
		if p != nil {
			add(p.ToInsert(), hidden(p.MessageHiddenState))
		}
	}
	for _, p := range batch.LSInsertMessage {
		add(p, false)
	}
	for _, p := range batch.LSDeleteThenInsertMessage {
		if p != nil {
			insert(p.ThreadKey, p.SenderId, p.TimestampMs, p.MessageId, p.Text, hidden(p.ReplyMessageHiddenState) || p.IsUnsent || p.UnsentTimestampMs > 0 || p.EphemeralDurationInSec > 0 || p.EphemeralExpirationTs > 0 || p.MsUntilExpirationTs > 0)
		}
	}
	for _, d := range batch.LSDeleteMessage {
		if t := m.threads[m.canonical(d.ThreadKey)]; t != nil {
			t.remove(d.MessageId)
			changed = true
		}
	}
	for _, e := range batch.LSEditMessage {
		for _, t := range m.threads {
			if t.kind.IsWhatsApp() {
				continue
			}
			for _, p := range t.messages {
				if p.ID == e.MessageID {
					p.Text = e.Text
					t.add(p)
					changed = true
					break
				}
			}
		}
	}
	read := func(id, at int64) {
		if t := m.threads[m.canonical(id)]; t != nil {
			t.lastRead = max(t.lastRead, at)
			if t.lastRead >= t.chat.At {
				t.chat.Unread = 0
			}
			changed = true
		}
	}
	for _, r := range batch.LSMarkThreadRead {
		read(r.ThreadKey, r.LastReadWatermarkTimestampMs)
	}
	for _, r := range batch.LSMarkThreadReadV2 {
		read(r.ThreadKey, r.LastReadWatermarkTimestampMs)
	}
	for _, r := range batch.LSChangeViewerStatus {
		if t := m.threads[m.canonical(r.ThreadKey)]; t != nil {
			t.blocked = r.CannotReplyReason != ""
			changed = true
		}
	}
	for _, r := range batch.LSMoveThreadToE2EECutoverFolder {
		delete(m.threads, r.ThreadKey)
		changed = true
	}
	for _, r := range batch.LSDeleteThread {
		delete(m.threads, m.canonical(r.ThreadKey))
		changed = true
	}
	if changed {
		if len(batch.LSDeleteThread)+len(batch.LSDeleteMessage)+len(batch.LSMoveThreadToE2EECutoverFolder) > 0 {
			m.saveSoon()
		}
		m.trimThreads()
	}
	return changed
}

// Keep the foreground working set bounded through reconnects.
func (m *messengerClient) trimThreads() {
	if len(m.threads) <= 250 && len(m.encryptedIDs) <= 1000 {
		return
	}
	ids := make([]int64, 0, len(m.threads))
	for id := range m.threads {
		ids = append(ids, id)
	}
	slices.SortFunc(ids, func(i, j int64) int {
		a, b := m.threads[i].chat.At, m.threads[j].chat.At
		if a < b {
			return -1
		}
		if a > b {
			return 1
		}
		return 0
	})
	for _, id := range ids[:max(0, len(ids)-250)] {
		delete(m.threads, id)
	}
	for k, v := range m.encryptedIDs {
		if m.threads[v] == nil {
			delete(m.encryptedIDs, k)
		}
	}
}
