# Genie for Mac

This is an independent SwiftUI and AppKit preview for Apple Silicon running macOS 14.4 or later. The existing browser launcher and Composer panel stay available. This build uses a separate profile and does not inspect another installation or an existing Genie Link.

See [account scope, exclusions and release gates](ACCOUNT.md). This preview keeps provider sign-ins on each computer. Several approved phones can report which services are available. The primary Android phone can also exchange photos and sync selected settings over local Wi-Fi or the internet.

## First run

- Choose **Genie account** to create a local profile or restore an encrypted profile. In **My connections**, select the profile to manage channel order, Main visibility, unread dots, the unified preference and backup. Keep the recovery code and file separate.
- **New personal Mac.** Compare the digits on both devices. Keep **Sync Genie profile and layout** selected to set up your phone’s profile on an empty Mac. If the phone has no profile, the devices can create a local ID together. Genie automatically starts syncing the display name and inbox preferences. The history option on Android is independent.
- **Previously paired or existing profile.** Genie preserves existing scope and paused sync. To share settings with a matching profile, use **Sync with primary phone** on Mac and **Channels and connections → Genie · Mac → Sync account** on Android. These controls remain available for manual changes.
- To start on the phone, open **Channels and connections → Genie · Mac → Create local Genie ID**. On an empty Mac choose **Genie account → Bring my profile from Android**. Scan, compare and approve on both devices. On Android choose **Use on an empty Mac**, then review the name and ID on Mac and accept within two minutes. This imports a local identity. Switch on sync separately. Keep the recovery code for the Mac backup even when using a phone.
- The Android identity survives unlinking. For a profile created on the Mac you can explicitly keep the ID on your phone. A different saved ID blocks sync until the matching profile is available. Removing the only copy of a local ID is permanent.
- To sync local WhatsApp and Telegram chat visibility decisions, enable **Archive and Main per chat** on the Mac and **Sync chat choices** on Android. Both approvals are required. Secondary-click a chat on the Mac to change it. Disabling the switches prevents future transfers and keeps previous local choices.
- Choose **Telegram** in My connections. Genie reuses the Mac application registration if available. On an unconfigured Mac enter your Telegram app details once. Scan with an authorized client and complete two-step verification if needed. The native UI uses the existing bundled Telegram SDK in a nonpersistent WebKit environment. Test with your own account. Messages and drafts have limited local persistence.
- Choose **Gmail** for a read-only mailbox. Select an installed-application OAuth client JSON from a project where Gmail API access is enabled. Complete sign-in in your browser. Removing the local session is separate from revoking access at Google.
- Enable both WhatsApp and Telegram on Main and turn on unified chats. The complete unfiltered lists must have one unambiguous international phone number on each service and matching archive state. The two-source view shows the recent secondary page and a visible reply channel. Search, ambiguous matches and incomplete rosters keep the sources separate.

