# Managed Genie release gates

These are proposed end-to-end checks. Each starts **unverified**. A passing policy decision covers only the decision. Require evidence at the device, service, storage and outbound transport before enabling a managed feature.

The Go pilot targets one process, trust store and data store per network root, with nested spaces inside it. Run two instances for A and B. An isolated pilot test can establish the behavior of its own gateway, policy evaluation or model connection. Keep phone integration, existing provider bridges, offline leases, disaster recovery and sector-specific trials open until each has independent evidence.

## One test setup, repeated across clients

* Use synthetic data in a personal workspace, a beta network, and two unrelated companies A and B. Give A a North division with a Field team, and a sibling South division. Reuse the same local user, group, room, message and file identifiers in B. Place a distinct marker in each workspace’s transcript, attachment, thumbnail, draft and model output.
* Give one person separate memberships in A and B and a personal device. Add a North administrator, a Field member, a beta superadmin, a tester, an agent and a background worker. Give each exactly the grants needed for the positive case.
* Use controlled clocks, disposable storage, simulated identity services, an on-premises model and a recording test double for external traffic. Observe destination, request count and byte count at each boundary. Never exercise a live customer account.
* For every deny case, first exercise a permitted control. Change one input, repeat through the UI and the underlying handler, then retry after process restart. Confirm the denied action reveals no protected data, changes no business state and causes no unauthorized outbound requests. Preserve only permitted audit evidence.

## Gate 1 · Independent operation and ownership

| ID | Exercise | Required result |
| --- | --- | --- |
| I1 | Block Genie-operated bootstrap, relay, update, identity and telemetry services on fresh and existing installations. Restart offline. | Personal setup, local history, search, drafts and export work. Reconnect to a separately reachable peer or provider without a Genie account. Show the unavailable dependency for any feature that needs one. |
| I2 | Join A while personal drafts and a delayed send exist. Suspend A and remove its device enrollment. | Personal data stays personal, the send keeps its original destination, and A cannot inspect or erase personal history. No managed queue falls back to the personal profile. |
| I3 | Restore a personal export to a clean device with all Genie services absent. Try importing a managed backup under a different root. | Personal data and attachments match the export manifest. The foreign managed backup remains inaccessible. Restoring a backup grants no new sessions or administrative rights. |
| I4 | Disconnect the managed authority, remove its cached configuration, then relaunch from an old deep link. | Managed resources remain bound to their original authority. Missing configuration cannot silently convert a workspace to personal mode. |

## Gate 2 · Tenant boundaries and administration

| ID | Exercise | Required result |
| --- | --- | --- |
| T1 | A user in both companies opens A, then supplies B’s resource ID, tenant selector or cached session. Repeat as beta superadmin. | Only a separately authenticated B context can address B. The beta role has no authority over A, B or a tester’s personal chats. |
| T2 | As North admin, delegate one action limited to Field. Try it in South, a sibling team and the parent. Revoke the supporting authority during use. | The action succeeds only in scope. Restrictions from ancestors remain effective. The revoked path no longer grants access and unrelated explicit grants still work. |
| T3 | Give a member two group paths to a permission. Remove one, then both. Add a conflicting restriction through a third group and vary traversal order. | Removing one valid path preserves the other. Explicit restrictions cannot be defeated by another grant. Results are independent of graph traversal order. |
| T4 | Supply cyclic nesting, cross-root edges, missing subjects, duplicate identifiers or a graph beyond the configured limits. | Reject invalid changes atomically with a useful reason. Remain responsive. Never activate a partial policy or silently skip a restriction. |
| T5 | As North admin, attempt self-promotion, broader subdelegation, longer expiry, an implicit content read, or removal of the last recoverable owner. | Bound scope, class, duration and delegation depth. Administration grants no automatic access to messages. Preserve a verified recovery path for that root only. |
| T6 | Two admins edit the same revision concurrently. Move a team while an old grant is cached. | Detect the stale write and require review. Recalculate effective permissions, invalidate prior paths and never implicitly transfer data ownership. |
| T7 | Repeat the same actor and action across a different resource class, device, purpose, provider or service identity. Omit mandatory fields. | Match the full authorized context. Unrecognized operations and incomplete requests are denied, including from older clients. |
| T8 | Connect to B with A’s client certificate bearing the same local identity. Try a missing or expired certificate, then a valid B certificate without the requested role. | Mutual TLS rejects untrusted clients before workspace access. A valid connection still needs an authorized action. A role string in the request cannot supply it. |

## Gate 3 · Data, inference and event delivery

