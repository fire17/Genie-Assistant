# Genie network gateway

A standalone pilot for Linux and macOS. One binary serves exactly one authority from a private directory. It has no dependency on a Genie account, hosted registry or external Go modules. The [architecture and rollout plan](../../docs/business/README.md) lists what still has to reach the phone. **Use synthetic data only.** This service has no access to existing phone or agent databases.

## Reproduce offline

Use Go 1.26 or later. From this directory, with the toolchain already installed, run

```sh
export GOTOOLCHAIN=local GOPROXY=off
go vet ./...
go test -race -count=1 ./...
go run ./cmd/genie-network check -policy example.json
go run ./cmd/explorer | cmp - ../../docs/business/cases.js
go run ./cmd/explorer -example | cmp - example.json
```

The tests generate short-lived identities in disposable directories, start isolated mutual TLS servers on loopback, and use mock Unix-socket models. They exercise independent restart, overlapping identities, wrong certificates, issuer scope, role expiry, inherited denials, two concurrent deliveries, model cancellation, full audit, policy reload, and root replacement. No real account, certificate, model or network enrollment is required.

## Create an operator-owned pilot

Use a separate OS account, filesystem, CA, server identity, socket namespace and secrets per network. Keep them outside any source checkout or web server. The trusted operator controls the directory and model adapters. The pilot does not defend against a compromised host. Protect backups, apply disk encryption and isolate the process from other customers. Do not use a shared filesystem.

Provide an isolated test CA, a server certificate valid for the test hostname, its private key, and a single current owner client certificate in PEM format with explicit client authentication usage. The owner keeps the corresponding private key on the client. Keep server key permissions at 0600 or stricter. Build into an operator-selected private directory. The following commands assume the named environment variables point to private files and an existing private parent directory.

```sh
umask 077
go build -trimpath -o "$PRIVATE/genie-network" ./cmd/genie-network
"$PRIVATE/genie-network" create -mode managed -network beta \
  -dir "$PRIVATE/beta" -owner-cert "$OWNER_CERT"
"$PRIVATE/genie-network" check -policy "$PRIVATE/beta/policy.json"
"$PRIVATE/genie-network" serve -dir "$PRIVATE/beta" \
  -cert "$SERVER_CERT" -key "$SERVER_KEY" -client-ca "$CLIENT_CA"
```

* `create` refuses an existing directory. It creates a private root with a sample welcome document, policy and revision guard. The root owner ID is `owner`. It binds the SHA-256 fingerprint of the DER client leaf. Verify certificate provenance before enrollment. The service checks trust chains during the handshake. Identity never comes from a client-supplied role, name, header or JSON member.
* `managed` starts with a 30-day policy validity period and no content grants. Owner administration works separately. Renew by publishing a new local revision before expiry. There is no vendor renewal. To read the welcome document, grant the owner the reader role in root and increment the revision.
* `independent` uses a different new directory, separate credentials, one member and one root space. The owner gets explicit internal read and export rights. The initial policy has no expiry. Device certificates still expire. Operate it locally using the same gateway. No network silently switches mode.
* Both start with no enabled providers. The included [example](example.json) shows a larger synthetic structure with deliberately unusable device fingerprints. Never deploy it as a live enrollment list.
* `init -dir DIR` initializes a manually provisioned private directory containing an operator-reviewed policy with no existing guard or log. Do not use it to recover a missing guard. Restore the full state and reconcile against an independently held revision and revocation history.

The server defaults to `127.0.0.1:8443` with TLS 1.3 and required client certificates. For remote pilots, use a customer-controlled private access path that preserves end-to-end mutual TLS, correct server names and identity validation. Do not expose this pilot as a public service. Trust-store and server-key changes require restart. The pilot has no automatic certificate revocation service. Remove the fingerprint in a new revision to disable a lost device. Keep device keys and grants separate across networks.

## Exercise the boundary

Send JSON to `POST /v1/access`. For a test server certificate valid for localhost, the first read below should be denied on a fresh managed root.

```sh
curl --noproxy '*' --cacert "$SERVER_CA" --cert "$OWNER_CERT" --key "$OWNER_KEY" \
  -H 'Content-Type: application/json' --data-binary @- https://localhost:8443/v1/access <<'JSON'
{"network":"beta","revision":1,"resource":"welcome","action":"content.read"}
JSON
```

