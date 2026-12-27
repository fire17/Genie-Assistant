# Genie for Mac

This is an independent SwiftUI and AppKit preview for Apple Silicon running macOS 14.4 or later. The existing browser launcher and Composer panel stay available. This build uses a separate profile and does not inspect another installation or an existing Genie Link.

See [account scope, exclusions and release gates](ACCOUNT.md). This preview keeps provider sign-ins on each computer. Several approved phones can report which services are available. The primary Android phone can also exchange photos and sync selected settings over local Wi-Fi or the internet.

## First run

- Choose **Genie account** to create a local profile or restore an encrypted profile. In **My connections**, select the profile to manage channel order, Main visibility, unread dots, the unified preference and backup. Keep the recovery code and file separate.
- **New personal Mac.** Compare the digits on both devices. On Android keep **Sync Genie profile and layout** selected to set up your phone’s profile on an empty Mac. If the phone has no profile, the devices can create a local ID together. Genie automatically starts syncing the display name and inbox preferences. The history option on Android is independent.
- **Previously paired or existing profile.** Genie preserves existing scope and paused sync. To share settings with a matching profile, use **Sync with primary phone** on Mac and **Channels and connections → Genie · Mac → Sync account** on Android. These controls remain available for manual changes.
- To start on the phone, open **Channels and connections → Genie · Mac → Create local Genie ID**. On an empty Mac choose **Genie account → Bring my profile from Android**. Scan, compare and approve on both devices. On Android choose **Use on an empty Mac**, then review the name and ID on Mac and accept within two minutes. This imports a local identity. Switch on sync separately. Keep the recovery code for the Mac backup even when using a phone.
- The Android identity survives unlinking. For a profile created on the Mac you can explicitly keep the ID on your phone. A different saved ID blocks sync until the matching profile is available. Removing the only copy of a local ID is permanent.
- To sync local WhatsApp and Telegram chat visibility decisions, enable **Archive and Main per chat** on the Mac and **Sync chat choices** on Android. Both approvals are required. Secondary-click a chat on the Mac to change it. Disabling the switches prevents future transfers and keeps previous local choices.
- Choose **Telegram** in My connections. Genie reuses the Mac application registration if available. On an unconfigured Mac enter your Telegram app details once. Scan with an authorized client and complete two-step verification if needed. The native UI uses the existing bundled Telegram SDK in a nonpersistent WebKit environment. Test with your own account. Messages and drafts have limited local persistence.
- Choose **Gmail** for a read-only mailbox. Select an installed-application OAuth client JSON from a project where Gmail API access is enabled. Complete sign-in in your browser. Removing the local session is separate from revoking access at Google.
- Enable both WhatsApp and Telegram on Main and turn on unified chats. The complete unfiltered lists must have one unambiguous international phone number on each service and matching archive state. The two-source view shows the recent secondary page and a visible reply channel. Search, ambiguous matches and incomplete rosters keep the sources separate.

- Choose **Start on this Mac only** to keep local notes and photos, including without a network. Open **Saved** with ⌘N. Use the paperclip or ⌘O to choose a still. Return sends and Shift–Return adds a line.
- **Phone first.** Pairing opens the inbox and restores existing Mac accounts. It does not open a provider login. Optional direct connections live under **My connections**. A direct WhatsApp connection occupies a linked device slot. Telegram uses a separate authorized session. Choose those options for live access when your phone is off.
- After WhatsApp connects, **My connections** offers an optional test to your own account. Review the text, then choose **Send to myself only**. The engine takes the destination from the authenticated identity. An acknowledgment only proves provider acceptance. To check independence, disconnect the phone, send the test over the Mac’s own network and check a fresh incoming message separately. A copied history row or a local echo cannot establish reception. Ambiguous sends are never retried automatically.
- Choose **Connect WhatsApp**. Scan with WhatsApp’s linked-device scanner or choose **Link with a phone number** and enter the private code in WhatsApp on your phone. This creates a separate linked device using the existing experimental, unofficial Genie transport. It does not clone the phone session. The Mac requests supported history directly from WhatsApp. Search, filters, cached avatars, archived threads, earlier messages, local text drafts, text and photo sending use the native client. A check indicates provider acceptance. This preview does not issue message read receipts. Do not retry an unconfirmed send until you check the destination.
- Open **My connections** with ⌘, to link a phone, switch language or remove an account. Unlinking WhatsApp deletes its local history only after successful logout. Mac notes and phone links remain independent.
- Select **Link my phone** and scan on Android. Compare the digits and confirm only on the phone. Use **Local Wi-Fi only** on a shared private network or the internet option across networks. A relay may see network addresses. Use up-to-date clients. A private QR lasts at most two minutes. The countdown continues while you compare the digits. If it expires, choose **Get a new code**. Selecting a different phone platform replaces the code. No desktop confirmation is needed.
- The Mac can still show saved chats when the phone is unavailable. SMS requires the phone and SIM. The optional Codex check runs the signed local CLI’s login status command without opening an account or starting a conversation.
- If the Mac starts offline it keeps the approved internet endpoint available for network recovery. For local links Genie retries a failed bind with a delay capped at two minutes. When the Mac wakes, it checks saved links and can resume its own providers. Joining another network does not change a LAN certificate.
- While viewing an ordinary photo on Android, tap **Mac**. On Mac, open a saved photo or a supported WhatsApp photo and choose **View on phone**. Each handoff sends a freshly encoded still of up to 2048 px and 4 MiB. Only one outstanding image in each direction is supported. Delivery is ephemeral. A background Mac offers a Dock indication or an optional compact alert without image content. Android shows the photo when Genie has focus, otherwise it attempts a private, tap-to-view notification if permitted. The client polls in the foreground and for up to 90 seconds after leaving. There is no wake guarantee after app suspension, force quit or extended sleep.
- Remove the link on either device. When the other end is offline, remove its local record there too. Re-pair after a LAN address change, lost local key or certificate expiry. Lost devices should be revoked from the other side and from the respective provider.

