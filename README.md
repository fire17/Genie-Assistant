# Genie Assistant

[Web and iPhone beta](https://assistant.akeyo.io/) · [Open the phone preview](https://assistant.akeyo.io/demo/) · [More](https://assistant.akeyo.io/demo/#more) · [Compose Replay](https://assistant.akeyo.io/compose.html) · [Requirements](https://assistant.akeyo.io/Genie-Requirements.html) · [Vision](VISION.md)

Tap the glowing line to play or stop a sample conversation. Explore messages, projects, wishes and calls. Try an [alarm](https://assistant.akeyo.io/demo/?view=alarm), [calendar](https://assistant.akeyo.io/demo/?view=agenda), [timer](https://assistant.akeyo.io/demo/?view=timer) or [settings](https://assistant.akeyo.io/demo/?view=settings). Pull up from a compact card for more controls.

The separate /demo/ page is a static preview of the Hebrew-first phone interface. Its chat data and Compose Replay example are for demonstration. Demo messages stay in the browser. Voice notes use the browser microphone only on request. Weather searches contact Open-Meteo. The local Realtime service, hotword listener, personal recordings, private traces, credentials and owner inbox are outside this release. No remote computer connection is enabled.

## Web and iPhone beta

Open [Genie Chat](https://assistant.akeyo.io/) on your computer or phone. Wide windows keep the list beside the open conversation for direct chats, notes and linked agents. The control beside Search expands sources and filters. Navigation sits below the inbox. Use **Ctrl+K** or **⌘K** to search the inbox. In direct Genie chats with a desktop keyboard, **Enter** sends and **Shift+Enter** inserts a line break. Narrow windows switch to one view at a time.

On iPhone, open the link in Safari. Tap **Share**, scroll to **Add to Home Screen**, keep **Open as Web App** on if shown, then tap **Add**. Launch Genie from its new icon. Keep it online for the first launch. The app caches its public files and can reopen offline. Your notes, wishes, projects and conversation history are stored locally. Clearing site data or deleting the app can remove them.

- Genie checks the public website for updates on launch, when you return, on reconnection and every minute while visible. No Genie Link or paired computer is needed. Tap **Update ready** to install a verified update. Finish recordings or sends and close extra Genie windows first.
- Under **More → Releases**, choose **Check now** or **Repair and reopen**. Repair checks the public app files and refreshes missing or damaged copies without clearing chats, drafts or linked accounts. Previously downloaded WhatsApp and Telegram modules can reopen offline. Connecting and syncing still need a network.
- **Older installations without an update banner** can upgrade in place. Open Genie from its existing Home Screen icon while online, allow the download to finish, then fully close all Genie windows for a few seconds and reopen that same icon. Keep the app and its website data. Deleting either can remove local sessions.
- **Continue with WhatsApp** starts an unofficial linked-device session on this browser. On iPhone enter the number registered with WhatsApp, including the country code. Genie tries to copy the code and open WhatsApp. Use **Copy code** and **Open WhatsApp** if needed. In WhatsApp go to **Settings → Linked Devices → Link a Device → Link with phone number instead**, then paste the code and return to Genie. A wide window offers a QR first. Never share a code or approve a link you did not start.
- Opening a new WhatsApp link downloads the companion on demand. It uses a dedicated WebAssembly worker and origin-private SQLite, with one active tab per browser profile. Use a regular browsing session and keep enough free storage. The browser can discard site data. Removing site data erases the local copy. Unlink using WhatsApp’s **Linked devices** as well. Keep the web app open for continuous sync. Genie resolves saved names from the linked account even after a delayed address-book sync. It joins split histories only when WhatsApp confirms an identity mapping. Conflicts such as competing drafts are left separate. Browser calls remain unavailable.
- **Channels and connections → Telegram → Connect on this device** uses the same client, sign-in screens and inbox as Android. The public version needs your own [Telegram app settings](https://core.telegram.org/api/obtaining_api_id) on first use. Enter them only in the installed app. Use a phone code or scan the QR on a signed-in device. The browser stores an encrypted session in IndexedDB, separate from WhatsApp. Telegram starts outside Main. Tap the Telegram source or change its switch in Channels and connections. To disconnect, use the Telegram row and check **Telegram → Settings → Devices**. Keep one Genie window open per session.
- **Channels and connections → Connect to GitHub** is also available on Android and in the desktop app. Enter your username or profile URL. Choose **Copy code and open GitHub**, paste the code on its own line in your public GitHub bio and save. Return to Genie for automatic verification. The code links one device address publicly to your account. Replacing it changes which device others can reach. GitHub sees username lookups when you add people and send messages. [GitHub lookup limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) apply. Both people must add each other in Genie and keep the app open. Private text travels through Genie and appears in its inbox only. To stop, disconnect in Genie and remove the code from your bio. Local history remains on the device.
- With WhatsApp connected, tap **Enable WhatsApp alerts** in the inbox and allow the system prompt if needed. Genie reuses an existing grant. **WhatsApp previews** default to showing names, text, group senders, captions and media labels subject to the device’s Lock Screen settings. Hide them in **Permissions and notifications**. A saved choice to hide content stays in effect. **Test** shows a sample with your current setting. Live previews use the exact unread alert on the phone and respect hidden, muted and archived chats.
- **WhatsApp when closed** automatically registers this device’s push subscription directly with WhatsApp after notification permission. You can turn background delivery off independently. Genie respects a previous opt-out and retries interrupted setup when the app is online. With previews enabled, a wake signal can start a brief, direct sync on supported WebKit devices even after all Genie windows close. The worker uses the existing local account and waits for a new unread message. No linked computer or Genie relay is needed. A busy account, limited background time, unavailable storage or a failed connection can still result in a generic notification. The permissions panel shows the last outcome without storing notification text or names. Turning off background alerts removes the subscription and its delivery status.
- Enable **Telegram and Genie Direct** under **Permissions and notifications** for alerts while these clients are running. Alerts omit names and message text. They cannot wake a suspended client. They are separate from WhatsApp and linked agent notifications.
- In **Channels and connections**, choose **Gmail → Connect on this device**, **Google Calendar** or **Google Drive** for read-only access to the Inbox, primary calendar or file details. First use requires a [Google OAuth web client](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid). Enable the matching API and add the app origin to Authorized JavaScript origins. Enter only the public client ID. Keep client secrets out of Genie. Each service prompts separately and access ends on disconnect, expiry or leaving the app page. To withdraw account consent, use [Google connections](https://myaccount.google.com/connections). The computer invitation remains available for Gmail.
- The Codex and Antigravity connections still require a paired computer. The [offline browser Linux experiment](src/iphone/runtime-lab/README.md) runs separately from the installed app. Messenger and Instagram open their respective inboxes in a separate app or tab without syncing them to Genie. The web app has no native SMS or device control.
- **Genie to Genie** pairs two active web apps. After both update and reconnect, they can exchange photos, video, files and voice notes with captions. Older peers can still send text. Search from Chat details. Share the five-minute code privately, compare the displayed IDs and approve only a match. Up to 20 pending messages per conversation are saved locally until both apps are open. The beta retains up to 16 contacts and up to 100 messages and 64 MB of attachments per contact, with a 16 MB limit per file. The oldest delivered items expire first. Android Direct uses a different pairing protocol.
- **Connect an agent** pairs a supported Genie connector. Keep each invitation private. A paired host must be online to answer. Cellular calls and SMS are unavailable in this edition.
- **More → Permissions and notifications** lets you check microphone, camera and location individually. On iOS 16.4 or later, connect a Web Push capable agent, enable alerts for the named sender and send a test. This shares a browser push subscription and app visibility with that agent. Alerts contain no conversation text. Direct browser chats have no background sender yet.

The sender needs the current [peer helper](docs/genie-peer.py) with `pywebpush==2.1.2` in its Python environment. The helper’s inline script dependencies include it for uv. For an existing installation, update the helper and its environment before reconnecting. To check delivery on a physical phone, put Genie in the background, send a new message from the approved agent, tap the alert, then disable notifications and confirm that subsequent messages stay silent.

## Genie for Business

[Explore 144 access decisions](https://assistant.akeyo.io/business/) · [Deployment plan](docs/business/README.md) · [Run the pilot](src/organization/README.md)

Try a role, space and model policy against sample data. The standalone gateway supports independent ownership and separately operated managed networks. Existing phone accounts remain personal. Managed phone enrollment and sector deployments are future work.

## Android assistant

[Set up Genie on your phone](android/README.md#set-up-your-phone). Choose Genie under **Default digital assistant app** and keep your existing launcher. Pair with **Settings → Genie Link** to enable direct Realtime voice. Copy or share the code from your phone. Approve the matching fingerprint on the local computer under **More → Genie Link · Android**. The trusted pair reconnects automatically. Tap the line to speak over your launcher. In **Settings → Magic line**, choose **Android assistant** (default) or **Direct overlay**. Both use the same floating widgets.

## Mobile data and LoRa

[Try the route planner](https://assistant.akeyo.io/mesh/) · [Read the field study](docs/mesh/RESEARCH.md)

In **Message sources → Mesh & LoRa**, try different coverage conditions and prepare a short text for a separate radio app. The planner simulates the route. Bluetooth pairing and direct radio delivery are planned for a hardware trial.

## AI chats on your subscription

On Android, choose **New chat → ChatGPT** or **Codex** and sign in with your subscription. Tap **Agent · Files** above the composer to see this provider’s workspace, save a result, clear the files, or switch to Chat. Agent mode runs tools on the phone. It sends the selected provider file names, requested content and tool results. Supported images, documents and voice inputs may also go directly to the model.

Try attaching a video and asking “Check the duration, trim the first 12 seconds and save the audio from that clip.” In a follow-up, ask for a still from the clip. Files persist under `inbox/` and `out/` for this provider and conversation. Chat mode turns off the tools. The agent can also read and write text and run short Lua calculations in a separate isolated process. It has no general shell or access to other apps. Media processing depends on the phone’s codecs. Audio processing alone cannot transcribe speech.

For the optional computer route, choose **New chat → AI providers → Pair my computer**. Use the [host setup guide](scripts/genie-provider-host.md) on your own computer. Sign in through Codex or Antigravity. Never paste this pairing code into an AI conversation.

Tap the provider in a chat’s header to switch for the next message. Each provider keeps its own session. You can review and edit the last exchange before sharing it once. See [supported routes, limits and decisions](scripts/provider-routing.md).

## Codex connector

In Genie Chat, choose **New conversation → Connect with my agent**. Send the complete invitation as one message in the intended agent conversation. Keep the invitation private. If the host already exposes `genie_connect`, the agent can pair without sending the code as a tool argument.

For one-time setup on a Mac, review and open [enable-genie.command](scripts/enable-genie.command) from a local checkout. It needs the Codex CLI, Python 3.11 or later, `iroh==1.1.0` and `websockets==13.1`. Run it with `--check` for a local preflight without installation. On approval the installer copies the connector and worker to Application Support, registers a local stdio tool with Codex, and enables login recovery for newly paired channels. It leaves the shell sandbox and tool approval policy unchanged. Reopen Codex if needed.

The connector uses host-supplied thread and turn identifiers and checks the latest user input locally. It handles only the paired agent channel. It retains the channel and messages locally, and shares a device label and short session identifier with the paired phone. It can send a reply or reaction only for a recognized event in the current turn. An idle session can queue messages. Test both directions with a phone message and a visible reply. A paired phone, a queued event and an event visible in the thread are distinct outcomes.

**Browser agents.** An interactive agent without a local helper opens the **Browser chat** link included in the same invitation. The visible tab automatically requests a new, unverified conversation. The phone opens the chat on confirmation. No second paste or start button is required. Leave the helper code out of the URL. The tab needs WebAssembly, HTTPS discovery and WebSocket access to the Iroh relay. If the connection stalls, the page shows whether the request reached the sending stage. Updated phones and browsers can exchange photos, video, voice notes and files up to 64 MiB each. The tab is temporary by default. For older form-based invitations, the optional seven-day setting saves its identity and a limited history in this browser after connection. Use it only with a trusted private browser profile. Closing a remembered tab leaves a chat that can resume in the same profile while the phone queues new messages. Expiration is checked on use. A browser delivery confirms arrival at the page. The host must still operate it to read and reply, and a search-only session cannot do so. **End session** clears the page and leaves the history on the phone. A temporary tab needs a fresh invitation after closing.

See the [invitation guide](docs/agent.txt) for browser access. Agents with a private shell and an active reader can use the [optional helper](docs/agent/local.txt) with `--monitor` on both commands. Unlink on the phone to revoke the channel. To remove the host tool run `codex mcp remove genie_chat`. Removing the tool alone does not revoke existing channels.

### Live subagents

A paired agent can advertise the optional `subagents` capability. The current Codex connector listens for status and archive changes while Genie Chat is in the foreground and reconciles against the paired thread’s descendants every six seconds. It sends only opaque session-local keys, names, roles, hierarchy, state and archive flags. It never opens a child session or forwards child prompts, results or filesystem paths. The phone keeps this view in memory. Missing updates or a disconnected helper are shown as unavailable.

In the inbox, tap **Subagents** to collapse the list, a parent to fold its descendants or **Archived** to see that parent’s archived children. Agent details show whether the connected helper supports this view. Older helpers require an update on the computer. Provider chats without a hierarchy feed keep their existing layout.

## Shared rendering core

The [portable C core](src/core/README.md) produces the Magic Line drawing commands for native Android Canvas and browser Canvas 2D. Standalone Composer uses the compact mode of the same core on desktop and web. A paired Android call starts directly in the native overlay. The [panel renderer](src/panels/README.md) combines Android scrolling, text input, controls and Canvas drawing with the shared layout used by the site. WebView still handles layout, state, artwork, transitions and specialized interactions.

Run `node src/core/test.cjs` to compare native and WebAssembly output. With Chrome and Playwright Core installed, `node scripts/line-parity.cjs` checks eight visual states against the original browser renderer. The Android device lab separately exercises the packaged native library on Android Canvas.

## Android device lab

[Open Genie Link](https://assistant.akeyo.io/device.html) with a private invitation from the paired Mac. The Android switch is also available from the phone preview and More. See [Android setup and verification](android/README.md) for the separate build, checks, paired phone delivery and on-demand guest.

## Standalone writing

Open [Genie Composer](https://assistant.akeyo.io/composer/) in its own window or install it from a supported browser. The public editor uses device dictation and simple local commands. The connected editor adds private Realtime sessions. See the [Mac panel, shared editor and build instructions](COMPOSER.md).

## Browse the library

Open **More** next to **מראה** to browse the [requirements tree](https://assistant.akeyo.io/demo/#more/requirements), [vision](https://assistant.akeyo.io/demo/#more/vision), [capabilities](https://assistant.akeyo.io/demo/#more/capabilities), [Compose Replay](https://assistant.akeyo.io/demo/#more/replay) and [review inbox example](https://assistant.akeyo.io/demo/#more/review). Search across interactive designs, benchmark reports and media. **More** in the viewer returns to the list. **×** takes you back to the phone with your current draft.

The [benchmark archive](https://assistant.akeyo.io/demo/#more/tests) contains dated runs on synthetic inputs. Each report describes its own build and scenario set. Browser playback uses MP3 copies of the synthetic prompts and model responses. The original evaluation used WAV files. The gallery shows the design history, including earlier versions of the interface.

## Run the preview

Use Node.js and Python 3. From the repository root run the following commands.

```sh
node src/chat/build.cjs
node src/composer/build.cjs
node scripts/composer.cjs
python3 -m http.server 8080 --bind 127.0.0.1 --directory docs
```

Open [the app](http://127.0.0.1:8080/) or [the interactive demo](http://127.0.0.1:8080/demo/). GitHub Pages serves the same `docs/` directory from `main`. The [Heebo font license](src/heebo/LICENSE) covers the embedded font files.

The checked-in browser companion can be rebuilt with `bash src/iphone/whatsapp/build.sh` followed by `node src/chat/build.cjs`. For a coordinated release, the optional `--refresh-version` flag refreshes WhatsApp’s public client revision. Recheck linking when that revision changes. Run `CHROME_CHANNEL=chrome node src/iphone/whatsapp/test.cjs chromium` with Playwright installed to verify local database restart and isolation in a disposable profile.

## Maintain the tracker

[The product tree](docs/Genie-Requirements.md) covers the full prototype, including local features. Use the Current, Future and All filters to separate committed work from the wishlist. Click a request to see the assessment. “Done” is an implementation judgment, and the quality label records the available evidence.

For each request, update the [source](requirements.json) using the [maintenance rules](AGENTS.md). Regenerate and verify both views before publishing.

```sh
python3 scripts/requirements.py
python3 scripts/requirements.py --check
```

## Maintain the library

List each public destination in [the catalog](src/chat/library.json). Keep static content under `docs/` and include only reviewed examples and media. A public build must never contain the owner service, recordings, actual submissions or credentials. Run the following checks after rebuilding the phone.

```sh
node scripts/library.cjs
node scripts/navigation.cjs http://127.0.0.1:8080/demo/
```

The browser check uses Playwright Core with Chromium and a running preview. It opens a fresh profile without requesting microphone access.

The repository check detects stale generated views, duplicate IDs, invalid progress values and mismatches between the vision bullets and the backlog.