Use `curl -i` to inspect the status. Publish a second revision with `"grants":[{"member":"owner","role":"reader","space":"root"}]`. Use `"revision":2` in the policy and request. The updated request returns the sample. The stale request remains denied.

| Action | Required request fields in addition to network, revision and action | Effect |
| --- | --- | --- |
| `content.read` | resource | Retrieve a permitted UTF-8 document. |
| `data.export` | resource | Require export and read permissions. The pilot returns the same text. This cannot prevent copying already visible text. |
| `model.local` or `model.external` | resource, provider | Submit only the selected document to the exact approved adapter. No redirects, credentials from callers, alternate providers, tools or automatic retries. |
| `workflow.run` | resource, event | Summarize once through the local provider named `onsite`. Use a new 32-character lowercase hexadecimal ID per event. The gateway reserves that ID per actor before dispatch. |
| `members.manage` | space | Inspect visible paused members in this exact space and obtain its generation. |
| `members.manage` | space, target, suspend, generation | Set a data access hold with a boolean and the current generation. Only the issuer with current authority or the owner can release it. Self-suspension and targeting the owner are blocked. |

A delegated admin can pause only members with underlying read access in that space. A hold affects the exact space. Parent and child policy restrictions still apply. To block a member across the entire network, set `disabled` in a new policy revision. Only the local operator can publish policy. A remote role cannot install code or grant itself access.

Treat 400 as invalid input, 403 as unavailable authority or access, 409 as stale state or a reserved event, 413 as an oversized workflow prompt, 429 as overload, and 503 as unavailable service or uncertain outcome. A lost reply is not proof of failed execution. Reconcile a reserved event before creating any replacement. A completed result is never cached for replay. Recheck the current generation after an interrupted admin change.

## Policy and storage

* Keep IDs stable and unique inside their namespace. IDs start with a lowercase ASCII letter, followed by lowercase letters, digits, underscores or hyphens, up to 63 characters total. Never recycle actor, space or resource IDs. The gateway resolves each resource's space and class from policy and reads the single file `text-<id>` in its locked directory.
* `spaces.root` is the sole tree root. Other spaces have one parent. `groups` include members or other groups. Both structures reject cycles and limit paths to 32 nodes. Roles bundle allowed and denied actions by data class. Bind roles through `grants` to exactly one member or group in one space. Child access requires explicit `subtree`. Grant and policy expiry use UTC Unix seconds. All explicit restrictions win. Unknown actions and classes are rejected.
* Provider allowlists intersect along the whole path. An omitted list authorizes no providers. `local_only` at any ancestor blocks external inference. Restricted documents cannot use export or external inference. Model routes use distinct absolute Unix sockets and fixed model names. The adapter accepts a non-streaming text-only chat completions request at `/v1/chat/completions`. Isolate the model worker, its files and outbound network independently. The gateway cannot attest to what a worker does downstream.
* Validate configuration before an atomic same-directory replacement of `policy.json`. Send SIGHUP to the single gateway process to activate. It cancels in-flight work, refuses a different authority or mode, rejects lower revisions and rejects edits at the same revision. A missing or invalid reload blocks access until recovery with the exact last accepted policy or a newer valid revision. Editing the file alone does not reload it. Use SIGTERM to drain the service. Replace document contents only under the original resource classification. Use a fresh ID for a changed boundary.
* Keep `control.json` with the policy. It stores the accepted digest, revision, holds, generations and consumed event keys. Policy digests detect a changed revision locally. They are not signatures. Whole-directory rollback, host compromise, trusted-clock failure and disaster recovery require independent controls.
* `audit.jsonl` contains decision metadata and opaque member IDs. Restrict it as sensitive operational data. The pilot blocks work when logging is unavailable or the 16 MiB threshold is reached. Rotate while stopped, preserve required evidence privately and restart. The local log is not tamper-proof. Invalid transport requests do not constitute a complete incident log.
* Limits are 64 connections, eight regular and two management requests, 4 KiB request bodies, 2 MiB policy and control documents, 64 KiB model input including workflow instructions, 256 KiB model response and a 30-second inference deadline. There are at most 4,096 active holds and 4,096 reserved workflow events per installation. Exhaustion blocks new reservations. No silent eviction. This bounded single-writer pilot requires a durable transactional store and replay lifecycle before enterprise volume.

See [release gates](../../docs/business/ACCEPTANCE.md) before handling any real organization data.