### Start setup again

In **My connections**, use **Start over** once the primary Android phone reports support. Review the confirmation before clearing its synced chat copy. Keep the updated Genie inbox open and unlocked on the phone. The Mac stops accepting new pages under the old permission, removes the old copy and waits for the phone to confirm disconnection. If interrupted, reopen both clients. The request is scoped to that pairing. Local notes, separately authorized accounts, the Genie profile and other devices remain in place.

After the final device disconnects, **Link my phone** opens a new QR directly from Welcome. With other linked devices, use **Add phone** in My connections instead. For an existing direct provider account, use its own management menu to sign out. This is separate from removing Android history.

### WhatsApp text history from Android

When the matching digits appear, review the option to keep your primary phone’s available WhatsApp text history on this Mac. On an older link, open the Android inbox once and choose **Sync with my Mac** if you want to upgrade the scope. There is no separate Mac sync button. A previous stop remains in effect. macOS may separately require Keychain access.

For an uninterrupted transfer keep Genie open and unlocked on Android. On supported Android builds you can also choose to keep an already running transfer going for up to 90 seconds after leaving the inbox. It requires an unlocked phone, unmetered Wi-Fi and adequate power. It stops on lock and resumes from the confirmed page when you return. New Android exporters start with a limited selection of recent chats, check for arrivals between older pages, and preserve pins in the presentation. The Mac keeps an encrypted index for the latest page in a deep conversation. Existing rooms may need one initial index read. It reads conversation previews in pages, checks the open thread before refreshing a deep list and uses separate revisions for previews and messages. Expand **How sync works** to inspect local availability, pending history and direct connections. The transfer graph uses only in-memory counts from normal status reports. It shows newly saved texts from the first observation and includes pauses in the average. A new grant or reset clears the graph. Initial pairing shows elapsed seconds to the first displayed list and full history when observed in the same process. **Chats from Android** shows counts and connection state. The Mac saves encrypted pages and resumes after interruption. **From phone** can read the copy offline. Search covers conversation names across the archive. When a matching direct WhatsApp conversation reaches the end of its local history, earlier Android texts appear above it. Sending continues through the already authorized Mac account. A 512 KiB transfer limit applies per page. It is not a limit on the whole history. The source is eligible text already available to Genie on Android, subject to privacy filters and the 16 KiB per-message limit. Media and other connectors are excluded from this grant.

The sidebar displays committed messages and the number remaining once the phone supplies an exact total. An older sender can report saved counts only. The total covers eligible text on this phone. Recent chats arrive first, new messages take priority during catch-up and the Mac loads an open conversation in pages. The completion signal comes from the archive, including when saved and total happen to match early.

Reading a copy sends no receipt. Approve **Allow this Mac to send WhatsApp texts** on Android during setup or from the linked Mac settings to enable replies while Genie is open and unlocked on that phone. Sending through Android does not register a separate WhatsApp device. Only the selected synced conversation can receive an explicit text. An ambiguous acknowledgment never retries. Check WhatsApp before sending the same message again. If the same conversation is independently connected, **Reply in WhatsApp** opens it. Use **Stop sync and remove copy** to erase the Mac copy.

Photos have their own Android permission. Once text transfer finishes, open an eligible synced conversation and click the photo icon to request recent photo dates. Selecting one requests a single temporary JPEG preview. Closing the panel clears it. This path excludes hidden and view-once content and does not download a media library. Other attachment types are not yet supported.

### My connections

The **Devices** and **Services** tabs use actual local connector state for WhatsApp, Telegram and read-only Gmail. Linked phones provide their own last reports. Reports older than 45 seconds appear as historical. A paired phone without a status report is listed without services. Existing photo-only links require **Share status** before publishing availability. New links disclose this on the comparison screen. Neither Wi-Fi secrets nor account credentials are copied.

For iPhone or the web app, choose **Use iPhone or web app** on the internet pairing screen. Scan the private code in a compatible Genie app. Compare the digits and approve on the mobile device. This connection only shares the device directory and service status. It cannot become the primary phone, sync chat history, reply, access profile settings or retrieve photos.

**Add phone** uses the current network mode and a fresh single-use code. Additional phones only share the directory. Each phone can be removed separately. To grant primary access after removal use a fresh primary enrollment. Existing permissions never move to another device.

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