- Choose **Start on this Mac only** to keep local notes and photos, including without a network. Open **Saved** with ⌘N. Use the paperclip or ⌘O to choose a still. Return sends and Shift–Return adds a line.
- On first primary Android pairing, a fresh report of active WhatsApp can present its QR inline. The inbox stays available. Scan in WhatsApp or choose **Later**. The prompt is limited to the foreground pairing flow and never runs on an ordinary relaunch or because a secondary device reports a service. If Telegram is active and this Mac already has a configured application registration, Genie can open its provider step after WhatsApp or directly when WhatsApp needs no setup. Existing authorized Mac sessions resume independently.
- After WhatsApp connects, **My connections** offers an optional test to your own account. Review the text, then choose **Send to myself only**. The engine takes the destination from the authenticated identity. An acknowledgment only proves provider acceptance. To check independence, disconnect the phone, send the test over the Mac’s own network and check a fresh incoming message separately. A copied history row or a local echo cannot establish reception. Ambiguous sends are never retried automatically.
- Choose **Connect WhatsApp**. Scan with WhatsApp’s linked-device scanner or choose **Link with a phone number** and enter the private code in WhatsApp on your phone. This creates a separate linked device using the existing experimental, unofficial Genie transport. It does not clone the phone session. The Mac requests supported history directly from WhatsApp. Search, filters, cached avatars, archived threads, earlier messages, local text drafts, text and photo sending use the native client. A check indicates provider acceptance. This preview does not issue message read receipts. Do not retry an unconfirmed send until you check the destination.
- Open **My connections** with ⌘, to link a phone, switch language or remove an account. Unlinking WhatsApp deletes its local history only after successful logout. Mac notes and phone links remain independent.
- Install the matching Android companion. Choose **Android or iPhone** in **My connections** for a direct or relayed connection using Iroh. A relay may see network addresses. Both devices must be online. For a private Android Wi-Fi link choose **Local Wi-Fi only**. Scan the Mac code using the Android camera. If the camera shows text during first setup, paste the scanned value in **My connections → Link or manage a Mac**. Check the six digits on both screens. Approve on the Mac first, then type the device name and finish on the phone. The QR expires after two minutes and contains a public endpoint ID or a LAN address and certificate fingerprint. The phone generates its own credential. Provider sessions stay separate.
- After approval the inbox opens immediately. **Finish on this Mac** uses recent Android reports to offer the missing local sign-ins. Selecting one opens that provider’s own setup. An existing Mac session does not prove that both devices use the same provider account. SMS remains on the phone. The optional Codex CLI status is local to the Mac. Genie checks the signature of an installed CLI and uses the exit status of its login check. This does not sign you in to Genie or start a conversation.
- If the Mac starts offline it keeps the approved internet endpoint available for network recovery. For local links Genie retries a failed bind with a delay capped at two minutes. When the Mac wakes, it checks saved links and can resume its own providers. Joining another network does not change a LAN certificate.
- While viewing an ordinary photo on Android, tap **Mac**. On Mac, open a saved photo or a supported WhatsApp photo and choose **View on phone**. Each handoff sends a freshly encoded still of up to 2048 px and 4 MiB. Only one outstanding image in each direction is supported. Delivery is ephemeral. A background Mac offers a Dock indication or an optional compact alert without image content. Android shows the photo when Genie has focus, otherwise it attempts a private, tap-to-view notification if permitted. The client polls in the foreground and for up to 90 seconds after leaving. There is no wake guarantee after app suspension, force quit or extended sleep.
- Remove the link on either device. When the other end is offline, remove its local record there too. Re-pair after a LAN address change, lost local key or certificate expiry. Lost devices should be revoked from the other side and from the respective provider.

### WhatsApp text history from Android

When the matching digits appear, review the option to keep your primary phone’s available WhatsApp text history on this Mac. On an older link, open the Android inbox once and choose **Sync with my Mac** if you want to upgrade the scope. There is no separate Mac sync button. A previous stop remains in effect. macOS may separately require Keychain access.

Keep Genie open and unlocked on Android during transfer. **Chats from Android** shows counts and connection state. The Mac saves encrypted pages and resumes after interruption. **From phone** can read the copy offline. Search covers conversation names across the archive. When a matching direct WhatsApp conversation reaches the end of its local history, earlier Android texts appear above it. Sending continues through the already authorized Mac account. A 512 KiB transfer limit applies per page. It is not a limit on the whole history. The source is eligible text already available to Genie on Android, subject to privacy filters and the 16 KiB per-message limit. Media and other connectors are excluded from this grant.

Reading a copy sends no receipt. Connect WhatsApp independently on the Mac for live sending and receiving. Main uses a matching local account and conversation when present. **Reply in WhatsApp** opens the matched native conversation. Display names never determine a send route. Choose **Stop sync and remove copy** in the Mac card menu to erase the copy. If you stop on an offline phone, remove the local copy on the Mac as well. Logging out of a separate WhatsApp session does not revoke phone sync.

### My connections

The **Devices** and **Services** tabs use actual local connector state for WhatsApp, Telegram and read-only Gmail. Linked phones provide their own last reports. Reports older than 45 seconds appear as historical. A paired phone without a status report is listed without services. Existing photo-only links require **Share status** before publishing availability. New links disclose this on the comparison screen. Neither Wi-Fi secrets nor account credentials are copied.

For iPhone, open the internet QR and choose **Copy link for iPhone**. Paste the public address in Genie on the phone. The clipboard is marked transient and the unchanged copy expires in 90 seconds while this app is running. Both screens must still approve matching digits. Web devices can read and update the directory and remove their own link. They cannot become primary or access profile settings or photos. If you first paired Android on local Wi-Fi only, that link does not expose an internet endpoint.

**Add phone** uses the same network mode and a new approval window. Each phone can be removed separately. Only the primary phone handles selected photos and optional profile sync. If removed, choose a new primary from that device’s menu. Re-enable the profile permissions separately. Settings grants never transfer. The Mac shows reports from phones it paired directly. Independent sign-in remains necessary on each client.

## Boundaries and next milestones

