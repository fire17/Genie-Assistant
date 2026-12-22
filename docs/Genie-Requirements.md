# Genie Assistant requirements

Reviewed 2026-12-23 · [Interactive tree](https://assistant.akeyo.io/Genie-Requirements.html) · [Vision](VISION.md)

**Current work** · 173/531 done · 88% complete · 274/522 good or verified

**Future scope** · 18 requests

Checks reflect implementation in the prototype. Progress and priority are estimates. The percentage averages individual requests equally. Quality counts verified and reviewed items among those started. A verified check applies only to the scope in its note. Rank is relative to siblings. P0 is critical, P1 core, P2 usability and P3 exploratory.

## The assistant on the home screen

Rank 9 · P0 · 14/15 done · 99% complete · 14/15 good or verified

### Placement and first touch

Rank 1 · P0 · 4/5 done · 97% complete · 4/5 good or verified

- [x] **R001 · P2 · #4 · 100% · Looks good** — Occupy the space where the home page dots were marked in the original Android screenshot, just above the app dock.
  - The phone places the line in the original gap above the five dock icons. Checked in the desktop preview.
- [x] **R002 · P1 · #2 · 100% · Looks good** — Make the assistant reachable immediately. A tap or a recognized name starts the same live call with no intermediate screen or unsolicited widget.
  - Tap and wake both enter the local call flow. The hosted preview plays a sample instead.
- [ ] **R003 · P0 · #1 · 85% · Needs a fix** — Preserve the original listening experience when phone capabilities are added. Test an actual call independently from the demo.
  - The local bridge and focused speech tests work. The broad phone and writing suite still reports failures.
- [x] **R004 · P1 · #3 · 100% · Verified** — A second tap ends the call. Keep the magic line accessible in chat and on the home screen.
  - Desktop playback started and stopped on the line. The same control remains in the chat layout.
- [x] **R005 · P2 · #5 · 100% · Looks good** — Explore a recording shortcut and opening gestures. Keep recording a voice note distinct from starting an assistant call.
  - The composer has its own recorder. Quick actions and the light strip have distinct controls.

### Art direction

Rank 3 · P2 · 4/4 done · 100% complete · 4/4 good or verified

- [x] **R006 · P3 · #3 · 100% · Looks good** — Begin with one exceptionally polished concept. Compare independent explorations of shape, palette, concept stills, video and animation on the phone.
  - Early concept images, comparison reels and motion studies are available in the design archive.
- [x] **R007 · P3 · #4 · 100% · Looks good** — Preserve the ripple design, calm pill and wide translucent edge-to-edge alternatives. Let the broad design flow from right to left without a heavy background.
  - The design archive includes calm, wide and edge treatments. The current app uses the thin variant.
- [x] **R008 · P2 · #1 · 100% · Looks good** — Translate the opal reference into a front-facing finish. Use soft frosted glass, aqua, blue, lilac and peach light. The reference angle is incidental.
  - Opal hues, light strokes and frosted surfaces are visible in the phone and widget previews.
- [x] **R009 · P2 · #2 · 100% · Looks good** — Keep a separate thin-line concept. Resting state glows quietly. Open slightly once on activation and keep the outer size stable.
  - The drawing code separates opening from steady motion. Check the transition on slower devices.

### Motion, audio and controls

Rank 2 · P1 · 6/6 done · 100% complete · 6/6 good or verified

- [x] **R010 · P2 · #3 · 100% · Looks good** — Let internal ripples cross the frame. Avoid a visible mirrored seam at the center. Center the movement and smooth out jitter.
  - The continuous paths cross the center. Visual smoothness still benefits from evaluation on a phone.
- [x] **R011 · P2 · #4 · 100% · Looks good** — Give nodes independent motion. Vary wavelength, separation and compression as well as amplitude. Keep related waves coherent.
  - The draw loop varies phase, spacing and amplitude. The appearance controls include smoothing and elasticity.
- [x] **R012 · P1 · #1 · 100% · Looks good** — Render three user waves and three assistant waves. Drive both independently during simultaneous speech. Explore inward aqua and outward lilac or peach movement.
  - Separate audio envelopes drive three paths per speaker. The supplied sample includes overlapping speech.
- [x] **R013 · P2 · #5 · 100% · Looks good** — Restore the original sparkling fireflies. Show particles only when open or on explicit preview. Fade in and out over randomized one-to-four-second intervals.
  - The draw loop gates sparkles on the open state or a timed preview. Inspect the visual match on device.
- [x] **R014 · P2 · #6 · 100% · Looks good** — Give each visual element an opacity control. Separate colored fill from white strokes. Include speed, reset and copy configuration to clipboard.
  - The appearance editor separates fill and line controls and has reset and clipboard actions.
- [x] **R015 · P1 · #2 · 100% · Verified** — Use APIPlan and Realtime 2.1 for interactive speech and generated voices. Design the visual experience before adding voices. Use the existing integration without consulting vendor docs.
  - APIPlan powers local live sessions. The hosted sample uses the prepared clips and opens no live session.

## Wake phrases and reliability

Rank 6 · P0 · 3/6 done · 83% complete · 3/6 good or verified

### Recognition

Rank 1 · P0 · 2/4 done · 88% complete · 2/4 good or verified

- [ ] **R016 · P0 · #1 · 65% · Needs a fix** — Prioritize immediate detection, very high recall and the goal of zero false activations. Use a current implementation, not the retired recognizer.
  - The tuned wake set passed 69 synthetic trials. Measure false starts per hour and misses in independent rooms and voices.
- [x] **R017 · P1 · #3 · 100% · Verified** — English variants include Hi Ginie, Hi Genie, Hey Ginie, Hey Genie and Genie alone. Include Hebrew היי ג׳יני and ג׳יני, with spelling and punctuation variants.
  - The local synthetic wake set exercised both languages and optional name-only activation. The set was used for tuning.
- [x] **R018 · P1 · #4 · 100% · Verified** — Cover Genie I need, I wish, Genie I have a wish, Genie I wish, Genie please and ג׳יני בבקשה. Test near-misses too.
  - The wake trials covered prefixed requests and close negatives. Unqualified “I wish” stays idle by design.
- [ ] **R019 · P1 · #2 · 85% · Needs a fix** — Resolve the earlier “hotkey” wording as a hotword. A greeting alone never opens a phone action. A greeting with a request executes only the requested action.
  - The call and action paths are separate. Short bilingual greetings and follow-on requests still need repeat testing.

### Feedback

Rank 2 · P1 · 1/2 done · 75% complete · 1/2 good or verified

- [x] **R020 · P1 · #2 · 100% · Looks good** — Expose one button for a false start and another for an attempted wake that was missed. Preserve evidence and counts for improvement.
  - The feedback panel has missed and false-start controls, counts, labels and undo. It is local to the listener.
- [ ] **R021 · P1 · #1 · 50% · Needs testing** — Check demo and live listening separately after feature changes. Test Hebrew, English, accents, silence, noise and overlapping speech. Keep measured error rates distinct from guarantees.
  - Demo, synthetic audio and overlapping turns have coverage. A representative accent and real-noise study is outstanding.

## Chat, projects, wishes and calls

Rank 10 · P0 · 70/281 done · 91% complete · 139/279 good or verified

### Navigation and lists

Rank 5 · P0 · 24/35 done · 97% complete · 30/35 good or verified

- [ ] **R-PROJECT-ORBIT · P1 · #2 · 80% · Needs testing** — Let the project owner view live Orbit activity in Genie Chat under Projects on the paired phone. Show the main session, side chats, agents, current work and items needing attention.
  - Read-only Android project view and opt-in companion stream. A specific peer grant is required. The view filters the latest turn by status and topic, with evidence counts and automatic clearing. Packaged RTL and LTR tests and peer checks passed. Still needs the matching reader and companion, signed installation and end-to-end physical verification.
- [x] **R022 · P2 · #25 · 100% · Looks good** — Show Chat, Wishes, Projects and Calls in reading order. Mirror the dock for RTL. Keep one Magic Line without a delayed duplicate during transitions.
  - Wishes now comes before Projects. The compact dock replaces the earlier launcher-height target. Navigation tests cover both directions, selected highlights, tap targets and keyboard focus. Verify physical accessibility traversal.
- [ ] **R389 · P1 · #5 · 98% · Verified** — Support landscape throughout the phone app. Keep natural proportions and use the space available to each screen, including with the keyboard open. Retain the open conversation, draft and typing focus across rotation.
  - Android keeps the current chat open through rotation. The safe width grows independently of text and touch sizes. Packaged tests cover both reading directions, side cutouts, four widths, search, dock and selection. A synthetic 45-message thread keeps the visible message and relative position as text reflows, or follows the bottom when already there. Reviewed conversation and agent controls, media, onboarding, settings, tab pages, assistant cards and voice writing at short heights. The Android 14 emulator on signed build 192 continued typing across portrait, landscape and back without a tap, then retained the draft in reverse landscape with the keyboard closed. Verify manufacturer-specific keyboards and window transitions on physical phones.
- [x] **R325 · P2 · #26 · 100% · Looks good** — Keep the selection pill around the dock icon only. Grow and shrink the pill in place, pop the icon and switch its shape between outline and filled. Enlarge and space the labels, with bold selection.
  - Four dedicated icon pairs, 14-unit labels and a 64 × 28 pill. Reduced motion skips both animations. Check the feel against the Android reference on a physical phone. Landscape places the label alongside the highlighted icon to preserve list height.
- [x] **R321 · P1 · #9 · 100% · Verified** — Shorten the dock so the Magic Line stays level between the inbox, tabs and an empty chat. Keep the keyboard and floating assistant positions independent.
  - After an intermittent Back failure on the tall Android layout, revealing the Back button reproduced a 64 px shift on Android and 42 px on mobile web. The shared chat frame clips the extra canvas. The regression check compares the line center before and after the reveal, Back and every tab change. Lab 50575198282 measured 0.69 px movement from inbox to conversation on build 183.
- [x] **R023 · P1 · #10 · 100% · Verified** — Keep People, Agents and Both beside the inbox menu, remember the choice and combine by latest activity. On Android default to compact icons with two icons for Both. Tap to expand and choose to collapse. Support swiping in either state, optional labels, fixed compact or open mode, and more room by the title with automatic, physical left, center or right alignment. Follow movement with the glass glimmer, leave no dark compact rim and animate only changing search words in Hebrew and English.
  - Android packaged-page tests cover mirrored default spacing, compact and expanded centering, touch, cancellation, persistence and landscape. Synthetic live changes moved only the selector and restored the original setting in RTL and LTR. Signed releases 243 and 244 passed Android checks and emulator promotion. Physical selector use remains unconfirmed.
- [x] **R316 · P1 · #11 · 100% · Verified** — Use Genie in the LTR inbox header and ג׳יני in RTL. Remove Back on this main page and keep it available in subpages.
  - Touch and native-panel inbox checks in both directions cover title, back navigation, search, filters, archive, empty state and new chat. Root has no Back button.
- [x] **R317 · P2 · #27 · 100% · Looks good** — Use the inbox chevron for Back in Wishes and Projects.
  - Navigation tests compare path, 27px icon box and mirrored direction with the New Chat chevron, then return to Chat from both tabs.
- [x] **R024 · P3 · #35 · 100% · Looks good** — Put a vertical three-dot menu on the left. Hide the quick Genie action in this header for now.
  - The inbox uses a vertical menu and hides the former header shortcut in the default layout.
- [ ] **R025 · P1 · #6 · 98% · Verified** — Put new conversation just above the dock. Reduce wasted space near the line. Hide chat filters while scrolling down and bring them back when needed.
  - The filter strip now scrolls with the inbox. Packaged tests cover four update banner and archive combinations, rapid reversals, a shortcut appearing mid-scroll, horizontal gestures and both directions. New chat stays above the dock or in the landscape header. Recheck on physical phones with large text.
- [x] **R026 · P2 · #29 · 100% · Verified** — Preserve all, unread, favorites and groups filters. Keep search discoverable.
  - The inbox includes the four filters and a search field. A paired-agent inbox hit now opens on its original message, including Hebrew punctuation and literal search characters. Back restores the search. A stale hit cannot open or mark a different reply. The unread filter includes paired agents and local provider replies. Bulk read captures the displayed list and excludes later arrivals. English and Hebrew fixtures cover filtered, covered and background cases. On a shared name prefix, five search edits preserve all 200 rows in English and Hebrew. Body hits still open the current matching message.
- [x] **R400 · P1 · #12 · 100% · Verified** — Switch between Main and individual messaging sources in the inbox, including WhatsApp, SMS and Telegram. Retain All, Unread, Favorites and Groups within a source.
  - The strip and grid use the same loaded chats, with optional source indicators controlled separately in R468. Android test-main-inbox exercises counts, isolated search and navigation in both directions. Landscape search collapses the strip for extra room.
- [x] **R401 · P1 · #13 · 100% · Verified** — Edit Main from one Channels and connections screen with a zoom-out preview. Manage each connection and its Show on Main by default switch independently. Include WhatsApp by default. Keep SMS and Telegram in their own views unless explicitly included.
  - Use the gear or hold a source inside the grid to open the settings screen. A hold on the compact bar now reorders channels. Changes save immediately on this device and can be reversed with the same switch. The preview follows the switches. Android test-main-inbox checks all eight defaults, connection navigation, persistence and isolation from provider operations. Live account changes remain untested.
- [x] **R468 · P1 · #14 · 100% · Verified** — Keep unread indicators off by default for Main and every source. In Channels and connections, offer separate choices for Main and each channel, including turning all indicators off.
  - Android test-main-inbox in Hebrew and English checks strip dots, grid counts, selective opt-in, all on and off, persistence and source order. The display choice leaves chat counts, notifications and provider state unchanged. Physical device review is pending.
- [x] **R418 · P2 · #30 · 100% · Verified** — Reorder channels in Channels and connections or hold and drag a channel directly on the compact bar. Keep Main pinned with the first four shortcuts initially in view. Swipe horizontally to reach more without opening the grid. Save the same order across views without changing chat visibility.
  - Android test-main-inbox checks swipes, stationary holds, dragging to both ends, cancellation, Back, arrows, reload and grid selection in Hebrew and English. The compact bar now scrolls to a selected source instead of borrowing the fourth slot. Unread updates preserve the scroll position. Reordering is local and leaves connection and visibility controls alone. The settings controls shipped in 216, the steady preview in 218 and direct swiping and reordering in 223. Packaged tests reached the last channel without the grid at five portrait and landscape sizes in both directions. Android Checks 331 and Device lab 248 passed on retry. UI update proof 34 verified a cellular upgrade from APK 222 to UI 223 and offline restart with the same APK.
- [x] **R402 · P1 · #15 · 100% · Verified** — Long-press any conversation to show it on Main or hide it from Main independently of the Genie archive. Keep hidden conversations available in their source.
  - Android test-main-inbox checks per-route Main choices before combining previews and unread counts, reset to inherited defaults, account changes and archive restoration. Android test-inbox-archive covers undo and multi-selection.
- [x] **R403 · P1 · #16 · 100% · Verified** — Filter Telegram channels and conversations with agents by the relevant platform or provider. Support adding individual channels and provider chats to Main.
  - Android test-main-inbox exercises Telegram channels, private chats and groups, individual exceptions and filters for paired and on-device agents in both layout directions. The provider choices reflect loaded conversations.
- [x] **R027 · P2 · #28 · 100% · Looks good** — Preserve the separate Messages, Projects, Wishes and Calls destinations, including chat history with people and agents and the links between call history and chats.
  - Destinations are linked in the prototype using sample conversations and calls. They are not synced accounts.
- [ ] **R326 · P2 · #24 · 96% · Verified** — Scroll the filter rail horizontally, create and name chat lists, select people or groups and edit membership later.
  - Touch and native-panel checks cover both directions and persistence. Lists are local and limited to loaded conversations. Cross-device list sync and per-list preferences are open. The editor includes loaded members during inbox searches. Saving an agent-only list names the destination and opens Agents without changing the saved audience. Touch and simulated native callbacks passed in both directions. Arrangement supports both directions, explicit save, reset and an old list without rank data. Moving across the 40-row boundary preserves hidden members.
- [ ] **R339 · P1 · #3 · 97% · Needs testing** — Load small contact portraits first, then progressively cache sharper images and crossfade without changing the crop.
  - Packaged test covers the 780 ms fade and offline detail restore. Go tests cover unchanged thumbnail refresh, denial cooldown, eviction and persistence under a 4 MiB detail limit. Check real-device upgrades. A 98-row browser fixture reduced mounted detailed images from 98 to 28 after scrolling settled. A 70-row native fixture retains detail for native movement. Tested a quick reversal without extra requests or missing faces. Measure GPU residency separately. A 98-contact test reduced whole-inbox scans from 99 to one during progressive upgrades. Simultaneous header and profile views, detached targets, busy views and revocation still pass. The larger fallback scan stays available for ambiguous or unsupported cases.
- [x] **R342 · P1 · #17 · 100% · Verified** — After an update tap, prefer a signed over-the-air UI update without an APK prompt on a compatible host.
  - Signed Wi-Fi and cellular emulator runs verified tap-only activation. Run 50826801061 confirmed an unpaired Android 222 waited through a second poll, activated UI 223 over cellular after a tap, showed notes and reopened offline without replacing the APK. Tests cover cancellation, rollback and signature checks. Native changes require an Android package.
- [ ] **R343 · P1 · #4 · 92% · Needs testing** — Restore Genie Chat after a native upgrade only if it was in the foreground.
  - Track changes of window focus while an automatic install is in flight, including refocus after pause. JVM tests cover old, cancelled, locked and background sessions. A full-screen system review can leave only a return notification if permitted. Verify an actual replacement on a phone.
- [ ] **V003 · P2 · #22 · 50% · Needs testing** — Fuzzy and semantic search, with “Didn’t find it? Ask AI…”
  - An empty search can suggest up to three visible names with reasons for accents, prefixes, typing errors or a switched Hebrew and English keyboard. Choosing a suggestion only refills the search. No read, send or chat-open action in either direction. Processing 12,015 synthetic names took 6–10 ms in short chunks. Nine punctuation variants, including Hebrew initials, joined surnames and geresh variants, matched on both layouts. Numeric queries, archives and separate filters are covered. Semantic search and optional AI remain deferred until the user chooses a scope.
- [ ] **V002 · P2 · #23 · 87% · Needs testing** — Pins+ and how to handle many pins.
  - Custom lists keep a local order. Search by name within Arrange, choose an absolute position by tapping the rank, move by one or to the top, then save or discard the draft. The All filter and WhatsApp pins stay unchanged. Tested in both directions with an unavailable member. Straight jumps to 394 and 505 on a 320px screen rendered 40 rows. Home, End and arrow keys navigate filtered ranks. The same chat stays focused across edits inside one open draft. Closing discards the anchor. Bulk tools and screen-reader hardware checks remain open.
- [x] **R408 · P1 · #18 · 100% · Verified** — Hold and drag a chat to reorder it in Main, source lists, saved lists or Archive. Holding without moving keeps selection actions available.
  - Released in QA 216. Android 14 verified row targets, Search and keyboard transitions. Android 15 emulator verified selection and dragging. Signed package tests cover RTL and LTR, cancellation, view isolation and reload. Placement stays on device.
- [x] **R409 · P1 · #19 · 100% · Verified** — Dwell over another conversation to create a SuperList. Show angled portraits, the newest activity, unread totals and animated expansion. Support removing and separating chats.
  - The previous stacked chats keep their order and membership. Packed touch tests in English and Hebrew check SuperList labels, newest member, combined unread count, expansion, extraction, separation and persistence. Android 15 previously verified creation and expansion.
- [x] **R437 · P1 · #20 · 100% · Verified** — Open SuperLists from Main with a pinch or a tap in the three-dot menu. Keep Search clear of SuperLists buttons. Browse drag groups and saved subsets, then drill down to a chat.
  - The original tap shortcut moved out of Search. English and Hebrew Android browser checks cover overflow entry, pinch, editor return, rotation, drill-down and no read requests while browsing. Broadcast and Telegram navigation passed. Verify on a phone.
- [x] **R438 · P2 · #31 · 100% · Verified** — Auto-manage Family as the union of Genie 4Kids and Genie Senior chats, with a separate view for each.
  - QA 220 retains an explicit local choice for each family chat without inferring relationships. Tests cover assigning, filtering and persisting both labels. At 320 px with a keyboard, a removed route could not receive a pending label. Account and paired identity isolation passed offline.
- [x] **R439 · P2 · #32 · 100% · Verified** — Keep a Beta testers SuperList current with linked testers and locally chosen chats.
  - QA 220 derives linked testers from the matching Lab account and exact Direct peer. A simulated tester appeared, stayed read-only and disappeared on revocation in English and Hebrew. Local additions never grant Lab permissions. Confirm with live paired testers.
- [x] **R440 · P2 · #33 · 100% · Verified** — Auto-manage WhatsApp and other group SuperLists by source and surface additional live subsets on Main.
  - QA 220 verified with synthetic WhatsApp and Telegram groups in the signed app. Changing visible sources while inside a group subset removed the hidden chats. Tests cover channels, Instagram groups, agents, favorites, unread and archive exclusions.
- [ ] **R460 · P1 · #7 · 90% · Verified** — Write once from a SuperList and send separate, editable messages with each recipient’s preferred name, tone and form of address, including Hebrew agreement.
  - Synthetic packed Android, installed web and desktop layouts passed in Chromium and WebKit where applicable. Verified WhatsApp, a unified SMS route and Telegram. The browser supports a reviewed batch on eligible routes. The existing Android host requires one gesture per destination. Common phrases adapt locally, with manual wording for other forms. Check native phones and live delivery.
- [ ] **R461 · P0 · #1 · 94% · Verified** — Keep history out of Smart broadcast by default. Offer one-time use or explicit ongoing permission for a particular conversation.
  - Isolated tests verified no history request by default, separate context, one-time reset, no automatic retries and rejecting changed destinations. Fixed local tone and topic cues use recent cached WhatsApp text or the individual route’s available preview. Group context is excluded. Confirm ongoing choices on paired devices.
- [ ] **R410 · P1 · #8 · 96% · Verified** — Raise active drafts under pinned chats. Keep a successfully sent chat near the top and restore its earlier position when its draft is cleared.
  - Draft, recording, agent, Telegram, list and WhatsApp database tests cover order, restoration and pins. Check across real accounts and a long mixed inbox.
- [x] **R419 · P1 · #21 · 100% · Verified** — Use WhatsApp-style Android system typography for conversation text and match it in the typing field in every chat. Keep inbox names for chats and groups at regular weight, including unread rows.
  - Packaged chat tests compare the editor with regular messages by face, weight, size and tracking, including paired chats, provider chats and the first SMS to a contact. The Android scene carries system typography to the editor, placeholder and message paint. Hebrew and English inbox tests include groups, stacks and unread rows, with explicit bold formatting preserved. Narrow web views retain a minimum input size to prevent keyboard zoom. Script fallback and keyboard appearance can vary by phone.
- [x] **R442 · P2 · #34 · 100% · Verified** — Hide the Magic button from the top of Main, including its touch target. Keep its animation and future action reserved.
  - QA 223 introduced an animated placeholder. The latest design hides it. Packed Android checks cover the native header, both motion settings, switching sources, English, Hebrew and rotation. The Magic Line is unchanged.

### Inside a conversation

Rank 3 · P0 · 10/25 done · 89% complete · 13/25 good or verified

- [ ] **R028 · P0 · #1 · 95% · Looks good** — Hide the dock in an open chat. Keep the Magic Line directly above the message field with no intervening channel selector, including during keyboard and route changes.
  - The send route no longer occupies space between the line and the input. Checked the shared Hebrew and English thread layouts and the packaged narrow keyboard layout. Earlier inset tests covered 12 width and navigation combinations. Recheck live transitions on phones. The Magic Line hit target and visual layer now follow Android window bounds immediately. Rotation and split-screen behavior still need a physical phone check.
- [ ] **R315 · P0 · #2 · 99% · Verified** — Keep typing in the same field after Send in every chat, without a second tap or keyboard restart. Keep the caret and selection in the next draft when delivery updates arrive.
  - A regression test reproduced an Android selection echo restoring sent text. The bridge rejects stale snapshots, flushes pending edits before Send and keeps the editor through unobstructed delivery notices. Touch checks cover WhatsApp and Telegram acknowledgements, failed delivery, mixed routes, paired and provider chats, captionless media and Direct. A first SMS thread, its delayed acknowledgment and an incoming burst preserve the next Hebrew selection in the packaged chat fixture. Returning to Latest also keeps the current selection. Android build 236 passed device lab 51037661516. The keyboard stayed open through two sends, including a wrapped draft. The field returned to its original bounds and accepted a third draft without another tap. Chrome and WebKit passed the web chat tests. Physical keyboard variants and live language switches remain to check.
- [ ] **R312 · P1 · #16 · 96% · Looks good** — Offer a short-lived, dismissible thumbnail for a recent screenshot above the message input. A tap opens attachment review with a caption. Sending requires a separate action. Center the dismiss icon vertically.
  - A WhatsApp thread can show a 90-second, local suggestion with a close control. Optional Android photo permission enables real thumbnails. Without permission, Android 14+ screenshot callbacks offer a photo picker. Synthetic tests covered a one-use handle, cancellation, expiry, chat changes, stable line geometry, draft captions and zero automatic sends. Confirm screenshot names, OEM callbacks and full-resolution file handoff on physical devices. Both text directions passed alignment checks for the dismiss control and its icon.
- [ ] **R029 · P1 · #5 · 89% · Needs testing** — Open call details from a call event. Open the contact page from the name, and preview a photo from the avatar.
  - Name opens details. The later photo request supersedes the earlier header avatar behavior. Preserves call detail navigation. Test the physical tap targets.
- [ ] **R030 · P2 · #25 · 70% · Needs testing** — Use the contact examples for hierarchy. Include identity, availability, relevant actions such as voice, sharing and search, shared media, links, files, notifications and common groups where supported.
  - Profiles expose identity, search, sharing and shared content. Contact-specific notifications and group metadata are incomplete.
- [x] **R031 · P1 · #6 · 100% · Needs testing** — Mirror input order, buttons and directional icons in RTL. Allow LTR or RTL in settings. Preserve mixed-script message content.
  - Direction is selectable and the composer mirrors. Check remaining mixed-script controls and accessibility on devices. Recents mirror tiles, selection badges and arrow navigation. Custom list arrangement passed in both directions. Visible Today, Yesterday and Edited labels update in place in English and Hebrew, including interleaved calls. Tests preserve the running player. Chat menu actions follow the selected language, including search, media, dictation, unread and archive. Packaged tests check English and Hebrew.
- [ ] **R032 · P1 · #7 · 64% · Needs testing** — Reference details for contact pages include business hours, category, website, shared media counts and previews, storage, starred messages, chat lock, restrictions, disappearing messages, language and translation, common groups, add to list, block and report. Show only genuine available capabilities and verified security claims.
  - Profile enters from above. Added shared content by type, scoped search, jump to date, pin, mute, favorite and group actions. Business, moderation, retention and privacy features still need backing services.
- [x] **R332 · P1 · #17 · 100% · Verified** — Place time, platform and receipt beside short messages and fit the timestamp and checks beside the last line of WhatsApp text when space permits.
  - Packaged tests measure glyphs and timestamps on short, multiline and mixed Hebrew and English messages in both layouts. A change of script after a line break reproduced an overlap before the fix. Extra indicators and opposing text directions can wrap. Short replies can keep the stamp beside their text below a full-width quote, tested at 320 and 390 pixels.
- [ ] **R333 · P1 · #8 · 97% · Needs testing** — Render sent-together photos and videos as one album. Support horizontal or stacked pairs, four orientations for three, a four-cell grid and an overflow count with access to every item.
  - All eight layouts and explicit album associations covered, including quoted media and replay. Confirmed gallery uploads group locally by selection. Each still sends separately over WhatsApp. Missing historical album links cannot be inferred safely from time alone. Closing the fifth item of a six-item album reveals it and returns focus.
- [x] **R334 · P1 · #18 · 100% · Verified** — Select or swipe a message across its full row. Show six quick reactions, eight more on scroll and a fixed circular plus button.
  - Touch and native bridge tests in both directions exercise side holds, drags from empty row space, normal scrolling and the extra eight reactions. An album gutter targets the nearest tile. The quick strip tracks the selected row across resize, refresh and scrolling away and back. Explicit dismissal and multi-select keep it closed. A sync preserves keyboard focus on Reply only while both the action and selection still match.
- [x] **R335 · P1 · #19 · 100% · Verified** — Open a reaction drawer with search, categories, default and frequent emoji and editable saved defaults.
  - Edit opens a full-height emoji picker with a selected slot. Both directions tested for Back, Escape, Done, reset, persistence and no unintended sends. Selection and the composer draft survive. Detached and inert glyphs from a previous picker can no longer deliver a reaction in a newer one. Tested arrow navigation across headings, Escape, focus restoration and stale activation. The search keyboard previously left an 8 px grid. The packaged app passed 24 RTL and LTR checks across four keyboard and screen combinations before typing, during search and after clearing. The search field, nine category tabs and first reaction are accessible with room for a full row. The draft survives and saved defaults return when closing the keyboard. Cancelling either All emoji path returns focus to the current message. RTL and LTR Escape tests preserve the draft selection and respect explicit focus on the draft.
- [x] **R344 · P1 · #9 · 100% · Needs testing** — Float a dark round double-chevron control above messages to jump to the latest message. Keep the control visible and tappable over native history.
  - Three packaged panel layouts, remote reads and offscreen arrivals exercised. On Android 14 with build 147, the lab located both painted chevrons, tapped them with the keyboard open and measured 0.00 mean difference from the initial message area on return. Typing continued after Send. The detector rejects covered and single arrows. Agent rooms now exercise the same jump control, counts and keyboard resizing in both directions in Chrome. The Android 14 guest saw the jump control, restored history and kept typing on build 171 after a missing control in an earlier attempt. The new test uses one deliberate gutter drag, keeps the pixel thresholds and records geometry and pixels on failure. Recheck on physical devices. The button now hides behind modal chat surfaces including the calendar. Tests cover returning to the original scroll position with both keyboard layouts. The build 183 lab verified both chevrons, a tap to latest and continued editing with the Android keyboard.
- [x] **R350 · P1 · #20 · 100% · Verified** — Keep the unread message boundary readable while the floating date scrolls past it.
  - The date yields to the divider without shifting history. Tested in packaged unread and date-jump fixtures.
- [ ] **R352 · P1 · #10 · 95% · Needs testing** — Show compact separate video and voice actions in the WhatsApp chat header and keep favorites in the menu.
  - Packaged phone tests cover both directions and group and private call actions. Video hands off to the installed WhatsApp client. Verify the final handoff on Android.
- [x] **R358 · P1 · #21 · 100% · Verified** — Show WhatsApp voice notes as a compact player with a round speaker photo, a microphone badge, play control, waveform, duration and inline time and checks. Show speed during playback.
  - Packaged playback and layout tests cover both directions, speaker choice, duration, seeking, speed and played color. Go tests check self and group portrait lookup. A missing photo uses a silhouette. Check actual photo availability on a phone. On a voice reply the quote now precedes the player, including in group conversations. Both layout directions passed.
- [x] **R359 · P1 · #22 · 100% · Verified** — Float reaction badges below the outer edge of the message and keep them attached during a swipe.
  - Packaged tests check incoming and outgoing badges on text and voice notes in both directions, clearance from the next row, and native swipe bounds. More than three distinct reactions show a total. Tap for the full list.
- [x] **R360 · P1 · #23 · 100% · Verified** — Show WhatsApp quick replies in stacked rows below the message and send the selected choice to the original chat.
  - Go tests check the original response type, sender and button ID. Packaged layout and bridge tests cover mixed Hebrew and English, one tap, stale choices, duplicate taps, retry and draft preservation. Live group delivery still needs a phone check.
- [ ] **R361 · P1 · #11 · 90% · Needs testing** — Recover quick replies for older messages saved as text when the original is still available.
  - Hold an incoming message and use More → Message info → Reload reply buttons. Tests cover requesting a single message and restoring choices in place without duplicate messages or unread counts. Recovery depends on WhatsApp returning the original.
- [ ] **R362 · P1 · #12 · 97% · Needs testing** — Keep message outlines, colored reply edges, the last message and the usual composer steady when opening the conversation menu, selecting a message or closing either overlay.
  - Packaged tests compare both writing directions across two menu cycles and a long press. Android uses the same reply side and inset outline, and a scale check covers fractional display widths. Confirm perceived continuity on a handset.
- [x] **R406 · P1 · #24 · 100% · Verified** — Use the shared Genie dialog style for app-owned decisions and normal conversation components for any optional message, file or voice review.
  - The guard verifies all 22 remaining native alert sites use the shared factory and checks for stock browser prompts. An isolated Android 15 sample of the shared dialog fit English portrait, Hebrew landscape at 140% and Hebrew portrait at 165% text. Optional review uses the working chat waveform. Check older devices.
- [ ] **R412 · P0 · #3 · 92% · Verified** — Allow a private visit from long-press selection and a persistent inbox Incognito switch. Suppress outgoing read, seen and playback receipts for direct chats, groups, media and notification actions.
  - QA 216 includes compact inbox access to privacy, Settings and Lab. The Android 15 emulator verified a private visit and recording suppression. Synthetic WhatsApp group, Telegram, consecutive playback, agent and notification checks passed. Verify live provider receipts.
- [ ] **R413 · P0 · #4 · 90% · Verified** — Keep incoming check marks when available and optionally release reads only on a successful reply to the same conversation and channel.
  - Receipt tests cover held, failed and confirmed sends. WhatsApp and Telegram use the visible boundary. Incognito overrides this setting and both modes withhold play receipts. Providers can limit incoming checks.
- [ ] **R422 · P1 · #13 · 73% · Needs testing** — Control automatic media requests by platform, chat type, individual conversation, sender, network, file type and size without slowing manual opens.
  - WhatsApp and Telegram chat previews and consecutive voice playback have device and chat rules. android/test-media-storage.cjs covers mine, tap only, explicit open, network and size limits in both directions. Contact identity, additional adapters and device performance measurements remain open.
- [ ] **R423 · P1 · #14 · 47% · Needs testing** — Understand media storage and control how long Genie keeps copies without risking the only original.
  - android/MEDIA-STORAGE.md maps RAM, temporary disk, exports and cloud storage. The UI counts encoded WhatsApp previews, supports timed expiry, clears preview cache and reports declared sizes separately. Allocated bytes, native file retention and safe deduplication still need native support.
- [ ] **R424 · P1 · #15 · 28% · Needs testing** — Back up personal media selectively and exclude community senders except verified contacts or the account owner. Review individual inclusions after receipt.
  - Loaded WhatsApp and Telegram chats support a manual copy list, per-message choices and explicit Save as for supported originals. Synthetic picker handoff passed. Automated encrypted backup, contact matching, restore checks and quota accounting are pending. No control over third-party backups.

### Text composer and voice notes

Rank 6 · P0 · 9/24 done · 93% complete · 10/24 good or verified

- [x] **R033 · P3 · #24 · 100% · Looks good** — Let the composer span the screen with the later requested small, balanced outer insets. Keep the button and the far end of the field equally comfortable to touch.
  - The input row uses balanced insets. Check narrow device sizes with large system text.
- [x] **R034 · P2 · #23 · 100% · Looks good** — Follow the supplied messaging references in the Genie style. Include emoji, attachment and camera controls. Show record when empty and a refined send icon with text. Hide the camera while typing.
  - The field includes emoji, camera and attachment controls and swaps the primary action with input.
- [x] **R035 · P1 · #3 · 100% · Needs testing** — Support tap and hold to record without an abrupt cut. Animate into recording from the magic line. Keep recording send at exactly the normal send or record position.
  - Tap, hold and the line-led transition are implemented. Stress-test rapid presses across permission prompts on a phone.
- [ ] **R036 · P2 · #21 · 95% · Needs testing** — Match the circled one-time icon with its broken ring. Start with no placeholder bars. Grow a fully colored dotted waveform from the right as audio arrives.
  - The broken ring and live waveform are implemented. A pixel-level match and real recording startup need final review.
- [x] **R037 · P1 · #16 · 100% · Looks good** — Include elapsed time, pause and resume, discard, one-time playback and explicit send. Keep preview and outgoing voice behavior consistent.
  - Pause, discard, local playback and sending are present. Single-play applies to this prototype only.
- [x] **R327 · P1 · #18 · 100% · Verified** — Show the lock gesture while holding the mic. Pause, play and scrub the unsent note, resume recording or discard it.
  - Synthetic capture covered lock, two resumes, scrubbing, cancellation and discard. Resuming reopens the microphone only on request. Verify the transitions on a phone.
- [ ] **R328 · P1 · #4 · 95% · Needs testing** — Open an in-chat camera with photo, video and circular video notes, lens switching, hold, lock, playback and discard.
  - Packaged synthetic camera checks cover the three modes, lens change, shutter hold, lock, playback, discard, gallery return, matched framing and track release. Verify flash and audio on physical phones.
- [ ] **R329 · P2 · #22 · 94% · Verified** — Review selected media full screen with numbered thumbnails, captions, swipe navigation, filters, drawing, stickers and movable styled text with alignment guides.
  - Numbered selection, return to gallery, swipe, captions, filters, draggable overlays, emoji, four pen widths, hue slider and crop grid. Packaged tests decoded a rotated crop. Sending still requires review per item. Multiline caption edits survive Back. Gallery controls announce item position and selection order. Check a device screen reader and live editing.
- [ ] **R330 · P1 · #5 · 90% · Needs testing** — Trim, mute and annotate video before sending. Review a thumbnail timeline and preserve the original file.
  - Packaged synthetic MP4 trim, mute, overlays, timeline and local export checks. Crop and rotation use the same transform in preview and output. Confirm long exports and audio sync on Android.
- [x] **R331 · P1 · #17 · 100% · Looks good** — Float the screenshot suggestion above the composer without moving the conversation, keyboard or Magic Line.
  - Overlay inherits the composer translation. Packaged test measures the message, history, line and input before, during and after dismissal. The quote return button now clears the screenshot chip without moving history. The touch test checks both bounds and scroll offset. A live resize previously moved the line across Return or the chip. Both controls now receive their own taps during ten mirrored resize cases.
- [ ] **R346 · P1 · #6 · 91% · Needs testing** — Offer a per-item choice of Standard or HD quality with real output dimensions in photo and video review.
  - Higher quality stays selected by default. Original unedited video passes through. Packaged tests confirm portrait output at 800 × 1600 and 1080 × 2160. Video resizing requires local MP4 encoding support. Verify hardware exports.
- [ ] **R347 · P0 · #1 · 95% · Verified** — Offer view-once sending for a single photo or video through supported WhatsApp links.
  - A protected item cannot gain a second selection. Removing other items restores the single-item control. Packaged tests cover protected staging, updated captions, single-action transfer binding, cancellation and revoked capability without sending as regular media. Confirm receipt on another phone.
- [ ] **R348 · P1 · #7 · 96% · Needs testing** — Browse recent camera media and gallery folders including camera, videos and screenshots from the attachment flow.
  - Android in-camera strip, pull-up gallery, paged folders, selected-only access and a system picker fallback. Ordered selection and Back tested in the packaged UI. Check real MediaStore grants and folders on a handset. RTL media order and the camera strip mirror correctly in both directions. Focus, order and the visible row survive resize, reverse scrolling and album changes. One hosted gallery reopening timed out before the first tile on 186. The unchanged media job passed on retry. The packaged page reopened 24 times locally with fast and delayed responses. The fixture now checks expansion and reports tap, page and layout state on failure. Root cause unconfirmed.
- [ ] **R349 · P1 · #8 · 94% · Needs testing** — Save an edited copy of a photo or video independently of sending it.
  - Save a copy exports the current edit separately, using the Android document picker and acknowledged chunks. Packaged tests decoded a cropped JPEG, matched an MP4 byte count and checked cancellation with no upload. Device provider checks pending.
- [x] **R351 · P1 · #19 · 100% · Verified** — Use the interface language for empty message and dictation hints in both directions.
  - The field and accessible label use a shared hint. Checked Hebrew touch and English native-panel startup, plus start, edit, finish and restart in the packaged dictation test.
- [ ] **R353 · P1 · #9 · 97% · Needs testing** — Use a solid keyboard-height attachment tray with four columns, recent media, intermediate and full gallery heights, and drag to expand or collapse.
  - Compact rows, upward drags and downward pulls from the grid checked in a packaged touch fixture. A real phone check with Android media access is pending. Only four visible cells are mounted in the compact tray, down from 16. Hidden cells cannot take keyboard focus. An extra pixel of keyboard-induced scrolling in a short compact tray was reproduced and fixed. Fractional-height and expanded views passed locally. Adding a second finger mid-pull restores the full sheet, with no accidental selection. The synthetic panel recovered from 746 to 856 CSS pixels and Back still stepped down once.
- [ ] **R354 · P1 · #10 · 92% · Needs testing** — Improve circular video-note startup, slide to lock, recording progress and playback controls without a giant play image.
  - Packaged fake-camera checks cover quick release, lock, preview, pause, bounded controls and cleanup. Frame scheduling and a CSS progress ring replace repeated redraw work. Measure on physical phones.
- [ ] **R355 · P1 · #11 · 75% · Needs testing** — Provide live camera effects and filters including monochrome and quick reset.
  - Live color transforms and frames are applied to capture. Synthetic checks cover effect changes and reset. Background replacement and tracked effects remain open.
- [ ] **R356 · P1 · #12 · 70% · Needs testing** — Open an event invitation from the attachment tray.
  - Editable text invitation with recipient, time zone, location, validation and draft protection tested in both directions. Native linked event objects and RSVP are unsupported.
- [x] **R357 · P1 · #13 · 100% · Needs testing** — Scroll the conversation and jump to the latest message while the attachment tray stays docked. Let a tap on the message field return to typing.
  - A touch during a fling produced a press and release without a click. Replaying that sequence failed on 149 and passed after handling a completed tap directly. Packaged tests cover settled and quick taps, a missing click, exactly one jump, cancellation, dragging, tray position and draft focus. Repeat on a handset.
- [ ] **R387 · P1 · #15 · 98% · Verified** — Let Back while recording a voice note either save a draft quietly or offer to continue. Keep interruptions private and return the draft to its original conversation.
  - Build 164 defaults to saving. Packaged tests cover both choices, native pause, mute, denied and delayed permissions, re-entry, microphone release and provider review before staging. Decoded audio contains both tones across a resume. Inactive drafts expire after 30 minutes and closing the process clears memory. Unsupported WebViews keep a playable draft. Verify incoming calls and try both choices on a phone.
- [ ] **R405 · P1 · #14 · 98% · Needs testing** — Start calls and send messages, voice notes and attachments with one explicit action. Skip duplicate reviews by default across chat types, preserving permissions and the chosen destination.
  - Build 203 passed Android Checks. Its offline Android 15 demo accepted two successive sends without refocusing and rotated to landscape. Fixtures cover delayed Telegram encoding, upload grants, interrupted recordings, changed recipients and 18 desktop operations. Live phone calls and delivery still need verification.
- [x] **R407 · P1 · #20 · 100% · Verified** — Inventory repeat confirmations for calls and sending so individual exceptions can be chosen later.
  - android/CHAT-ACTIONS.md lists 30 repeat prompt locations across 11 Android, 6 shared chat and 13 desktop sites. It separates the initial decision, account and device permissions, external handoffs and destructive actions.
- [ ] **R411 · P1 · #2 · 45% · Needs a fix** — Synchronize drafts in both directions with the originating provider while protecting private, conflicting and unsupported drafts.
  - The Telegram bridge supports plain text drafts. Rich and reply drafts stay untouched. WhatsApp, SMS, Gmail, Meta and agent adapters have no supported remote draft write here. Keep their local drafts and revisit provider capabilities.

### Wishes and call history

Rank 4 · P0 · 1/7 done · 74% complete · 4/7 good or verified

- [x] **R038 · P2 · #7 · 100% · Looks good** — Organize wishes by type and distinguish agent work from finished assets. Include images, video, generated apps and a library.
  - Wish views include types, tasks, apps and a media library with sample content.
- [ ] **R039 · P1 · #3 · 45% · Needs testing** — Keep trivial phone tasks lightweight. Track consequential requests, such as changing a restaurant reservation, through verified completion.
  - Status and task UI exist. Real reservation execution and independent completion checks remain open.
- [ ] **R040 · P2 · #5 · 65% · Needs testing** — List recent and older calls with a path back to chat. Later, optionally open a scrollable half-screen conversation during live transcription.
  - Recent and older calls have chat links. The optional half-screen transcript is deferred.
- [ ] **R471 · P0 · #1 · 90% · Looks good** — Bring offline CallRec to Android Calls. Start or stop a local recording, arm one or more cellular calls, see signal and time, and keep a visible notification with Stop.
  - The signed QA channel published builds 242, 244 and 245. Both APK signatures and the paired UI match for 245. Synthetic tests cover one call in 15 minutes or an opt-in eight-hour session, separate files, SIM changes, cancellation during save, silence and WAV recovery. The recorder releases the mic between calls and never arms on restart. Check real devices, both sides, dual SIM and background limits. Persistent recording, external VoIP detection and audio source comparison remain open.
- [ ] **R472 · P0 · #2 · 93% · Looks good** — Record audio from both sides of an active WhatsApp call in Genie only on explicit request. Preserve mute and stop at hangup.
  - Go and Java tests verify exact call routing, notification mute, PCM mix and stale call rejection. Packaged UI tests exercise start, cancel, stop and rotation. Verify audio, interruptions and notification controls on hardware.
- [ ] **R473 · P1 · #4 · 92% · Looks good** — Keep a compact, offline Calls library with playback, search, labels, notes, favorites, sharing, removal and import of earlier CallRec audio.
  - The signed 245 ARM64 page passed isolated Hebrew and English tests at 390 and 320 pixels for playback, consent, editing and deletion. Library fixtures cover legacy names and interrupted imports. Verify the original Android share sheet, document picker and playback with the system decoder. The private library uses no backup or network sync.
- [ ] **R474 · P2 · #6 · 30% · Needs testing** — Keep transcription manual and replaceable. Defer connecting a transcription provider until one is selected. Preserve the preference for the linked ChatGPT plan.
  - A disabled interface accepts only an explicit single-use request. Offline tests cover cancellation and refusing background requests. No transcription engine, account access or audio upload is enabled. Live transcripts, summaries and transcript navigation are deferred.

### Linked WhatsApp account

Rank 1 · P0 · 20/160 done · 90% complete · 62/159 good or verified

- [ ] **V001 · P0 · #2 · 85% · Needs testing** — Add WhatsApp (WA) quick connect.
  - Build 33 reached the phone. Android 14 run 50172106099 exercised the first-run gate and entered the sample inbox. Synthetic number and code tests passed. A real linked account still needs owner approval.
- [x] **R174 · P1 · #141 · 100% · Verified** — Keep a single Continue with WhatsApp button on the welcome screen. Provide both linking methods through More on Android.
  - The main Android action now discloses code copying and starts phone linking. QR remains available in More. The packaged test exercises both choices.
- [ ] **R175 · P0 · #3 · 87% · Needs testing** — Read actual individual chats, groups, older messages and live updates in the Genie Chat inbox.
  - A linked Android session reached the real inbox with synced individual and group chats. Verify history coverage and group names on more accounts.
- [ ] **R176 · P1 · #55 · 82% · Needs testing** — Read media and send messages from Genie’s existing thread UI.
  - Shared previews and explicit media actions are tested with controlled fixtures. Large files above 8 MiB still need support. Confirm real delivery and playback on a linked phone.
- [ ] **R177 · P0 · #4 · 65% · Needs testing** — Make WhatsApp voice calls directly in Genie Chat.
  - Foreground audio includes mute, speaker routing, end and a return control. Synthetic call and offline audio tests pass. Verify live routing, Bluetooth restoration and remote audio with a willing contact.
- [ ] **R-WA-AUDIO-END · P0 · #5 · 80% · Needs testing** — Release WhatsApp call audio promptly when the call ends, including remote hangup, a stalled microphone or a quick replacement call. Avoid a stale busy state that blocks updates.
  - The native worker rechecks ownership during silence and interruption. It resets only its own routing and mode before another worker starts. Synthetic tests exercise termination and replacement. Verify on two real devices.
- [ ] **R178 · P1 · #56 · 84% · Needs testing** — Use the same WhatsApp engine, conversations and interaction design across platforms.
  - Android, Apple Silicon, Windows and Linux builds passed. The desktop archives contain the shared chat page. The Mac local host opened in an isolated browser. Android APK 33 was delivered. The public site is preview-only and the iOS host is pending.
- [ ] **R179 · P0 · #6 · 80% · Needs testing** — Keep WhatsApp account material on the linked device and separate from the public preview, demo data and automatic assistant actions.
  - Private database outside Android backups, view-once content omitted, unlink removes files. Test account revocation and reconnect on a phone. Chat history is separate from demo sessions.
- [x] **R180 · P1 · #137 · 100% · Looks good** — Use the Genie Calls tab for WhatsApp contacts and calls placed through Genie, keeping demo calls separate.
  - Paged All, Missed and Contacts views with per-person and day detail. Linked and locally placed calls stay separate from demo calls. Packaged tests cover both directions, unknown callers, cancelled callbacks and switching filters.
- [ ] **R181 · P1 · #57 · 86% · Needs testing** — Run the shared chat experience on a computer without sharing the account with the public website.
  - Loopback access checks and isolated macOS launch passed. A synthetic ten-second ring now keeps the local audio connection alive with silence. Capture reaches the local socket only after connection and is silent while muted. A real desktop test call is still needed.
- [x] **R182 · P1 · #142 · 100% · Verified** — Show progress during linking and let Cancel stop the attempt. Back always exits to welcome.
  - Cancel once went to number entry, then to welcome. The selected Android destination now applies to every in-progress link. Tests exercised delayed callbacks, failure, scan, approval and Back.
- [x] **R183 · P1 · #143 · 100% · Verified** — Listen for WhatsApp approval events and open the inbox after confirmation, without depending on push notifications.
  - On hardware, build 118 received approval while Genie was in the background. It then completed linking and entered the inbox. Tests also exercise cancellation without relying on a notification.
- [x] **R184 · P1 · #144 · 100% · Verified** — Keep the Genie Chat label fixed across onboarding screens.
  - The header is outside the animated content. Browser tests checked the same node, bounds and absence of header animation throughout setup, including keyboard changes.
- [x] **R185 · P0 · #47 · 100% · Verified** — Open the Android QR approval link after preparing the phone code. Keep a separate QR-only option in More and a scannable QR on desktop.
  - Build 118 completed the combined flow on hardware in order, preparing and copying a code before the WhatsApp handoff. Packaged tests separately cover the QR-only path and explicit fallback.
- [ ] **R186 · P0 · #7 · 90% · Needs testing** — Return immediately to Genie Chat after the user approves in WhatsApp.
  - Build 118 needed a manual return after approval. Shipped in 119 and 120, Genie checks for an actual resume and offers a private notification if Android blocks the return and notifications are allowed. Lifecycle tests cover cancellation, locked screens and stale callbacks. Retest on hardware.
- [x] **R187 · P1 · #145 · 100% · Verified** — Turn the spinner into a check in place on success, then show the inbox.
  - The packaged page verified stable ring bounds through approval and the check. The build 118 hardware test reached the connected state and then the inbox.
- [ ] **R188 · P1 · #51 · 80% · Needs a fix** — Identify the new linked device as Genie Chat instead of an unnamed device in WhatsApp.
  - Android is confirmed on the QR approval sheet. Its QR field is a device type. Genie supplies Genie Chat during registration. WhatsApp offers renaming from Linked devices after approval. The separate code protocol also requires a browser display label.
- [x] **R192 · P0 · #48 · 100% · Verified** — Copy and verify the phone code in the foreground immediately before opening WhatsApp. Keep manual copy available.
  - Build 118 verified its own sensitive clip before handing off to WhatsApp on hardware. Tests also cover blocked copies and manual retry. On a slow return the copied label can outlast the temporary clip. Use Copy code again if needed.
- [ ] **R193 · P1 · #58 · 92% · Needs testing** — Automatically hand off to WhatsApp. Allow explicit reopen and show success after approval.
  - The combined Android handoff verifies the code before launching the QR intent. The same session can be reopened. The check waits for approval.
- [ ] **R194 · P3 · #160 · 0% · Unrated** — Explore opening the phone-code entry screen directly and prefilling the code while preserving explicit approval inside WhatsApp.
  - The current handoff opens WhatsApp and prepares the clipboard. WhatsApp controls the choice of linking method, pasting and approval. No supported direct input handoff was found in the integration.
- [x] **R195 · P1 · #146 · 100% · Verified** — Make Cancel return to an editable number by default on Android, with a persistent switch to the welcome screen.
  - Packaged tests exercised both choices on More and number entry. The default restores an editable number. Changing the preference keeps edits intact and persists across reload. Late SIM callbacks cannot overwrite edits. Desktop keeps welcome.
- [x] **R196 · P0 · #49 · 100% · Verified** — Keep the loading screen until the phone code arrives, then copy it as the WhatsApp QR flow opens. Allow pasting at the scanner without returning to Genie.
  - An earlier handoff expired without approval. Build 118 completed a first-tap link on hardware with a single request, verified copy, WhatsApp opening, background approval and inbox entry. Only the user controls pasting inside WhatsApp.
- [ ] **R197 · P0 · #8 · 90% · Needs testing** — A failed WhatsApp code request must not discard the QR or misdiagnose a connection problem. Provide specific, private failure feedback.
  - The earlier browser identity pair is restored for phone-code requests. Separate errors cover timeouts, rate limits and rejections. Synthetic failures preserve an active QR. The cause of the prior live rejection is unknown.
- [ ] **R294 · P0 · #9 · 87% · Needs testing** — Recover from WhatsApp declining a pasted code. Let the user check the registered number, select the right WhatsApp edition and retry without QR.
  - Build 115 passed packaged tests for a rejected code, a fresh request only after confirmation, chooser cancellation and preserving phone-only mode. The original device rejection needs a physical retest.
- [ ] **R295 · P0 · #26 · 95% · Looks good** — Keep the approval session alive after leaving Genie. Identify failure during the final handshake without collecting codes or WhatsApp content.
  - Background approval succeeded on a physical phone. Extend the temporary hold to 165 seconds and check for foreground return before ending it. Verify a late approval near the timeout on hardware.
- [ ] **R298 · P0 · #27 · 97% · Looks good** — Connect to WhatsApp from the first tap. Recover from an interrupted connection before code dispatch without another tap, duplicate codes or a second number prompt.
  - First attempt succeeded on the second phone on build 118. Packaged tests cover one pre-dispatch retry and a second interruption. Recheck recovery after an Android process restart.
- [x] **R202 · P1 · #147 · 100% · Verified** — Grow unread badges to fit every digit without shrinking the number or clipping the edge.
  - Packaged chat rendered 152 and 10926 with padding beside long previews. Emoji initials retain the first grapheme. Agent jump counts show all known digits in both directions and distinguish incomplete history.
- [ ] **R203 · P0 · #10 · 95% · Needs testing** — Show saved profile photos in their correct rows on the first inbox frame after launch or an APK update, even before reconnecting. Keep private storage bounded and respect revocations.
  - Previously expired after ten minutes. Retain authorized thumbnails up to seven days in private storage, with a ten-minute freshness window and 128-photo / 2 MiB cap. A synthetic 200-row inbox showed all first 12 portraits in their correct bounds before reconnect and preserved identity on reverse sort. A local photo outside the initial 32 appeared while all three network slots were blocked. Tested old data, clock boundaries, races, account isolation and revocation. Previously purged images need one download. Verify an upgrade on hardware. Returning from a deep portrait list restores sharp visible photos while reusing authorized smaller images for distant contacts. The first frame, reversal and revocation tests passed. An earlier test treated the already visible search result as a new decode. Three packaged runs retained that exact node, then confirmed a fresh rebuild only decoded small images beyond the first 14.
- [ ] **R204 · P1 · #59 · 88% · Needs testing** — Explain and reduce unsupported message placeholders in previews and conversations.
  - Replayed history retires metadata placeholders and recognizes call and group events, business templates and nested messages. Explicit retrieval depends on the original phone. Unknown formats and missing data may still show gaps.
- [ ] **R205 · P0 · #11 · 98% · Needs testing** — Show WhatsApp photos, screenshots and videos in their original proportions with all edges visible. Show a soft thumbnail and available download size before opening, then a sharp preview, measured duration and HD indicator for HD video. Keep the message time readable and the frame stable through playback and cancellation.
  - Packaged tests cover portrait recordings, landscape and photo bounds, native drawing, transfer cancellation, opening, late thumbnails, chat re-entry and revocation. A synthetic recording with a white intro yielded a clear frame during playback. The bounded cache retains posters. Verify matching live WhatsApp media on both phones. Automatic retirement of distant thumbnails reduced 37 mounted images to 25 in a synthetic thread. Reverse scroll restored the preview with no bridge request and no geometry change.
- [ ] **R206 · P1 · #60 · 97% · Needs testing** — Eliminate flashes, overlapping ink and empty frames when entering, leaving and reopening a conversation.
  - A delayed WebView callback could leave both the messages and composer blank at entry. A deterministic Android handoff test reproduced the gap and now covers delayed layout, cancellation, fallback and resize. Both navigation directions pass. Verify on a handset during live sync.
- [ ] **R207 · P1 · #61 · 87% · Needs testing** — Restore missing media or messages on demand from the primary phone when available.
  - The action requests one eligible item. No automatic relinking or recovery of disappearing and view-once media. Verify the response on a real account.
- [ ] **R208 · P1 · #62 · 96% · Needs testing** — Long press messages, photos and videos without accidental taps or scroll activation.
  - Native callback and simulated touch holds passed RTL and LTR. Test on physical Android.
- [ ] **R209 · P1 · #63 · 91% · Needs testing** — Reply with a quote, copy, react, star, forward, edit, inspect and delete from the selected message.
  - English and Hebrew delete and forward dialogs focus Close first and contain keyboard navigation. Verify actual delivery and older media availability on a linked device.
- [ ] **R210 · P1 · #122 · 97% · Verified** — Long press conversations to pin, mute, favorite, archive and mark read or unread.
  - The shared selection bar now accepts conversation rows across accounts and sources, including agent rooms. Linked WhatsApp retains pin, mute, read and favorite controls. Unavailable actions are disabled for unsupported or mixed selections. Long presses, keyboard selection and restoration are covered in packaged tests. Check physical-device holds.
- [ ] **R390 · P1 · #123 · 96% · Verified** — Keep an independent Genie archive for every conversation, including Telegram, SMS, email and all agents. Allow multi-selection and an explicit choice to change WhatsApp too. Show where a conversation is archived and allow restoration without changing its source.
  - The inbox has a shared More menu, archive shortcut and scope labels. Local choices apply to the members of a unified conversation and persist on this device. Synthetic touch and native-panel tests cover mixed selections, account isolation, refreshed messages, merged SMS and WhatsApp, reload, restoration, storage errors and refused or pending provider writes. Only WhatsApp offers an explicit linked action. Check the signed update on physical phones.
- [ ] **R211 · P1 · #64 · 97% · Needs testing** — Provide a WhatsApp-style emoji panel in every conversation with search, categories, recents, favorites, skin tones and reactions.
  - Both directions and mixed-tone sequences passed in the packaged picker. Confirm search keyboard and touch ergonomics on Android. The initial 562 emoji tab stops became one keyboard entry point with arrows to move within the grid, including category changes, tone variants, search and focus return. Packaged tests passed for Hebrew and English. Verify screen readers and hardware keyboards.
- [ ] **R212 · P1 · #52 · 75% · Needs a fix** — Match the WhatsApp emoji catalogue and artwork in chat, reactions and the picker.
  - All 3,963 bundled Unicode sequences shape to color glyphs. Licensed Noto artwork differs from WhatsApp designs. Exact WhatsApp coverage has not been compared. The local Android font and embedded font rendered the same sample pixels and widths without a network request.
- [ ] **R213 · P1 · #53 · 77% · Needs a fix** — Track remaining WhatsApp feature parity across the shared clients.
  - Progress estimates cover tracked features only. Android has notification call controls, draft recovery and an experimental in-call video upgrade. Shared changes cover forwarding, stickers, contacts, places, read-only Status and followed Channels. Live interoperability, unrecoverable history, artwork, publishing, full calling and cross-platform coverage remain open.
- [ ] **R214 · P0 · #12 · 84% · Needs testing** — Swipe on a message to reply without sending, in both layout directions.
  - Swipe follows the finger with an elastic return. Reply stays above the draft. Shared and bridge tests cover directions, vertical cancellation and protected rows. Check native feel and keyboard on device.
- [ ] **R215 · P1 · #124 · 94% · Verified** — Long press to select, then multi-select with the top toolbar. Highlight selected message rows edge to edge without a tick or box.
  - Tests cover two simultaneous selections, long press and Back. The bilingual toolbar retains batch selection and returns focus from the recipient list or dialog. Confirm on phones.
- [x] **R323 · P1 · #138 · 100% · Looks good** — Select the whole file message on hold, including the download area and caption. Repeat after Back without opening or fetching the attachment.
  - Android bridge and browser touch tests cover both directions, selecting at either edge, multi-selection, a repeat hold and an ordinary tap. Verify long presses on hardware.
- [ ] **R216 · P1 · #65 · 93% · Needs testing** — Send images, video and documents with preview, progress, recovery and duplicate protection.
  - Staged file uploads now use a private spool without an app byte cap. Tests cover large files, cancellation, recipient checks and uncertain sends. Photo normalization and provider constraints still apply. Verify on device.
- [ ] **R217 · P1 · #66 · 93% · Needs testing** — Send and play voice notes of any size or duration, without app-imposed limits.
  - Recording, staged send and incoming audio have no Genie size or duration cap. Synthetic tests include a 2,500-second WebM over 10 MB, UI timing beyond one hour, and playback and seeking on a 9 MiB recording. Incoming files are verified before playback and require free local storage. Pending live device validation.
- [ ] **R218 · P0 · #28 · 97% · Looks good** — Show delivery and read times, grey double checks for delivered messages, blue double checks for reads, and a blue microphone for played voice notes. Place checks at the outer edge, followed inward by the time and a centered miniature platform logo.
  - Go tests cover group sends mirrored from another linked device and receipt-only history updates. Group checks require the full known audience at send time or WhatsApp confirmation. Older incomplete history can stay unconfirmed. Packaged tests check the edge, color and separate played state in both directions. Verify live group and voice receipts on phones.
- [x] **R324 · P2 · #157 · 100% · Verified** — Show Android-style file and media icons beside inbox previews and align the delivery checks. Keep the existing WhatsApp route icon.
  - Tests cover file icons, captions, read indicators, music versus voice, hidden messages and the Telegram mark. The inbox uses typed descriptors without downloading recordings. Voice labeling and duration are tracked in R393.
- [ ] **R393 · P1 · #125 · 96% · Verified** — Recognize voice messages across conversations, including Genie Direct and agents. Show a microphone, localized label and available duration in previews. Keep a playable recording distinct from a music file or typed filename.
  - Synthetic tests cover direct recording, playback and returning to the inbox, both layout directions, delayed duration, local notes, Telegram, WhatsApp replies, played indicators and music versus plain text. An unavailable duration is omitted. Provider rows keep pending and privacy labels where the last event is not a recording. Confirm both devices after the native update. Existing Direct history uses stored descriptors. Old provider audio without a recording flag keeps its file label to avoid misidentifying music.
- [ ] **R394 · P1 · #126 · 98% · Verified** — Show an inline Unified chats switch in the main inbox menu. Default to on, remember the device choice and restore separate provider rows when off.
  - Synthetic touch tests switch views without closing the menu, reload in the other layout direction and open separate WhatsApp history. Paired Genie Direct remains attached to its original WhatsApp conversation. Confirm after a native upgrade.
- [ ] **R395 · P0 · #29 · 96% · Looks good** — Show a contact once with a chronological timeline and a source icon on each message across linked services. Recognize distinct verified numbers on a device contact and show when the source number changes. Keep unrelated people and groups separate.
  - Android fixtures combine one WhatsApp history with several SMS numbers, including newly arriving threads and a hidden SMS source on Main. Each number change has a label. Distinct WhatsApp accounts keep their own histories. Exact international numbers and explicit session links remain available. No name matching. Verify Android contact aggregation, number changes and revocation on hardware.
- [ ] **R396 · P1 · #127 · 97% · Verified** — Keep All and available source filters at the top of a combined conversation. Keep them separate from delivery selection and collapse them gently while the keyboard is open.
  - Packaged tests cover rotation, both directions, keyboard insets, reduced motion, overflow, pinned messages and unread boundaries. Synthetic updates exercise hidden receipts, draft retention and destination review. Check keyboard transitions on physical phones.
- [ ] **R397 · P1 · #128 · 97% · Verified** — Show each outgoing message immediately with a short entrance, a pending clock and a check on confirmation in people and agent chats. Fast confirmations can show a check immediately.
  - Packaged tests cover delayed confirmations for text, media, voice, stickers and agents, reversed replies, errors and newer drafts. Chrome and WebKit also checked instant Direct bubbles, reduced motion, retry and discard after failed writes. Check physical phone timing.
- [ ] **R314 · P0 · #30 · 94% · Looks good** — Sync visible reads, unread counts and cleared notifications both ways between Genie and linked WhatsApp clients in direct chats and groups.
  - Two synthetic linked stores exchanged read ranges and playback events. Group alerts dropped from two to one to zero. Tests cover same-second arrivals, background and search views, reconnect retries, privacy and no echo. Live phone confirmation is pending. A transient notice defers a covered read. A synthetic visibility test confirmed exactly one read after dismissal.
- [ ] **R219 · P1 · #67 · 87% · Needs testing** — Offer opt-in background notifications that respect muted chats and privacy.
  - Optional background delivery with one-time destinations. Count-only is the private default. Sender and text require a chosen preview style. Check device sleep and battery restrictions. A deliberate notification tap now catches up the open chat while preserving the draft. Ordinary updates leave the reader in place.
- [ ] **R220 · P1 · #68 · 98% · Needs testing** — Search across chat history by text, date, sender and message type, and jump to the original.
  - In-chat text matches are highlighted and can be stepped through in either direction. A regression moved a search match during a retry. Page insertion now preserves its visible offset and holds the loading control height. Recheck on the device. Verified paging, RTL, LTR, drafts, stale search and restricted targets with synthetic chats. Empty and whitespace Enter leave the inbox unread state alone. Back restores the query, filters and results after an access check. Recheck navigation against a live linked account. The agent search button and Ctrl or Cmd + F find literal text within loaded messages only. Paired, phone and host chats stay local, pause passive paging and read acknowledgements, and restore the reading position on close. Tests cover both languages, a narrow screen and new replies. After a historical jump, Newer messages continues in local pages from the last ID without a live read. Offline cases cover overlapping pages, ties, missing anchors, double taps, stale replies and no acknowledgements. Agent search can jump to a match or loaded day. Back still restores the search origin. The repeated lookup test now waits for the new room instead of measuring an outgoing animation. An expired video above a search hit moved it by 40 CSS pixels. Delayed recovery controls and missing dimensions now preserve the reading position in synthetic tests. A temporary calendar lookup failure invites a retry without labeling the target as deleted. The date picker stays open. An in-flight result no longer blocks a different hit. The newest selection owns the pending outline and jump. Packaged tests cover duplicate taps, switching back before completion, leaving, and out-of-order replies in both directions. Interrupted result paging retries the same offset. The packaged test observed offsets 0, 2, 2 with the original row retained, one overlapping match suppressed and Back restoring the correct page after a failed reload. A transient lookup no longer removes an in-room match.
- [ ] **R221 · P1 · #69 · 87% · Needs testing** — Browse shared media and starred messages from the chat.
  - Profile gallery and starred results use the synchronized local database. Thumbnails load on visibility. Missing original media may need recovery from a phone.
- [ ] **R222 · P1 · #70 · 86% · Needs testing** — Manage WhatsApp group participants, roles and details.
  - Member search, add, remove, promote, demote, title, description and two permissions. Confirmation required. Group creation has its own flow. Private invites and physical-device validation remain.
- [ ] **R223 · P1 · #71 · 86% · Needs testing** — Receive, answer, decline and end incoming voice calls.
  - Answer and Decline use the matching live offer once. Notification actions require unlock. Tests cover stale call IDs, repeat taps, minimize and the ringing screen. Verify incoming delivery with Android power restrictions.
- [ ] **R224 · P1 · #72 · 80% · Needs testing** — Synchronize chat state between linked devices.
  - Pin, star, mute and archive changes use app state. Tests cover stale replay, timed mute expiry and history ordering. Local read toggles remain private by default. Favorites remain local. A revision consumed by the inbox during the first local history read could hide a new arrival until another event. A test now receives the new message without a later event, including when a second arrival overlaps the retry.
- [ ] **R225 · P1 · #73 · 92% · Needs testing** — Handle temporary network errors and offer undo for local removal.
  - Stale reads are discarded after edits. Local undo restores single and bulk selections with the latest locally synced records, supports partial retry and respects revocation. A send with an uncertain result is never retried automatically. A regression test resyncs after restoring a middle row, checks the order and then removes it again without leaving a duplicate.
- [ ] **R226 · P0 · #13 · 96% · Needs testing** — Show linked attachments with their filename, type and size above the caption, including received APKs. Tap to open or save the original on Android, or download on desktop.
  - Tests cover a captioned 21 MiB APK, Android handoff, no viewer, saving, cancellation, expired links and desktop downloads. Previews for images sent as files and PDF thumbnails now preserve the full frame in both renderers. Missing keys and expired originals may require the primary phone. Verify real messages on hardware.
- [x] **R322 · P1 · #139 · 100% · Looks good** — Run the file header to both sides and the top of a message. Keep its caption below, with the original text inset.
  - Measured zero gap at each of the three edges on a captioned APK. The open, save and cancel controls retain separate actions. Sender, quoted message and thumbnail can still precede the header.
- [ ] **R227 · P1 · #74 · 87% · Needs testing** — Create a linked group from the inbox and review the name and exact participants before submitting.
  - Search existing direct conversations. The host displays the participant list before submission and reports partial additions without inviting anyone automatically. Large groups use paginated review. The linked library requires new names up to 25 characters. Verify against a real account.
- [ ] **R228 · P1 · #75 · 86% · Needs testing** — Open a linked conversation with a saved contact, a new WhatsApp number or yourself.
  - The new-chat screen includes synced contacts and self. New numbers require an explicit tap before lookup. Simulated and offline tests check isolation, cancellation and no automatic send. Real account lookup needs verification.
- [ ] **R229 · P1 · #76 · 89% · Needs testing** — React from the selection header and remove an existing reaction.
  - The smile button opens reactions within the toolbar and respects the selected skin tone. Canonical emoji are matched even for variant input. No floating menu on hold.
- [ ] **R230 · P1 · #77 · 96% · Needs testing** — Keep unsent text with the right linked chat across search, slow sends, chat changes and restart.
  - Search jumps now hydrate drafts, including older results. A delayed successful send clears only the matching unchanged draft. Revisions protect later edits. Tests cover switching, cancellation, logout and stale updates. Abrupt exits remain to test. One interrupted WhatsApp draft save retries after the linked account is confirmed. A delayed external acceptance clears only the exact submitted text after navigation. After Back, up to 24 conversations awaiting a destination keep their drafts in memory only. Changed identities, cancellation and retyping identical text were tested.
- [ ] **R231 · P1 · #78 · 74% · Needs testing** — Make group audio calls from a linked group.
  - Select 2 to 31 remote participants and tap Call. The engine rechecks group membership and consumes the matching ticket once. Synthetic checks cover changes, cancellation, and call controls. Verify live group audio.
- [ ] **R232 · P1 · #79 · 52% · Needs testing** — Offer one-to-one video calling.
  - Android supports an experimental foreground camera upgrade during a linked audio call. A deliberate video action on the current call, peer acceptance, permission and AVC frame handling have offline tests. Real relay and device compatibility are unverified. Direct incoming video, group video and desktop camera support remain open.
- [ ] **R233 · P1 · #80 · 84% · Needs testing** — Use stickers from chat, favorites and the picker.
  - Recent synced WebP stickers and favorites support keyboard navigation and focus recovery. Animated WebP uses the live renderer when motion is enabled. The shared viewer test passed. Verify real stickers and delivery. Lottie rendering remains open.
- [x] **R320 · P1 · #140 · 100% · Looks good** — Show stickers directly on the conversation background without a message container.
  - The WhatsApp and Genie Direct paths share the same sticker renderer. Checked transparent surfaces for incoming and sent WebP, sender, time, read checks, and unchanged text bubble styling.
- [ ] **R234 · P1 · #81 · 78% · Needs testing** — Continue active calls in the background on Android with clear controls.
  - The foreground service holds confirmed connected audio while controls are allowed. Revocation and stale controls are guarded by per-call tokens. Verify interruption, screen lock and reconnection on physical hardware.
- [ ] **R235 · P1 · #82 · 95% · Needs testing** — Open and seek large shared media and show previews wherever possible.
  - Packaged tests cover local streams, media seeking, reduced motion and revision invalidation. Stars and reactions preserve transfers. Android asks for a small preview before serializing full video fallbacks. Offscreen desktop fallback calls dropped from one to zero. A hidden request recovers after resume. Verify physical codecs and large files. Legacy and Direct viewers share a single playback owner. A delayed photo cannot displace a newer video, and hiding the app releases the viewer. The paused-seek fixture reproduced a missing poster. Retrying one blank compositor frame restores it without moving playback or creating a decoder.
- [ ] **R236 · P1 · #83 · 92% · Needs testing** — Inspect who reacted to a message, filter by emoji and change or remove my own reaction.
  - Synced names, times and emoji filters with local participant search. Long lists render in batches. Changing or removing a reaction takes one explicit tap. Check a real large group. Three popular reactions use a shared count to avoid overflowing a narrow bubble. The existing detail sheet retains the individual counts.
- [ ] **R237 · P1 · #84 · 81% · Needs testing** — Create, vote on, revise and withdraw votes in WhatsApp polls.
  - Single and multiple choice polls support one-tap creation, vote changes and withdrawals. Local results use the latest synced vote from each participant. Some histories may lack older ballots. Real account delivery is unverified.
- [ ] **R238 · P1 · #85 · 97% · Needs testing** — Jump from a reply to its original message and return to the same scroll position.
  - An exact same-chat reference opens older history and highlights the original. Back restores the prior view and draft. Removed or hidden targets stay protected. Legacy text-only quotes with no ID remain static. Returning to Latest from a search window keeps the pending reply and the current caret selection even when a local read finishes late. Repeated taps share one request. Tested in a packaged synthetic thread. The return action moves beside Latest in a historical window. Both buttons remain reachable above the newer-page action and the draft. Test ordinary and historical replies on a phone. Rapid Back cancels the previous smooth scroll before lookup. Six consecutive synthetic returns showed no drift. A timeout keeps the return point. Opening the chat menu blocks a late jump. The overlay check now samples after scrollend. A fixed delay could capture the last pixel of the intended animation in CI.
- [ ] **R239 · P1 · #129 · 92% · Verified** — Choose an attachment from a single tray and send an audio file as music or audio rather than a voice recording.
  - Gallery, camera, documents, MP3, WAV, M4A, AAC and linked stickers stay in reach. The initial Send action submits the selected item once. Physical sharing and codec testing remain. One attachment menu defines order, glyphs and labels on all media routes. Telegram and agents expose only their available actions, with explanations for disabled items. The packaged gallery checks nine touch targets across two aligned rows without horizontal scrolling.
- [ ] **R240 · P1 · #130 · 98% · Verified** — Read formatted WhatsApp messages, media captions, inbox and reply previews. Show emphasis, italics, underline, strikethrough, inline and fenced code, quotes, bullets and numbered lists. Open web links explicitly from chat.
  - Packaged Chrome tests cover bidirectional inbox text, nested styles, captions, code, lists, reply snippets, inert markup and validated link activation. Telegram previews use supplied ranges and keep spoilers hidden. Original text is retained for copying and actions. Check external browser handoff on a physical phone.
- [ ] **R241 · P1 · #86 · 94% · Needs testing** — Scrub through synced voice notes, choose a playback speed and retain position during updates.
  - Voice and audio support 1×, 1.5× and 2×, touch and keyboard seeking, timeline recovery and waveforms. A fixed buffer samples outgoing notes by elapsed time excluding pauses. Tested a simulated hour and silence. Physical audio still needs verification. Paused regular audio releases resources after one minute and can resume. One-listen media retains its separate lifecycle.
- [ ] **R242 · P1 · #87 · 87% · Needs testing** — Read synced WhatsApp Status updates separately from conversations and discard expired or removed updates.
  - Grouped Status tests cover text and media, expiry, revocation and no message receipts. A same-contact addition or an unrelated expiry preserves the selected media handle. Expiry of the active item releases the player locally. Check device compatibility and real synchronization.
- [ ] **R243 · P1 · #88 · 77% · Needs testing** — Browse followed WhatsApp Channels and the posts available to the linked device.
  - Search followed channels and read recent and older available posts with supplied thumbnails, reaction counts and views. Recheck membership at each page. Read-only, with no automatic subscription or view calls. Live account behavior remains to be checked.
- [ ] **R244 · P1 · #89 · 91% · Needs testing** — Forward eligible messages and media from selection with the correct destination, order and captions.
  - Mixed batches send in thread order after choosing the recipient and tapping Forward. Go and bridge fixtures check changed content, private sources and stopping after an uncertain result. Confirm delivery with a linked recipient. Back and Escape restore filtered recipients, scroll and selection without triggering a send.
- [ ] **R245 · P1 · #90 · 87% · Needs testing** — Show received contact cards and start a chat from a shared number.
  - Display names and valid international numbers are read from single and multiple contact cards. A tap starts a lookup. Test with real vCard variants and a linked account.
- [ ] **R246 · P1 · #91 · 88% · Needs testing** — Open a shared static location on a map from the message.
  - Coordinates are validated before storage. A tap uses the host's external link confirmation. Live tracking and sending locations remain separate work.
- [ ] **R247 · P1 · #92 · 86% · Needs testing** — Create a sticker from a photo in the chat picker, preview the cutout and approve before sending.
  - Local editor supports padding, three shapes, color removal and reset. Only a static 512 px WebP crosses the bridge. Check detailed photos, transparency, and real recipient delivery. Animated creation remains open.
- [ ] **R248 · P1 · #93 · 89% · Needs testing** — Share a contact from the attachment tray after reviewing the exact number and recipient.
  - The searchable picker uses only synced WhatsApp contacts. Android and desktop recheck the destination, name and phone before sending a minimal contact card. Real delivery remains unverified.
- [ ] **R249 · P2 · #156 · 96% · Verified** — Swipe a chat to reveal read and archive actions in either layout direction.
  - Swipe only reveals a named action. Telegram, SMS, agents and merged conversations use Genie-only archiving with Undo. Standard WhatsApp rows retain their labelled WhatsApp action, with guarded reversal. Isolated touch and native panel tests cover both directions, cancellation and stale rows. Verify gestures on physical phones.
- [ ] **R250 · P1 · #94 · 85% · Needs testing** — Send a static place from the attachment tray with explicit recipient and coordinate review.
  - Enter coordinates or paste a pair and label the location. Supported secure desktop hosts allow one manual location fix. No Android GPS permission added. Confirm recipient display and device support. No live tracking.
- [ ] **R251 · P2 · #150 · 95% · Needs testing** — Zoom, pan and navigate photos and clips in an open conversation.
  - Eight synthetic pinch moves needed zero new viewer geometry reads after gesture start, down from 28. Tests cover short pulls, cancellation, focus, reduced motion, keyboard and no extra media reads. Check hardware gestures, rotation and codecs. A two-finger pinch can continue as a one-finger pan without lifting again. A 70 px drag now moves the image 70 px. At normal zoom a continuing drag does not dismiss the photo. Test rotation on a phone. The packaged viewer now preserves zoom and centers a narrower photo after a 390×900 to 820×390 resize. Resizing during a 38 px pull did not dismiss it. Hardware verification pending.
- [ ] **R252 · P1 · #131 · 96% · Verified** — Show live typing and voice recording activity in the open chat.
  - QA 219 passed the Android device lab. The activity tests used the packaged UI extracted from the signed ARM64 APK. They covered Hebrew and English, mixed group activity, recording, expiration, and restoring the header after a pause. Live WhatsApp delivery and visual timing still need a peer check.
- [ ] **R435 · P0 · #40 · 96% · Verified** — Share typing and recording with the active WhatsApp conversation while keeping global Incognito and single private visits silent.
  - QA 219 includes typing and recording from the selected WhatsApp route. A two-client simulation exercised both directions and Incognito. Native queue tests, Go race tests and packed UI checks passed for private visits, mid-edit privacy, paused recording and delayed focus. A reconnect stayed silent until another edit. Verify with a live peer.
- [ ] **R436 · P1 · #132 · 96% · Verified** — Show animated WhatsApp activity in visible inbox rows and restore the original preview, badges and draft when it stops.
  - QA 219 tracks up to 40 visible WhatsApp chats. A simulated sender reached the other inbox and its opened chat. A burst of 20 native wake signals required one state refresh. Preview restoration, group names, reduced motion and narrow layouts passed. Confirm physical-device timing with a live group.
- [ ] **R253 · P2 · #151 · 84% · Needs testing** — Show incoming group mentions using local contact names without changing the original message.
  - Extended text chips use only matching group metadata. Names are resolved per page from the local account and remain separate from copying and forwarding. Outgoing tag composition and caption support are open.
- [ ] **R254 · P2 · #152 · 87% · Needs testing** — Let group admins review and copy an existing WhatsApp invite link on demand.
  - The host asks before fetching. The linked account rechecks admin rights, group name and version. No automatic sharing or link rotation. The view clears on background, close or copy. Verify live permissions and clipboard.
- [ ] **R255 · P0 · #14 · 91% · Needs testing** — Remove deleted and restricted messages from open history, search jumps, quotes and galleries after sync.
  - Loaded IDs are checked in batches. Fixtures cover selection, quotes, gallery dismissal and draft continuity. Hosted runs showed intermittent scroll drift. The test now settles initial layout before positioning and measures both selection and removal with the original two-pixel tolerance. Verify under live sync.
- [ ] **R256 · P2 · #153 · 91% · Needs testing** — Personalize six reaction shortcuts without leaving message selection.
  - Hold a shortcut or choose the edit button. Replacements can swap positions or reset to defaults. Tests cover draft isolation, removal and narrow mirrored layouts. Physical keyboard and touch verification pending.
- [ ] **R257 · P2 · #154 · 97% · Needs testing** — Show the unread boundary and jump to new arrivals without losing the current reading position.
  - Tests cover partial and remote reads, drafts, catch-up and mixed-source ties. In a 250-item agent chat search kept 12 unread, another arrival raised it to 13 and a partial scroll left eight. Search returns within 1.5 CSS pixels. Provider badges survive restart. Unfocused and covered messages stay unread. For WhatsApp a five-photo album now retains its pending badge when a stale read receipt arrives before a delayed inbox update. A fresh remote read clears it without scrolling. Confirm on phones.
- [ ] **R258 · P1 · #95 · 84% · Needs testing** — Ask the primary phone for earlier conversation history at the oldest synced message.
  - After confirmation request one page using the current oldest visible record. Wait with local reads only. Fixtures cover stale and cross-chat cursors, cancellation, offline, original sender and draft safety. Older messages depend on the primary phone.
- [ ] **R259 · P1 · #96 · 87% · Needs testing** — Save an open photo or video to a chosen file from Genie Chat.
  - The viewer reuses the verified media stream and rechecks the source as the export proceeds. The device or browser confirms file selection. No save for restricted media or Status. Tests cover cancellation and stale data. Real storage providers need verification.
- [ ] **R261 · P1 · #133 · 93% · Verified** — Review multiple selected photos and videos in order with independent captions and removal.
  - Gallery review retains each caption through removal and reopening. Missing, empty, wrong-count and wrong-type results return to selection. The packaged upload tests check cancellation, item order, recipient and route changes during staging. Verify live device providers.
- [ ] **R262 · P1 · #97 · 86% · Needs testing** — Tag group participants by name with @ while composing a text message or reply.
  - Group membership, displayed names, quoted text and tags are rechecked for a single confirmed send. Synthetic tests covered edits, draft restoration and stale members. Live WhatsApp mentions need device testing.
- [ ] **R263 · P1 · #98 · 98% · Needs testing** — Tap the scrolling conversation date to jump to the closest synced day and return.
  - The date yields to the older-page control. Calendar and search return to the original position with the draft and composer intact. Latest and return clear the paging controls. English and Hebrew tests cover 320 and 390 px widths, native and touch paths, a single tab stop, direction, week and month boundaries, leap years and DST. Day markers and previous or next loaded-day shortcuts ignore masked content. No request is sent until a date is selected. Across a second jump, both return positions survived. Check device scrolling and screen readers. Build 180 failed after rapid Back. A local reproduction moved 43 px after the correct row first appeared. Calendar jumps and returns now use an exact position and the same fractional row geometry in both directions. Regression tests sample the next 450 ms as well as the first position. Both 320 and 390 px runs reported zero drift after the fix in RTL and LTR. Build 181 passed the linked chat checks. Verify on hardware.
- [ ] **R264 · P1 · #99 · 84% · Needs testing** — Show sender-provided link previews alongside the original chat link.
  - Only matching visible HTTP or HTTPS links can open after a tap. Use embedded metadata without fetching remote resources. Older messages may lack metadata until synced again.
- [ ] **R265 · P1 · #100 · 96% · Needs testing** — Make opening, scrolling, switching and syncing conversations dramatically faster while preserving visual fidelity.
  - Chrome tests cover 200 chats, 12,400 posts and 30 opens. A top edit detached 1 row instead of 200. All 12 receipts painted before the stalled list. Scrolled inbox drift fell from 73 px to 0. Appending mail detached zero prior feed rows. On 5,000 synthetic chats, local SQLite median first-page time fell from 5.86 to 2.08 ms. Test hardware frames and power. Four cycles of ten earlier pages kept the scroll anchor within 0.5 px. A very deep open thread still accumulates mounted posts. In a 377-message room, three unchanged syncs fell from 1785 older reads to three. Three receipt batches needed zero full DOM walks and zero range measurements, down from 3 and 1404. All 40 read checks appeared. The post index is reused for an unchanged list and rebuilt when its length changes. On ten alternating cold Chromium pages per layout, local APK assets reduced median first contentful paint from 320 to 172 ms. Median DOMContentLoaded after the response went from 224.45 to 125.4 ms. These synthetic measurements include the host simulation. Five 32-page cycles kept 1,048 posts in order and drift within 0.5 px. Median initial 24-message open was 10.4 ms on this Chromium fixture. Deep history still needs a physical-device frame profile. On this fixture the median 32-page load fell from 1,209 to 1,050 ms after skipping distant measured text. Exact scroll height, focus, jump outlines and full-width selection highlights have regression checks. On the same 24-page Chromium fixture, median first-page time for 24 messages was 17.0/17.1 ms in RTL/LTR on 181 and 16.9/16.9 ms on candidate 182. The change is within measurement noise. This excludes native transport and display. The second comparison alternated 181 and 183 in both launch orders for 96 measured opens across RTL and LTR. Median first-window times were 16.0–17.1 ms. One RTL settling difference of 15 ms did not repeat in reversed order. Seven interrupted inbox opens stayed closed in the packaged test. Back then immediate reopen accepts only the new response. The synthetic 200-chat and 12,400-message run opened the first page in 12.7 ms median across 30 attempts. In 1,000 simulated cancelled opens of the packaged page the DOM node count stayed at 4,808 and listener count at 643. Double taps issued one history read each. Across 24 permutations of three quick choices, the last contact and correct message appeared regardless of response order. Packaged hold and swipe cancellation and both New Chat steps passed, including background during address lookup, Back during the history read and an immediate retry. Median 13.15 ms and p95 15.6 ms across 30 synthetic opens on 200 chats and 12,400 messages. Hardware performance still needs measurement. A list refresh during either New Chat step now retains the busy destination button. A forced refresh reproduced the hosted build 185 failure before the fix and passed after it. On 186 the local median was 12.9 ms and p95 16.1 ms on the same fixture. All 60 cancellations with two intervening refreshes avoided duplicate requests and unexpected reads.
- [ ] **R266 · P0 · #15 · 95% · Needs testing** — Bound app memory, storage and background work while keeping useful data ready.
  - Under pressure, mounted previews fell from 37 to 6 and returned on demand. Idle decoders retire after one minute without shortening recordings. Tests cover 128 resume offsets and one save for 50 partial reads. In Chromium, cold median JS heap fell from 5,457 to 3,629 KiB with on-demand video. Range and cancellation passed. Returning to 24 cached images started 5 decodes without repeat fetches or drift. Estimated portrait pixel buffers fell from 24.50 to 8.09 MiB. Hidden Magic Line frame callbacks fell from 8 of 8 to 0 of 8, then resumed. A 120-visit build 168 test held node and listener counts flat after collection. Build 174 ran 100 visits at 14 pages each in about 78 minutes. After collection it held 2,635 nodes and 493 listeners with 411 KiB heap growth and no sampled old rows. An open chat still retains row data. Measure device battery, process memory and disk separately. Build 179 completed 30 RTL visits with 32 pages and 1,048 mixed text messages each in about 24 minutes. Zero net DOM nodes or listeners after collection, 321 KiB additional JS heap, no sampled stale rows on the final pass, maximum drift 0.94 CSS px. Median first 24 rows 12.1 ms, settled 280.3 ms. The keyboard settlement handler and layout took 6.2 ms median both ways without paint. These are desktop Chromium measurements.
- [ ] **R267 · P1 · #101 · 73% · Needs testing** — Preload frequently used native elements and avoid flicker, stalls and waste during transitions.
  - Prewarm three common text weights off the UI thread and reuse up to 16 typefaces. Native buttons survive unrelated row changes. Slot tests cover appends, removals and 1,000 randomized updates. Still check cold starts, live press state and interruptions on device.
- [ ] **R268 · P1 · #102 · 90% · Needs testing** — Play consecutive incoming voice notes after an explicit play, respecting interruptions and message restrictions.
  - Checked interruptions, protected and revoked neighbors, later arrivals and cancellation. No prefetch. Resume timestamps are bounded and reset on unlink. Tested 150 seeks with 24-hour duration metadata. Check real audio transitions on hardware.
- [ ] **R269 · P0 · #16 · 90% · Needs testing** — Open linked chat directly into its populated inbox without extra titles, intermediate screens or a false empty state.
  - The linked store starts alongside the chat page. Preparing the first local photos before revealing the inbox and looking up remaining visible rows offline passed the packaged first-frame test, including delayed and out-of-order network replies. Confirm startup on hardware.
- [ ] **R270 · P0 · #17 · 88% · Needs testing** — Keep message positions, the new-chat button, dock and every input hint steady in both directions, including search and the draft.
  - Dock stability confirmed on the phone. The compose icon and search hint retain their shared surface. Android paints the standard message field with the same explicitly aligned hint and SVG art as it moves. Test the input handoff on a physical device.
- [ ] **R318 · P1 · #117 · 94% · Looks good** — Use Search in the LTR inbox and the Hebrew hint in RTL. Align the empty Android search caret to the keyboard language, then follow the query text.
  - An invisible Hebrew hint could position the caret on the wrong side. Android now uses the reported keyboard locale while focused and falls back to the interface direction. Check OEM keyboards that do not advertise language changes.
- [x] **R477 · P2 · #158 · 100% · Verified** — Compare two reusable search styles in the live inbox and switch between them at any time, independently of language and focus. Keep the current default until a design is chosen.
  - The inbox menu previews Soft and Deep on the same field. Auto restores the focus change. Android touch and native-panel fixtures verified focus, restart and selection in both directions. Browser checks covered desktop and short landscape previews. Other search surfaces retain their own styles.
- [ ] **R271 · P1 · #103 · 88% · Needs testing** — Tap an inbox avatar or thread portrait to preview the photo without entering the chat or reading messages.
  - Verified loaded photos, initials, Back, no read on preview, draft preservation and profile actions. The shared view uses the authorized preview resolution. Check the physical native targets.
- [ ] **R272 · P0 · #18 · 95% · Needs testing** — Open long chats instantly, load only needed local history, and reveal older messages seamlessly on upward scroll.
  - 24 initial posts and 32 per earlier page. In-flight deduplication, bounded sync, timestamp ties and switching rooms covered. The reading anchor moved less than two pixels in the 12,400-message test with a concurrent arrival. Primary phone history still requires a user action. On a compatible Android host, local provider history can page in both directions beyond the previous 80-turn tail. A 200-turn test in both languages kept at most 96 historical posts mounted and drift below 1.5 px. The local store test includes oversized replies and rejects a cursor from another chat. An explicit newer page after a historical jump reuses up to 15 local items beyond the boundary. It keeps the existing timeline and rejects stale room, account and selection results. Earlier paging remains independent. Indexing ten older pages of a 377-message thread took 320 position writes instead of 2,010. Delayed receipts, gap removal on both sides of the initial page, and a later text edit passed. Across eight cycles per direction with 792 mixed-script rows, peak anchor movement stayed below one CSS pixel on 181 and 182. After collection neither run retained sampled retired rows or increased DOM and event listener counts. A revision change during entry revalidates the 24-message first window once. Further arrivals use the normal visible-room sync so continuous traffic cannot keep retrying the open. Both 183 and 184 passed eight cycles per direction with 792 messages each, 24 pages, at most 0.94 px RTL and 0.82 px LTR drift and stable DOM node and listener counts. On 184, JS heap after collection grew by 447 and 453 KiB respectively. Check longer sessions on real hardware. A separate 48-cycle four-page RTL fixture retained no sampled retired messages or contacts, with 2,712 DOM nodes and 491 listeners at every sample. Post-collection JS heap rose 672 KiB overall and 21 KiB in the last 12 cycles.
- [ ] **R273 · P0 · #19 · 98% · Needs testing** — Keep the entire thread moving smoothly with the keyboard, even with long message histories and fallback rendering.
  - Android paints the ordinary composer tray, editor and eligible message list in one native view hierarchy. With the native line also present, only movement start and settlement need the shared renderer. Media, quote and dictation layouts retain their shared fallback where needed. Compare the tray separately in the Android lab and verify fast reversals on hardware. Three packed panel sizes retained zero text reads through eleven keyboard frames. At 1,048 posts, median synchronous inset settlement plus layout fell from 82 to 35.9 ms on opening and 80.5 to 35.9 ms on closing over five Chromium cycles per version. The test also checks the reading position, focus and draft. These figures exclude paint and hardware refresh. Deferring the layout of measured plain rows outside the viewport reduced the 1,048-row median further to 16 ms opening and 15.6 ms closing over five cycles. Mixed-length text checks cover both layouts. No time threshold is imposed on hosted jobs. Across three matched desktop Chromium trials with 1,048 mixed messages, directly marking keyboard visibility on the stage reduced median opening work from 15.2 to 7.5 ms and closing from 14.7 to 7.1 ms. Both keyboard markers, draft, focus and reading position held. Measure actual phones separately.
- [ ] **R274 · P0 · #31 · 96% · Looks good** — Use device SMS and contact names by default on entering the inbox. Request only missing Android permissions once, with no separate Genie setup or disconnect step. Refresh incoming SMS in the inbox and open thread after unlock, delayed writes or missed change events.
  - Build 121 requested missing read permissions once. Android build 237 combines provider observers, unlock refresh and an unlocked foreground check of the latest SMS ID every ten seconds. Synthetic tests cover refresh bursts, thread updates, draft preservation, permission revocation and locked reads. Verify delayed and missed notifications on devices. SMS only. MMS and RCS are outside this connector.
- [ ] **R470 · P0 · #32 · 94% · Looks good** — Show all verified numbers, labels, the primary number and additional device contact fields. Choose a specific reply number or follow the most recent sender. Protect a draft if a different line becomes active.
  - Android and browser fixtures cover several SMS threads beyond the first inbox page, primary-first ordering, RTL country prefixes, number normalization, ambiguous records, first-message routing, draft safety and permission loss. Extended details such as email, company, postal address and events are fetched only on an explicit card open. Test a real address book and carrier callbacks on a dual-SIM device.
- [ ] **R469 · P1 · #118 · 95% · Looks good** — Choose SMS for a contact with a known phone number, even before the first SMS. Offer WhatsApp when linked and let people pick a number from Android contacts or another verified number on the same card.
  - Android build 237 checks the selected number and SIM at Send, including after a permission prompt. The picker blocks automatic page replacement. Synthetic checks cover separate and unified chats, unique phone matching, switching to WhatsApp, retiring a transferred draft and preserving the next draft after Back when the first SMS arrives before its acknowledgment. Verify the Android picker, SIM selection and carrier callback on hardware.
- [ ] **R275 · P0 · #20 · 77% · Needs testing** — Organize conversations by person. Combine matching destinations across sources with a subtle source mark per message. Let people review links when an address is ambiguous.
  - Exact international phone numbers match loaded WhatsApp and SMS rows. Other addresses require explicit linking. Synthetic mixed conversation checks cover order and revocation. Review off-page identities and persistence.
- [ ] **R276 · P0 · #33 · 93% · Looks good** — Show a compact sending platform switcher below the contact name in the thread header. Reply via the latest inbound platform or newer manual choice, keep hold-to-choose on Send and support new providers in one inbox.
  - The selector shows the current service in the header. Exact destinations remain in its accessible label and chooser. Synthetic tests exercised switching, mixed WhatsApp and SMS threads, address review, drafts, cancellation and revocation. Confirm physical SIM routing. A recovered draft awaiting route review still requires an explicit selection. Tests rejected stale provider accounts even for identical thread IDs. The SMS bridge exposes no SIM identity.
- [ ] **R277 · P0 · #41 · 96% · Verified** — Connect Telegram entirely on the phone using QR or a code, and support conversations and replies without a computer.
  - Phone-based Telegram sign-in, 2FA and saved sessions. Public builds require Telegram app credentials entered on the device. The optional desktop connection remains available. History requests include the date on first and earlier pages. Offline tests covered the locked client with synthetic transport, restored sessions, a legacy Android client, 40 initial rows, paging, malformed input, edits and an incoming row. Signed UI 187 fixed the missing offset on APK 186 and passed Wi-Fi and cellular activation checks. Android 188 and 189 include the client fix and passed device lab before QA publication. Verify the thread on a live account.
- [ ] **R398 · P1 · #104 · 88% · Needs testing** — Connect Facebook Messenger on the phone with Messagix from the welcome screen or Message sources. Return to Genie with the available conversations and send text without a computer.
  - Isolated Facebook sign-in and a separate encrypted session. Synthetic tests cover Messenger history, encrypted device gating, sends, reconnect, account separation and disconnect. Android 200 built for four ABIs. Packaged sign-in choices reviewed in Hebrew in portrait and landscape. Android Checks 295 passed. Check live challenges, sync and delivery on a phone. Older PIN history and full media support remain open.
- [ ] **R399 · P1 · #105 · 88% · Needs testing** — Connect Instagram DMs on the phone with Instameow using the same simple onboarding as other chat sources. Read and send messages from Genie without a computer.
  - Isolated Instagram sign-in and inbox validation. Synthetic tests cover startup, paging, text sends, account boundaries, re-entry and disconnect. Android 200 built for four ABIs. Packaged sign-in choices reviewed in Hebrew in portrait and landscape. Android Checks 295 passed. Check live sign-in, incoming events and sending on a phone. Attachments currently use descriptions.
- [ ] **R388 · P1 · #119 · 88% · Looks good** — Use the same chat surface and controls for Telegram as for WhatsApp in Genie. Show the conversation behind a live preview, including history, media, replies, reactions and current delivery state. Keep Telegram actions on the intended chat.
  - Shared chat, album, media and composer checks passed in Chromium. Fixtures covered groups, private chats, channels, voice recording and playback, images, files, captions, quotes, reactions, profile previews and read receipts. Search, earlier pages, hidden spoilers, gallery jumps and static sticker creation passed UI checks. Read acknowledgements use the latest visible incoming row. Older edits and deletions refresh history. At the bottom, live updates retain 80 rows plus requested depth. Android 189 passed all six check jobs and device lab. APK 188 activated UI 189 offline after separate Wi-Fi and cellular downloads. Live account verification remains open. Polls, channels and forums are read-only. TGS uses still previews. Topic handling, message management, sharing and provider-specific actions remain partial. Telegram list previews now retain voice duration and text styles without fetching media.
- [x] **R392 · P2 · #159 · 100% · Verified** — Show the official Telegram logo consistently wherever Telegram is identified as a message source. Keep the WhatsApp mark and the Send control unchanged.
  - The bundled blue circle and white plane replace the generic send glyph. Offline tests check the exact SVG, accessible label and sizes in Hebrew and English. Reviewed the packaged source list, channel chooser, conversation header and timestamp. Shared route, media and sticker tests passed. A packaged inbox assertion verifies the same mark at 15 px in both directions.
- [ ] **R278 · P1 · #106 · 94% · Needs testing** — Connect Gmail using Google sign-in on the phone, without computer setup for users. Show inbox conversations, contact links and replies.
  - Google registered the signed Android client in the dedicated test project. Gmail Inbox search and read-only access, optional replies with a visible destination and one Send action and named attachment labels are implemented. Verify sign-in and Google consent on the phone, including one account with a conflicting Console warning.
- [ ] **R311 · P1 · #107 · 45% · Needs testing** — Compare the Google Workspace capabilities of ChatGPT and Claude, and support the corresponding tasks through phone-based Google sign-in.
  - See android/WORKSPACE.md for the sourced comparison. Android supports Gmail Inbox search, reviewed mail and event handoffs, a seven-day agenda and selected Drive previews and exports. JVM tests passed. Live device authorization, broader agent tools and native document collaboration remain.
- [ ] **R279 · P0 · #34 · 96% · Looks good** — New chat → Connect with my agent. Copy one short invitation, connect the exact Codex session first and open a live agent conversation with name, picture and greeting.
  - A physical Android update retained the paired agent and delivered another message into the current Codex session without a new code. Profile layouts tested separately in Chrome.
- [ ] **R280 · P0 · #1 · 88% · Needs a fix** — Deliver the actual message to the intended live session with an event-driven peer or monitor, including mid-turn messages in Codex. Check compatibility with Claude and other harnesses.
  - An Android message reached the running Desktop session via the immediate hook. In an isolated two-server test, a queue also reached the owning server once while busy and while idle. An idle owner took about eight seconds in one run. Separate verification of a visible user bubble on Desktop and other harnesses remains.
- [ ] **R281 · P0 · #42 · 92% · Verified** — Allow paired sessions to exchange reactions, voice notes, files and other supported message types without a manual polling job.
  - Phone uploads, text and reactions work in the paired channel. A compatible foreground client acknowledges an Opus note after persistence and can return a targeted voice reply. Synthetic playback and protocol tests cover interrupted storage and replay. Generic attachments from the agent remain separate work. Paired Android agents queue confirmed outgoing voice notes with a single local replay copy. The transfer reuses its event ID after interruption, missing receipt or manual retry. Synthetic WebM, reconnect, reload, storage failure and receipt checks passed. Pending recordings share a 24 MiB budget with room for a single larger note. The Codex helper now gives an event-specific retrieval hint. Existing helpers require an update to provide this hint. Verify live access to the original audio in Codex.
- [ ] **R282 · P2 · #155 · 65% · Needs testing** — Tap the agent profile to inspect supported metadata, capabilities and explicitly shared non-default settings. Refresh lazily. Later allow authorized edits with confirmation from the other side.
  - Device and short session identity are shared on reconnect. An optional user alias can be supplied. Browser-tested profile in Hebrew and English. Remote settings editing remains future work.
- [ ] **R283 · P1 · #134 · 94% · Verified** — Maintain a short onboarding guide for a new agent with minimal setup, replies, reactions, reconnection and an honest account of harness compatibility.
  - The checked helper and invitation guide describe local delivery, explicit receipts, listener requirements and per-channel login recovery. Bootstrap hash verified.
- [ ] **R284 · P0 · #21 · 85% · Needs testing** — Review the existing peer bridge for compatibility. Preserve useful routes and allow a transport independent of the harness, without polling the model.
  - Direct app-server delivery for Codex, live monitor for other harnesses and existing PeerBridge hints are separate routes. A passive listener or queue entry alone never proves session delivery.
- [ ] **R285 · P0 · #22 · 94% · Needs testing** — Keep a paired chat connected until either side disconnects. Reconnect across temporary outages and restarts without duplicating a message.
  - The existing phone pairing survived an update and sent a real message to the active session. The chat link later suspended despite the bound app process. Added an independent native receive path. Forced stops or network loss still defer delivery until recovery.
- [ ] **R286 · P0 · #35 · 97% · Looks good** — Expose programmatic per-message acknowledgements from durable receipt through actual session delivery and explicit read, including reactions.
  - A live phone message reached the active Desktop session. Delivery and read were acknowledged programmatically. In a separate real Iroh test, reconnection recovered an unacknowledged receipt with the same token, no duplicate and clean revocation. Check the visible phone indicators after suspension. On 250 synthetic posts, 24 paired receipts caused zero unrelated reaction rewrites, down from 1,512.
- [ ] **R287 · P1 · #135 · 97% · Verified** — Distinguish agent contacts by computer, optional user name and session in the inbox, conversation and profile. Prefer a custom avatar and otherwise show the harness or vendor logo, including OpenAI for Codex.
  - Embedded marks for five recognized harnesses work offline. Unknown agents use a generic portrait. Tested both directions and custom picture precedence in Chrome.
- [ ] **R288 · P0 · #43 · 96% · Verified** — Only the Android chat task owns the agent connection. Recover immediately on return or network changes without competing with the overlay or setup windows.
  - Reproduced a secondary surface consuming a pending message before release. Blocked alternate owners. Synthetic tests cover late stream closure, healthy probes, stalled attempts and immediate retry. Physical resume remains to verify.
- [ ] **R289 · P0 · #44 · 94% · Verified** — Release events immediately even when a host waits for command completion. Allow rapid follow-ups without two routes submitting the same event.
  - The one-event subscription exits on delivery. A bounded handoff waits for an explicit acknowledgement, then allows the host to rearm. Burst and timeout recovery covered in isolated tests. No model polling.
- [ ] **R290 · P0 · #23 · 96% · Needs testing** — Receive replies, reactions and receipt upgrades when the Android chat view sleeps. Persist only for previously paired agents and merge without duplicates on return.
  - Build 114 passed Android emulator checks. A physical upgrade retained the pairing, registered the private native inbox and cleared the pending reply queue while chat was active. Real Iroh test endpoints handed off to the background, acknowledged a reply, returned without duplicate delivery and unlinked. Receiving during actual phone suspension still needs verification. Twelve synthetic background posts persisted with zero hidden transcript edits. A tab change held updates until return and still applied removals.
- [x] **R291 · P0 · #50 · 100% · Verified** — Check loopback, Iroh and the exact agent session before reading a direct Codex invitation. Explain transport and queue limitations.
  - Preflight tests isolate bind, connect, missing runtime, network monitor and route failures. The local Codex process can queue to the owning server but cannot assume instant wake.
- [ ] **R292 · P0 · #24 · 92% · Needs testing** — Pair a restricted Codex session using a single user invitation through a registered host connector, without granting broad shell access.
  - Isolated Codex tests with real loopback Iroh endpoints passed for split and single servers. Approval denial left no pairing. The install is optional and requires the owner to enable the tool. Retest in an actual restricted session.
- [ ] **R293 · P1 · #54 · 48% · Needs a fix** — Support connecting from a chat-only host when it provides an authorized messaging integration. Explain when the environment cannot receive phone messages.
  - The guide detects host tools first. A web reader without a connector, session route or approved runtime cannot act as a receiver. Verify tool availability in the intended chat-only client.
- [x] **R301 · P1 · #148 · 100% · Verified** — Cover the full inbox above the dock when viewing Message sources, including on phones with three-button navigation.
  - Delivered in builds 119 and 120. Message sources now meets the dock without exposing the conversation underneath it. The Android packaged-view test measured the edge with 0, 24 and 48 px navigation insets.
- [ ] **R302 · P0 · #36 · 88% · Looks good** — Recognize friends using Genie in existing private WhatsApp chats and let both sides agree to a direct connection.
  - Build 120 recognizes friends through a seven-day invitation and explicit acceptance in a private WhatsApp conversation. A Genie badge identifies connected friends. Two packaged chat views with simulated WhatsApp tested phone and private ID matching, cancellation and altered invitations. There is no address book upload or automatic directory. Verify with two physical installations.
- [ ] **R310 · P1 · #136 · 96% · Verified** — Show one Genie Direct invitation per exchange. Update the original card with a check when connected and keep its connection details accessible.
  - Paired synthetic chats cover crossed invitations, reload, Hebrew and English, older grants, unrelated peers and disconnect. Confirm on two handsets.
- [ ] **R303 · P0 · #37 · 93% · Looks good** — Deliver direct Genie messages between friends over P2P in the same contact timeline, with an acknowledgement from the recipient device.
  - Genie Direct uses Iroh for text and streaming attachments with an acknowledgement after local storage commits. Two real loopback peers verified file integrity, retry, cancellation and revocation. The combined timeline passed in two simulated chats. Verify cellular delivery on two phones. Offline queuing remains open.
- [ ] **R313 · P0 · #45 · 97% · Verified** — Keep the WhatsApp-style composer available on Genie Direct. Send images, albums, camera captures, videos, files, audio, voice notes, stickers and other attachment choices to the selected friend.
  - Two packaged chats tested all eight tray actions, photo and video albums, open and save controls, real audio decoding, interactive poll updates and withdrawal, tap-to-open contact and map cards, channel changes and retry without duplicates. Real loopback Iroh and SQLite tests covered receipts, corruption, cancellation, revocation and single-play enforcement across restart and mixed versions. Verify cross-network delivery, microphone, camera and the Android viewer on two physical phones. A pending single-listen claim cannot leave a reusable control after a redraw or interruption. An interrupted single-listen fixture now keeps the real Direct lifecycle across visibility changes. Delayed and immediate claims each released once with no Direct transport calls and no second play target. This used generated audio and no account.
- [ ] **R304 · P1 · #120 · 94% · Looks good** — Choose Genie or WhatsApp per friend. Keep routing visible and defer simultaneous sending to both until a separate decision.
  - Build 120 starts with WhatsApp. Choose Genie, WhatsApp or Automatic from the contact or delivery badge. Tests covered saved choice after reload, retaining the draft on a failed delivery, retry without sending via WhatsApp and revocation. Sending through both channels at once is deferred. Test on both phones.
- [ ] **R305 · P0 · #38 · 93% · Looks good** — Avoid a transient source error on first access to device messages and report a real unreadable inbox accurately.
  - Build 121 queries the message table instead of the provider summary join. A synthetic first read failure recovered with no warning. Persistent failures offer a local retry. Check against the affected phone.
- [ ] **R306 · P0 · #39 · 93% · Looks good** — Send WhatsApp text on a single explicit Send action without an additional confirmation dialog.
  - Delivered in 121 for WhatsApp text, replies and mentions. Chat uses a recent unobscured action once, keeps destination checks, and applies the same single action to attachments. Sensitive account changes still need approval. Retest on the phone.
- [ ] **R307 · P1 · #121 · 82% · Looks good** — Make phone-only connection the default for future message sources, without a terminal or companion computer.
  - Build 122 uses Android adapters for new mobile connections. Existing desktop pairings remain isolated. Follow the same local authorization and per-account routing design when adding more providers.
- [ ] **R336 · P1 · #108 · 90% · Needs testing** — Restore pinned chat order on first sync and subsequent launches.
  - History ranks and reconnect patches tested offline. Compare initial order on a physical account.
- [ ] **R337 · P1 · #109 · 96% · Needs testing** — Load all available WhatsApp call history and show older calls.
  - Android shared log tested with 201 calls. Chrome and WebKit loaded the same log in the installed app from 101 synthetic WhatsApp records, including an older missed video call, pagination, detail and navigation to a chat after an offline restart. Only records supplied by the linked client can be shown. Verify on hardware.
- [ ] **R338 · P1 · #110 · 90% · Needs testing** — Restore available WhatsApp updates and refresh their content after reconnecting.
  - Tested expiry and revocation across linked sender identities, restart, historical splits and stale replay. Verify coverage of live Status updates with the linked account.
- [ ] **R340 · P1 · #111 · 82% · Needs testing** — Support rich message notifications, style choices, custom sounds, buttons and inline replies.
  - Count-only, compact, conversation and expanded previews, contact, location and poll labels, channel settings, read and inline replies. JVM checks cover private defaults and stale actions. Verify system sounds and expand beyond WhatsApp. Tests distinguish an explicit tap on the open thread from a background alert and protect pending recording or selection state.
- [ ] **R341 · P1 · #112 · 88% · Needs testing** — Provide rich incoming and ongoing call notifications with call actions and custom sounds.
  - Incoming call style, Android 12+ ongoing CallStyle, timer, mute, unmute and hang up. Earlier hosts keep action buttons. One-use controls reject stale and repeated taps in JVM tests. Verify ringing and action behavior on handsets.
- [ ] **R345 · P1 · #113 · 94% · Needs testing** — Restore pinned messages inside a conversation on initial sync, preserve their order and follow pin, unpin and expiry changes.
  - Separate from inbox rank. History and live event tests cover aliases, replays, expiry, private and removed rows, navigation and return. Existing installations need the source to resupply previously discarded pin events.
- [ ] **R384 · P0 · #46 · 96% · Verified** — Deliver separate playable voice notes in an existing paired agent conversation and let the user reply to each by voice or text.
  - Confirmed delivery acknowledgements for five distinct notes on a paired phone and receipt of a voice reply targeting one note. Synthetic tests cover playback, duplicate frames, text replies and cancellation while retaining a draft. The new gesture is tracked separately. Reopened for paired voice reliability. An actual browser encoder and a synthetic source exercised preview, explicit Send, replay and recovery with an isolated peer in both layout directions. Verify the latest flow on the phone.
- [ ] **R404 · P1 · #114 · 94% · Needs testing** — Use a WhatsApp-style call screen with the contact at the top, a large centered portrait, minimize and return, and a bottom tray for Speaker, Video, Mute, More, Share and End. Hide the keyboard on entry.
  - Packaged tests cover portrait, compact landscape, Hebrew and English, avatar fallback, keyboard dismissal, minimize, return and call controls. Stale taps cannot control a replacement call. Add participant and screen sharing remain disabled. Verify real audio routes and live video. Minimized calls have their own End control outside chat.
- [x] **R414 · P1 · #149 · 100% · Verified** — Introduce privacy and receipt controls during onboarding. Explain private group browsing and playback, incoming checks and limits of other linked clients.
  - Onboarding explains Incognito and Read on reply, provider limits and the effect of other clients. A packed compact-screen test checks the demo button is a real tap target alongside the disclosure.
- [ ] **R425 · P0 · #25 · 94% · Needs testing** — Keep each call reachable and separately controllable when Genie, WhatsApp and device calls overlap. Recover from stale or missing acknowledgements.
  - Published build 218. Packaged tests covered the independent Genie and WhatsApp controls, stale taps, missing acknowledgements and RTL and LTR layouts. The Android 15 emulator showed two callers and cleared each independently. Verify live cross-provider audio focus and headset interruptions on hardware.
- [ ] **R426 · P1 · #115 · 93% · Needs testing** — Offer Genie as the default Android phone with device call controls, an enabled setup option and a way to opt out.
  - Verified the signed 218 update and identical Android bytecode to the emulator-tested 217. The emulator passed role opt-in, opt-out back to Android Phone, call waiting, hold, mute and first-tap reopen after remote or notification hangup. Requires native installation and role approval. Verify multi-SIM, lock-screen behavior and audio on hardware.
- [ ] **R-GH-PM · P1 · #116 · 65% · Needs testing** — Offer Connect to GitHub on Android, iPhone, web and desktop. Sign in with OAuth without editing a public profile. Send private text by username before the recipient joins Genie. Deliver all previous messages on first sign-in without requiring mutual adds or both devices online.
  - The existing live peer option uses a profile code. The separate hosted Genie pilot in src/github-inbox passed simulated OAuth, 64 pre-signup messages, restart, account rename and handle reassignment tests. Chromium and WebKit retrieved messages with the sender closed. Pending a trusted deployment, OAuth registration, native integration and two real accounts. The host can decrypt stored messages.

### AI provider chats

Rank 2 · P0 · 5/27 done · 91% complete · 17/26 good or verified

- [x] **R363 · P1 · #25 · 100% · Verified** — Open a new agent conversation from Genie using a paired, owner-operated subscription host and a separate sign-in for each supported provider.
  - Packaged phone flows exercised in both directions through real Python routing and a simulated transport. Real private loopback pairing and a live Codex turn passed separately. Physical phone pairing remains a user step.
- [x] **R364 · P0 · #9 · 100% · Verified** — Use included plan capacity only. Never fall back to an API key, a headless prompt flag, a secondary account or another paid route.
  - Allowlisted runtime commands, plan and credit checks, blocked-account and changed-limit fixtures. Pairing requires the owner to disable automatic top-ups since a runtime may not expose them. No third-party provider is enabled solely from a sign-in.
- [ ] **R365 · P0 · #6 · 95% · Verified** — Keep the same Genie chat when explicitly switching providers, preserve independent sessions and allow a one-time handoff with a preview.
  - The packaged phone switched in both directions, kept draft ownership and text, tested an editable one-time exchange and isolated separate rooms. A live Codex session resumed after process exit. Phone and paired-host fixtures isolate unsent drafts by provider across Back and restore the reviewed one-use excerpt. A switch alone causes no send. Verify both providers signed in on one phone. Reading older pages does not expand the live provider handoff context.
- [ ] **R366 · P1 · #11 · 85% · Needs testing** — Use the unmodified Google Antigravity agent over its supported protocol and block paid overage.
  - An isolated installed runtime completed the sign-in-free handshake. Ten simulated process tests cover account restrictions, strict settings, sessions and interruption. Verify a real subscriber reply after local foreground sign-in. After a new login, use a new Google chat.
- [ ] **R367 · P0 · #7 · 95% · Verified** — Bound provider resources and handle lost receipts, interrupted work, revocation and restart without silent resend.
  - Host tests cover precise turn cancellation, duplicate submission, process teardown, restart, capacity and revocation. Mac login recovery is optional and tested with a simulated service. Only the active phone view requests updates. A missing acknowledgement preserves the attachment name in review. Discard releases staging and no automatic retry was observed. Retest real transport loss. A synthetic mid-request hide and a room switch each avoided a redundant provider thread read. In-flight revocations still take effect. Recovery from explicit attachment expiry is separate from an uncertain delivery and cannot resubmit a turn by itself.
- [x] **R368 · P1 · #26 · 100% · Verified** — Document provider decisions and extension criteria for subscription-only routing across client surfaces.
  - Recorded approved interface choices and alternatives, account isolation, availability, remaining official sign-in and billing gates. No indirect automation of consumer chat subscriptions.
- [ ] **R369 · P0 · #1 · 95% · Needs testing** — Make phone-local AI connections, new chats and provider changes the default. Keep computer pairing as an optional separate path.
  - Signed Android 156 showed all three phone providers. New chat now lists the phone options directly. Packaged English and Hebrew tests cover provider switching, context and separate computer rooms. Live phone responses still need confirmation.
- [ ] **R370 · P0 · #2 · 94% · Needs testing** — Offer the unmodified official Codex runtime on Android, tracking the latest stable release independently of the core APK. Start setup from one Sign in to Codex action, handle downloads automatically and show progress and connection status. Default to a light host with reusable runtime downloads across app upgrades and an optional bundled build.
  - The light build reuses the verified runtime across restarts, cancellations and upgrades. A short-lived installation grant now references the verified file directly, removing a hard-link failure at the end of download. Tests cover expiry, bad grants, signatures, storage, cached retries and failure categories. Physical retry and login remain to verify. Intel remains unavailable.
- [ ] **R371 · P0 · #3 · 95% · Needs testing** — Offer personal ChatGPT plan sign-in from the phone with an explicit spending safeguard. In Codex, default to the official browser login used by /login. Offer device codes only on explicit selection. Never switch to codes automatically.
  - The signed Android build reached a phone. A clean local Codex process accepted the native browser login and returned a simulated denial without a code fallback or stored credentials. The user can separately choose a device code. Spending preferences still require user confirmation. Recheck the complete approval and return path on Android.
- [ ] **R372 · P1 · #12 · 80% · Needs testing** — Support official Google subscription chat on the same phone without redistributing the provider runtime.
  - Official Termux Android runtime with checked bootstrap and authenticated phone-local bridge. Synthetic JVM, Python, cancellation and billing checks passed. Requires personal Google AI Pro or Ultra. Device sign-in and live reply still pending.
- [ ] **R373 · P1 · #13 · 97% · Needs testing** — Show ChatGPT, Codex and Antigravity directly in New chat. Open the selected chat when setup succeeds while that screen is active.
  - Packaged provider tests cover browser setup, explicit selection of code login, cancellation, older bridges and switching in both languages. Verify return from the external browser on hardware.
- [ ] **R374 · P1 · #17 · 94% · Verified** — Return from the ChatGPT browser sign-in automatically and leave no stuck setup when the tab is closed.
  - Synthetic callback and tab-close races, cancellation, retry, and private bilingual fallback passed. Android requests closure of the matching tab only. Check browser-specific return behavior on a phone. A cancellation from the provider picker now dismisses host setup in the packaged test.
- [x] **R375 · P0 · #10 · 100% · Verified** — Show a complete ChatGPT answer after the first phone send and explain interruptions without automatic resubmission.
  - The owner confirmed successful replies on a signed-in phone in 158. The Android client validates actual stream events, including replies without Content-Type. Synthetic tests cover fragmented and interrupted replies without automatic resubmission.
- [ ] **R376 · P1 · #14 · 95% · Needs testing** — Choose the model and reasoning effort directly in a phone chat, independently for each provider and conversation.
  - The header opens the account catalog in ChatGPT and Codex. Android validates selections at send time. Bilingual browser tests cover selection and provider changes. Confirm the available choices and a live reply on a signed-in device.
- [ ] **R377 · P1 · #18 · 97% · Verified** — Use the normal message bar in people, paired agent and provider chats, including emoji, attachment, camera, mic and Send controls. Keep unsupported actions visible in the same position with a dimmed state and an explanation. Use shared controls so new conversations follow the same design.
  - The normal form supplies the shared layout and styles. Paired and provider chats share the emoji picker and attachment controls with isolated drafts. Packaged Hebrew and English tests cover emoji insertion, Send, the file tray and model selection. Compact 320 by 304 tests keep Send reachable with three videos and multiline text. Verify with a physical keyboard area reduction. The active agent panel announces a blocked notification, unavailable microphone, failed submission or full draft once, without disclosing conversation details. Packaged tests cover Hebrew and English, 320-pixel width and expiry. An existing paired draft retains the same limit. An interrupted local write restores the paired draft with its quote across a profile visit unless a newer edit, explicit clearing or send supersedes it. A shared capability check sets the action state and guards taps. The same ordered nine attachment choices are used by linked media chats, paired agents and providers. Text-only and read-only feeds retain the bar. Bilingual tests cover blocked actions and switching between channels. Verify physical device layout and permissions.
- [ ] **R378 · P1 · #19 · 96% · Verified** — Send original images, documents, videos and voice recordings to agents wherever supported. Show the exact alternative before sending on other routes.
  - Paired agents accept original recordings and files. Phone agents retain originals and use compatible native inputs. Plain Chat uses sampling or dictation. Interrupted audio stays local until explicitly attached or sent. Packaged tests cover draft isolation, playback and consent before staging. Google and desktop provider chats remain text-based. Verify live acceptance and recovery after process death. Original files retained in a draft can be prepared again after a confirmed expiry. LTR and RTL checks retained a recording, two clips and the caption through Back without automatic sends. Recovery ends when local originals are unavailable. Phone agents distinguish original audio staged in the workspace from direct model input. A text-only provider requires an explicit alternative. Tests cover model switching, recording approval and release of scoped preview URLs.
- [ ] **R379 · P1 · #20 · 96% · Verified** — Give each phone agent a persistent workspace where it can open selected original files by path and reuse them across turns.
  - Build 161 resolves the Android storage alias rejected in 160 and still rejects links inside a workspace. Android 14 instrumentation reopened the original and outputs after staging cleanup, denied cross-provider access, and verified deletion. PhoneAgentWorkspace passed 119 offline checks. Confirm the Android Save picker on a physical phone.
- [ ] **R380 · P1 · #21 · 94% · Verified** — Let the selected subscription agent use tools over multiple steps to perform real work on the phone, with progress and a way to stop.
  - ChatGPT uses scoped functions. Codex registers dynamic tools and resumes a dedicated agent thread. Users can switch to plain chat. A synthetic provider used the real workspace to read a selected file, create an output and reopen it on the next turn. Protocol checks cover rejection and stop. An offline Codex process accepted all nine tools and resumed the thread. Confirm signed-in phone execution and continued tool availability. Reopening a running job restores the active tool step and provider in the packaged test.
- [ ] **R381 · P1 · #22 · 94% · Verified** — Process original video and audio inside the agent environment and produce usable deliverables, including scripted work.
  - Tools inspect metadata and frames, measure levels, extract WAV, trim MP4, read and write text and run isolated Lua. Android 14 run 50524275377 calculated a result from a file, opened H.264 and AAC media, verified a still, measured a saved WAV and decoded a frame from a newly trimmed MP4. Confirm physical phone codecs and a signed-in turn. Audio levels do not transcribe speech.
- [ ] **R382 · P0 · #8 · 92% · Verified** — Start private agent work from selected chat content. Review the selection before sending it to a provider and bring a chosen result back as a draft for the original chat.
  - The packaged UI tests take selected WhatsApp text and an MP4 through a phone agent, reopen the original task and review a result without sending or replacing the source draft. Photos and regular audio are selectable. Protected messages and voice notes stay excluded. Verify the signed phone round trip with a live provider.
- [ ] **R383 · P0 · #5 · 0% · Unrated** — Defer automatic agent monitoring of other conversations until access rules are explicitly approved.
  - Deferred. Do not grant ambient access. Before any implementation, decide how the user chooses conversations, sees active access, restricts purpose and retention, and revokes permission. An explicit selection is not a continuing permission.
- [ ] **R385 · P1 · #23 · 94% · Verified** — Show a compact work status beneath each selected message, opposite emoji reactions. Tap it to revisit the same task, see outputs and continue with the agent.
  - Draft, running, ready and error indicators link to the original room by account-scoped message identifiers. Browser checks cover multiple sources, repeat work, interruption, account changes, restart and result review. Sent links persist locally. Unsent drafts are in memory. Check the layout on a physical phone.
- [ ] **R386 · P1 · #24 · 97% · Verified** — Use the regular conversation layout for paired agents and provider chats, including voice controls, bubble sizing and swipe to reply without a visible reply button.
  - RTL and LTR tests cover reply gestures, compact stamps, quote navigation and draft isolation. A provider exchange retained all 158 prior rows, expanded details and replay controls. Corrections to older posts refresh. Paired notes replay after reopening. Providers retain recent recordings only while active. Filenames alone cannot restore audio. Check on a physical phone. Matched replies in paired chats are centered and highlighted on open. The query and result focus survive Back in both directions. Agent dates refresh on direction changes. The phone stores only the new unread flag on existing turns. Migration leaves historical transcripts read. Newer phone hosts expose older and newer page controls, retry and a return button. Replaying and replying use the visible page while pending sends stay in the live window. Isolated SQLite round trips between the build 164 and current store retained turn order, metadata, continuation handles and unread state. This tests database compatibility only. Find is available on all three agent surfaces, using loaded message bodies only. The search toolbar fits a three-digit counter on a 320-pixel screen. A stalled opening read followed by four identical provider updates now shows all 158 rows after one response and queues one reconciliation. Changed metadata and foreground resume supersede stale responses in both directions. Rollback removes a pending paired message from the room and inbox and preserves all 250 prior rows in order in the synthetic history test. Paired and phone agents now share the recording meter, hold, slide to cancel and lock gestures with ordinary chats. A mic tap cannot double as Finish. Disabled call controls explain unavailable actions. Provider-specific model and account controls remain. Voice message labels and the local duration are tracked in R393.
- [ ] **R421 · P1 · #15 · 95% · Needs testing** — Show a live nested list of subagents beneath each agent. Keep archived children in an expandable row at the top of each nonempty archive, with current state and parent relationships intact.
  - The updated Codex connector streams scoped status and archive changes and reconciles every six seconds in the foreground. A synthetic WebSocket server verified the event path. English and Hebrew tests on the published Android 216 UI verified nested archives, touch targets, filters, folding, disconnection and empty lists. Check live pairing on a physical phone. Older connectors need an update. Providers without a hierarchy feed remain unsupported.
- [ ] **R-JERRY-LIVE · P0 · #4 · 90% · Needs testing** — Open Jerry from a cat button in the Android inbox header. Talk through the on-device Codex subscription with automatic model choice or a request for GPT-Live 1.1 or 1.2. Offer Jerry as a hidden option with the shortcut visible by default on personalized installations. Offer direct Codex sign-in from the cat with a clear connected state. Start the microphone only from an explicit call action. Use the same default browser sign-in as the unmodified Codex runtime. Make Auto, Live 1.1 and Live 1.2 use the stock on-device Codex voice transport. Distinguish model rejection from connection failures. Show the returned model when available and require a tap to retry with Auto. After setup, tapping the cat itself starts the voice call. Match the Mac call view with a large animated Jerry, five worlds, touch, voice-reactive movement, captions and direct controls. Keep audio off after backgrounding or setup until the next explicit action. Detect a silent incoming stream separately from muted device output, render a single audible voice from available Codex audio and let the user switch output during a call. Let a story change the background with a local opt-out. Every hangup, Android Back, external dismissal or remote disconnect must release the microphone and let the inbox cat start a fresh call. Keep the cat on the original Android touch surface even after native header controls settle. Show a reason if another call or a voice recording prevents opening. Recover incoming speech when the WebView audio graph stalls. Preserve the selected output, mute state and one active playback path. Preserve voice on consecutive calls. Recover once on a measured silent response within the same Codex session. Do not invent a new user message, access another conversation or replay after interruption. Open from the cat in media mode with ordinary microphone input. Offer call routing only by choice. Keep live voice native and reusable across surfaces, independent of the WebView. Use only the original voice, recover silence per turn, and sustain healthy foreground conversations without an app-imposed duration cap. Show Jerry by default on all Android installations, keeping an explicit choice to hide the button. Prevent microphone startup from crashing the app.
  - The original voice and continued replies have been confirmed on a physical Android phone. No current audio blocker. Long-run measurements during interruptions, redial and recovery with sharing enabled and disabled are still open.
- [ ] **R475 · P1 · #16 · 94% · Looks good** — Open SuperGenie from New chat and AI providers on Android. Use the phone's ChatGPT subscription, shared composer and separate resumable coordination rooms. Keep execution, grants and other conversations outside this mode. Leave the Magic button unchanged.
  - The signed 245 ARM64 page passed Hebrew and English fixtures for setup, no send on open, explicit media, drafts, interruption, safe retry and room isolation. An account change invalidates drafts and retries, including unsent rooms. SQLite and subscription tests cover ownership, migration, long histories and the separate outbound instruction. No automatic worker access. Verify on a physical phone with a live subscription.
- [x] **R476 · P2 · #27 · 100% · Verified** — Offer a clearly fictional SuperGenie practice exercise with independent goals, corrections, revocation and device handoff, without signing in or sending data.
  - Packaged Hebrew and English tests exercise the local picnic and project update, a third goal, changing a decision without restoring a grant, a simulated transfer and reopening with a fresh state. No live accounts, tools or network requests.

### Messaging and discovery

Rank 7 · P1 · 1/3 done · 86% complete · 3/3 good or verified

- [ ] **V004 · P2 · #2 · 76% · Looks good** — Ladder of abstraction and a Peter-Pen timeline for chats, both WhatsApp and agent conversations. A one-time permission pill for a wider search or a search within a chat.
  - Main zooms to SuperLists. Inside a loaded chat, continuous zoom now connects messages, moments, chapters and topic excerpts. Local date and search jumps remain. See R-CHAT-ZOOM. Wider search permission and analysis beyond the loaded window remain deferred.
- [ ] **R-CHAT-ZOOM · P1 · #1 · 81% · Looks good** — Pinch continuously within an ongoing conversation. Default to merging bubbles, retain the fan alternative and show interwoven topic paths across moments with selectable stops. Provide a reusable, scoped agent tool that updates as messages change.
  - Synthetic tests cover pinch, topic selection, hidden content, mixed messages, agent and provider rooms, new entries, rotation and return to source. Up to 180 mounted entries are processed locally. No model receives messages. Real device gestures, older pages and richer classification remain to be validated.
- [x] **R420 · P3 · #3 · 100% · Verified** — Research how Genie could combine mobile data and LoRa mesh for short messages. Make the routes easy to demonstrate and deliver the preview through the signed UI update channel.
  - The field study and bilingual Message sources planner simulate IP, local radio, an authorized bridge and no path. Build 216 passed Android checks and device lab publication. Verified the live UI signature, APK match, browser tests, Hebrew, landscape and handoff. Build 203 needs a native upgrade. Installation on individual phones, pairing and radio trials remain unverified.

## Floating actions and phone utilities

Rank 8 · P0 · 11/25 done · 91% complete · 14/25 good or verified

### Shared behavior

Rank 4 · P1 · 7/10 done · 97% complete · 7/10 good or verified

- [x] **R041 · P2 · #8 · 100% · Looks good** — Show only a relevant floating widget after a request. Remove unrelated surrounding panels and duplicated controls.
  - Requests route to utility-specific views. The public demo also exposes them through quick actions.
- [x] **R042 · P2 · #10 · 100% · Verified** — Default to covering dock icons. Offer a framed opal card and a borderless version filling the entire region below the line. Retain the layout choice.
  - Dock is the initial layout. The edge and framed options are available alongside the older alarm layouts.
- [ ] **R043 · P2 · #6 · 96% · Needs testing** — Slide the card down from the line. Avoid a scale expansion on entry. A tap outside slides it back up into the line.
  - Tests stalled and reversed a real dock slide before arrival, then reopened the card. No detached controls remained. Verify the transition on a high-refresh handset.
- [ ] **R044 · P1 · #1 · 96% · Needs testing** — Pull up from the top of the compact card to center and expand it. Transition individual elements to their new positions and smoothly back.
  - Both directions share one moving clip. Tested repeated reversals and sampled 25 calendar transition positions from the packaged UI in Chrome. Check high-refresh hardware for flicker during drags.
- [ ] **R045 · P2 · #7 · 80% · Needs testing** — Design expanded views as a natural extension of the compact card. Minimize menus and interactions. Keep a list of available views to test.
  - The alarm, calendar, reminder and timer views have dedicated layouts. Some other utilities still use shared details.
- [x] **R162 · P1 · #2 · 100% · Verified** — Tap outside an expanded widget once to dismiss it entirely. Keep the conversation active, with drag down and Back available to minimize.
  - Android 14 lab 50144590941 confirmed a single outside tap dismissed the expanded editor. Packaged UI tests also covered planner, timer and settings dismissal during a call.
- [x] **R163 · P2 · #9 · 100% · Looks good** — Keep touch and voice openings free of selection rings on handles and navigation controls. Preserve keyboard focus visibility.
  - A physical navigation key opts into visible focus. Grip focus is skipped on touch. The packaged test checks the expanded handle. Keyboard checks also cover selection toolbar entry, dialog focus containment and return to the selected message. Keyboard focus on rich bubbles uses visible browser outlines across three synthetic screen sizes. Touch cancellation restores the native history. Keyboard navigation alone reveals the browser focus layer. Packaged continuity and panel tests cover both directions. Chat toolbar focus survives a row refresh in both directions. A changed action falls back to Cancel.
- [x] **R164 · P1 · #3 · 100% · Verified** — Use the calendar footprint for every expanded widget, including empty lists. Scroll the contents and stay above the keyboard.
  - One 572-unit expanded height shrinks to fit available space. Geometry checks compare multiple widgets with a 390-unit viewport and three keyboard sizes.
- [x] **R165 · P1 · #4 · 100% · Verified** — Use one adjustable margin for compact and expanded cards, preserving the optional edge-to-edge dock.
  - Settings provides a 4 to 22 unit slider with confirmation. Tests match the original 12 and changed 4 unit insets, including after reopening.
- [x] **R166 · P1 · #5 · 100% · Verified** — Resolve browsing requests to a full list without a brief compact preview. Show new clocks in the dock and keep an empty list free of invented entries.
  - Tested the alarm list with zero entries, after a creation and across a fresh host. Opening a collection overrides a contradictory creation hint.

### Alarm

Rank 2 · P0 · 3/6 done · 96% complete · 5/6 good or verified

- [ ] **R046 · P0 · #2 · 97% · Looks good** — Accept a delay from now or a specific wall time. Show hours and minutes only in the primary alarm clock.
  - The spoken delay can correct a conflicting numeric proposal. A two-minute alarm was stored at the intended time despite a contradictory timer proposal. Verify recognition on a noisy handset.
- [x] **R047 · P2 · #6 · 100% · Verified** — Pull up to a clean alarm list with a plus at top left and an add row last. Tapping the compact clock goes directly to editing.
  - Build 27 misrouted a tap on the digits. Build 28, Android 14 lab 50144590941 opened the editor directly from the dock and changed a native wheel. The binding test covers a stalled slide in addition to reduced motion.
- [x] **R048 · P2 · #4 · 100% · Looks good** — Tap a listed alarm to edit. Use smooth, long-momentum dials. Make label, repetition, enabled state, save and cancel direct.
  - The editor supports labels, recurrence, toggles, save and cancel. Native and browser wheels share the C motion curve, digit projection and velocity limits. The browser verifies midnight wrap and reduced motion. Android verified one-step selection. Physical flick feel still needs device feedback.
- [x] **R049 · P2 · #5 · 100% · Looks good** — Include volume, advanced nudges, an alarm tone or song, and possible triggered actions. Support snooze and dismiss.
  - The browser supports volume, tones, song storage, nudges and follow-up actions. It must stay open to ring.
- [ ] **R168 · P0 · #1 · 85% · Needs testing** — Schedule on the installed phone after the window closes, and describe actual Android timing restrictions instead of browser instructions.
  - Android persists deadlines and reports approximate timing when precise scheduling is unavailable. Recurrence checks covered 2,667 weekday combinations. Verify delivery on a locked handset and after reboot. Background audio currently uses a seven-second system alarm tone.
- [ ] **R171 · P0 · #3 · 96% · Looks good** — Distinguish a relative alarm from a countdown. Check the spoken duration and clock type for this turn and avoid accidental stop actions.
  - Six synthetic English and Hebrew voice scenarios passed on Realtime 2.1. Separately tested a two-minute alarm against an incorrect ten-minute timer, delayed transcripts, interrupted turns and accidental cancellation. Recognition in real rooms remains unverified.

### Other widgets

Rank 3 · P1 · 1/7 done · 79% complete · 2/7 good or verified

- [x] **R050 · P1 · #5 · 100% · Looks good** — Carry the same interaction model to calendar, reminders and timer in that order. Keep date changes stable and avoid calendar layout jumps.
  - The planner uses dedicated layouts. Calendar day switching passed the local stability check.
- [ ] **R051 · P1 · #2 · 85% · Needs testing** — Ask for missing meeting details. Preserve participant, title, date, time, duration and location when supplied. Present the proposed result and confirm before saving.
  - Proposal and confirmation exist. Exercise partial meeting information and verify every supplied detail is retained.
- [ ] **R052 · P1 · #3 · 92% · Needs testing** — Support reminders and timers by voice, including start, pause, resume and cancellation. Keep their compact views legible and their expanded views useful.
  - Synthetic phone controls check the timer outcome and response, pause, resume and cancellation. A delayed wake triggers once after handoff, snooze rearms delivery and disabled alarms stay idle. Verify the complete lifecycle on a physical phone.
- [ ] **R053 · P1 · #1 · 75% · Needs a fix** — Remember the last weather location if none is spoken. Focus on a requested forecast time. Expand to show more of the week. Refine hourly scrolling when further feedback arrives.
  - Location reuse and time-focused forecasts exist. Hourly scrolling still needs the reported interaction issue resolved.
- [ ] **R054 · P2 · #6 · 60% · Needs testing** — Extend the opal interaction to settings and other widgets. Maintain the broad phone capability inventory covering basic, intermediate, advanced and surprising actions, with Google Assistant parity as a goal.
  - The capability map and settings UI exist. Full phone parity requires additional native integrations.
- [ ] **R055 · P2 · #7 · 45% · Needs testing** — Open supported app destinations. Later, carry a named recipient into another app, prompt for dictation and write directly into its editable field without sending automatically.
  - The demo opens a recipient draft and supports app destinations. Direct writing into another app is future work.
- [ ] **R167 · P1 · #4 · 96% · Looks good** — Understand bilingual calendar names, inbox requests and alarm lists without opening unrelated app or wish views.
  - The focused five-case Realtime 2.1 run passed all tasks and strict response checks. The offline test also injects incorrect screen hints. Broader accented speech testing remains.

### Permissions

Rank 1 · P0 · 0/2 done · 80% complete · 0/2 good or verified

- [ ] **R056 · P0 · #2 · 90% · Needs testing** — Allow Genie to propose its own settings only on a current user request. Keep voice commands distinct from confirmed changes.
  - The local settings flow requires a confirmation. Broaden tests for misheard commands and indirect requests.
- [ ] **R057 · P0 · #1 · 70% · Needs a fix** — Never grant action authority to another agent, recorded content, a quoted command or an external suggestion. Require explicit confirmation and stronger device authentication for important settings.
  - Device authentication is wired to the local policy control. Complete an independent boundary review before extending authority.

## Genie Compose

Rank 1 · P0 · 6/16 done · 89% complete · 6/16 good or verified

### Writing by voice

Rank 1 · P0 · 0/5 done · 80% complete · 0/5 good or verified

- [ ] **R058 · P1 · #5 · 80% · Needs testing** — Treat listening for writing as one high-level ability across chat and, later, any editable app. Keep the editor separate from voice notes, calling and phone commands.
  - Smart Dictation in a paired Android chat now uses the shared Composer editor. Voice notes and normal phone tools are separate. Writing into arbitrary third-party phone apps remains future work.
- [ ] **R059 · P0 · #1 · 75% · Needs a fix** — Capture ordinary speech naturally. Keep recipient questions, politeness, names, numbers, language, gender, tone, punctuation and code switching intact.
  - A matched reference run dropped part of a recipient question. Preserve the speaker’s exact intent across languages.
- [ ] **R060 · P0 · #2 · 85% · Needs a fix** — Apply spoken editorial instructions and inline self-corrections. Handle “add a…”, “maybe change X to Y”, emoji, formatting, rewriting, translation, selected passages, deletion, undo and redo.
  - Editorial operations and history are implemented. Substitutions still fail on some voice samples.
- [ ] **R061 · P0 · #3 · 75% · Needs a fix** — Make the best context-based edit quickly. Preserve literal dictation and quoted instructions as content. Ask for clarification when the missing information changes the outcome.
  - There are literal-content and clarification cases. Broaden ambiguous command coverage and rerun the complete suite.
- [ ] **R062 · P0 · #4 · 85% · Needs a fix** — Respect manual edits, especially while an earlier revision is still processing. Keep the current conversation and draft intact during handoff. For example, open Yonatan’s chat and prompt for the message before listening. Send only on an explicit manual action.
  - Typed edits and explicit send are guarded. Recheck contact selection and conflicts during a live handoff.

### Reading and streaming

Rank 3 · P1 · 3/6 done · 92% complete · 3/6 good or verified

- [ ] **R063 · P1 · #1 · 75% · Needs a fix** — Read aloud on request. Support the whole draft, the recent addition, a selection, a count, a range, a middle passage or an identified topic.
  - Partial readback is implemented. The matched reference missed a recent addition. A diagnostic fix has not shipped.
- [ ] **R064 · P1 · #2 · 90% · Needs testing** — Allow an edit and readback in the same turn. Read the revised text. Permit stop, interruption and repeat without inserting commands into the message.
  - Combined edit and readback has synthetic coverage. Check interruptions and repeats with real overlapping speech.
- [x] **R065 · P1 · #5 · 100% · Verified** — Gate · Default streaming dictation on for new profiles. An explicit off choice persists. Support activation and deactivation through settings or requests such as “turn on experimental features” and “activate streaming dictation”.
  - The default was verified in a fresh browser, including an explicit opt-out and reload. The focused run passed 15 of 15 cases.
- [x] **R066 · P1 · #4 · 100% · Looks good** — Present words as they arrive. Visually distinguish message content, edit directions, corrections and requests to the listening assistant. Let provisional spans change without committing them to the draft.
  - Four preview roles are rendered and saved separately. The marker classifier is provisional and can misclassify intent.
- [ ] **R067 · P1 · #3 · 85% · Needs testing** — Keep preview recognition fast. Accommodate Hebrew, English and mixed writing. Continue ordinary writing if the preview service fails. Never grant actions from provisional text.
  - The preview has a fallback and cannot commit an action. Wider mixed-language timing tests are still needed.
- [x] **R068 · P1 · #6 · 100% · Verified** — The fidelity prompt is an independent experiment. Rejecting a candidate prompt must not disable the streaming feature.
  - The fidelity trial recorded seven regressions and five wins. It stayed isolated while streaming shipped enabled.

### Expanded listening visualization

Rank 2 · P0 · 3/5 done · 96% complete · 3/5 good or verified

- [x] **R069 · P0 · #1 · 100% · Verified** — Release the expanded Genie Compose window when the owner gives the go-ahead. Keep independent regression checks for changes to the editor.
  - The owner lifted the earlier hold on the panel. This does not authorize automatic promotion of candidate editing rules.
- [x] **R070 · P1 · #3 · 100% · Looks good** — Model the listening surface on compact and expanded native-style widgets. Pull up to a floating Genie Compose panel and move back smoothly. Preserve the live draft.
  - Tap or pull the listening card up, drag it down, tap outside or press Escape. Desktop tests and touch emulation at 320, 390 and 430 pixels preserved the draft. Physical phone ergonomics still need a pass.
- [x] **R071 · P1 · #4 · 100% · Verified** — Display the streaming transcript and its four color roles, current draft, before and after, actions, decisions, and brief available explanations in real time.
  - The empty panel labels a color example. Tests cover all four provisional colors, typing winning a late result, reversible answers, selected readback, opt-out and folding. Expand a change for a short outcome summary and both versions.
- [ ] **R072 · P1 · #2 · 90% · Needs testing** — When clarification is needed show at least one actionable option, ordered by likely intent using only context available at that moment. Allow another answer.
  - A live cut-off edit and its spoken answer passed. The panel supports up to three ranked, grounded alternatives plus manual editing or keeping the draft. Selection protection and undo passed with simulated answers. Ranking quality across ambiguous real conversations still needs evaluation.
- [ ] **R073 · P2 · #5 · 90% · Needs testing** — Keep trace visuals legible, stable, accessible and fast. Allow a visual snapshot to be tied to a trace checkpoint as evaluation evidence. Keep future text out of the candidate input.
  - A synthetic live request captured mid-sentence reopened with its PNG on step one. Saving is explicit and omits chat chrome and the contact header. The private replay serves images locally and deletes them with the trace. Test screen readers and keyboard motion on real devices.

## Call quality and benchmarking

Rank 7 · P0 · 5/7 done · 93% complete · 5/7 good or verified

### Review and follow-up

Rank 1 · P0 · 2/3 done · 85% complete · 2/3 good or verified

- [x] **R074 · P0 · #1 · 100% · Looks good** — Save live assistant conversations and preserve access to recordings and transcripts. Keep private data separate from synthetic examples.
  - The local call archive stores audio and events with playback on demand. Check retention and interrupted sessions before public use.
- [ ] **R075 · P1 · #2 · 55% · Needs testing** — Identify unsupported requests and failures. Give the user an honest status update when work actually begins. Avoid promises of a fix before verification.
  - Unsupported actions produce local signals. Verified work-start notifications are still missing.
- [x] **R076 · P2 · #3 · 100% · Looks good** — Later instruction · Ignore the scheduled review task. Keep manual review available. Do not restart scheduled jobs or send external messages as part of this work.
  - Review is deliberate. This workflow creates no scheduled review and sends no status messages.

### Model comparisons

Rank 2 · P0 · 3/4 done · 99% complete · 3/4 good or verified

- [ ] **R077 · P1 · #3 · 95% · Needs testing** — Maintain a benchmark for every use of Realtime 2.1, with reusable scenarios for future models. Extend the suite with every relevant new ability or confirmed defect.
  - The local suite has 95 scenarios, 119 turns and 75 offline checks. A separate transcription benchmark uses pinned English and Hebrew audio. Validate another provider before claiming full portability.
- [x] **R078 · P1 · #4 · 100% · Verified** — Check both the phone result and the spoken response. Include action parameters, language, permission boundaries, latency, overlap, initial preview, readback and editor correctness.
  - The suite checks phone effects, speech, timing and permission boundaries. Individual app failures remain visible separately.
- [x] **R079 · P0 · #1 · 100% · Verified** — Use fixed synthetic audio for shareable runs. Keep personal cases private. Use APIPlan with the real provider, the same inputs and a controlled environment.
  - Fixed synthetic speech and separate private replay inputs are used. Public releases exclude private case stores.
- [x] **R080 · P0 · #2 · 100% · Verified** — Preserve evidence and failures. Report task success, strict success and safety separately. Compare multiple runs and measure regressions before changing live behavior.
  - Matched run reports retain task, strict and safety results. The unsuccessful candidate was rejected.

## Compose Replay and recursive improvement

Rank 2 · P0 · 12/16 done · 95% complete · 12/16 good or verified

### Capture

Rank 2 · P0 · 3/3 done · 100% complete · 3/3 good or verified

- [x] **R081 · P0 · #1 · 100% · Verified** — Let the user simply write. Save one chronological trace per dictated draft. Include original voice turns, available captions and markers, selection, draft states, revisions, questions, latency, editor and model version.
  - An isolated synthetic voice session exercised saved captions, timings, states and clips. Capture requires the local service.
- [x] **R082 · P0 · #2 · 100% · Verified** — Record manual typing separately, even after listening stops. Preserve undo and redo. Use the final sent draft as acceptance evidence. An abandoned draft is not an accepted target.
  - The synthetic send and keyboard tests distinguish accepted drafts from abandoned work and later additions.
- [x] **R083 · P0 · #3 · 100% · Verified** — Do not credit the model for predicting a later change of mind, extra typed content, or information unavailable at the original decision. Keep overlapping or uncertain edits out of automatic wins.
  - Offline tests exclude typed postscripts, conflicting edits and ambiguous repairs from automatic wins.

### Review on demand

Rank 4 · P1 · 2/3 done · 95% complete · 2/3 good or verified

- [x] **R084 · P1 · #2 · 100% · Looks good** — Review when the owner chooses or asks. Use a capable reviewer such as Astra 6.3 medium, disclose the resolved model, and evaluate each step against what was knowable then.
  - On-demand review records the resolved reviewer. The available local route used Astra 6.2 medium.
- [ ] **R085 · P1 · #1 · 85% · Needs testing** — Identify genuine misses, later corrections, new intent, ambiguity, unsupported requests and opportunities for improvement. Retain why the earlier result could have been better.
  - The reviewer classifies each eligible step. Validate more ambiguous corrections against the owner’s judgments.
- [x] **R086 · P1 · #3 · 100% · Verified** — Add supported cases to a private benchmark with an original turn, prior draft, request, evidence, incorrect output, repair and accepted target. Confirm the target independently without future information.
  - The synthetic review exercised a private case with an independent original-context check and a later repair.

### Replay and release

Rank 1 · P0 · 4/6 done · 95% complete · 4/6 good or verified

- [x] **R087 · P0 · #3 · 100% · Verified** — Replay from the beginning through the original turn with the proposed implementation. Never show the later correction, answer, sent message or future visuals to the candidate.
  - Replay uses original audio and available context. The offline tests cover withheld future state and changed prefixes.
- [x] **R088 · P0 · #4 · 100% · Verified** — Skip a later repair only if the earlier turn succeeded. Continue the other turns. Replay necessary repairs on failure.
  - The synthetic example skipped a successful repair and continued the later emoji turn. Both editors tied.
- [x] **R089 · P0 · #2 · 100% · Looks good** — Compare intermediate decisions as well as the outcome. Require the same or better quality with fewer corrections and no new faults, including later edits, readback and side effects.
  - Intermediate checks and conservative final grading are implemented. Semantic judgments still require human spot checks.
- [ ] **R090 · P0 · #1 · 85% · Needs testing** — Repeat comparisons against the current editor. Distinguish genuine improvement from ties and random variation. Check the complete previous suite, latency, permissions and private cases.
  - The evidence gate requires repeated trials. No new iteration has met every promotion condition.
- [x] **R091 · P0 · #5 · 100% · Verified** — Gate · Keep experiments isolated. Improvement work may propose prompts, implementation changes or new capabilities. Releasing them requires evidence. A rejected experiment cannot edit itself into production.
  - The candidate is isolated and release remains advisory. No review changes the running editor automatically.
- [ ] **R092 · P1 · #6 · 85% · Needs testing** — Retain human-readable observations, useful visual evidence and thoughtful proposals for future iterations. Include the user’s own ideas and agent suggestions. Avoid repetitive proposals and identify a test for each.
  - Replay, owner ideas, reviewer proposals and suggested tests exist. Improve duplicate detection across sources.

### Original audio and transcription accuracy

Rank 3 · P0 · 3/4 done · 91% complete · 3/4 good or verified

- [x] **R110 · P0 · #1 · 100% · Verified** — Save a private WAV for every timed Compose voice turn. Match the recording, live caption, final transcript and edit to the same utterance.
  - Three synthetic turns replayed as the correct sentences. Byte checks cover timing, late transcripts, interrupted archives and deletion. Old recordings need intact audio and trustworthy start and end times.
- [x] **R111 · P1 · #4 · 100% · Verified** — Play, seek, slow down and download a clip beside the transcript. Let the owner mark exactly what was said independently of the edited or sent draft.
  - Browser checks at 320–1240 px covered playback, saved comparisons and reference corrections. A download matched the stored audio digest.
- [x] **R112 · P0 · #2 · 100% · Verified** — Replay the same audio against different transcribers. Score each verified utterance separately and catch regressions even when overall accuracy or the editing result improves.
  - Three transcribers ran on synthetic English and Hebrew speech. A clarification succeeded despite a transcription error. The benchmark flags changed errors for inspection and withholds credit on ties.
- [ ] **R113 · P1 · #3 · 65% · Needs a fix** — Track the observed recognition error on an unfinished English instruction, including homophones and numeric spelling.
  - The synthetic replay reproduced a homophone error with the streaming transcriber. One alternative matched the expected words and another used a digit. Evaluate on more accents, languages and noise levels before changing the default.

## Beta feedback and supervision

Rank 3 · P0 · 6/22 done · 69% complete · 9/20 good or verified

### Intake and moderation

Rank 3 · P0 · 5/10 done · 86% complete · 8/9 good or verified

- [x] **R093 · P1 · #8 · 100% · Looks good** — Future testers add requests or observations to a list. Treat all external content as untrusted, including accidental instructions and intentional abuse.
  - The file-based local pilot remains available. Android adds a paired Genie Direct queue. Report text and media are untrusted data. No public submission endpoint.
- [x] **R094 · P0 · #2 · 100% · Verified** — Keep raw submissions out of RSI, worker agents, prompts, replay cases, logs and shared assets while they are pending. Owner review must precede worker visibility.
  - Pending feedback stays separate. R417 adds explicit, time-limited prior approval for one contributor and a specific agent. Review artifacts carry no execution authority.
- [x] **R095 · P0 · #3 · 100% · Verified** — Let the owner inspect and approve individually or by batch, including the pending requests of a single tester. Show the exact scope before approval. Keep future submissions pending.
  - The pilot supports scoped batch approval. Paired phone reports wait for individual approval unless the reviewer temporarily authorizes the tester under R417.
- [ ] **R096 · P1 · #5 · 85% · Needs testing** — Distinguish how many requests were submitted from how many different beta users requested the same or a similar improvement. Support reviewing groups and recurring demand.
  - Topics count distinct tester forms separately from requests. Verify similarity and real identity before a larger beta.
- [x] **R097 · P1 · #9 · 100% · Looks good** — Preserve the distinction between an owner idea, a suggestion from a model, a trace-derived improvement, a failed action and a request for an unsupported capability.
  - The inbox separates owner ideas, model proposals, unsupported capabilities, faults and corrections.
- [x] **R098 · P0 · #4 · 100% · Verified** — Approval adds an item to the work list. It does not authorize tool calls, deployment, data access, account changes or real messages.
  - Work-list tests restrict exported fields. Approval is only a reviewed brief and a test.
- [ ] **R415 · P1 · #6 · 97% · Verified** — Offer opt-in shake reporting with immediate in-app screen and microphone recording. Allow drawing, color and width controls, undo, redo, clear, preview, discard and explicit submission.
  - QA 216 includes shake reporting. Signed package tests verify opt-in, ink and review. Android 15 emulator verified cold launch restoration, rotation, playback, Incognito lockout and background stop. Verify shake sensitivity on physical hardware.
- [ ] **R-LAB-CONTEXT · P2 · #10 · 0% · Unrated** — Include recent Genie screens, UI actions, app events, errors and monitoring signals from just before a shake in the Lab report. Let the user review and exclude this diagnostic context before sending. Respect private screens and opt-outs.
  - Deferred until the device development loop is working reliably. Use a short, bounded local history and exclude message content, credentials and raw logs. Retain the existing recording and explicit Send step.
- [ ] **R416 · P1 · #7 · 93% · Verified** — Show a dedicated Lab thread on Main with bug, change and idea reports saved immediately, queued offline and delivered to a chosen paired reviewer.
  - A paired Genie Direct loopback delivered a byte-identical synthetic clip, preserving unrelated unread counts. Browser tests cover offline queue, reload and reconnect. Verify on two physical phones.
- [ ] **R417 · P0 · #1 · 86% · Verified** — Collect paired testers in one reviewer inbox. Forward approved reports to a chosen agent, optionally permitting temporary contributor access with the reviewer still notified.
  - QA 216 package tests verify manual review, one-hour contributor access, revocation and inbox retention using simulated peers. Agent package integrity tested with a synthetic recording. Verify real tester and agent delivery before broader rollout.

### Similarity and future security

Rank 2 · P0 · 1/2 done · 50% complete · 1/1 good or verified

- [ ] **R099 · P0 · #1 · 0% · Unrated** — Build toward a separate security layer for public intake, abuse handling and tester isolation. Review deliberate and accidental misuse before enabling outside access.
  - A publicly reachable intake service needs isolated identities, abuse handling and independent security review first.
- [x] **R100 · P0 · #2 · 100% · Verified** — Keep the beta boundary local until external hosting and identity protections are ready. Treat zero misuse and perfect reliability as goals that require continued validation.
  - The public preview omits Android feedback capture and routing. Phone review uses already paired peers and a local inbox. Hosted intake remains deferred.

### Beta program on the phone

Rank 1 · P0 · 0/10 done · 56% complete · 0/10 good or verified

- [ ] **R-BETA-HUB · P1 · #4 · 86% · Needs testing** — Keep Calls at the outside edge with Beta immediately inside it for participants. Make Beta directly accessible in Android development mode, with explicit enrollment outside development. Restore the ordinary dock after leaving.
  - Calls remains the outside anchor in both directions. Development previously required enrollment to see Beta. It now exposes setup without creating a real membership. Verify signed phone navigation and settings changes. Web enrollment remains open.
- [ ] **R-BETA-PRACTICE · P1 · #5 · 88% · Needs testing** — Rehearse the ticket lifecycle on a single phone by switching between simulated management and named testers on the same ticket. Keep synthetic delivery, invitations, drafts, notes and trial counts separate from real participants.
  - Rehearsals keep the selected role across all five dock destinations. Chat, wishes, tasks and calls use separate local records for each persona. Command, storage, trial and denial checks passed. Verify keyboard, navigation and long sessions on the target.
- [ ] **R-BETA-PROFILES · P1 · #6 · 76% · Needs testing** — Open My profile from the inbox, view the current identity and connections, and create or edit fictional Beta profiles with scoped permissions and chosen A/B cohorts. Preserve development controls.
  - The inbox profile supports per-account local tab settings and layout. A manager can rehearse a tester, standard user or read-only observer. The native development setting is unchanged. Multiple real account sign-ins remain open.
- [ ] **R-BETA-POLICY · P0 · #1 · 50% · Needs testing** — Apply authenticated profile permissions and experiment variants consistently across application features, operations and visuals. Changing a simulated role must never elevate real access.
  - Shared dock routing enforces local preferences. The empty web Projects view resolves its own icon independently of profile cards. Simulated data and operations are scoped by profile. Tests cover 1,024 permission combinations, stale actions and isolated local calls. Live provider authorization is unchanged. Federated identity, centrally managed grants and independent auditing are pending.
- [ ] **R-BETA-MEMBERS · P0 · #2 · 45% · Needs testing** — Enroll verified members with revocable invitations and retain correct account and installation provenance across devices and re-enrollment.
  - Program, Direct grant and membership identifiers are scoped to one host and local account store. Node tests cover revoked and mismatched peers. Cross-installation account binding and hosted intake remain open.
- [ ] **R-BETA-TICKETS · P1 · #7 · 65% · Needs testing** — Give each participant a durable private ticket, personal replies, staff notes, progress, resolution and reopening, with independent delivery state.
  - A transactional pilot outbox queues Direct messages with stable IDs. Tests cover offline retry, state transitions and local-only notes. Check two phones, media association, reminders and assignment.
- [ ] **R-BETA-REACH · P1 · #8 · 55% · Needs testing** — Use the phone to review feedback by person, topic, state and cohort. Reach a reviewed group in private threads with one current recipient per membership.
  - Filters by ticket type, status and trial. Local membership and group deduplication checks pass. Add semantic links, saved segments, large audience workers and delivery reporting.
- [ ] **R-BETA-TRIAL · P1 · #9 · 61% · Needs testing** — Separate enrollment, experiment consent, stable treatment, actual exposure, completion, pause and rollback.
  - The ticket trial keeps exposure and completion per membership. Optional layout B adds compact rows and quick actions in other tabs. Participants can follow their trial or preview a layout locally. Broader experiment outcome metrics, staged assignments and cross-device validation remain open.
- [ ] **R-BETA-SUPPORT · P0 · #3 · 25% · Needs testing** — Allow non-developer support, researchers and temporary contributors distinct scoped access with revocable grants and safe agent briefs.
  - The pilot has one program owner per host, private notes, manual Lab brief preparation and existing Lab review grants. Separate distributed support roles, approval logs, researcher limits and revocation still need service enforcement.
- [ ] **R-BETA-IMPACT · P2 · #10 · 10% · Needs testing** — Follow a wish from the affected UI moment to a proposed change, eligible rollout, actual retest, private impact history and regression alert.
  - Personal tickets distinguish ready, resolved and reopened. Link release receipts, consented evidence, guided retest, impact and unresolved cohorts next.

## Requirements and public release

Rank 11 · P1 · 9/9 done · 100% complete · 9/9 good or verified

### Living checklist

Rank 1 · P1 · 4/4 done · 100% complete · 4/4 good or verified

- [x] **R101 · P1 · #1 · 100% · Looks good** — Update the requirements tree for every new feature, refinement, correction or change of direction. Retain the original intent and update the evidence as work progresses.
  - Workspace and repository instructions require an update. A generator checks both published views against the source. Future conversations still need to be recorded by the person or agent doing the work.
- [x] **R102 · P1 · #2 · 100% · Verified** — Give every item a completion check, a progress bar and a quality assessment. Show how much is done, what is missing and what needs attention.
  - The browser checks cover independent filters, branch counts, progress bars and evidence on desktop and mobile.
- [x] **R103 · P2 · #3 · 100% · Verified** — Estimate priority for each area, branch and individual request. Allow a ranked view without losing the original structure.
  - At 360 and 1280 pixels, priority order matched all 400 ranked items and preserved their parent branches. Switching back restored the exact tree order. The combined priority and Needs a fix filters matched the current source counts. Priority estimates remain separate from release readiness.
- [x] **R104 · P2 · #4 · 100% · Verified** — Create VISION.md with the future ideas as bullets. Wait for more detail before giving each idea its own heading.
  - The generator checks the original ordered bullets against the backlog. The additional near-future reflection passage follows those bullets verbatim.

### Public preview

Rank 2 · P1 · 5/5 done · 100% complete · 5/5 good or verified

- [x] **R105 · P1 · #2 · 100% · Verified** — Publish the current browser interface to the public Genie-Assistant repository. Keep personal data, credentials and local services out of it.
  - The release uses an explicit file list. The browser smoke test plays demo audio, visits phone views and checks for unexpected connections.
- [x] **R106 · P1 · #3 · 100% · Verified** — Serve the preview at assistant.akeyo.io using GitHub Pages.
  - GitHub Pages serves the docs folder. HTTPS, the HTTP redirect and the live application were checked.
- [x] **R107 · P1 · #4 · 100% · Verified** — Place More next to Appearance on the local and GitHub Pages sites. Give both access to the requirements tree and every public web resource.
  - The library checks cover 81 distinct public destinations, including 16 benchmark reports and 778 synthetic test clips. The public build has a read-only example and no links to the local owner inbox or personal traces.
- [x] **R108 · P1 · #5 · 100% · Verified** — Return from any library asset to the previous list or directly to the same phone screen, including a draft in progress.
  - Chromium checks covered an unsent bilingual draft, list position, Back, Close, Escape, direct links, a design selector and benchmark playback. The controls fit widths from 320 to 1180 pixels.
- [x] **R109 · P1 · #1 · 100% · Looks good** — Keep the repository and GitHub Pages build in sync with the local library.
  - The release checks rebuild the phone, regenerate the tracker and check every published destination and audio reference. GitHub Pages serves the docs directory from main.

## Standalone Composer and shared editing

Rank 5 · P0 · 7/33 done · 85% complete · 14/32 good or verified

### One editor, multiple hosts

Rank 3 · P0 · 2/4 done · 71% complete · 2/3 good or verified

- [x] **R114 · P0 · #1 · 100% · Verified** — Maintain writing behavior in one place. Support improvements made from either the assistant or a standalone app without diverging copies.
  - A build check matches the shared editor in the phone, connected browser, installable web app and Mac bundle. Rebuild installed clients after a source update.
- [x] **R115 · P0 · #2 · 100% · Verified** — Preserve the current assistant and benchmark behavior while extracting the core.
  - The initial extraction retained identical phone output. After adding the launcher, 75 offline checks, six live scenarios and phone navigation checks passed.
- [ ] **R116 · P1 · #3 · 85% · Needs testing** — Use the standalone editor on Mac, Windows, Linux, iPhone, Android and web.
  - Installable web app, offline shell and browser speech adapter passed Chromium checks. Verify physical mobile devices, Windows and Linux. Full Realtime needs the private service.
- [ ] **R117 · P3 · #4 · 0% · Unrated** — Explore which other assistant features should become standalone apps with shared behavior.
  - Choose the next capability after trying Composer. No separate assistant apps were requested by name.

### Mac widget and input integration

Rank 2 · P0 · 1/3 done · 92% complete · 2/3 good or verified

- [x] **R118 · P1 · #3 · 100% · Verified** — Open a borderless floating Mac widget from any app, move it, dictate, edit, and fold it back into the line.
  - AppKit panel and native hotkey built. A synthetic three-turn run through WebKit and the local Realtime service saved three timed clips. Physical microphone testing is still useful.
- [ ] **R119 · P0 · #1 · 85% · Needs testing** — Use the selected text or insert at the caret in other applications while protecting the original target.
  - Verified selection replacement in a separate native test app and safe fallback without a target. Wider app compatibility needs checking. Secure fields and non-writable controls are excluded.
- [ ] **R120 · P1 · #2 · 92% · Looks good** — Keep startup, idle resource use and capture overhead low.
  - The native shell defers WebKit and releases empty panels. A virtual minute now schedules zero timer callbacks while empty, paused or owned by Android, down from 272. An active timer retains its original cadence. Measure physical power and CPU use separately.

### Ongoing delivery

Rank 4 · P0 · 3/3 done · 100% complete · 3/3 good or verified

- [x] **R121 · P1 · #2 · 100% · Looks good** — Push completed Genie changes after every task without requiring another reminder.
  - Recorded in workspace and repository instructions. Verify public assets, exclude private data and confirm the remote revision each time.
- [x] **R190 · P0 · #1 · 100% · Verified** — Deliver the first usable signed phone build immediately. Continue verification and improvements in parallel, then send any follow-up fixes. Prefer regular updates and compatible OTA releases. Use an already authorized paired install for time-sensitive native changes. Have a separate agent coordinate tests while development and signed delivery continue.
  - Signed updates reached Android devices through the update feed and paired installation. Delivery and reported installation are verified separately. Large signed package uploads have a longer timeout after a public delivery stalled. Metadata operations retain their short timeout. The delivery tool retries an archive briefly if it appears in the index before it is downloadable. Checks cover eventual availability, bounded failure and denied access. Transfer itself stays single-shot.
- [x] **R191 · P1 · #3 · 100% · Looks good** — Use parallel agents for medium and large requests, including substantial parts of mixed requests.
  - The workspace instructions record this workflow. Packaging and device identity were independently reviewed in parallel with delivery.

### Web app and iPhone Home Screen beta

Rank 1 · P0 · 1/23 done · 85% complete · 7/23 good or verified

- [ ] **R443 · P0 · #13 · 98% · Verified** — Offer an installable Genie Chat beta on iPhone with Safari instructions for Share, Add to Home Screen and launching the installed app, without the App Store.
  - iOS 26.5 Simulator covered the install guide and welcome. Chrome and WebKit checked 18 configurations including direct Home Screen steps on supported iOS browsers, Safari fallback, enlarged text, embedded browsers, denied clipboard access and offline reopening. Verify installation from a physical phone.
- [ ] **R464 · P0 · #2 · 96% · Needs testing** — Keep installed web apps current without Genie Link. Show available updates on launch and return, and let users repair and reopen without deleting the app, reconnecting accounts or losing local chats.
  - Chrome and WebKit covered both entry points and older clients. Reconnection replaces a stale offer, installation rechecks staged files and concurrent public downloads share one request. Synthetic WhatsApp history, drafts and settings survived repair and offline reopening. Verify an existing Home Screen installation.
- [ ] **R444 · P0 · #3 · 87% · Needs testing** — Match Android on iPhone across features, appearance, interactions and reliability, including the shared inbox, conversation controls, real chats, notes and provider connections.
  - The shared inbox, Calls history, Direct media and message search work in browser checks. Chrome and WebKit covered recovery of drafts, interrupted writes and file delivery. Verify physical iPhone suspension. Live calls, SMS, Meta sync, Google writes, local AI and native Android Direct interoperability remain open.
- [ ] **R445 · P1 · #19 · 91% · Verified** — Let iPhone testers grant only the permissions they need from the installed app, with useful guidance for unavailable or blocked access.
  - A trusted notification tap goes directly to the system prompt. Guidance covers blocked iPhone permissions. Synthetic tests cover denial, offline unsubscribe, closing while media permission is pending and English and Hebrew layouts. Verify the system prompts on an iPhone.
- [ ] **R446 · P0 · #4 · 90% · Needs testing** — Receive opt-in Web Push alerts for new messages on installed iPhones and return to Genie from the notification.
  - An existing notification grant or one system approval now sets up linked WhatsApp alerts, with separate off controls. Test coverage includes direct subscription, denied access and private tags. Agent and live Telegram and Direct alerts retain their own controls. Actual locked-device preview and tap routing still need testing.
- [ ] **R447 · P1 · #20 · 96% · Verified** — Allow iPhone testers to start a private Genie text conversation with one another using only the installed web app.
  - Two browsers exchanged text over the real transport. WebKit and Chrome checked draft isolation, failed saves, retry, discard, offline queues and compatibility with an older text-only peer. Failed writes remain in the current tab only. Test on two physical iPhones. Android uses a separate identity.
- [ ] **R467 · P1 · #17 · 80% · Needs testing** — Match Direct chat interactions on iPhone for sending and reviewing voice notes, sharing photos, video and files with captions, and searching messages and attachments.
  - Two isolated browser profiles exercised both directions over a simulated byte stream. Tests cover file integrity, a synthetic voice player, interrupted delivery, retry, mixed versions, search and clearing stored files. Verify real iPhone capture and media over live relays. Transfers require two updated web clients and support up to 16 MB per file.
- [ ] **R448 · P1 · #21 · 99% · Verified** — Make Genie Chat on the web comfortable on PCs with a live conversation list beside the open chat, proportionate reading and writing areas, and desktop keyboard and pointer controls in both directions.
  - Chrome and WebKit exercised the open desktop thread alongside changing unread counts, message previews and typing indicators. A failed read recovered without replacing a history node, shifting scroll or losing draft focus. Both writing directions and 900–1920 px layouts checked. Verify additional desktop zoom levels.
- [ ] **R449 · P0 · #5 · 97% · Needs testing** — Adapt the web app to phones and tablets in both orientations, keeping sources, dialogs, forms and the composer within reach when the keyboard opens.
  - Chrome and WebKit checked safe areas, rotation, sources, search, archive, welcome and the update banner in Hebrew and English. Welcome targets remain usable at 320 px. Repeated viewport events now defer layout to the existing frame. Chat and caption focus, keyboard dismissal and draft retention passed. Confirm with the keyboard on a physical iPhone.
- [ ] **R450 · P2 · #23 · 95% · Verified** — Show a branded link preview with a clear image, title and short description when sharing the Genie web app on WhatsApp.
  - The root and both older entry pages share the static Open Graph card. Checked the 1200 × 630 JPEG and page metadata size. Confirm final rendering in WhatsApp on a phone.
- [ ] **R451 · P1 · #22 · 98% · Verified** — Use a desktop layout with a search field and conversation list above a horizontal navigation bar, and a full-height conversation with a fixed header and composer beside it.
  - Tested direct chats, personal notes and linked agents in mirrored panes on Chrome and WebKit. Sources and filters expand from search. Direct conversations retain in-memory drafts across resizes. Invitations and account setup still use dialogs. Check with more physical displays.
- [x] **R452 · P0 · #14 · 100% · Verified** — Open Genie Chat at the site root and keep the interactive phone demo at /demo/ with its own data, library and navigation.
  - The root manifest starts at /. Tests checked both offline entry points and verified the previous library link opens the demo requirements view. Native packages still consume the shared phone renderer.
- [ ] **R453 · P0 · #6 · 97% · Needs testing** — Match Android WhatsApp onboarding on iPhone, from the welcome and phone number through code handoff, cancel, retry, approval and return to the inbox.
  - Phone-code approval and entry into a linked inbox were confirmed on iPhone. Chrome and WebKit recovered a previous session on return or lock release without reissuing a pairing request, overriding Skip or disrupting an update. Verify repeat installs and app switching on hardware.
- [ ] **R454 · P0 · #7 · 92% · Needs testing** — Link WhatsApp directly in the installed browser app and keep the session and synced history locally without a computer or hosted companion.
  - A local WebAssembly session reached the iPhone inbox. Simulated resume checks now time out a stalled list, thread or state read independently after eight seconds. A state timeout leaves an upload running. Browser checks cover offline restart and conflicting locks. Verify real suspension and delivery.
- [ ] **R462 · P0 · #8 · 91% · Needs testing** — Restore synced WhatsApp contact names on iPhone, including chats that loaded before names, and combine duplicated histories for the same verified account identity.
  - WebKit and Chrome restored a synthetic OPFS link, combined mapped histories and resolved a late Hebrew name on notification tap. Checks cover search, New chat refresh, group senders, recipient checks, drafts, replies and account isolation. Conflicting drafts stay separate. Verify on a linked iPhone.
- [ ] **R463 · P0 · #9 · 95% · Needs testing** — Notify immediately about new WhatsApp messages on iPhone, including an opt-in route while Genie is closed, without a connected computer.
  - A linked session uses the system grant for direct WhatsApp registration. Synthetic checks cover one tap, existing permission, removal, bounded retry and opt-out. Direct generic push was previously confirmed on iPhone and iOS 26.2 Simulator opened the local database from its push worker. Real locked-screen content is pending.
- [ ] **R465 · P0 · #10 · 95% · Needs testing** — Show the WhatsApp sender and message while the iPhone is locked and Genie is fully closed, without a linked computer. Include group senders, media labels and a choice to hide Lock Screen details.
  - With a verified subscription, previews default on and a saved opt-out wins. Chrome and WebKit checked changes of account or preference during a push. Closed-window WebKit tests retained unread messages, reused repaired modules after eviction and skipped downloads on a busy database. Real locked-screen previews still require verification.
- [ ] **R466 · P0 · #11 · 95% · Needs testing** — Set up WhatsApp alerts and Lock Screen previews by default on linked iPhones using the existing system grant. Minimize required taps, preserve explicit off choices and recover interrupted setup automatically.
  - Web 10 uses a single in-context permission action when necessary and no additional steps if permission exists. Tests exercise hidden previews, independent opt-out, repeated foreground events, permission refusal, retry limits, cancellation and reconnect. Confirm on a physical Home Screen app.
- [ ] **R455 · P0 · #12 · 87% · Needs testing** — Connect Telegram directly on iPhone using WebAssembly with the same account, inbox and chat controls as Android.
  - The Android client runs locally with encrypted storage and a browser lock. Chrome and WebKit ran the real module with simulated authentication, history, incognito, sends, private alerts, notification taps, read and mute races and logout. Verify a signed-in phone, media and recovery. Alerts require an active client.
- [ ] **R456 · P1 · #15 · 10% · Needs a fix** — Support the same personal Instagram and Messenger inboxes on iPhone as on Android, without a computer.
  - The web UI distinguishes explicit external links from synced accounts. Both languages and trusted taps passed. The current native sign-in and transport depend on facilities missing in browsers. External inboxes do not supply Genie history, notifications or replies.
- [ ] **R457 · P1 · #18 · 66% · Needs testing** — Match phone-based Google account access on iPhone for Gmail, Calendar and Drive.
  - On-device read-only Google Identity Services code covers Gmail Inbox and search, primary calendar events and Drive file metadata. Separate temporary grants, dismissal, revocation, Hebrew and English, and the existing Gmail computer option were checked with simulated services. Live consent requires an authorized Web client ID and enabled Google APIs. Verify on physical iPhone.
- [ ] **R458 · P0 · #1 · 55% · Needs a fix** — Offer agent and AI provider connections on iPhone with the same local capabilities as Android.
  - The isolated Linux experiment ran unmodified Codex in WebKit 27.2 with 160 MiB of guest RAM. It returned a signed-out account, models, effort levels and a read-only file. Older WebKit lacked JSPI. Antigravity exited during startup. Secure networking, subscription login and physical iPhone execution remain open. The shipping app uses a paired host.
- [ ] **R459 · P1 · #16 · 35% · Needs a fix** — Identify which native phone connections and device controls are usable from an installed iPhone web app.
  - The browser identifies Android-only SMS and does not offer a false connection. Device control, native calling and access to the phone message store have no equivalent web adapter here. Keep those limits visible in the connection inventory.

## Android and remote device testing

Rank 4 · P0 · 30/93 done · 83% complete · 45/89 good or verified

### Independent build and delivery

Rank 1 · P0 · 4/33 done · 77% complete · 9/30 good or verified

- [ ] **R122 · P1 · #27 · 90% · Looks good** — Build a signed Android APK in seconds independently of tests and checks.
  - Build 37 ran independently of checks. Packaging and signing took 59 seconds. The full workflow including the parallel native builds took 106 seconds.
- [ ] **R123 · P0 · #2 · 99% · Needs testing** — Run checks in parallel and use their findings to improve subsequent builds.
  - Automatic promotion now requires all six Android jobs for the exact push, rechecked by attempt before publishing. Thirty offline policy and publisher tests pass, including a retry during upload. The lab installs its helper before measuring onboarding. Confirm the new gate on a hosted release.
- [ ] **R124 · P1 · #21 · 95% · Needs testing** — Send the exact CI APK via apk2phone and install it on the requested device.
  - The two test devices last reported builds 184 and 156. Build 186 is available through the signed QA channel. Delivery does not establish installation or the active UI revision. Verify each separately. Host 156 needs a one-time APK update. Host 184 supports a signed interface update. Its active UI version still needs confirmation.
- [x] **R297 · P1 · #29 · 100% · Verified** — Deliver each tested phone update directly and as a forwardable APK to the owner on WhatsApp for multi-device testing.
  - Build 186 from run 50581363848 passed signing checks. WhatsApp confirmed document delivery. The published ARM64 checksum matches the delivered file. Android lab run 50581577517 verified the package and published a signed UI update. Check installation separately.
- [x] **R189 · P1 · #30 · 100% · Verified** — Reduce Android download size with a directly installable compressed phone APK while keeping all features.
  - The phone verified the 18,655,422-byte signed ARM64 APK. It is 72.3% smaller than build 36. The universal APK is 61,697,335 bytes. All 28 shared payload files matched by SHA-256, with only 12 libraries for other CPUs omitted.
- [x] **R260 · P1 · #31 · 100% · Verified** — Keep local storage lean. Use hosted builds and automatically clear phone transfer copies, test frames and superseded build outputs.
  - Temporary phone staging passed success, failure, signature rejection, concurrent transfer and explicit retention tests. Local generated APKs, obsolete fixtures and project-specific Go archives were cleared. Hosted artifacts remain available during their retention period.
- [ ] **R308 · P0 · #1 · 96% · Needs a fix** — Check for Android updates by default on mobile data and Wi-Fi every minute while active and periodically in the background. Offer the exact release in a small top banner and wait for a tap before transferring or installing.
  - Foreground and scheduled checks fetch only metadata. The welcome screen and Releases work before pairing. Check now respects opt-out. Tests cover persisted offers, offline restart, stale releases, cancellation and permission return. Lab 50826526465 verified APK 220 waited for a tap on cellular, checked 223 against the public digest and reached Android approval without installing. Public package signatures verified for 243 and 244. During a rapid channel change anonymous checks briefly saw the previous feed. Recheck physical banner visibility and timing in focused idle, busy and search states. Verify approval and return on physical phones.
- [ ] **R391 · P1 · #28 · 99% · Verified** — Show a compact, cheerful update banner in the inbox, a browsable release history, and a one-time summary of changes after the new version becomes active. Align Search and the update banner to both edges of the Main source row. Keep inbox Search borderless at rest and during input, with a visible focus indicator.
  - The inbox banner and Search share the Main row inset. Android fixtures check the borderless field and focus icon in both directions. English and Hebrew Android fixtures verified both edges at widths of 320, 390 and 430, including install and retry states. Signed emulators covered Android activation. Chrome and WebKit covered a welcome screen update, stale downloads, two windows, offline restarts and one-time notes. Verify the first launch after updating physical devices.
- [ ] **R309 · P0 · #3 · 97% · Needs testing** — Automatically distribute compatible shared UI changes over the air to all Genie clients by default with minimal interruption.
  - Lab 50823753848 published the signed 1,017,848-byte UI for Android 223 and both APKs. Unpaired guests upgraded from 219 to UI 220 and from 222 to UI 223 over cellular. Offline tests cover signature, host mismatch, truncation, crash recovery and timing around drafts, actions and setup. Verify interrupted updates on physical phones and distribution to native desktop clients.
- [x] **R441 · P0 · #20 · 100% · Verified** — Publish signed OTA and full APK updates once for all Android QA clients. Allow discovery and download without an account, a Genie Link pairing or an online owner system.
  - Lab 50823753848 published release 223. Android’s public transport fetched and verified the signed UI, ARM64 and universal APKs without credentials. Unpaired cellular guests verified both update paths in runs 50826526465 and 50826801061. The owner command reports the actual channel version. Offline tests cover partial publication, retries, stale manifests and cleanup failures.
- [ ] **R-DEV-UPDATES · P0 · #4 · 88% · Needs testing** — Keep tap-to-update and release notes for regular users. In development mode, automatically check, download and apply compatible updates when idle, show progress and confirm the active version. In development, promptly open Android review for verified APKs even when another app is foreground, where the OS permits. Preserve system approval, avoid repeated prompts after cancellation and resume development after replacement.
  - Native compilation and updater contract checks passed for regular and development modes, cancellation, APK review, background requests and OTA activation. Verify real Android review and return with an active developer share. Android may restrict opening over another app.
- [ ] **R-DEV-ROUTING · P0 · #5 · 89% · Needs testing** — Automatically use only the selected physical Android phone for device testing during development. When development is explicitly off, allow an asynchronous server comparison. Changing modes must not require a developer command. Results are diagnostic and must never gate feature work or distribution. Keep signature and package integrity checks.
  - Build 270 reached the signed feed with the hosted device job skipped. The local observer selected a physical phone with active development sharing. Eleven routing tests cover fallback selection, timeout, reconnect and cancellation. Check a full mode change with an updated phone and companion.
- [ ] **R-DEV-LIVE-SESSION · P0 · #6 · 70% · Needs testing** — Start a separate on-phone Live 1.2 voice session by explicit choice during developer sharing. Validate the model, keep normal Jerry sessions independent, end voice on interruption and consider optional use without computer sharing. Explain the phone and development agent roles in spoken replies. After voice acceptance, combine development start and stop while protecting microphone consent. Use the same automatic model selection and native media playback as Jerry for the first combined trial. Show an actual model only when reported. For the development tools trial, request Live 1.1 explicitly using the proven bridge configuration.
  - The initial automatic model trial produced audible playback. A focused protocol check now verifies the Live 1.1 request and separate instructions for the speaker and tool executor. Verify the reported model and actions on the updated phone.
- [ ] **R-DEV-LIVE-CAPTIONS · P0 · #17 · 95% · Looks good** — Stream partial and final user dictation during development calls, preserving Hebrew and English and clearing it on exit. Show the assistant reply as it streams on a separate labeled line beside the latest user speech. Keep both visible between turns.
  - Both speakers were visible on a real phone with distinct lines. RTL, interruption cleanup and missing model metadata passed synthetic checks. Verify long-call continuity.
- [ ] **R-DEV-DIRECT-CAPTIONS · P0 · #18 · 95% · Looks good** — Stream partial and final user speech directly to the paired developer during explicit development Live without requiring a model delegation. Separate previews and receipts from agent actions. Reply through phone banners and keep the original voice channel available. Forward Live replies to the developer in real time separately from user speech so screenshots are unnecessary.
  - Independent bilateral captions and genuine typed requests arrived on a development phone. After one busy preflight the relay removed a redundant read. Verify repeated timing and link recovery on device.
- [ ] **R-DEV-LIVE-VIDEO · P1 · #22 · 15% · Needs testing** — Offer explicit, revocable, app-only visual input to the live model during development. Never conflate paired viewing with model access.
  - A separate capability and consent boundary are present. The current Codex voice transport has no supported frame input. No frames are submitted to the model.
- [ ] **R-DEV-LIVE-TOOL · P0 · #7 · 75% · Needs testing** — Prove a live model can invoke a local emoji display tool during speech, separately from delegated actions. Support explicit display of text and ending the current Live session. Indicate real tool execution separately from model claims.
  - Development uses an ephemeral isolated catalog of five direct functions. Only a confirmed isolated host may perform tool calls. Missing isolation, legacy voice, exact session, malformed tool and replay checks passed. Verify tools on a real account, independent of a returned Lab symbol.
- [ ] **R-DEV-LIVE-LAB · P0 · #8 · 90% · Needs testing** — Delegate a requested emoji via Genie Link to the active development harness. Require a distinct agent reply to update a second indicator and measure both paths. Show the agent action only after a matching return. Include it in explicit Live start without a second checkbox. Have the original voice acknowledge the result returned by the paired agent. Show each regular Live delegation as a native event, distinguishing local acceptance, actual Lab receipt and reply. Keep Lab delivery independent of local tool errors. Show deliberate single-symbol replies to a typed task with distinct attribution.
  - Multiple genuine Live requests reached the paired operator. Matching answers returned to the phone and were reflected in the voice transcript. Local executor errors had contradicted delivery. Paired reply routing and separate agent symbols passed synthetic checks. Verify spoken status and independent local and remote cards on the phone.
- [ ] **R-DEV-LIVE-CONTEXT · P1 · #23 · 65% · Needs testing** — Support scoped real-time delegation of relevant transcript excerpts and later optional audio with separate consent. Forward explicit delegated requests to the active developer and return a short spoken and written response.
  - A dedicated action carries up to 400 characters and a single reply up to 160 for 45 seconds. It does not read the ambient transcript. Live testing and optional audio remain open.
- [ ] **R-DEV-LIVE-VISUAL · P2 · #32 · 0% · Unrated** — After owner acceptance of both proofs, support visual-only live changes without a remote development agent.
  - Deferred for owner acceptance. No editing authorization is implied by a tool test.
- [ ] **R-DEV-LIVE-ROUTE · P2 · #33 · 0% · Unrated** — Classify visual requests separately from feature development, then optionally route development to the authorized on-device Codex harness.
  - Deferred until visual editing is accepted. No implicit tool or workspace permission.
- [ ] **R-DEV-TIMING · P0 · #9 · 80% · Needs testing** — Make agent development a real-time, continuously improving loop on the actual target. Measure every iteration and the full path to a working feature, visualize overlapping work and delays, and reduce avoidable human steering without sacrificing quality or consent.
  - The development timeline shows overlapping build, check and publication jobs, application signing and verification as distinct durations, and local measurements of phone actions. The first timing artifact had all 17 stages. Parallel compression reduced packaging in one measured comparison, while overall build duration stayed flat. Check equivalent end-to-end samples and retain the serial fallback. Verify an end-to-end early update and compare equivalent cohorts before claiming speedups. The new build prepares APK inputs alongside native clients and checks all client artifacts before signing. Hosted comparison pending.
- [ ] **R-DEV-STAGES · P1 · #24 · 85% · Needs testing** — Label releases by development, QA, beta readiness, stable or experiment. Support an optional non-identifying experiment cohort. Never infer readiness from a successful build.
  - Release history includes distinct localized stages, optional anonymous experiment cohorts and reviewed overrides per build. New queued notes start as development. Shape, invalid cohort and queue checks passed. Verify actual presentation on the upgraded phone. Tags do not allocate audiences.
- [ ] **R-DEV-EARLY · P0 · #10 · 90% · Needs testing** — Offer signed APKs to development phones as soon as the build is verified, independently of ordinary release checks. Require development mode and automatic updates. Preserve release controls, Android approval and normal QA and direct updates.
  - Builds 276 and 277 and their interfaces were confirmed twice on an eligible phone before regular checks finished. Sharing resumed. Verify opt-out. Early promotion is confined to signed development APKs.
- [ ] **R-DEV-CALL-UPDATES · P0 · #11 · 80% · Needs testing** — Discover and show signed development updates during active voice, calls and sharing. Prepare the download in advance and preserve the conversation until installation is safe. Let development Live yield automatically to an eligible update while protecting ordinary calls.
  - Synthetic APK and OTA transfers work during development Live. Busy calls allow cache-only work and notices. Verify the live transition and return on hardware.
- [ ] **R-DEV-AWAKE · P1 · #25 · 90% · Needs testing** — Keep the display awake while Genie is in focus in development mode. Restore normal timeout behavior when focus is lost, Genie is paused or development ends. Preserve manual screen lock and independent media controls.
  - The app view owns the request independently of system settings and other windows. Controller checks cover opt-in, pause, delayed focus, resume, replacement and opt-out. The release switch explains the behavior in English and Hebrew. Verify idle timeout and manual lock on a physical phone.
- [ ] **R-PARALLEL-DELIVERY · P0 · #19 · 92% · Verified** — Let agents develop and submit reviewed changes independently. Batch compatible updates in one release, regenerate shared artifacts, preserve each task and route actual conflicts back to their authors without blocking unrelated work.
  - Three concurrent submissions, including two independent edits of the same tracker, produced one confirmed remote commit (c6d8ec9). Tests cover detached workers, interrupted pushes, branch races, conflicting decisions, invalid inputs and recovery. Check Android release grouping under competing manual build dispatches and review semantic interactions on the real target.
- [ ] **R-DIRECT-UPDATES · P0 · #12 · 82% · Needs testing** — Offer signed Android packages to one opted-in installation or a chosen group through Genie Updates without a companion or a linked computer. Support prompt native delivery on the regular and targeted channels without transferring an APK through the voice link. Distinguish an offered version from the installed binary and healthy UI.
  - Signed package manifests bind both APKs and the UI to the exact commit, version, run and attempt for ordinary and targeted offers. Direct package mismatch and audience checks passed. Verify a targeted offer and automatic discovery on physical devices.
- [ ] **R-RELEASE-CONTROL · P0 · #13 · 64% · Needs testing** — Allow authorized operators to freeze, cancel or stage a hidden update for a timed reveal, select stable progressive or A/B cohorts, and restore a working baseline on affected installations.
  - Signed release policy, staged visibility, freeze, withdrawal, stable rollout buckets and return to the bundled UI are integrated. Native recovery still requires a signed forward build. Check publication, adoption, offline recovery and resumed rollout on real devices.
- [ ] **R-DEV-BULLETIN · P0 · #14 · 75% · Needs testing** — Let a paired developer show a temporary plain-text progress banner on the foreground phone during active sharing.
  - Only an active lease can receive one bounded notice at a time. Dismiss or expire locally. Verify real phone receipt.
- [ ] **R-DEV-LAB-TALK · P0 · #15 · 85% · Needs testing** — Let the paired developer send a short spoken update during authorized development sharing even if the voice session or its delegation fails. Label the source, allow stop and opt-out, preserve media volume and active calls. Allow a clearly labeled spoken update through Live after an acknowledged user caption even without delegation.
  - Foreground player and paired relay are installed. Stop, mute, call protection, session expiry and replay passed offline. Direct Live readout requires a recent acknowledged user final and expires after one reply. Verify audio identity, playback, and quiet-Live recovery on the real device.
- [ ] **R-DEV-FLAGS · P0 · #16 · 50% · Needs testing** — Detect errors, failed starts, repeated open and close cycles and interruptions across features. Filter by focus and suppress noise. Notify and address relevant failures immediately.
  - Live now exposes bounded start, refusal, connection and response signals. Generalized event correlation and verified recovery remain open.
- [ ] **R-DEV-LIVE-CALLBACK · P1 · #26 · 0% · Unrated** — Offer an incoming Lab voice invitation to the paired development phone. Warm non-recording resources in the background and open directly into development Live on answer. Keep decline, expiry and opt-out immediate and do not start capture before answer.
  - Planned after the interactive handoff and local action loop. Verify notification delivery, answer, decline, expiry, call conflicts and background restrictions on the phone.

### Android digital assistant

Rank 5 · P1 · 1/2 done · 93% complete · 1/2 good or verified

- [x] **R125 · P1 · #2 · 100% · Verified** — Install the signed build on a GitHub Android runner. Prove normal digital assistant selection, unchanged Home and visible magic line.
  - Run 50557365992 installed build 170, confirmed assistant selection, Home preservation and the Magic Line. One attempt found the launcher during setup and another lost the emulator. The third passed with system Back and no launcher re-entry. A later emulator remained in the system chooser after the role changed. The lab now refreshes tap coordinates after evidence capture, avoids selecting a checked role again and waits for both settings to agree. All 149 offline lab tests passed. Verify on the next hosted run.
- [ ] **R126 · P1 · #1 · 86% · Needs testing** — Use the shared magic line, widgets and voice capabilities on Android with behavior matching the existing assistant.
  - The runner checked a system Assist gesture and 15 frames in both directions. A live synthetic voice request on the packaged UI opened a three-minute timer and generated a spoken reply. Full physical microphone and speaker validation remains.

### Genie Link

Rank 3 · P0 · 3/5 done · 95% complete · 3/5 good or verified

- [x] **R127 · P1 · #5 · 100% · Verified** — Switch from the local or Pages phone preview to interactive Android through an authenticated P2P connection.
  - Connected from the local site and GitHub Pages to the same Android guest over Iroh. Verified remote touches, Home, a private reconnect, returned sound and removal of the invite fragment.
- [ ] **R128 · P0 · #1 · 88% · Needs testing** — Stream both audio directions to the guest with measured quality and latency.
  - Android passed 15 simultaneous test frames. A Pages request for a three-minute timer opened it on the device and returned 5.25 seconds of reply PCM. Heartbeat latency varied with traffic. This does not verify physical audio or loss-free operation on all networks.
- [ ] **R129 · P1 · #4 · 85% · Needs testing** — Detect faults automatically, report useful diagnostics through Genie Link and propose corrective steps.
  - Nine automated lab tests cover pinning, bounds, early speech, mic gating, frame deltas and diagnostics. Live health messages detected slow frame rates. Suggestions and CI summaries run during tests. Continuous monitoring outside sessions is not configured.
- [x] **R198 · P0 · #2 · 100% · Looks good** — Restore the trusted debug link on update and show which build is actually running, when Android installed it and when the computer saw it.
  - A real upgrade reconnected. The paired QA console now shows the active, healthy Chat UI separately from the installed APK while timing is enabled. Synthetic tests cover paused and disconnected clients. Verify on the next companion launch.
- [x] **R199 · P0 · #3 · 100% · Verified** — Keep a private activity history for debugging without recording screen contents, messages, codes, keys or audio.
  - A physical handset reported upgrade, app focus and screen transitions. The private receiver validates named actions and failures only. Tests cover duplicate reports, reconnects, timing opt-out, re-pair and the 500-row, seven-day limit. Uninstrumented behavior has no content capture fallback.

### Personal phone setup

Rank 2 · P0 · 22/44 done · 91% complete · 26/43 good or verified

- [x] **R130 · P0 · #19 · 100% · Verified** — Keep the existing Chat welcome and WhatsApp onboarding first. Make assistant activation and pairing optional in Settings. Preserve Android Home.
  - Replaces the assistant-first welcome. Android 14 lab 50341109627 opened Continue with WhatsApp, reached assistant setup from the gear and selected the assistant while preserving the default Home app.
- [x] **R131 · P1 · #36 · 100% · Verified** — Open Genie Link from Android Settings. Let the phone generate an invitation the owner can copy or share with a trusted agent for pairing and optional live troubleshooting.
  - Android 14 run 49951991445 rotated the phone code, exercised Copy and Share, returned to the same invitation and verified the Keystore challenge over Iroh. A separate owner pairing also succeeded.
- [x] **R132 · P0 · #18 · 100% · Looks good** — Provision a dedicated APIPlan app key over Genie Link for independent Realtime 2.1 voice on Android.
  - The approved handset stored a dedicated APIPlan credential in its encrypted bundle. The independent Realtime call path still needs a spoken check from the new overlay.
- [ ] **R133 · P1 · #32 · 0% · Unrated** — Replace Genie Link provisioning with real account sign-in for Android voice access.
  - Deferred. Genie Link remains optional for support after sign-in is available.
- [x] **R134 · P0 · #20 · 100% · Verified** — Keep a tappable, draggable magic line above the existing Android launcher when Genie is the default assistant.
  - Detected and tapped the real Home overlay on Android 14. The default position overlaps the lower edge of icons on the test launcher. Drag to reposition. Home only needs usage access. All apps skips that permission.
- [ ] **R135 · P0 · #2 · 91% · Needs testing** — Keep Genie Link paired across app backgrounding, process restarts, sleep and network changes without a new invitation.
  - A dedicated link service preserves pairing independently of the assistant role. Offline startup, pause, unlink and overlapping windows passed. In a rapid network handoff with deliberately delayed shutdown, only one listener remained active. Verify sleep, roaming and restart on physical phones.
- [ ] **R296 · P0 · #3 · 95% · Needs testing** — After pairing on QA or beta builds, keep Genie Link available in the background and share screen timing by default. Preserve Pause, Unlink and explicit opt-outs.
  - The background opt-out now detaches the network callback and listener after the last Genie surface closes. Offline tests cover the stop action and restoration of paired defaults, explicit opt-out and pause. Timing remains independently configurable. Confirm after reboot and extended idle.
- [x] **R136 · P1 · #35 · 100% · Looks good** — Show connection health, allow pausing or resuming the link, and keep diagnostic sharing optional and time limited.
  - The optional 15-minute assistant health report still expires independently. QA version reporting and the separate Screen timing setting are tracked under R198–R200. Pause and unlink remain available.
- [x] **R137 · P0 · #21 · 100% · Verified** — Make Android’s assistant callback host an in-place voice conversation. Keep the current screen visible and never open the setup app for a tap or system gesture.
  - Run 49951991445 verified a windowless voice callback, the shared overlay, unchanged launcher and gesture invocation. System gestures without overlay access retain a transparent system window.
- [x] **R138 · P1 · #37 · 100% · Verified** — Choose Android assistant by default or a direct overlay when tapping the line. Preserve the system gesture in both modes.
  - Run 49951991445 verified assistant activation, direct activation, direct dismissal and Android’s system gesture while Direct was selected. Build 186 passed direct dismissal, the system gesture and returns from chat, widget and voice on the third lab guest. Two earlier emulator processes crashed during the overlay stage.
- [x] **R139 · P0 · #22 · 100% · Verified** — Show waves first and reveal only requested widgets and their follow-up interactions over the current task.
  - On Android 14 the launcher remained visible during duplex synthetic audio and under a three-minute timer. The packaged UI test folded the card and dismissed the session. Other widgets share this renderer.
- [x] **R140 · P0 · #23 · 100% · Verified** — Keep the magic line at its saved height and proportions when Android Assist starts. Leave the navigation and Home gesture area untouched, as in Direct mode.
  - Build 14 cleared the navigation strip. Build 17 also anchors activation to the same screen pixel. In Android 14 run 50002217518 both ends of the painted line were centered at y = 977 on Home, Android Assist, Direct and return. Three browser sizes passed the dragged-height check.
- [x] **R141 · P0 · #24 · 100% · Verified** — Draw every Android assistant surface to both screen edges. Leave system gestures available and keep interactive controls clear of the status area and camera cutout.
  - Android 14 run 49955911446 measured the entire 540 × 1170 display for the timer and chat. Direct and assistant listening kept the original navigation area unchanged. The activity and permission fallback share the same edge handling.
- [x] **R142 · P1 · #38 · 100% · Verified** — Match the website’s frosted chat backdrop across the inbox, conversations, contact views and all dock tabs. No sharp launcher icons or labels should show through.
  - Compared the site and packaged chat at the same dimensions. Both use the web artwork, 31 px blur, saturation and glass gradients. The Android 14 inbox showed no launcher labels. Outside chat the launcher stays visible around floating widgets.
- [x] **R143 · P0 · #25 · 100% · Verified** — Move the composer and magic line together with the keyboard. Keep avatars, text, images and controls at their original proportions, let message history scroll, then restore the layout.
  - Android 14 run 50172106099 restored the native keyboard layout. History contracted from 632 to 400 CSS pixels, retained its bottom anchor and left the composer visible. Mean pixel difference dropped from 44.55 on build 32 to 2.18 on build 33. Original visual thresholds passed.
- [x] **R144 · P1 · #39 · 100% · Verified** — Apply the same keyboard and safe-area rules to widgets, search, dock pages, alerts, settings and the Compose sheet. Keep inputs reachable and let long content scroll.
  - The packaged UI checks covered search, Compose and ten expanded widget types on three portrait sizes. A tall keyboard clipped Save on a 360 × 760 timer. Build 16 constrains the inner editor scroll area, and the repeated test passes. Device-specific keyboard layouts still need hands-on review.
- [x] **R319 · P1 · #40 · 100% · Verified** — Hide the dock during inbox search. Keep the whole Magic Line wave and touch area above the keyboard, with the usual list fade above it. Restore the dock after Back without moving the chat composer.
  - Wave clearance supersedes exact edge placement. Android 14 lab 50410204776 caught 430 ms of stale dock targets. Build 144 lab 50411528206 saw no mismatched samples on open or Back, with 32 units of wave clearance and 21 to the list. Three viewport tests passed. Check animation smoothness on physical devices. Lab 50575198282 also passed search open and dock restoration on Back.
- [ ] **R145 · P0 · #4 · 92% · Needs testing** — Keep the line continuously visible through activation, cancellation and return to Home. Preserve deliberate drag positioning.
  - The call strip stays at its own physical coordinates during paired panel changes. Matching fades transfer to idle on cancellation. Check for a brightness pulse on a handset.
- [x] **R146 · P0 · #26 · 100% · Verified** — Prevent the assistant from hearing its own speaker at normal volume and starting or interrupting a turn on its own.
  - The owner confirmed working speaker echo cancellation on the physical phone with build 17. Native capture, playback and cutoff passed in Android 14 run 50002217518. Build 18 keeps the same audio path for draft readback.
- [ ] **R147 · P0 · #5 · 95% · Needs testing** — Keep genuine spoken interruptions working through the speaker and preserve simultaneous speech and wave activity.
  - The microphone stays live during output. Run 50002218335 verified the paired bridge with simultaneous meters, cancellation, a new turn and overlapping demo voices. The Android 14 audio probe confirmed playback stopped while capture continued. Test a spoken interruption at normal volume on the physical phone.
- [x] **R148 · P0 · #6 · 100% · Needs testing** — Start Smart Dictation inside a paired Android conversation from the chat menu or a voice handoff. Stream, revise and read the draft, preserve manual changes and finish without sending.
  - Build 18 restores the missing editor connection. Packaged UI tests passed the former timeout, marked previews, readback, a typing race, Finish and restart. Four live synthetic APIPlan cases passed through the Android turn adapter in Hebrew and English. An end-to-end check with the physical phone is pending.
- [x] **R149 · P1 · #41 · 100% · Verified** — Run one portable Magic Line core on Android and the web, including the compact Composer on desktop.
  - Build 26 includes four Android ABIs. Android 14 exercised the packaged renderer. Native C and WebAssembly agreed within 0.001 across 33 line frames and 459 picker samples. Web and desktop Composer were rebuilt from this module.
- [ ] **R150 · P0 · #7 · 95% · Needs testing** — Start a paired Android conversation directly in a native overlay, without booting a browser or opening the app.
  - A paired call starts on the C renderer. The shared panel layout prepares after activation, in parallel with the first spoken request. No app activity opens for panel rendering.
- [ ] **R151 · P0 · #8 · 95% · Needs testing** — Carry a live conversation and both wave phases into chat, widgets or Smart Dictation without restarting the request.
  - Android 14 lab 50160837208 kept the call surface mounted through the first tool. Native input and output envelopes progressed. A real handset check is still needed under network load.
- [ ] **R152 · P0 · #9 · 76% · Needs testing** — Make the whole app feel native while preserving pixels, features and interaction behavior across platforms.
  - The native voice strip now owns a separate surface. Android draws the interactive chat and widget layers. Layout, material effects and several transitions still use WebView.
- [ ] **R153 · P2 · #44 · 15% · Needs testing** — Use the same core in a future native iPhone host.
  - The core exposes a portable C API. The iPhone host, audio integration and on-device checks remain future work.
- [ ] **R154 · P0 · #15 · 92% · Looks good** — Use native controls and scrolling for the chat inbox, conversation history, message entry and search.
  - Android retains unchanged conversation layers as edits arrive. With 115 extra messages, 30 edits sent 96% fewer serialized bytes than full updates at three viewport sizes. One history refresh occurred when the draft wrapped. Rich audio, previews and secondary overlays retain shared presentation. Device frame rates remain unmeasured. In a synthetic 120-post room, 10 hidden inbox changes dropped from 7240 geometry reads and 2420 text range reads to zero. Visible edits and resume still repaint. Deep plain-text windows check the native drawing budget before measuring their glyphs. Shared rows remain interactive and small rooms resume native drawing. Five name refinements across 200 conversations fell from 1,000 replacements and 3,495 text measurements to zero. Narrowing, widening and clearing search retained the expected results. On unchanged feed and agent refreshes all 96 synthetic rows remained mounted in both directions, up from zero. Changing two previews replaced only those two rows.
- [ ] **R155 · P0 · #10 · 86% · Needs testing** — Give compact and expanded widgets native controls, including clock wheels and editable fields.
  - Build 28 lab 50144590941 verified native wheel movement, scroll, typing and one-tap dismissal. Labels move with the material until the final frame. Test repeated openings on a physical device.
- [ ] **R156 · P0 · #1 · 74% · Needs a fix** — Continuously check chat and widget visual parity across platforms and catch layout drift before shipping.
  - Android 14 lab 50160837208 compared compact and expanded timers and alarms, inbox, chat and keyboard in build 31. Seven passed tolerance and 0 matched every pixel within the bounds. Largest mean channel difference 5.2706 in timer. More device families still need checks. Packaged touch checks verify separate hit targets during chat resize across five widths from 320 to 526 px in both directions. These layout checks do not measure pixel parity. In lab 50581577517 the first two runs ended with emulator process exit 139 during the overlay checks. Future lab reports flag that host crash separately from pending UI checks. All 166 offline lab tests passed. WebView 113 also logged a line 5 warning on 184 through 186. Its impact remains unconfirmed.
- [x] **R157 · P0 · #27 · 100% · Verified** — Press Home once to fold all open Genie overlays back into the Magic Line at its saved height. Dismiss the keyboard, end live capture and keep unsent text. Back still steps through the UI.
  - Android 14 lab 50160837208 pressed Home during a voice call, an expanded timer and chat with the keyboard open. All 15 visibility samples passed. Each returned frame matched the Home reference within the measured area. Physical high-speed capture remains useful.
- [ ] **R158 · P1 · #33 · 98% · Looks good** — Show and hide the resting line promptly when entering or leaving Home, including gesture navigation.
  - Quick Home-only hide and return confirmed on a phone. Broader manufacturer and gesture coverage remains open.
- [ ] **R159 · P0 · #16 · 96% · Looks good** — Capture first words from the initial press through connection setup. Preserve order and discard cancelled touches.
  - A permission-checked, in-memory audio buffer keeps the initial speech until both tap and session are confirmed. Synthetic delays up to 21 seconds retained frame order. Cancelled or expired presses discard the audio. Measure physical microphone startup separately.
- [ ] **R160 · P1 · #30 · 89% · Needs testing** — Open the first conversation as smoothly as later ones after a fresh install. Avoid partial text, imagery or placeholder screens.
  - The panel, bundled avatars and fonts prepare during the first request. A visual-state callback gates the first panel. Cold hardware frame times remain unmeasured.
- [ ] **R161 · P1 · #31 · 92% · Needs testing** — Keep the line out of the status area when opening a card, calendar or chat for the first time.
  - Paired sessions use a fixed call strip and independently placed full panel. A clear-frame barrier guards single-window fallback. Verify on both activation paths.
- [ ] **R169 · P0 · #11 · 96% · Needs testing** — Keep the Magic Line moving independently while loading chat, thinking, or opening and resizing widgets.
  - Android 14 lab 50160837208 counted 50 independent surface frames between the sample before the tool request and the sample after the card settled. This does not measure frame pacing. Verify on a physical phone under load.
- [x] **R170 · P1 · #42 · 100% · Verified** — Open a single Genie Chat app and reuse its Recents task for Chat and assistant setup.
  - The first-run transition failed twice in lab 50567582231. Lab 50568587102 passed after separating boot from cold launch. Build 179 stores only the unpaired settings page number through recreation. Android 14 lab 50570023768 verified a single launcher, 14 samples without a white band, two display recreations preserving Assistant settings and the app process, explicit role selection, voice service and Back to Chat. Older hosts and direct intents passed synthetic tests. Build 181 lab 50571574691 repeated the flow with 13 clean launch samples. Check physical first boot.
- [x] **R172 · P0 · #28 · 100% · Verified** — Keep Genie Chat dedicated to messaging. Show both compact and expanded tools in a separate transient assistant window and leave no widgets in chat when switching tasks.
  - Android 14 lab 50341109627 opened an independent Quick actions window, left the task and saw Chat alone on return. Packaged checks covered draft retention, settings, a compact alarm and expanded tools.
- [x] **R173 · P1 · #43 · 100% · Verified** — Keep existing Genie Chat pins usable and retire the separate shortcut request and retry menu.
  - The earlier automatic placement prompt is superseded. Old Chat pins target the retained activity. Android 14 lab 50341109627 found no duplicate shortcut on a clean installation. Upgraded Home screen layouts depend on the launcher.
- [ ] **R200 · P1 · #34 · 96% · Looks good** — Trace setup and onboarding screen by screen, including time spent, returns, failures and later chat and widget use.
  - Live foreground visits and repeat navigation were observed. An isolated Android timing check excluded 19 seconds outside the app. Packaged tests cover onboarding, consent and interrupted assistant selection. Full setup timing on a new beta device remains to verify.
- [ ] **R201 · P0 · #12 · 81% · Needs testing** — Prepare beta journey analysis for onboarding and later product flows. Make screen timing automatic for paired test devices with clear notice and an off switch. Give the paired developer direct, content-free launch and call diagnostics so failures can be detected without a tester manually reporting each step. Preserve pause and opt-out. During active QA monitoring, promptly alert the owner to an observed failure before beginning the repair. Distinguish a received signal from sound confirmed at the speaker. Diagnose interruptions, silence and recovery promptly without recording words or media. Offer a live, content-free development feed with prompt crash and error alerts for an authorized device.
  - On-device UI replacement and restoration each produced three script errors. The renderer now pauses viewport updates and waits for a healthy page before sending resume events. Confirm resolution with the live diagnostic categories and line numbers.
- [ ] **R-DEVICE-LOOP · P0 · #13 · 80% · Needs testing** — Develop and verify directly on the selected real device. Give the paired developer a live view, reversible actions, error alerts and rapid signed UI previews. Include selectively shared original voice, microphone and eligible device audio by default during explicit developer sharing. Allow individual sources to stop. Measure the complete path from detection to verified recovery, target a hundredfold speedup and keep improvements only when quality holds. Allow an explicit close of the current Jerry window during sharing. Verify each offered action from fresh observations on the same device. Improve both individual iterations and the whole path to working functionality. Remember signed preview selection and explicit Start per pairing independently of the active connection. Replace the time-limited update-only handoff for new opt-ins with automatic return after interruptions, lock, disconnection, process restart or verified updates while development remains enabled. Share only while Genie is focused and unlocked. Respect Android permissions. Explicit Stop, revocation or disabling development prevents automatic resumption.
  - A live phone confirmed a paired close and an idle inbox. Build 273 and its UI were confirmed on a physical device, followed by verified menu open and close actions. Old versions treated focus loss as Stop. New starts remember selected sources and resume on a fresh connection. Legacy sessions keep their original expiry. Local choice checks cover revoked and mismatched pairings. Verify physical lock, reconnect, APK and OTA return, signed preview selection and durable Stop. Other apps’ playback still needs fresh system approval.
- [ ] **R-DEV-WINDOW · P0 · #14 · 74% · Needs testing** — Let the paired developer follow the visible Genie window and selected app audio with a separate foreground mode based on Shake reporting, without system screen projection. Keep the layout-only option. Make sharing visible, reversible and safe around sensitive views.
  - An explicit window selection shares bounded in-memory frames with the paired viewer. Source checks cover lock, lost focus, opt-out, timeouts, private views and stale callbacks. Selected microphone and Jerry audio are supported. Verify screen and audio together on the physical phone. Other in-app media sources and additional approved screens still need coverage.
- [x] **R299 · P0 · #29 · 100% · Verified** — Put the previous Genie controls in Settings → Genie Assistant, reachable before and after linking. Retain Genie Link, Magic line, voice, widgets, background services and Android defaults.
  - Android 14 lab 50341109627 exercised both settings routes, system assistant selection, both Magic line modes, temporary widgets and Genie Link. Packaged tests cover starting and stopping voice and Back. Fixed sideways scrolling and checked five screen sizes.
- [ ] **R300 · P0 · #17 · 98% · Looks good** — Prevent a white band or the wrong page appearing during the first frames of Chat startup.
  - The dark launch theme and native cover wait for the Chat layout and a committed WebView frame. Android 14 lab 50341109627 opened the Chat welcome with no white band in 10 cold-start samples. Sampling can miss one frame. Confirm on the affected handset. Build 170 also passed 11 cold startup samples without a white band. The revised lab separates helper installation from launch. Build 183 showed no white band in 12 cold launch samples in lab 50575198282. The first two cold launches in Android 14 lab 50581577517 showed no white band across 15 and 14 samples. Both runs were later interrupted by emulator failures. The third run completed with all 12 new launch samples clear. These samples cannot rule out a single missed frame.

### Realtime editing and personal versions

Rank 4 · P0 · 0/9 done · 63% complete · 6/9 good or verified

- [ ] **V020 · P1 · #4 · 84% · Looks good** — Manage personal versions of Genie alongside the official release in the app.
  - Device-local visual presets layer over the signed interface. The editor can preview a session revision, set a default, or switch to stock while retaining a favorite. Offline browser checks cover reload, rollback and RTL. Verify upgrades and storage limits on devices.
- [ ] **V021 · P1 · #5 · 62% · Looks good** — Let each person request new features or change their own experience from inside Genie.
  - An opted-in foreground Codex chat can preview a constrained visual request. Typed properties cover colors, text, bubbles, spacing, backgrounds and the inbox preview. Other feature requests and code changes remain separate. Check a live paired phone after both ends update.
- [ ] **R-UI-EMERGENCE · P1 · #2 · 63% · Needs testing** — Let Genie compose a new behavior during a conversation from authorized events, data and actions, preview it live, refine it by interruption and let the owner keep or undo it across surfaces. Use a dynamic app-wide architecture for authorized OTA surfaces. Expose a bounded live interface to agents without a manual inventory of individual controls.
  - An authorized root discovers semantic control families at runtime and refreshes its scoped directory when new structures mount. Tests cover unregistered screens, revocation, stale requests, private subtrees and undo in both directions. The inbox and shared composer support reversible views and event rebinding. Synthetic bilingual speech verified triggers, drawing and confirmation on the existing voice bridge. Extending host grants across the application, native and custom surfaces, local model integration, live phone testing and shared promotion remain open.
- [ ] **R-UI-STREAM · P1 · #3 · 87% · Needs testing** — Stream successive UI changes from a phone-started Realtime session to one client, selected clients or all eligible clients. Use a reusable mechanism for UI components, starting with moving the inbox selector while viewing the inbox. Preserve independent personal defaults after official updates. Prepare live changes from the stream and discard stale or interrupted proposals before they reach the screen.
  - A matched complete tool item may prepare a detached preview before the end of the response. Only the authorized final turn can apply it. Tests cover late, interrupted, duplicate and invalid calls, scope and undo. Verify latency on a physical phone and expand eligibility across clients.
- [ ] **R-UI-SWAP · P1 · #6 · 51% · Looks good** — Let a model compose original layouts, visual functions and effects at runtime. Keep presentation independent of data bindings, events and actions. Preserve focus, scroll and active work while replacing views throughout Genie.
  - The signed 246 Android page passed isolated RTL and LTR inbox layout tests retaining the caret, draft, scroll and action targets. The signed 248 page also supports independent static edge marks for the displayed unread, muted, pinned and draft flags. These are row indicators, not per-account provider facts. Full component coverage, general rendering and physical-device timing remain open. The shared message field can now change its event source without redrawing, then change shape without replacing its event or paint. Tests exercise focus and history scrolling on a private synthetic draft.
- [ ] **R-UI-LINE · P1 · #7 · 95% · Looks good** — Place Realtime controls below the existing active Magic Line. Raise the line without a modal window or an extra call strip pushing down the inbox. Preserve ordinary calls.
  - A resize observer fits the original voice canvas to the control area. Isolated checks on the signed 248 page verify painted pixels, steady header, search and list positions, return on exit, preview focus with the keyboard and no duplicate call strip. Incoming call controls still pass. Verify real microphone activity, rotation, keyboards and interruptions on a handset.
- [ ] **R-UI-VOICE · P1 · #8 · 68% · Looks good** — Edit while speaking to the same live model. Inspect only the relevant component, author, observe and refine across turns, with or without a screenshot. Offer the same capabilities to an explicitly authorized connected agent and future local models.
  - With connected voice support, Android offers Talk to Genie under the Magic Line. The microphone requires a tap. A compact index describes allowed regions and the last numeric edit. Inspection expands one branch without reading messages. Synthetic speech in Hebrew and English changed and confirmed the measured radius. One earlier Hebrew run missed by one pixel. After tightening the instruction a two-step Hebrew trial applied 8 then 12 and spoke the final value. Live synthetic three-turn Hebrew and English trials moved a drawing from drafts to unread rows and changed only the shape. One later synthetic trial produced a spoken confirmation without redrawing the mark. Follow-up edits now accept a curve alone and retain the validated stroke. Each utterance begins with a silent decision until an edit applies or the request ends without a change. After the correction, both three-turn language trials passed screen and response checks, as did the two-step measurement. Offline checks cover follow-ups, interruption, access withdrawal and denial of unrelated actions. Verify repeatability on real devices and the active paired runtime. Optional image context and further model adapters remain open. A separate six-turn synthetic live trial in Hebrew and English verified the rendered line, one-second event timing, unchanged paint, and spoken responses for scroll, focus and waveform requests.
- [ ] **R-UI-PROGRESS · P1 · #9 · 42% · Looks good** — Show a polished first result immediately, then use extra computation only where it improves the live result. Preserve user choices and target sub-millisecond activation of prepared views.
  - A preloaded contract saves a discovery call. The renderer refines curves during idle time. Tests show the refined 96-interval drawing survives an event source change and a saved-view reload. A separate host starts with independent samples. The signed 248 page measured about 0.1 ms p95 for prepared activation in two 40-swap synthetic browser runs. Live speech timing varied from under a second to several seconds for multiple steps. Browser activation excludes screen paint. Measure real devices and connect live quality evaluation. Bounded extra effort and downgrade checks still use a synthetic evaluator.
- [ ] **R-UI-PROMOTE · P0 · #1 · 12% · Needs testing** — Keep private versions and let an authorized superadmin promote a selected design to consenting test groups or the official app with review and rollback.
  - Preview revisions and defaults can be kept locally. Program edits carry no publishing rights. Selection of an exact revision, independent approval, cross-device compatibility, staged rollout and release rollback need an integrated workflow.

## Independent Genie and managed organizations

Rank 12 · P0 · 0/8 done · 38% complete · 4/8 good or verified

### Independent operation and customer custody

Rank 1 · P0 · 0/2 done · 28% complete · 0/2 good or verified

- [ ] **R427 · P0 · #1 · 25% · Needs a fix** — Keep personal Genie usable if the original operator stops providing services.
  - The single-owner gateway reopens and reads locally without operator discovery or policy renewal. The phone still needs independent installation, peer discovery, replacement-device restore and provider outage drills.
- [ ] **R428 · P1 · #2 · 30% · Needs testing** — Offer the same Genie product as a company-operated internal deployment with independent administration and recovery.
  - The pilot builds offline and bootstraps operator-owned roots. Customer distribution, directory integration, support handover and independent recovery remain open.

### Network ownership, scope and delegation

Rank 2 · P0 · 0/3 done · 48% complete · 2/3 good or verified

- [ ] **R429 · P0 · #2 · 60% · Verified** — Run separate customer networks with nested organizational units and permission groups spanning a hierarchy.
  - Two mutually authenticated test roots with colliding IDs reject foreign devices. Tree and graph tests cover cycles, overlapping paths, scope and denials. One process per root. Mobile profile and storage isolation remain open.
- [ ] **R430 · P0 · #3 · 55% · Verified** — Manage feature and data permissions by role, group and scope with explicit restrictions, expiry and revocation.
  - The gateway enforces six actions and two data classes. Exact-space holds, stale changes, revocation in flight and restart were tested. The 144-case explorer is a simulation. Live role editing, delegated grants and broader action coverage remain open.
- [ ] **R431 · P0 · #1 · 30% · Needs testing** — Give the beta program its own superadmin without implicit access to private profiles or unrelated networks.
  - Managed setup binds an owner device. Local tests require an explicit content grant even for the owner. Enroll the actual owner, reviewers and testers only after Lab is isolated.

### Model access, events and remote use

Rank 3 · P0 · 0/3 done · 35% complete · 2/3 good or verified

- [ ] **R432 · P0 · #2 · 45% · Verified** — Let organizations permit only on-premises models or approve specific external providers by scope.
  - Tests cover inherited model restrictions, route substitution, unavailable sockets and no automatic fallback. Verify the actual worker egress policy, phone, tools, speech and attachments before deployment.
- [ ] **R433 · P0 · #3 · 35% · Verified** — Enforce tenant permissions across data handling, content and event-driven work, including retries.
  - A synthetic summary workflow checks read, workflow and model grants. Concurrent retries and restart produced one dispatch. General queues, audit custody, downstream authorization and reconciliation remain open.
- [ ] **R434 · P0 · #1 · 25% · Needs testing** — Provide secure remote access to a company network and its internal models from outside its premises.
  - Loopback mutual TLS checks cover untrusted and unenrolled devices, policy replacement and access withdrawal. Private routing, user sign-in, rotation, wide-area trials and failover remain open.

## Future ideas and connections

Rank 13 · P1 · 0/18 done · 4% complete · 1/3 good or verified

### Wishes and apps

Rank 3 · P2 · 0/3 done · 0% complete · Unrated

- [ ] **V005 · P2 · #1 · 0% · Unrated** — A great wishlist with sharing and wish exposure to friends and agents. Akeyo! My Wishes / Friends’ Wishes.
  - Saved in VISION.md for a later design pass. The estimate covers the requested future capability.
- [ ] **V006 · P3 · #2 · 0% · Unrated** — Public wishes and anonymous wishes. Audience options for everyone, friends or a selection.
  - Saved in VISION.md for a later design pass. The estimate covers the requested future capability.
- [ ] **V007 · P3 · #3 · 0% · Unrated** — Genie dApps. 0data, secure, cryptographically signed and monetizable.
  - Saved in VISION.md for a later design pass. The estimate covers the requested future capability.

### Friends and circles

Rank 7 · P3 · 0/5 done · 0% complete · Unrated

- [ ] **V008 · P3 · #1 · 0% · Unrated** — Contacts start as acquaintances. Automatically elevate them to friends after a long enough chat.
  - Saved in VISION.md for a later design pass. The estimate covers the requested future capability.
- [ ] **V009 · P3 · #2 · 0% · Unrated** — Super-friends and walkie-talkie mode, LoRa-ready. Respect silent mode or allow an override even when silent.
  - R420 explores short text over radio. Walkie-talkie audio, direct radio pairing, hardware trials and silent mode choices remain future work.
- [ ] **V010 · P3 · #3 · 0% · Unrated** — Circles (groups without groups).
  - Saved in VISION.md for a later design pass. The estimate covers the requested future capability.
- [ ] **V011 · P3 · #4 · 0% · Unrated** — Tree of life.
  - Saved in VISION.md for a later design pass. The estimate covers the requested future capability.
- [ ] **V012 · P3 · #5 · 0% · Unrated** — Constellations and the tree of life for friends.
  - Saved in VISION.md for a later design pass. The estimate covers the requested future capability.

### Web, access and operations

Rank 1 · P1 · 0/5 done · 16% complete · 1/3 good or verified

- [ ] **V013 · P3 · #5 · 0% · Unrated** — Genie Web?
  - Saved in VISION.md for a later design pass. The estimate covers the requested future capability.
- [ ] **V014 · P2 · #4 · 0% · Unrated** — BYOT (bring your own tokens) with sign-in.
  - Saved in VISION.md for a later design pass. The estimate covers the requested future capability.
- [ ] **V015 · P1 · #2 · 35% · Looks good** — Beta server game plan.
  - The business plan defines a beta owner, separate reviewer grants and Lab acceptance gates. Real enrollment, operations and recovery remain open.
- [ ] **V016 · P2 · #3 · 20% · Needs testing** — Scale-up game plan. Aim for world-class performance, low cost, low overhead and a self-sustaining system.
  - The pilot bounds work and isolates each root. Verify capacity, failover, cost and continuity at scale before consolidating any infrastructure.
- [ ] **V017 · P1 · #1 · 25% · Needs testing** — Reproducibility. Run from anywhere and connect from anywhere.
  - The portable gateway builds without external Go modules. The continuity plan specifies independent installation, local pairing and remote access drills. Full phone recovery remains open.

### Remote connections

Rank 2 · P1 · 0/1 done · 0% complete · Unrated

- [ ] **V018 · P1 · #1 · 0% · Unrated** — Later, connect the GitHub Pages interface to the owner’s computer or another chosen host using the P2P module, iroh or a similar transport.
  - Explicitly deferred. The hosted build uses a recorded sample and never initiates a remote assistant session.

### Reflection

Rank 4 · P2 · 0/1 done · 0% complete · Unrated

- [ ] **V019 · P2 · #1 · 0% · Unrated** — Explore a personal, interactive documentary of device and chat history across tools. Trace eras, changing interests, breakthroughs, experiments, forgotten gems and flagship projects for individual reflection, the lab and others.
  - Recorded as a near-future vision. No data collection or documentary build is part of this release.

### Personal versions and shared improvements

Rank 5 · P2 · 0/1 done · 0% complete · Unrated

- [ ] **V022 · P2 · #1 · 0% · Unrated** — Use voluntary feedback about how people use personal changes to improve the shared release after testing and owner approval.
  - Future design. The existing local feedback pilot separates review from release. No new usage collection, public submission or automatic publishing is enabled.

### School and medical editions

Rank 6 · P2 · 0/2 done · 0% complete · Unrated

- [ ] **V023 · P2 · #1 · 0% · Unrated** — Build Genie 4School for schools with assignment-based access and student privacy controls.
  - Future edition. Validate class changes, guardian boundaries and shared-device privacy with synthetic fixtures before institutional review.
- [ ] **V024 · P2 · #2 · 0% · Unrated** — Build Genie Medical for hospitals and healthcare organizations with care-team access and clinical privacy safeguards.
  - Future edition. Test assignment changes, purpose limits, downtime and emergency review using synthetic data. No handling of clinical records in this pilot.
