# Connect Google Antigravity

For ARM64 Android without a computer, follow [Google Antigravity on this phone](../phone-google.md). The steps below use your own computer as the host for your Google AI Pro or Ultra subscription. Genie is a chat client for Google's [unmodified Antigravity ACP server](https://antigravity.google/docs/ide/extensions/acp/). [Google's terms](https://antigravity.google/terms/) allow this interface for individual use and prohibit credential extraction, pooling seats and raw model proxying.

## Start a connection

1. Install [Antigravity CLI](https://antigravity.google/docs/cli/) from Google and make sure `agy acp --help` works in your terminal.
2. Complete [Genie provider pairing](../genie-provider-host.md). After any pending turns finish, stop that channel's background host. From the repository root run the following commands, replacing `CHANNEL` with the local channel ID printed by pairing.

   ```sh
   uv run --script scripts/genie_providers.py stop CHANNEL
   uv run --script scripts/genie_providers.py run CHANNEL --antigravity
   ```

3. Complete Google's sign-in if prompted. Keep the terminal open. Refresh providers in Genie Chat, select Antigravity and send a message. Only this foreground command can start Google sign-in. The standalone `doctor` command and a background host show Google as signed out.

Switching away and back resumes the same Google conversation during this connection. The runtime exposes the plan without a reliable account identifier. After a restart, sign-in change or interrupted ACP stream, start a new Google chat. Your existing Genie transcript remains available. Press Ctrl+C to stop the foreground host. Stopping the host does not revoke Google's saved login.

## What Genie checks

* Google handles login and credential storage. Genie gives its CLI process a separate home at `~/.genie-antigravity` on the first explicit connection. Keep it separate from your normal Antigravity setup and leave it unmodified.
* The adapter requires a recognized personal subscription in Google's sign-in result. It starts the new profile with strict tool permissions, Auto mode off and `useG1Credits` off. [Google omits defaults from settings](https://antigravity.google/docs/settings/). The adapter accepts a missing credit flag because Google documents it as off by default. A changed profile, enabled [credit overages](https://antigravity.google/docs/plans/), API or Cloud configuration (including [Application Default Credentials](https://antigravity.google/docs/install/)), or an unsupported tier blocks sends. Genie has no paid fallback.
* Each turn uses a private empty directory. The adapter disables default customizations, selects review mode, refuses incoming tool permissions and accepts text replies for the requested session only. Google turns run one at a time on this connection. Cancellation keeps the connection open when Google acknowledges it. If the connection drops, check the turn's status before sending again.
* Google retains its own conversation data independently of the Genie room. Deleting a Genie room does not delete provider history.

Run `python3 -B scripts/tests/test_genie_antigravity.py` for offline tests with a fake ACP process. The installed CLI's sign-in-free handshake can establish protocol support. A real subscription and an explicit foreground sign-in are needed to verify a live reply.
