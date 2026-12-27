# iPhone acceptance checklist

R444 tracks Android parity. R449 tracks the screen edges. Build the shared
page with `node src/chat/build.cjs`. Exercise both the installed root and an
existing installation at `/iphone/app.html`. The native iOS shell loads the
same web interface and needs its own device checks.

| Surface | Local coverage | Remaining acceptance |
| --- | --- | --- |
| Inbox and navigation | The Android selector implementation, layout preferences, media settings and Realtime editor run in the installed page. Mobile checks cover Hebrew and English, selection, reload, rotation, drafts and tapping all six channel switches. | Check one-handed swipes, VoiceOver focus and switching accounts on physical iPhones. |
| Canvas and keyboard | The shared thread and Direct use one viewport measurement. The dock test compares all four hit targets before and after rotation with a short visual viewport at first paint. It also covers genuinely short windows and focused inputs. | Check cold launch, lock and resume, keyboard transitions and rotation on devices with and without a home indicator. |
| Upgrade and reconnect | Worker and upgrade fixtures cover both app entry points, interrupted updates, cached assets, local history and offline reopening. | Verify a signed-in upgrade and a long offline interval without relinking. |
| WhatsApp and Telegram | The packaged clients support local sessions and message flows. Browser checks use synthetic accounts. | Verify provider sign-in, actual delivery, contacts, drafts and reconnect on iPhone. WhatsApp calling and call recording are still missing. |
| Notifications | Local and worker fixtures cover permission choices, redaction, previews and opening a conversation. | Test real push delivery with the phone locked, after the app closes and after restarting iOS. |
| Direct | Text, voice notes and media have offline and interrupted-transfer checks between web profiles. | Verify an Android native peer and a suspended iPhone together. |
| Connections and contacts | The web directory and selected contacts use separate browser and native adapters. SMS offers a Messages handoff. | Check system pickers and pairing with a second physical device. SMS history and background carrier access are missing. |
| Other providers | Meta services have external handoffs. Google grants are read-only. Codex has a separate browser runtime preview. | Integrated Meta inboxes, Google writes and native-equivalent local provider sessions remain open. |

## Visual pass

1. Install on the Home Screen and launch into a populated inbox. Check that
   all four tab labels can be tapped with the update banner visible and hidden.
2. Select people, agents and both. Repeat with the selector locked open and
   with a right-to-left interface. Check New chat in landscape.
3. Start a multiline draft, switch keyboards, rotate, lock and resume. Keep the
   caret, text and current reading position. The last row must clear the keyboard
   once. Check the same sequence in Direct and the attachment caption.
4. Open the connection settings on a small phone. Check the sixth switch and
   scroll to the final connector. Verify that the system gesture area never
   intercepts a button.
5. Check zoom and large text, then repeat on the native host. Record the iOS
   version, viewport and action sequence without personal content.