The current profile synchronizes its chosen name, inbox settings and optional local archive and Main overrides. Full content sync and managed sign-in remain open. A device grant cannot grant assistant access to the inbox.

1. **Independent clients.** Keep native Mac windows, split view, keyboard commands, file picker, bilingual type, the shared brand and a separate provider worker. Test reconnection, failed sends, drafts, revoke-during-download and a large multi-account history on real devices. Add per-provider adapters with manifests for authentication, history, media, calls and receipt policy. Extend Telegram and Gmail, then integrate Genie Direct, agents and other providers. Preserve provider identity, including each number and account. Unsupported routes stay out of the send menu. Phone-only capabilities require explicit delegation.
2. **Profile enrollment.** Verify user presence on both screens and show the target device, grant categories and a revocation control. Add per-device keys held by the platform credential stores and an owner device registry with recovery. Authorize the first sync separately. Do not copy OAuth refresh tokens, WhatsApp keys or provider passwords. A phone QR and a provider link QR are different actions.
3. **Data replication.** Start with a manifest and item counts. Sync profile, preferences, contact identities, drafts, pin order, archives and Super Lists in that order. Use provider history as the authoritative message source when available. Use account-scoped identifiers, durable change cursors, idempotent operations, resumable batches, versioned tombstones, and visible resolution of conflicting drafts. Perform an integrity and count check before retiring a snapshot. Media downloads should be lazy and revocable. Respect hidden items, disappearing content and local-only choices on every surface. No background read, played or typing events from replication.
4. **Continuity.** Prefer resolving an authenticated media reference on the other device when both have access. Otherwise use the explicit still handoff. Offer device picker, cache expiry, cancel and acknowledgements distinguishing accepted, delivered and viewed. Plan an opt-in encrypted wake route for other networks and sleeping devices, with an opaque push identifier. Private notifications need a tap when the OS requires one. Test locked screens, permission denial, stale invitations, crossed requests, replay, revoked photos and two simultaneous targets. Larger widgets and iPhone clients require separate OS-specific implementations.
5. **Release gate.** Exercise Apple Silicon and Intel, real Android and Mac pairing in both languages, offline recovery, VoiceOver and reduced motion. Check power, storage, crash recovery, provider support and user-visible export/delete. Review Keychain migration and add protected provider storage, abuse limits, reviewed network permissions, signed updates with rollback, Developer ID signing and notarization before general distribution.

## Build and checks

From the repo root with Swift 5.10 or later, Go as in the WhatsApp module, Node and JDK 17.

```sh
bash macos/Genie/build.sh
# With JDK 21 and Python iroh 1.1.0, use ephemeral test profiles.
bash macos/Genie/tests/remote.sh --local
bash macos/Genie/tests/remote.sh --browser
# For a separate synthetic test using public network discovery and relays,
# run bash macos/Genie/tests/remote.sh --internet.
(cd src/whatsapp && GENIE_MAC_INTEROP=1 go test -tags sqlite_omit_load_extension -count=1 ./cmd/genie-mac)
python3 -B macos/Genie/tests/identity.py
node macos/Genie/tests/bridge.cjs
node macos/Genie/tests/sync.cjs
node macos/Genie/tests/inbox.cjs
node macos/Genie/tests/telegram.cjs
python3 macos/Genie/tests/pkg.py "build/Genie for Mac.app/Contents/MacOS/GenieEngine"
node src/chat/build.cjs
node android/test-media-geometry.cjs
```

For an off-screen review, pass an empty temporary destination to `bash macos/Genie/tests/render.sh`. Only synthetic chats are used. The test client allows loopback in its temporary copy so no LAN listener is exposed.

The pinned transport archive was built with a macOS 14.5 deployment target. The Swift app and offscreen tests target 14.4. Verify real network pairing on 14.4 before general distribution.

By default a local test build is ad hoc. Set `GENIE_MAC_SIGNING_IDENTITY` to a Developer ID Application certificate fingerprint to reuse the same local signing identity across upgrades. The build verifies both binaries and requests no timestamp, notarization or publication. Keep signing configuration outside the repository. Its profile, private provider database and link certificate are in the user’s Application Support directory under Genie for Mac. The account and device records use separate Keychain-backed encryption keys. The WhatsApp database and Saved notes still rely on the private user directory and macOS storage protection. The Android credential is sealed using Android Keystore. Keep all accounts, QR codes, certificates, logs and personal data outside distribution. Never put phone credentials in a QR URL or a process argument. Integration requires regenerating the shared pages and shipping a native Android package.