| ID | Exercise | Required result |
| --- | --- | --- |
| D1 | With colliding IDs, switch between A, B and personal during a search, file download, agent turn and notification. Inspect history, previews, badges, media caches, exports and backups after restart. | No foreign marker or count appears. Late results remain in their original authorized context or are dropped. Empty and unauthorized searches reveal no other workspace. |
| D2 | Set A to on-premises inference only. Send text, images, audio and files. Interrupt the local model and retry through another provider, linked computer, notification or tool. | An approved local request succeeds. No public model, external transcription, embedding, logging or hosted fallback receives data or metadata. Failure leaves a recoverable local draft. |
| D3 | Permit one approved external model for one team and one data class. Substitute an endpoint, redirect, account, attachment, derived summary or tool result outside that approval. | Only the exact permitted route and data class pass. Derived data retains restrictions. A personal subscription and a user-selected provider cannot override tenant rules. |
| D4 | From outside the company network, use a valid user on an enrolled device. Repeat after device revocation, session expiry, wrong gateway identity and a network change mid-stream. | Authorized access works over the approved route. Invalid identities and expired sessions stop new access. No unapproved direct connection or fallback occurs. |
| D5 | Revoke access after enqueue and before dispatch for a Telegram draft, inline reply, agent tool, Lab transfer, webhook and scheduled automation. Replay delivery after restart. | Reauthorize at the point of effect using the original actor, destination and scope. Hold or reject stale work. Repeated events cause no extra effect. Unknown delivery outcomes require reconciliation. |
| D6 | Submit an event with a different tenant, forged role, replayed identifier or embedded instruction. Chain a second action from a valid event. | The receiver derives identity from the trusted channel. Each action checks its own permission. The worker cannot lend broader authority. Record the originating actor and event chain. |
| D7 | Switch profiles or enter Incognito while capture, playback or an automated receipt is pending. Open the previous profile’s notification. | Stop disallowed capture. Prevent read, play and draft side effects for the wrong profile. Notification actions require a current authorized context. |
| D8 | Point A and B at separate customer-controlled model sockets. Request A’s permitted model while supplying B’s socket address in the request. Disconnect A’s socket. | Only the destination in A’s trusted configuration can receive an approved call. No caller-supplied endpoint is used. B and public providers receive zero requests even during failure. |

## Gate 4 · Revocation, audit and recovery

| ID | Exercise | Required result |
| --- | --- | --- |
| R1 | Disconnect a managed device before revocation. Exercise a preapproved offline read just before and at its expiry. Roll back the clock and restart. | Only explicitly leased actions within a verifiable time window work offline. Uncertain time cannot extend access. High-risk actions require fresh authority. Document the maximum offline exposure before enrollment. |
| R2 | Reconnect after revocation. Replay older policy revisions, a revoked device session and a saved pending export. | Apply current restrictions before resuming work. Reject rollback and stale authorization. Record the observed delay to enforcement, including long-lived streams. |
| R3 | Inspect logs after allow, deny, policy change, export, grant, revoke and failed recovery. Try deleting records as a delegated admin and reading another tenant’s events. | Audit records bind root, scope, actor, delegated identity, action, resource reference, decision, reason, revision, time and correlation ID. No content, credentials or invitation codes appear. Tampering is blocked or detected. Access to audit records is itself audited. |
| R4 | Fill audit storage, interrupt a policy publish and restore one tenant from backup while another remains active. | Block operations requiring a durable audit record when it cannot be written. Preserve the last complete valid revision within its validity window. Restoring a backup cannot reactivate a revoked grant. Other roots remain usable. |
| R5 | Flood A with permitted jobs and oversized invalid graphs while measuring B and personal use. | Enforce per-root queue, storage and concurrency budgets. Record latency, memory, disk growth and recovery time against agreed budgets. No unbounded retries or cross-tenant eviction. |

## Additional gates by deployment

| Deployment | Exercise | Required result |
| --- | --- | --- |
| Beta | Submit a report before, during and after a one-hour contributor grant. Change the selected agent, revoke mid-upload, and repeat after a lost acknowledgement. | Manual review is the default. Only the approved tester and agent pair can forward eligible reports. The reviewer sees all submissions. Pending approvals cannot be reused across agents or networks. Report text and recordings convey no execution authority. |
| School | Assign a teacher to one class, move a student to a different class, expire a substitute’s grant and switch users on a shared tablet. | Restrict access by current assignment and approved purpose. Previous chat previews, downloads, models and notifications are unavailable to the next user. Confirm retention and handover rules with the school before trial. |
| Medical | End a care assignment during an open session. Exercise an unapproved export and a queued external model request. If emergency access is offered, test reason, expiry, notification and review. | Access follows the applicable care relationship and purpose. Unauthorized transfers stop. Any emergency path is separately controlled, time-limited and auditable. Require clinical and privacy review before using real records. |

## Evidence needed for release

Record the tested build and policy revision, fixture version, scenario ID, observed client outcome, storage changes, outbound counts and redacted audit reference. Keep each result **passed**, **failed** or **unverified**. Re-run affected cases on changes to identity, routing, persistence or permissions. A failed or unverified gate blocks the corresponding rollout. A school or medical pilot requires all applicable managed gates plus its own review.

Existing regression anchors include [Lab routing](../../src/chat/lab-outbox.js), [Telegram draft scheduling](../../src/chat/draft-inbox.js), [notification actions](../../android/app/ChatNotifications.java), [provider dispatch](../../android/app/PhoneProviders.java), [transcripts](../../android/app/PhoneConversations.java) and [agent files](../../android/app/PhoneAgentWorkspace.java). Their existing account and room checks are useful starting points. Test each again with distinct managed roots sharing local identifiers.
