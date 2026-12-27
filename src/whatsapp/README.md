# Genie Chat linked devices

On Android, **Continue with WhatsApp** keeps the loading screen visible while Genie requests a phone code. If Genie needs your number, enter it and tap **Continue**. When the code arrives, Genie copies it as a sensitive clipboard item, checks the copy and immediately opens the WhatsApp QR link for the same session.

When WhatsApp shows **Android**, tap **Continue**. At the scanner, choose **Link with phone number instead**, long-press the code field and choose **Paste**. Approve only a link you initiated. Android may hide sensitive clips from the keyboard history. If you need a fresh copy, return to Genie and tap **Copy code** or **Reopen WhatsApp**.

If the copy fails, Genie stays open for retry. If WhatsApp declines or times out on the code request, check your number or select **Use QR instead** to open the current QR without a code. Refreshing the QR and reopening WhatsApp do not request another code.

For just one method on Android, go to **More linking options** and select **Link with phone number** or **Use QR instead**. QR alone does not generate a phone code. On desktop, scan Genie's QR using **WhatsApp → Linked devices → Link a device**, or choose phone linking and enter the displayed code on the phone.

Each installation has its own linked device. Genie registers the name **Genie Chat**. WhatsApp selects the approval label. Its phone-code protocol also requires a browser label, so it may display Chrome (Linux). After approval, tap the new entry under **Linked devices** to rename it **Genie Chat** if WhatsApp offers Rename.

Genie shows a check after WhatsApp confirms the link, then opens the inbox. While WhatsApp is on top, Android listens for that approval and requests a return to the current Genie Chat task. If the phone keeps WhatsApp in front, switch back to Genie Chat. An expired link can be retried.

On Android, **Cancel** stops the link and returns to **Check your number** by default. Edit the number and tap **Continue** to request a new code. To compare both behaviors, choose **Phone number** or **Welcome** under **After cancelling a link**, either here or in **More linking options**. Genie remembers the destination on this device. **Back** always returns to the welcome screen. Desktop cancellation also returns to welcome.

Never share a linking QR or code. The Android QR URL stays in the native handoff. The desktop generates the image locally. Neither host reads your notification tray.

The inbox menu lets you unlink. If a device is offline, use Linked devices in WhatsApp to revoke its access. Genie clears local history when it receives revocation. The app keeps its database in Android’s private no-backup directory or a private per-user desktop configuration folder. Database files contain sensitive information and rely on the device’s storage protection. Do not publish these files, screenshots of codes, traces or private chats.

## Coverage

- One Go engine handles linking, session persistence, direct and group history, live events, text sends, on-demand media and incoming and outgoing audio, including group calls to selected participants. Hypermeow is the Whatsmeow fork used by the pinned Meowcaller release. One transport owns each linked device.
- New Chat includes synced contacts, self and manual international numbers. Only tapping a complete number requests a lookup. Opening the chat never sends a message.
- Start an audio call from a linked group by selecting the specific members to ring. Tap **Call** once. The host rechecks group membership before dialing.
- Hold a conversation or a message to check it, then tap more rows. The header shows a count and actions for the selection. Back cancels selection. Removing messages from Genie offers a short undo. Deleting for everyone has a separate confirmation.
- Choose New group from the inbox menu. Search existing direct conversations and review the proposed group name and participants. Android or desktop asks for a final confirmation. If WhatsApp cannot add everyone, Genie shows unconfirmed participants and sends no private invitations.
- The inbox and conversation menus search synced messages by text, date, author and type. The contact page opens media, files, links and starred messages. Choose a result to open its context and use the latest-messages button to return.
- Recording, uploading and playing voice messages have no Genie duration or size limit. The host verifies downloaded audio before playback. Long notes need local disk space and a supported codec. Service and device constraints still apply. Full photos, videos and WebP stickers with verified descriptors use seekable downloads. Outgoing attachments are staged privately on disk without a Genie file-size cap. Supported documents stream to the chosen destination. Inline text previews are available up to 64 KiB. Legacy fallback media still use an 8 MiB budget. Disappearing, view-once and unsupported incoming content may require the original client.
- Opening a visible conversation syncs the read position with the linked account. Loading previews, search results or older history leaves it alone. Messages arriving below the visible position stay unread. Reads from other linked devices update Genie and its Android alerts.
- Grey double checks indicate delivery. Blue double checks indicate reading. Voice playback has a separate blue microphone. Message details show the available times and group member receipts. Public read and played receipts follow the account’s privacy setting. If the setting is unavailable, Genie sends only self receipts. Pending updates retry after reconnection.
- On Android, background message alerts are optional. New and existing installations show names and messages by default unless you saved a different choice. Select **Private** in **Notification style and sounds** to hide content for all chats. Android controls lock-screen visibility. A private digest combines unread counts. Rich alerts show up to five recent chats with cached portraits or initials, message time, group author when known, and inline reply for supported messages. Tap a conversation alert to open the matching chat. New arrivals during catch-up share a sound window. Older messages and corrections arrive quietly. Recent calls show activity on this installation. Receiving calls with the app closed, in-app video and import of the full WhatsApp call log remain open.
- Polls support single and multiple answers, changes and vote withdrawal. Tallies reflect locally synced votes. History without the original poll may be incomplete.
- Use **Send** or **Call** once for the chosen destination. Releasing an unlocked voice recording sends it. Lock a recording to listen before sending, or slide to cancel. Unlinking and deleting for everyone still ask for confirmation. No assistant tool dispatches a WhatsApp send or call. Keep the calling window open through connection. Android can continue a connected call in the background with permission for notification controls. Use the ongoing notification to return, mute or hang up. Otherwise keep Chat visible.
- This integration uses an unofficial linked-device client. Treat it as experimental. The public website offers an isolated preview at [the setup screen](https://assistant.akeyo.io/?view=whatsapp). The public preview has no WhatsApp backend.

## Build and check

From the repository root with Go, a C toolchain and Node installed, run

```sh
node src/chat/build.cjs
bash src/whatsapp/desktop.sh
(cd src/whatsapp && go test ./...)
node android/test-whatsapp.cjs
```

The desktop launcher serves the bundled UI in the default browser over loopback. The per-launch capability is scoped to that browser session. On macOS open the resulting app bundle. On Linux and Windows start the executable inside the output folder and keep the bundled HTML beside it. Close the tab when finished. An idle host shuts down automatically.

Android uses JNI for JSON requests and signed 16-bit, little-endian mono audio at 16 kHz. The desktop host uses the same request interface and PCM frames over a local, authenticated WebSocket. iOS still needs a host and a real-device test.

Tests use temporary storage and synthetic content. A complete real-device check requires the account owner to link, compare personal and group threads, confirm delivery to a willing contact, check audio in both directions, restart and verify unlinking.
