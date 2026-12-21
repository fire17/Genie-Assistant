# Genie for Business

**Open for business? Genie for Business.**

[Try the policy explorer](https://assistant.akeyo.io/business/) · [Run the gateway](../../src/organization/README.md) · [Continuity plan](INDEPENDENCE.md) · [Release tests](ACCEPTANCE.md)

**Decision record · December 2026 · engineering pilot**

One person should be able to keep a private Genie, join the beta, and work for two organizations on the same device. The organization can control its own work. Leaving one organization must leave the person's private chats, devices and other memberships intact.

The first implementation is a standalone, customer-operated gateway for small synthetic text documents. It checks actual requests over mutual TLS and can call an operator-provided inference socket. The explorer uses the same evaluator with sample identities. Both run without a Genie service. Existing phone profiles, messages, model routes and Lab submissions have **no managed enforcement yet**. No production accounts are enrolled. This pilot cannot establish that an entire deployment is secure, independent or suitable for regulated records.

## Start with three decisions

1. **Who can turn Genie off?** The personal owner controls the personal installation. There is no platform administrator who can disable it. A managed customer owns its identity service, policy, data, recovery material and deployment. Its policies can expire independently of us. A hosted service must be replaceable with the same self-hosted components.
2. **Who can see content?** Administration and reading are separate. The beta owner can manage membership. A reviewer receives an explicit grant for submitted feedback. No role permits silent access to participants' devices. A system operator with file access is a separate trusted party in this pilot. Production needs separate key custody and independent audit to constrain that operator.
3. **Where can work go?** An organization's restrictions apply to the full path. A document approved for an on-site model cannot escape through an attachment preview, cloud speech service, remote agent, telemetry exporter or retry. With no permitted route, keep the draft and explain what is unavailable.

## One product, separate authorities

| Choice | Independent | Managed, customer-operated | Managed, hosted |
| --- | --- | --- | --- |
| Identity | Personal keys and device pairing | Customer directory and enrolled devices | Customer identity with an isolated hosted deployment |
| Operations | No required Genie login, billing check or policy renewal | Private network authority renewed by customer | Same interfaces, delegated infrastructure operation |
| Data | Owner-controlled local store and recovery | Separate storage, keys, logs and retention per customer | Dedicated deployment first, shared infrastructure only after isolation evidence |
| Remote use | Direct peers, explicit fallback relays | Customer gateway reachable through an approved private access service | Regional gateways, tenant-bound routing and customer-controlled access |
| Continuity | Restore independently, replace discovery, distribution and models | Operate and recover with Genie unreachable | Transfer to customer custody, rotate operator access, verify recovery |

These are product targets. Today the gateway supports one independent owner or a managed network per process. The [dependency audit](INDEPENDENCE.md) distinguishes existing app behavior from each remaining handover drill. A third-party provider or carrier still has to be reachable for operations that use it.

### Where a nested tenant ends

Use a **network** for a separate legal owner, trust store, security administrator, recovery boundary or residency requirement. Give each network its own deployment, storage and credentials. A customer's network can contain a hierarchy of **spaces** for divisions, sites, departments, classes and projects. A space has a single parent. Parent constraints always apply. A group can include members and other groups, forming a graph across that tree. Cycles are invalid. No group or role reaches outside its network.

For example, a holding company might administer two departments as child spaces. If one subsidiary must independently control keys and prohibit parent access, give it its own network. A directory can display the relationship. Sharing requires a separate, revocable agreement from both networks per purpose, data class and destination. The pilot rejects cross-network requests outright. No implied authority follows a directory link.

```mermaid
flowchart TB
  U[One person] --> P[Personal profile]
  U --> B[Beta membership]
  U --> A[Company membership]
  U --> C[Partner membership]
  P --> D[Local data and independent recovery]
  B --> L[Submitted Lab reports]
  A --> G[Company gateway]
  G --> S[Design]
  G --> R[Research]
  T[Project team] -. scoped role .-> S
  T -. scoped role .-> R
  S --> M[On-site model]
  S --> E[Approved external adapter]
  R --> M
  C --> J[Separate partner gateway]
```

Use one signed software line with deployment configuration for branding, features and connectors. A customer policy can restrict a compiled capability. It cannot introduce executable code, install a new trust anchor, or make an unimplemented security control appear supported. For organizations requiring their own application package, produce a reproducible build with separate signing and distribution custody. Preserve schema compatibility and explicit migration rules.

## Authorization contract

Each operation has an authenticated actor, device, network, current policy revision, target resource, action and destination. Resolve the resource's owning space and classification from the network store. Never trust identifiers in model output, incoming messages, a screen, or an arbitrary event envelope as proof of membership.

1. Resolve the workspace from enrollment. Reject unknown networks, devices, malformed configurations and expired authority. Bind requests to both the verified connection and the expected revision.
2. Enforce immutable restrictions and ancestor policies. A child can remove a model from the allowlist. Adding a model at the child level alone cannot authorize it.
3. Resolve direct and transitive membership. Require an explicit active grant for this action, scope and class. Denials win over all grants. Subtree grants require an explicit flag. In the pilot an exact-space suspension blocks data access in that space. Disabling the member in policy blocks the whole network.
4. Check dependencies. Export requires read. The summary workflow requires workflow, local inference and read. Restricted text cannot use an external model or the export operation. Any mandatory enforcement mechanism a client cannot support must stop that operation.
5. Recheck at dispatch and before releasing results. Cancellation can suppress an answer after revocation. It cannot recall bytes already transmitted. Never claim remote erasure without a verified deletion contract.

| Authority | Intended powers | Excluded by default |
| --- | --- | --- |
| Personal owner | Personal device and data choices | Organization administration |
| Beta superadmin | Manage beta access and reviewer assignments | Private tester content, other roots |
| Network owner | Network configuration and scoped delegation | Ambient content access and customer recovery secrets |
| Space administrator | Membership controls inside assigned scope | Other spaces, own promotion and policy widening |
| Content reviewer | Explicitly submitted objects of permitted classes | General inbox browsing or arbitrary export |
| Contributor | Time-bounded submission to an approved destination | Approving other users, executing submitted instructions |
| Agent or automation | Explicit tasks with a narrow, expiring delegation | Reusing a human's entire role or expanding tool permissions |

The current operator publishes role, group and provider changes locally. Remote admins can inspect and suspend eligible members' data access in a specific space. The next administration interface must preview the affected people, resources and queued work, explain inherited restrictions, show policy diffs, support staged activation and preserve an emergency recovery path. Cap delegation by the grantor's delegable permissions, scope, duration and purpose. Require a second independent approver for owner transfer, disabling audit, widening external access or exporting restricted data where allowed. Roll back by publishing a newer revision with reviewed settings.

## The next integration is Genie Lab

Keep the first pilot opt-in and small. Lab offers one clear boundary around a report that the tester chose to send.

* Create the beta network with the program owner's independently verified device. Establish a recovery owner through a separate ceremony. Enroll testers by expiring invitations bound to that network and verified devices. Assign the owner an explicit reviewer role for submitted reports. No existing pairing or account automatically becomes a membership.
* At capture show the selected destination. Keep an unsent recording personal, stop recording on privacy transitions and allow redaction before submission. Preserve the user's existing confirmation and Incognito rules.
* Bind a report ID, author, intended reviewer, declared purpose, content class and attachment manifest to the selected destination. Commit to a per-workspace outbox. The user sees pending, submitted, accepted, declined or failed. The receiver stores each report once and returns a retrievable receipt.
* Keep manual review by default. A temporary contributor exception names one tester, one permitted agent and an expiry no later than one hour. Recheck the local consent gate, membership, grant, attachment policy, current agent and destination at transfer. The reviewer keeps the submission and sees the forwarding decision. A report is data. Reading an instruction in it never authorizes a tool.
* Test with two synthetic testers, a reviewer and an unrelated organization. Disable connectivity, revoke while queued, repeat with a lost acknowledgement and move a user between organizations. Pass only with zero foreign deliveries or personal data exposure. Roll back by stopping new enrollment and retaining the isolated queue for review.

### Phone boundary before general enrollment

| Surface | Change required before managed use |
| --- | --- |
| [Genie Direct](../../src/chat/friends.js) and [native peer grants](../../android/app/FriendLink.kt) | Add identity independent of a messaging account. Bind peer possession, enrolled device and human membership separately. |
| [Lab outbox](../../src/chat/lab-outbox.js) and [agent forwarding](../../src/chat/agent-peer.js) | Scope drafts, recordings, review and agent jobs by network and actor. Enforce recipient-side permissions on every transfer and retry. |
| [Provider conversations](../../android/app/PhoneConversations.java) and [agent files](../../android/app/PhoneAgentWorkspace.java) | Separate homes, keys, indexes, sessions and staging directories by authority, user and space. Disable cross-profile attachment reuse. |
| [Phone providers](../../android/app/PhoneProviders.java) and [subscription host](../../scripts/genie_providers.py) | Gate discovery, setup, model calls, history, deletion and resume. Existing personal subscriptions stay personal. |
| [Native bridge](../../android/app/GenieSurface.java), [notifications](../../android/app/ChatNotifications.java) and background jobs | Enforce at the native action and receiving service. Bind notification taps, search, share sheets, receipts and scheduled work to the original profile. |

Show a persistent workspace name and badge in the header and destination in the composer. Keep All scoped to the current profile. Switching cancels the old view's subscriptions and revokes temporary file access. Wipe previews, clipboard offers, drag payloads, cached media and pending notification actions from the next view. Hold unsent work in its original workspace. Opening a restricted action should explain the reason and offer a permitted path or an access request. Never switch to a more permissive profile silently.

## Data and event processing

Give raw, extracted and generated data the same source restrictions. Apply the strictest applicable class to combined outputs. Enforce storage location, encryption, retention, approved destinations and deletion across indexes, embeddings, transcription, caches, backups and support logs. Prevent content from entering cross-tenant search, deduplication or training by default. Isolate agents with their own service identities, filesystem roots, network policies and quotas.

For delayed work, write the business change and outbox entry atomically. Store the network, space, actor, delegated worker, purpose, action, object version, class, approved destination, event ID, causation ID, expiry and originating revision. Resolve sensitive content only after authorization. At execution, intersect the actor's current permissions with the worker's grant. Enforce per-hop authorization, fan-out and recursion limits. Persist an inbox key and outcome per effect at the destination. Retry transient failures within a deadline. Quarantine ambiguity for reconciliation. Revoke old work before replay after recovery.

The pilot runs one synchronous local summary. It reserves each event ID per actor durably before dispatch. Duplicates receive a conflict even after restart. An interrupted event can remain reserved without completing. A transactional queue, delivery receipts, reconciler and cross-service deduplication remain separate milestones.

## Remote access and on-premises AI

Deploy one customer gateway behind a customer-managed private access service. Authenticate people through the customer's identity provider with step-up verification for sensitive operations. Enroll devices using short-lived credentials and protected keys. Tie identity to the network and device. Verify the server and client, validate time, and terminate stale sessions on revocation. The pilot accepts TLS 1.3 with enrolled client certificates and listens on loopback by default. Wide-area routing, user sign-in, automatic rotation, posture checks and failover require deployment work.

The internal inference adapter receives only allowed data on a configured Unix socket. A separately approved external adapter may use a customer contract and customer credentials. No cloud route can be inferred from the model name or a personal subscription. For on-premises-only deployments, omit external adapters and credentials, deny outbound traffic at the workload boundary, and verify actual traffic including DNS, updates, file tools, telemetry, speech and embeddings. A socket path alone cannot prove where an adapter processes data. Test model outage with a monitored zero-egress environment.

Keep core availability independent from analytics, billing, release feeds, public relays and support access. Personal mode works to the extent its local components and chosen dependencies remain available. Managed offline use needs explicit short-lived permission leases for narrowly specified cached data. Deny sensitive exports, tool calls and administrative changes without fresh authority. Make the risk window visible. If time, revocation history or key ownership is uncertain, lock the managed data. Never downgrade a lost managed profile into an independent one.

## Rollout order and decision gates

| Stage | Deliverable and evidence required to advance |
| --- | --- |
| 0 · Pilot | Run the gateway and explorer with synthetic data. Pass cross-network, nested denial, expiry, suspension, replay, recovery and offline checks. |
| 1 · Independence and isolation | Create separate local profiles and stores. Run fresh-install, restore and relay-replacement drills with the original operator blocked. Verify no migration of personal content during beta enrollment. |
| 2 · Beta | Enroll the named owner and two consenting test devices. Verify Lab review, grant expiry, revocation, support access and recovery on actual devices. |
| 3 · Business | Deliver the admin UI, customer identity lifecycle, directory synchronization, audit export and isolated on-premises inference. Exercise remote sign-in, lost devices, credential rotation, data retention, customer restore and an operator-free upgrade. |
| 4 · Enterprise | Add high availability, tenant quotas, signed revisions, independent audit storage, dual-control recovery and customer-held keys. Measure latency, outage recovery, workspace switch privacy and revocation under adversarial load. Complete independent review before consolidating any infrastructure. |
| 5 · Sector pilots | Use synthetic records only until each institution approves its threat model, contracts, training, incident procedures, retention, recovery and independent review. |

**Genie 4School.** Model a district, school and class with changing teacher assignments and separate guardian relationships. Restrict messaging, capture and disclosure by purpose and current assignment. Exercise a substitute teacher's expiry, shared-device handoff, grading-period rollover and correction of an incorrect guardian link.

**Genie Medical.** Model an institution, care team and time-bounded care relationship. Separate clinical and administrative authority. Require explicit purpose, minimum necessary access, carefully reviewed emergency access with justification and post-event review, and a tested downtime procedure. Preserve clinical source-of-record boundaries. No clinical decision or emergency service depends on this pilot.

## Design references

The network and device checks follow [NIST SP 800-207](https://csrc.nist.gov/pubs/sp/800/207/final). The isolation tests and authorization boundaries draw on [OWASP multi-tenant security](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html) and [authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html). Initial US review references for sector teams include [education privacy guidance](https://studentprivacy.ed.gov/resources/protecting-student-privacy-while-using-online-educational-services-requirements-and-best) and the [HHS Security Rule overview](https://www.hhs.gov/hipaa/for-professionals/security/laws-regulations/index.html). Each market, institution and use requires its own review. No certification or legal conclusion is implied.
