# Genie over mobile data and LoRa

[Open the interactive walkthrough](https://assistant.akeyo.io/mesh/) · [Downloadable, self-contained HTML](index.html) · [Phone planner](../../src/chat/mesh-planner.js) · [Regression test](../../android/test-mesh-planner.cjs)

**Recommendation** — Start with two Android phones, two compatible Meshtastic radios and one already paired Genie Direct conversation. Use the existing internet path whenever it works. Offer radio for short text when the two radios can reach each other. Add an explicitly trusted gateway only after testing the local path.

The most useful first experiment is a coverage boundary. Alice is in town with mobile data. Ben is hiking with a radio. A gateway with internet access and a radio on the ridge could relay a small, encrypted note. Without that gateway, Alice can still reach Ben if she has her own compatible radio and a viable radio path. Otherwise the message must wait. A mesh cannot create coverage across a disconnected gap.

## What you can show today

1. Open **Inbox → ⋮ → Message sources → Mesh & LoRa** or open the [walkthrough](https://assistant.akeyo.io/mesh/). Choose **Both online**. Turn off **Genie Direct reachable** to model a service failure despite good signal. The radio option assumes two compatible radios.
2. Select **One online** with a working radio path. Toggle the gateway on, then give both people radios. See how the route changes. **Off-grid** removes the internet entirely. Turn off the radio path to see the gap.
3. Enter a public test note. The counter measures UTF-8 bytes. Copy the text or use Share where supported. Select and verify the actual radio recipient in the receiving app. Keep private content out of this demonstration.

**Implemented scope.** The planner models hypothetical connectivity. It reads no conversations, selects no device, queues nothing and opens no transport. It never claims delivery. The draft is ephemeral inside the panel. Copies may persist in the system clipboard, and another app can retain shared text. The browser [Share API](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share) requires an explicit gesture and varies by host. If [clipboard writing](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText) fails, the text is selected for manual copying. The [Meshtastic Android manifest in v2.8.5](https://github.com/meshtastic/Meshtastic-Android/blob/v2.8.5/androidApp/src/main/AndroidManifest.xml) declares a text share target and a non-exported mesh service. Check the installed version. A generic share cannot bind the recipient or supply a trustworthy receipt.

**Release boundary.** The signed UI can update the planner on a compatible host. The [Android manifest](../../android/AndroidManifest.xml) does not grant the Bluetooth access required for direct radio integration. A native Android release is required for pairing, transport and background work. No hardware or over-the-air radio link has been validated in this study. A signed app update and a radio transmission are different operations.

## Route decisions for a future native pilot

| Measured conditions | User-facing behavior | Who needs equipment |
| --- | --- | --- |
| Both peers can establish an authenticated Genie Direct session | Send over IP. Leave the radio idle. | Both phones, no radio required |
| Mobile data exists but the peer cannot be reached over IP | Offer a short radio message if the user authorized a local route | Two compatible radios and a viable path |
| Just one phone has internet and both people have radios | Prefer local radio over a bridge when the radio path works | Two radios, optional relay |
| One phone has internet and only the offline person has a radio | Offer a bridge only when it is explicitly trusted, reachable on both sides and valid for this chat | One personal radio and a gateway with a second radio plus internet |
| Neither has internet | Offer local radio. Relays can extend a connected mesh. | Two radios, compatible settings, optional relay |
| No valid route, oversized message, expired grant or uncertain acceptance | Keep the draft or show pending status with cancel and expiry. Ask before a new fallback. | No automatic forwarding |

A phone's network indicator is weak evidence. Measure actual peer reachability separately from radio pairing, mesh observations, trust and airtime. The planner assumes the indicated paths exist. Future route selection must recheck at dispatch. A positive radio observation can become stale before a send.

### Why this stack

| Option | Good fit | Trade-off |
| --- | --- | --- |
| [Meshtastic Client API](https://meshtastic.org/docs/development/device/client-api/) over BLE | Pilot with off-the-shelf radios and existing mesh routing | Requires an accessory, pairing, shared radio settings and a native client. Start foreground-only. |
| [MeshCore companion protocol](https://github.com/meshcore-dev/MeshCore/wiki/Companion-Radio-Protocol) | Second adapter if a field group already uses it | Different commands, identities, routing and confirmation events. Do not assume interoperability from LoRa alone. |
| [Wi-Fi Aware](https://developer.android.com/develop/connectivity/wifi/wifi-aware) or [Nearby Connections](https://developers.google.com/nearby/connections/overview) | Phone-only, nearby exchange when internet is down | Device support varies. Peer discovery and local transfer do not establish a long-range radio mesh. |
| [LoRaWAN](https://lora-alliance.org/about-lorawan/) | Existing managed infrastructure or sensor telemetry | Typically gateways with network servers in a star-of-stars topology. Poor fit for two people away from infrastructure. |
| [Meshtastic MQTT](https://meshtastic.org/docs/configuration/module/mqtt/) | Controlled experiments with a dedicated bridge | Uplink, downlink and proxy settings can export traffic. Disable for the initial pilot and never silently bridge to a public broker. |

### Integration plan

1. **Keep the existing message identity.** [FriendLink.kt](../../android/app/FriendLink.kt) accepts a 32-character hexadecimal ID with up to 65,536 text bytes on its IP path. Storage is scoped by grant and ID. [friends.js](../../src/chat/friends.js) already retains IDs on attachment retries. Add a persistent outbound record for radio-capable text, minted once before the first send. Do not tunnel the existing stream over a packet radio.
2. **Give each transport the same narrow interface.** Expose capabilities, observed reachability and timestamp, maximum encoded size, submit, cancel and a stream of receipt events. Keep authorization and deduplication above adapters. Start with IP and a deterministic fake for partitions. Then implement a native Meshtastic adapter. Keep the future bridge separate and off by default.
3. **Pair deliberately.** Use the platform device picker when suitable, request only the required [Android Bluetooth permissions](https://developer.android.com/develop/connectivity/bluetooth/bt-permissions) at the point of use and show which device owns the connection. Android 12+ targets require CONNECT for paired communication and SCAN when performing scans. Check older Android requirements separately. Discover the documented GATT service, exchange configuration, subscribe to FromNum and drain FromRadio until empty. Serialize GATT operations, bound queues and close subscriptions and connections on disconnect. Test contention with the vendor app before promising coexistence.
4. **Bound resource use.** Receive events instead of polling continuously. Use bounded exponential backoff with jitter on transient failures, stop on revocation and expire queued drafts. Limit startup to a short foreground trial. For opt-in background delivery, evaluate Android's [companion device and connected-device service guidance](https://developer.android.com/develop/connectivity/bluetooth/ble/background). Test locked screens, Doze, process death and battery limits before promising unattended delivery.
5. **Authorize the specific path.** Associate a radio endpoint with a verified Genie peer through out-of-band verification. Consent is per chat and transport. Give gateways a separate expiring grant. Show route, size and expiry before enabling fallback. Permit revocation while offline. Stop unsent work immediately and reject stale grants at receipt. An already transmitted packet cannot be recalled.
6. **Deliver exactly one visible bubble.** Store received text transactionally, then acknowledge using an authenticated application receipt. Retries on either path reuse the ID. Duplicate content for the same sender, recipient, grant generation and ID returns the same receipt. Reject conflicting content. Keep a bounded deduplication record through the retry and expiry window. A delayed receipt after reconnect must merge into the original bubble.

### Payload and airtime

The [Meshtastic routing guide](https://meshtastic.org/docs/overview/mesh-algo/) describes a 16-byte packet header and up to 239 bytes of packet data. The [pinned protobuf constant](https://github.com/meshtastic/protobufs/blob/5aea52024471beafe234564f123bc6dc961d0cd9/meshtastic/mesh.proto#L2143-L2148) gives 233 bytes for a data payload. These refer to different layers. Protocol fields, addressing, authentication and the selected firmware configuration reduce usable space.

The planner uses **120 UTF-8 bytes** as a conservative exercise. That can hold 120 ASCII letters, 60 plain Hebrew letters or 30 copies of 🙂. Combining marks, flags and multi-code-point emoji can cost more. Never silently truncate. Before radio submission, serialize and check the complete frame against the actual device and transport budget. Fail closed if it does not fit. If private messaging cannot fit safely, reduce the text allowance.

For a controlled pilot use one versioned text frame with a 16-byte binary message ID, expiry, recipient binding and an authenticated encrypted payload. Budget the actual serialized envelope before choosing a final limit. Coordinate an unused [private application port](https://meshtastic.org/docs/development/firmware/portnum/) in the 256–511 range within the test fleet. Plan registration for wider deployment. Both endpoints must run the same adapter. Standard Meshtastic text clients will not render a private Genie envelope.

Keep the first phase to short, individual text messages. No attachments, voice, continuous presence, history replication, typing or read events over radio. Cap retries, apply per-peer and aggregate airtime limits, and stop on congestion. A relay consumes airtime too. Use the [regional radio settings](https://meshtastic.org/docs/configuration/radio/lora/) and verify the permitted band, power, antenna and duty cycle for the actual test location before transmitting. Measure range on the intended terrain. Do not promise a distance or use this as a guaranteed emergency channel.

### Delivery and privacy

| Event | State visible to the sender |
| --- | --- |
| Local encrypted outbox commit | Pending clock, with route and cancel option |
| Radio accepted frame or gateway queued it | Sent to transport, delivery pending |
| Overheard relay or radio-level ACK | Delivery still pending |
| Authenticated receiving app confirms durable storage | Delivered once |
| Optional read receipt allowed by both endpoints over IP | Read. Preserve incognito and read-on-reply choices. |
| Missing ACK after timeout | Delivery unknown. Offer retry with the same ID until expiry. |
| Expired or revoked | Stop attempts. Explain that previous delivery may be unknown. |

The [mesh routing notes](https://meshtastic.org/docs/overview/mesh-algo/) distinguish radio acknowledgement and relay behavior. Neither proves the recipient saw the text. The [Meshtastic encryption model](https://meshtastic.org/docs/overview/encryption/) leaves routing metadata observable and the default channel key is public. Treat the accessory, relays and bridge as separate trust boundaries. Use an audited end-to-end messaging library with verified pairing, replay protection and key lifecycle review before sending private Genie content through them. Do not reuse session secrets across protocols. A shared radio channel is insufficient for private chat.

A bridge forwards only addressed opaque envelopes and receipts under a short-lived grant. Bind it to one conversation, cap queued bytes and lifetime, reject loops and replay, and keep payloads, identities and location out of diagnostics. A recipient can still infer activity from traffic timing. Keep WhatsApp, Telegram, SMS, agent chats, contacts and history out of the experiment. No automatic forwarding, downgrades or background sampling.

## Field trial and decision gates

**Kit.** Two Android phones, two region-compatible Meshtastic BLE radios with matching firmware settings, correct antennas and charged batteries. Bring a third radio for relay tests. A bridge trial additionally needs an internet-connected host with its own radio. Use synthetic messages and a private test channel. Disable location publishing and internet uplinks during the offline phase.

| Test | Evidence required before expanding |
| --- | --- |
| Foreground baseline | Pair, revoke and re-pair. Exchange at least 30 short notes in each direction on a clear, nearby path. Record delivery fraction and median and p95 latency. |
| Both online | Confirm IP delivery with zero application radio transmissions. Repeat with mobile data present but peer unreachable. |
| No data | Disable Wi-Fi and mobile data on both phones, keep Bluetooth enabled. Verify delivery without a broker. Remove a radio and verify the pending state. |
| Partition and recovery | Drop an ACK, restore IP mid-flight and restart each app. In 100 injected retries require zero duplicate bubbles, false delivery marks or wrong recipients. |
| Edge of coverage | Repeat with an optional relay, then an explicitly approved private gateway. Disconnect power, expire consent and check for loops or stranded work. |
| Privacy | Deny permissions, revoke a peer, enter incognito, attempt replay and change the paired device. Require zero unauthorized sends, read events and plaintext traces. |
| Capacity and power | Check Hebrew, emoji and serialized size boundaries. Measure retries, airtime, latency and battery delta against an idle control over an eight-hour locked-screen run. Check cleanup after 50 reconnects. |

These are proposed acceptance tests. Hardware results remain open. Advance to a bridge only after local delivery and privacy pass. If local range or power disappoints, try a better relay position or a nearby phone-only adapter before widening scope.

## Release evidence

On 21 December 2026 the [Android checks](https://github.com/fire17/Genie-Assistant/actions/runs/50799128492) and [device lab and QA publisher](https://github.com/fire17/Genie-Assistant/actions/runs/50799603793) passed for [build 216](https://github.com/fire17/Genie-Assistant/actions/runs/50799128427). The [QA channel](https://github.com/fire17/Genie-Assistant/releases/tag/genie-qa) served both the UI update and ARM64 APK. The downloaded UI passed signature verification against the pinned APK signer. Its embedded HTML and native host fingerprint matched the APK. The browser tests below also passed against the HTML extracted from that signed UI. The interactive guide matched the deployed website byte for byte.

The tested UI file was 1,000,226 bytes with SHA-256 `c22652c4848cc2c5b636e5db1e41c33a641beef6e204c373bf8573fd297ba84a`. Release 203 has a different native host from 216. Devices on 203 need a native upgrade to use the new UI. Publication alone does not establish installation on a particular phone, a cellular-only upgrade or a radio field result.

## Reproduce the software checks

From the repository root with Node, Playwright Core and Chrome available, run the following commands.

```sh
node src/chat/build.cjs
node android/test-mesh-planner.cjs
node android/test-main-inbox.cjs
python3 scripts/requirements.py --check
```

The first command generates the phone preview and standalone presentation from shared source. The packed-phone test uses synthetic accounts and intercepted copy and share actions. It covers portrait, landscape, Hebrew, English, loss and restoration of routes, UTF-8 overflow, denied clipboard access and clearing the draft on exit. It makes no physical radio connection.
