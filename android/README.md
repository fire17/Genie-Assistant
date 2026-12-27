# Genie on Android

[Calls, sending and remaining confirmations](CHAT-ACTIONS.md)

[Video links, offline copies and managed yt-dlp](video/README.md)

The Android QA package is `io.akeyo.genie.qa`. It registers a digital assistant and a system-bound voice interaction session. It leaves the Home role to your existing launcher. The magic line, widgets and chat renderer load from bundled assets on an isolated origin. The demo uses synthetic chats. Connected accounts show real messages.

Get the [current signed QA release](https://github.com/fire17/Genie-Assistant/releases/tag/genie-qa) or read [how updates work](UPDATES.md).

## Link Genie for Mac

In **My connections** on the Mac, display a fresh Android pairing code. Scan it with the Android camera and open Genie. If your camera only offers text, paste it in **Channels and connections → Genie · Mac**. Use **Get a new code** if two minutes have passed.

Choose **Compare codes**, verify the six digits on both screens, approve on the Mac, then confirm the device label and service status sharing on Android. The internet option may use a relay that sees network addresses. The local option uses the same Wi-Fi network. A scan alone never approves a connection. Photos are shared individually. Profile preferences and chat organization require separate opt-ins on both devices. Sign in to messaging providers separately.

**Channels and connections → My connections** shows device and service views. A linked device reports its own availability while the app is active. Old reports carry a timestamp. Existing links require separate opt-in before posting status. The phone keeps each approved Mac directory in its own encrypted record. Additional Macs and web browsers share only directory status. Profile and photo features remain tied to the primary link. Never send profile data or messages based on a directory entry alone.

## Set up your phone

1. Install the signed APK and open **Genie Chat**. Continue with WhatsApp, choose another message source or explore the demo. The gear on the welcome screen and **⋮ → Settings** in the inbox open the same settings page. You can set up the assistant before connecting an account.
2. Open **Settings → Genie Assistant** and tap **Digital assistant**. Choose Genie in Android and confirm. If Android skips the dialog, use **Android defaults** on the same page and select Genie under **Digital assistant app**.
3. Open **Magic line** in Genie Assistant. Select **Home only** to float the line above your existing launcher. Follow the Android prompts for display over apps and usage access where needed. Genie checks the resumed launcher locally. It does not save or share app history. **All apps** needs only the overlay permission. Drag the line vertically to place it above your dock. **Off** hides it.
4. For Realtime voice, open **Settings → Genie Link**. Choose **Copy code** or **Share**. Send the invitation privately to your trusted owner, then return to Genie. The code expires after ten minutes. Android speech recognition handles unpaired commands where available.
5. On the owner computer, open **More → Genie Link · Android** on the local Genie site. Paste the invitation, compare the eight fingerprint characters and approve the phone. The complete invitation pins the phone’s public key. Always compare both screens when typing the shorter code manually.
6. Tap the line or invoke the system assistant. Accept Android’s microphone prompt on first use. The waves should appear over the current screen. Ask for a timer or forecast to reveal a card. Pull it up to expand, tap outside to fold it, and tap the line to end the conversation.

### Message sources

Open **⋮ → Message sources** in the inbox or **Other message sources** on the welcome screen.

- **SMS** and contact names follow Android permissions. Genie asks for missing permissions once when starting the inbox. Reading SMS includes verification codes. Manage access in Android app settings. Contact names are optional. Replying by SMS may incur carrier charges.
- **WhatsApp** text, replies and mentions use the Send action. Check the selected channel under the contact name. In a private chat, **⋮ → Genie Direct** lets you invite someone who also uses Genie.
- **Genie Direct** keeps the same attachment tray, camera and voice recorder. Update both phones and keep both online. Photo and video albums, documents, audio, stickers and voice notes travel over the paired Iroh connection. A channel change cancels an unconfirmed selection. Retry an interrupted send in the review screen. Genie checks the content hash and stores the file before acknowledging it. A failed transfer stays on Direct. Double checks mean the peer device stored the message.
- Shared contacts and static map pins open from conversation cards. Direct polls support multiple choices, changes and withdrawals on the original message. Older versions show readable text. A vote appears as text until the page containing its question loads.
- **Listen once** requires support on both phones. The first playback tap consumes the note. Closing the chat, ending playback or leaving the app ends access. The sender cannot replay it. An older receiver declines the transfer before receiving any audio.
- **Telegram** supports a phone code, two-step verification and QR sign-in. The public build needs one-time [Telegram application setup](telegram/README.md) on the phone.
- **Gmail** opens the Android Google account picker. Access starts read-only. Google grants mailbox-wide read access even though Genie displays Inbox threads. Use **Manage connection** to enable replies, refresh or disconnect locally. To revoke the underlying grant, use [Google account connections](https://myaccount.google.com/connections).

### Message notifications

**⋮ → Notification style and sounds** controls previews across connected chats. Conversation previews are the default on both upgrades and new installs. Private mode keeps names, text and inline replies out of alerts. Android still controls permissions and lock-screen visibility.

Live sources inherit enabled chat notifications. You can turn them on or off separately under **Other connected chats**. WhatsApp can receive messages through its background connection. Other sources need an active client or a fresh inbox update. The first inbox load and older pages stay quiet. Telegram follows conversation and account notification settings. Gmail and Meta require an eligible unread message. SMS alerts can include sensitive messages such as verification codes. Notification taps carry a temporary random key that only the current session can resolve.

### Provision Gmail for Android QA

The project owner [registers the Android client](https://developer.android.com/identity/authorization) once. Enable the Gmail API, configure the consent screen and add the intended test accounts in the selected Google Cloud project. Register these **public identifiers** for the signed QA build.

| Field | Value |
| --- | --- |
| Package | `io.akeyo.genie.qa` |
| Signing certificate SHA-1 | `FD:1D:5A:C1:59:87:75:4A:BC:8A:D0:BD:26:AA:CC:72:4C:2C:65:7A` |
| Read access | `https://www.googleapis.com/auth/gmail.readonly` |
| Optional replies | `https://www.googleapis.com/auth/gmail.send` |

Review Google's [scope requirements](https://developers.google.com/workspace/gmail/api/auth/scopes) before distributing beyond the test audience. Use a test account to check selection, cancellation, Inbox loading and a reviewed reply to a test recipient. A successful account picker alone does not prove access.

### Genie Chat on Home

Genie Chat is the only launcher entry. Existing Genie Chat pins target the same activity. If the old Genie icon disappears after updating, drag Genie Chat from the app drawer to Home. There is no additional shortcut prompt.

Messages and requests to show messages bring the Chat task forward. A widget opens in a temporary assistant window. Leaving the task releases the window and preserves the draft. Direct dictation stays with the live writing session.

### How the line activates

**Settings → Genie Assistant → Magic line → When you tap the line** offers two routes. Keep Genie selected as the default digital assistant so Android keeps the idle line service available. Both routes use the same voice transport. After pairing, the overlay starts the microphone, speaker and animated line natively. A plain conversation can run entirely within that overlay.

On a paired, unlocked phone with microphone permission, pressing the line starts local capture. The opening audio waits in memory for a confirmed tap and validated connection. Dragging or cancelling discards it. The buffer has a 25-second ceiling. A failed connection ends the call.

The shared panel prepares behind the native voice strip during the first turn. A tool request or error activates it. The panel inherits the open voice session, both meters, the animation phase and the current microphone turn. No second microphone is started. Chat and widgets use [Android controls and drawing](../src/panels/README.md) over the shared layout. Smart Dictation, rich media and sensitive confirmations still use the shared page. An unpaired device or a device without a supported native library starts with the shared panel renderer.

- **Android assistant** is the default. The line requests an Android voice session. The system gesture enters that same session directly. With overlay access the callback stays windowless and starts the same floating surface as a direct tap. This keeps the navigation area and saved line position stable. Gestures without overlay access use a transparent Android voice window.
- **Direct overlay** opens the voice surface from the line using its display-over-apps permission. The normal Android assistant gesture still invokes the system session. Both routes leave the launcher in place.

Open the app icon explicitly for onboarding or settings. A voice session never forwards you to the setup activity. The non-exported permission host only asks Android for microphone consent. Dismissing the session stops microphone capture. Genie Link has a separate lifetime.

### Cards and schedules

Ask to see alarms, timers, reminders or the calendar to open a full list. A new clock appears in the dock. Tap outside once to dismiss the card or drag the handle down to minimize. The **שוליים של כרטיסים** slider in Genie settings changes the inset of both card sizes. The borderless dock still spans the display.

Genie stores the Android schedule privately on the device. The next deadline uses Android AlarmManager. If exact scheduling is unavailable, the phone may delay alerts. Select **הרשאה לתזמון מדויק** in Genie settings to open Android’s access screen. The web version still needs its tab open.

When a Genie panel is active it handles the custom sound and snooze controls. With the panel closed, audible alerts use a seven-second device alarm tone. Silent alerts remain silent. Check your alarm volume, scheduling permissions and behavior on a locked phone before relying on these alerts.

### Startup and task reuse

The launcher opens Chat without starting voice capture. The system assistant callback and the Magic line still use overlays. The lab checks for a single reusable task, samples cold launch frames for a white top band and counts independent voice strip frames while opening a card. Also check the transition on a physical phone because sampling can miss a single frame.

### Returning home

Press **Home** once to end the live session, dismiss the keyboard and reveal the resting Magic Line. The overlay retracts toward the saved line height. Android's **Back** button still navigates one level at a time. A draft remains unsent and is available when you reopen its conversation in the same Android process. Home does not confirm a proposal or send a voice note. The line still honors the configured visibility mode.

The assistant callback and direct window handle Android's Home signal even if the launcher was already in front. The system voice window handles the system dismissal callback. The browser preview uses the bottom gesture bar. Run `node scripts/home-return.cjs` to exercise the browser preview with standard and reduced motion.

### Speaker and interruption checks

The phone renders the idle line and the active canvas at the same saved screen pixel. Both tap routes keep the eligible Home line attached throughout the call. To test, drag the line to another height, tap to speak and tap again to cancel. The glow should settle on the same horizontal axis without a blank interval.

Paired calls use a native microphone and speaker in Android communication mode. Genie requests platform echo cancellation where available. A local filter compares the microphone to a short history of actual playout to suppress delayed copies. The microphone stays live through the reply. Starting a new spoken turn flushes queued output. Ending the call releases the audio resources and clears the route Genie selected.

The device lab checks the native audio path with a test tone before pairing, samples the line during dismissal and compares the two tap routes. Synthetic delayed copies and simultaneous speech are covered separately. For an acoustic check, disconnect headphones, use ordinary speaker volume, ask for a long answer, listen silently and then interrupt partway through the next answer. Expect one reply in the quiet case and a prompt switch to the new request in the second case. Repeat after a quick close and reopen.

### Smart Dictation in chat

With a paired phone, open a conversation and use **⋮ → כתיבה קולית חכמה**. You can also ask Genie to write a message to a contact during a live call. Start speaking when the panel shows **מקשיבה**. Try “ניפגש בשש, בעצם בשבע, ותוסיפי לב” and then “תקריאי לי את המשפט האחרון”. Tap **סיום** to review. Sending requires a separate tap.

The phone passes the original audio turn and the current draft to the shared Composer editor. Partial captions appear in the preview. Only a completed, validated edit can replace the draft. Manual typing wins over a late edit. The editor has no phone tools. Readback uses Android’s existing speaker path and stops on interruption. A phone paired before this update can keep its existing link.

## Automatic reconnection

The invitation establishes a temporary Iroh channel. The computer verifies a challenge encrypted to the phone's Android Keystore key. After approval it seals an APIPlan app credential, session configuration and independent long-lived link identity to the phone. The APK contains no APIPlan key. Direct Realtime 2.1 works independently of the computer. Direct calls use the native microphone, TLS WebSocket, shared phone actions and local playback. They do not use the desktop transcript archive or Compose editor.

Android keeps the selected voice interaction service bound. The app starts its native Iroh listener when that process starts. It restores the trusted identity, checks the connecting computer’s public key and rebinds after network changes. **Pause automatic connection** and **Resume automatic connection** preserve voice access. **Unlink and remove voice access** removes the local credentials. Revoke the dedicated key at the provider if your phone is lost. A force-stop or OS network restriction can interrupt availability. Open Genie again after a force-stop. Keep app data when upgrading.

The private owner service runs `android/lab/phone.py STATUS_PATH` with the invitation, endpoint, session, key-file path and private directory passed via stdin. It waits for explicit approval before reading the key. The owner starts `python3 android/lab/companion.py PRIVATE_DIRECTORY` after pairing and on service startup. The companion uses its own scoped key and reconnects after a lost heartbeat. Use a private directory outside the repository. One phone is active per directory.

### Debug builds and screen timing

The local owner console uses [the dashboard assets](lab/console/phone.html) at `/phone-link` and `/phone-link/app.js`. Its same-origin state route reads only the current companion report. Keep the service on loopback, outside the public preview. The browser test in `android/lab/console/test.cjs` uses a synthetic report and intercepts every request.

From QA build 44, an authenticated Genie Link heartbeat reports the running Android version code and package update time. The owner companion records first observation separately. The existing package-replaced receiver starts the process on eligible upgrades. Opening the app also starts presence. Until a new heartbeat arrives, a successful APK transfer is only a delivery receipt.

On QA and beta builds, accepting a Genie Link pairs the phone with one trusted computer and turns on background connectivity and screen timing. The invitation explains this before sharing. An existing explicit opt-out survives updates. In Genie Link you can switch either off, pause both, or unlink. Screen timing stays off by default before pairing. Turning it off clears local observations and clears the companion timeline on its next successful heartbeat. Replacing the pairing resets the local history. Removing a link in the owner console clears its private archive.

The foreground service reuses the app connection. It posts a local notification with a stop action. It runs while the phone is paired and background mode is enabled. Android can still limit connectivity or require reopening after a force-stop. The separate short WhatsApp handoff service ends on approval, cancellation, error or timeout. If WhatsApp rejects a code, use **Couldn’t link?** to verify the account number and request a new code without the QR step. Neither control can approve a WhatsApp account.

The phone uses a monotonic clock for active time and tracks the frontmost Genie surface. A visit ends when the app loses the foreground or another surface covers it. A return starts a separate visit. The timeline contains named screens and actions, durations, timestamps and error categories. It cannot contain phone numbers, codes, screenshots, typed content, audio or exception strings. The separate **Share diagnostics** switch adds current assistant selection, voice state and fault for 15 minutes.

The phone sends up to 96 recent observations per heartbeat, with a bounded app-private cache for short restarts. The private companion merges overlapping sequences, keeps up to 500 observations across 13 sessions and 32 build records for up to seven days. Older events can roll off while offline. Test new identifiers in both the Android and companion allowlists. A public or multi-tester upload service is outside this QA channel.

### Developer sharing

In Releases → Development, start sharing once to remember the selected sources for that pairing. Leaving Genie, locking the screen and installing an update end the current stream. When the same paired phone returns to an unlocked, focused Genie window in development mode, the app opens a fresh stream. Stop sharing, disabling development, pausing the link or revoking screen timing ends automatic return. Signed preview approval is separate. Upgrading a previous one-time session never converts it to continuous sharing.

Choose **Layout** for controls and a text-free diagram with only Jerry’s scene in pixels. Choose **Genie window** before starting to show the paired viewer visible messages in the supported chat, inbox, release and Jerry views. Window mode uses a bounded foreground copy like Shake reports, without a system screen-sharing request. It excludes sign-in, protected dialogs, Incognito and view-once playback. Other apps and Android UI are outside the capture. Only the selected microphone and original Jerry voice are available in this mode. It does not capture general playback, calls or every audio path.

Jerry’s original audio and an authorized microphone can reconnect. Android requires fresh approval for other apps’ playback. Use the audio menu to grant it. The viewer clears frames, pending actions and audio on disconnect. It can follow new sessions from the same pairing within its observation window.

## Three separate workflows

- **Android · Build APK** packages and signs the app on main. It uploads the smaller `Genie-APK-arm64/Genie-arm64.apk` for ARM64 phones and the universal `Genie-APK/Genie.apk` for other devices and the emulator. Both use maximum ZIP compression on native libraries and bytecode. The ARM64 package installs directly and keeps every feature. It has no dependency on checks and no test step. The signing secrets are a dedicated base64 QA keystore and its password. Local builds without secrets use a temporary key.
- **Android · Checks** runs in parallel. It validates Kotlin, Java, shell and UI integration and exercises the peer protocol. Pages and Composer checks keep their own workflow.
- **Android · Publish updates** binds both packages and the signed UI to a specific build manifest. Owner pushes must pass Android Checks for that commit. Release verification checks file identity, signatures, ABI, shared UI and distribution. Use the selected physical phone for installation, UI, microphone, playback and restart evidence. Publishing never schedules an Android guest.


Use JDK 17 and an Android SDK containing platform 35 and build-tools 35.0.0. Run `android/build.sh` from the repository. For a CI artifact use an authenticated GitHub CLI and Python 3.11 or newer. The delivery helper checks the workflow, QA certificate and package name before handing the APK to the paired local transfer utility. For phone deliveries the helper uses the ARM64 artifact as soon as it is published, checks the version against the requested run, then sends it without waiting for the universal upload or device lab. The installer still needs phone-side consent.

```sh
python3 android/ship.py --phone --proof
python3 android/ship.py --run BUILD_RUN_ID --phone
python3 android/ship.py --run BUILD_RUN_ID --phone --abi universal
```

Phone transfers download into a unique temporary directory. It is removed on completion, cancellation or failure. Only use `--keep-apk` when a local copy is explicitly needed. Downloads without `--phone` remain under `build/delivery/<run>` or the chosen `--dest`. To resend, use the same build run ID while the Actions artifact is available.

## Using Genie Link with the disposable emulator

Open Android beside the phone preview or in More. On the paired Mac, choose **Start Android lab**. After startup, use **Test sound**, enable the microphone and tap the magic line. Taps and drags on the screen drive the emulator. Use Home to return to Genie. To switch to another browser, copy the private Pages link, disconnect the current viewer and open the link on the other device. Anyone with the link can control this test device while it is valid. Keep the link private. Do not use personal accounts or sensitive content in a shared CI environment.

The bridge can also be launched from a trusted local checkout with `iroh==1.1.0`, `websockets==13.1`, Python 3.11+ and the authenticated GitHub CLI. Configure a dedicated random 32-byte hex seed as the repository secret `GENIE_LAB_SEED` and a matching private file outside the checkout. Keep the invitation outside the checkout too. The local Genie service must be listening on port 43721 for voice.

```sh
python3 android/lab/link.py --seed "$PRIVATE_SEED_FILE" --invite "$PRIVATE_INVITE_FILE"
```

The browser uses the Irohman WebAssembly bindings in `docs/device` from [fire17/irohman](https://github.com/fire17/irohman) under its included MIT license. The browser's encrypted Iroh traffic uses a relay. The runner terminates that connection, handles touch and display, and connects to a shell-only abstract socket on the emulator. A second pinned Iroh connection carries voice between the runner and the local Realtime service. The browser does not get service credentials. Both public keys and a random session ID are public workflow parameters. The invitation holds the viewer's private key in a URL fragment which the page removes from history. One viewer at a time can connect.

Microphone input is 24 kHz mono PCM. The app receives it via its QA adapter, animates the user waves and forwards it to the local service. The reply passes through the guest Web Audio player. The guest returns the same PCM to the viewer. This tests Genie audio routing. It cannot attest to Android's physical microphone, the speaker, echo cancellation, other apps' audio or the quality of every network. Calls use the local service's normal archive policy. The workflow uploads no interactive screenshots, user audio, transcripts or invites. Connection health is visible only during a session. To end a session immediately, cancel its workflow in Actions.

## Repeat the checks

Run `node android/test-panels.cjs` to compare the Android binding coordinates with the browser layout at three phone sizes and exercise editing in both directions. The test also freezes and reverses a dock animation and checks that hit targets wait for the final frame. The device lab verifies mounted controls, swipes on the timer, the real keyboard and a tap on the alarm digits followed by a wheel change. It captures the compact and expanded timer, compact alarm and editor, inbox, conversation and keyboard twice on the same guest. The second capture uses the shared browser renderer. Open `compare.html` inside the downloaded Genie-proof artifact to drag between Android and the browser, see a single renderer or highlight the measured area. The report includes the compared bounds, average absolute channel difference, fraction with luminance difference above 32 and an exact-match flag. The tolerance check is a regression alarm. Only the exact flag indicates identical pixels inside the measured bounds.

Run `node android/test-viewport.cjs` with Chrome and playwright-core installed. The test loads the packaged Android interface offline. It opens inbox search, a conversation, ten widget types and Genie Compose. It checks control sizes, keyboard clearance, scroll space and the return to the original layout. The Android Checks workflow runs this separately from APK packaging.

The device lab also measures the actual window bounds and opens the Android keyboard. Compare `inbox.png`, `chat.png` and `typing.png` in the pre-session proof. The chat glass uses the website’s bundled artwork so launcher labels cannot show through it. No screen capture permission is needed on the phone.

Run `python3 -m unittest discover -s android/lab` with Pillow and the bridge dependencies installed. To measure the live browser connection, use a fresh guest with no other viewer. Install Playwright Core and Chromium for the test host, then run the following commands. The test uses a synthetic audio device, confirms an actual frame and returned audio samples, and disconnects.

```sh
GENIE_LAB_INVITE="$PRIVATE_INVITE_FILE" node scripts/device-browser.cjs
GENIE_LAB_INVITE="$PRIVATE_INVITE_FILE" node scripts/device-browser.cjs --pages
```

The UI displays the latest heartbeat round trip, the screen capture rate and cumulative seconds of guest mic and reply PCM. Only changed regions cross the display channel after the first image. Up to two images can be outstanding before capture waits for the viewer. A low capture rate or missing voice link triggers an in-session diagnostic. Check the GitHub job summary for step-specific recovery suggestions after a failed preflight.
