# Genie provider host

The owner of the computer signs in to a supported subscription in the provider's own app. Genie uses the installed runtime under that same local account. Each phone pairs separately. Only use your own account and devices. Keep account credentials, OTPs and API keys out of Genie.

## Connect once

Open **New chat → AI providers → Pair my computer** on your phone. Use a personal computer, a private OS account and an up-to-date checkout. For Codex, install the [official CLI](https://developers.openai.com/codex/cli/) and choose ChatGPT sign-in with `codex login`. For Google, install [Antigravity CLI](https://antigravity.google/docs/cli/).

On macOS, after the first `doctor` below prepares dependencies, you can double-click [connect-providers.command](connect-providers.command). Option 1 pairs a phone. Option 2 starts Google after pairing. Option 3 checks status. Option 5 enables optional login recovery for Codex. The launcher runs from this checkout and uses the local uv cache.

1. On the Mac, install [uv](https://docs.astral.sh/uv/). Use a reviewed checkout of Genie Assistant. Run the following from its root. The script uses Python 3.11+ and declares its own transport dependencies. Provider apps remain separate installs.

   ```sh
   uv run --script scripts/genie_providers.py doctor
   ```

   This checks the peer transport and subscription routes without sending a prompt. A missing, signed-out, blocked or unavailable route cannot answer. Resolve sign-in and subscription settings in the official app. Discovery results are cached for one minute while the host runs. A manual refresh can recheck after five seconds. The adapter checks eligibility again for every turn.

2. Disable auto-reload, paid top-ups and overage on **every connected account** first. Some provider tools cannot report auto-reload settings. Stop the host before changing accounts or billing, and confirm these settings again before restarting. Use only included subscription usage.

3. In Genie Chat on the phone, open AI provider pairing. Keep the invitation open for the first connection. Run the command in a foreground terminal on your own computer.

   ```sh
   uv run --script scripts/genie_providers.py pair
   ```

   Type `yes` at the first hidden prompt to confirm the billing settings. Genie then checks Codex. If the check fails, press Enter to cancel before using the invitation, or type `yes` again to pair for **Antigravity only**. You can retry setup after fixing Codex in the official app.

   Paste the invitation only when the terminal asks for it. Never put it in a shell argument, a chat message or a URL. A direct chat invitation does not grant provider access. The initial pairing window is five minutes.

4. Pairing starts a background worker and returns a short local channel identifier. If it still says `connecting`, check `status`. After pairing, close the invitation. The computer must stay awake, connected and running the host. When the phone returns to the foreground, Genie refreshes the room list and messages over the paired connection.

When Codex passes the check, Genie stores a hash of the signed-in account's email in the private pairing directory. The phone never receives that identifier. Each Codex turn requires the same account, even in a new room or after a restart. To switch Codex accounts or add Codex to an Antigravity-only pairing, disconnect and pair again. Disconnecting can clear local chat history.

## Connect Antigravity

[Antigravity](genie_runtimes/antigravity.md) requires an explicit Google sign-in in a foreground terminal. Wait for any pending turns to finish, then run these commands.

```sh
uv run --script scripts/genie_providers.py stop
uv run --script scripts/genie_providers.py run --antigravity
```

Follow Google's sign-in instructions and leave this terminal open. Only this worker can use the Google session. The background worker and `doctor` may show `signin` by design. If Google sign-in fails or you interrupt a turn, restart the foreground worker to reconnect. Use Ctrl+C to exit.

## Control the connection

Use the same working copy and OS user. With multiple phones, pass the channel identifier after each command.

| Command | Effect |
| --- | --- |
| `uv run --script scripts/genie_providers.py status` | Check pairing and online status. |
| `uv run --script scripts/genie_providers.py stop` | Stop a worker and disable login recovery. Keep the pairing and local history. |
| `uv run --script scripts/genie_providers.py run` | Resume a stopped worker in this terminal. Use this after a reboot. |
| `uv run --script scripts/genie_providers.py revoke` | Stop the worker and remove this pairing and its host-side room store. |

Disconnect on both devices if one was offline during removal. Deleting a room or revoking the host does not delete provider-side history. Manage that separately in the provider's app.

**Optional macOS login recovery.** The default is off. To start a worker now and at future logins for the current macOS user, first stop the existing worker, then enable recovery for the desired channel.

```sh
uv run --script scripts/genie_providers.py stop
uv run --script scripts/genie_providers.py autostart --enable
uv run --script scripts/genie_providers.py autostart --status
```

Use `autostart --disable` to stop and remove the login service. It cannot open Google sign-in. The login item keeps absolute paths to the script and Python environment, so disable and re-enable it if you move the checkout or clear the uv environment. Keep both in a trusted location. No invitation or account credential goes into the login item.

## What travels

The paired phone may request the catalog, read its own rooms, submit an explicit turn, cancel work or delete a room. It cannot supply a runtime command, a session token or a working directory. A room has its own session per provider. Switching back reuses that provider's session. The host forwards only the submitted turn, including any context the owner explicitly included in it. It never fetches another provider's transcript.

An acceptance acknowledges durable local storage. The phone gets a change signal when the turn finishes. Retrying a transport request with the same message ID cannot run the turn twice. If a worker stops unexpectedly, unfinished turns are marked uncertain on restart. Check the provider's own history before submitting again.

Stop interrupts local processing for the selected message. A delayed Stop cannot interrupt a later message in the same room. The provider may already have received the original message. Wait for a pending turn to finish or stop it before deleting the room.

## Storage and resources

The default private location is `~/.local/share/genie-chat/assistants`. Set `GENIE_CHAT_HOME` to a private directory outside projects and cloud-synced folders to change the parent. Conversations are stored locally in SQLite. Use an encrypted disk. Avoid backups of live pairing files.

Each worker allows three concurrent provider turns across different rooms, up to twelve pending turns and one pending turn per room. It retains up to 256 rooms with the latest 80 messages each. Each submitted turn can contain up to 12,000 characters.

The room database has a 64 MiB budget including a deduplication ledger and a small reserve for recording cancellations and interruptions. When space runs low, the host refuses new work. If a reply will not fit, the host marks delivery uncertain. Check the provider's history before resending.

Deleting a room clears its messages, session references, input digests and local work directory. Opaque message IDs remain to prevent duplicate dispatch until the pairing is revoked. Provider-managed data has its own retention settings.

## Verify without accounts

```sh
uv run --with iroh==1.1.0 python -B scripts/tests/test_genie_providers.py
```

These tests use fake provider adapters. The transport test uses a real local Iroh connection with ephemeral identities and relays disabled. Tests isolate pairings and simulate macOS login services in temporary directories.
