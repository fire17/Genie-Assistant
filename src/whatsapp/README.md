# Genie Chat linked devices

On Android, **Continue with WhatsApp** opens the QR link first. When WhatsApp shows **Android**, tap **Continue**. Genie starts the optional phone code request in the background after Android launches WhatsApp. It uses an explicitly entered number or a phone number available with existing permission. At the scanner, choose **Link with phone number instead**, long-press the code field and choose **Paste**. Approve only a link you initiated.

Genie attempts to copy the code as a sensitive clipboard item. Android may hide it in keyboard history or restrict background clipboard access. If Paste is unavailable, return to Genie to see the status. **Copy code** verifies the copy in the foreground. If the number is missing or incorrect, use **Cancel → Check your number** with the default settings, enter the correct number and continue. A declined, rate-limited or timed-out phone request leaves the QR link usable. There are no automatic code retries. QR rotation and **Reopen WhatsApp** use the same attempt.

For just one method on Android, go to **More linking options** and select **Link with phone number** or **Use QR instead**. QR alone does not generate a phone code. On desktop, scan Genie's QR using **WhatsApp → Linked devices → Link a device**, or choose phone linking and enter the displayed code on the phone.

Each installation has its own linked device. Genie registers the name **Genie Chat**. WhatsApp selects the approval label. Its phone-code protocol also requires a browser label, so it may display Chrome (Linux). After approval, tap the new entry under **Linked devices** to rename it **Genie Chat** if WhatsApp offers Rename.

Genie shows a check after WhatsApp confirms the link, then opens the inbox. While WhatsApp is on top, Android listens for that approval and requests a return to the current Genie Chat task. If the phone keeps WhatsApp in front, switch back to Genie Chat. An expired link can be retried.

On Android, **Cancel** stops the link and returns to **Check your number** by default. Edit the number and tap **Continue** to request a new code. To compare both behaviors, choose **Phone number** or **Welcome** under **After cancelling a link**, either here or in **More linking options**. Genie remembers the destination on this device. **Back** always returns to the welcome screen. Desktop cancellation also returns to welcome.

Never share a linking QR or code. The Android QR URL stays in the native handoff. The desktop generates the image locally. Neither host reads your notification tray.

The inbox menu lets you unlink. If a device is offline, use Linked devices in WhatsApp to revoke its access. Genie clears local history when it receives revocation. The app keeps its database in Android’s private no-backup directory or a private per-user desktop configuration folder. Database files contain sensitive information and rely on the device’s storage protection. Do not publish these files, screenshots of codes, traces or private chats.

## Coverage

- One Go engine handles linking, session persistence, direct and group history, live events, text sends, on-demand media and outgoing one-to-one audio. Hypermeow is the Whatsmeow fork used by the pinned Meowcaller release. One transport owns each linked device.
- The shared chat renderer requests the available history and loads older records in pages. WhatsApp controls history availability. Unsupported message types, disappearing messages and view-once content may require the original client. Photos, audio and videos up to 8 MiB can be requested. Outbound attachments, voice notes, background calling, video calls and imports of WhatsApp call logs are outside the current build. Recent calls display attempts made in Genie on this device.
- Both hosts ask for confirmation before sending, calling or unlinking. No assistant tool dispatches a WhatsApp send or call. Keep the calling window open. Android releases audio when the activity leaves the foreground.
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
