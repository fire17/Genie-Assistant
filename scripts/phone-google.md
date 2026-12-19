# Google Antigravity on this phone

Use a personal Google AI Pro or Ultra subscription on your own ARM64 Android phone. The phone runs Google's [unmodified Antigravity CLI](https://antigravity.google/docs/cli/acp/) in Termux. No computer or API key is needed. A network connection is required for setup, sign-in and replies.

## Connect

1. Install [Termux from F-Droid](https://f-droid.org/packages/com.termux/) and open it once. Use a private terminal without session recording or clipboard syncing. Allow space for Python, the Google download and temporary installation files. The Android CLI alone occupies about 270 MiB unpacked at version 1.6.1.
2. Turn off [AI credit overages](https://antigravity.google/docs/cli/credits/), automatic top-ups and pay-as-you-go billing. Leave the provider disconnected if you cannot confirm these settings.
3. In Genie Chat open **New chat → AI providers → This phone → Antigravity**. Copy the setup command from the app, paste it into Termux and run it. Review the confirmation and type `yes` to proceed. The helper installs Python if needed and checks Google's current Android ARM64 release each time it starts. Allow the first download to finish.
4. Follow [Google's sign-in prompts](https://antigravity.google/docs/ide/extensions/acp/) in Termux. Choose your personal subscription. If Google gives you an authorization code, paste it only into Google's terminal prompt.
5. When Termux shows a separate private code beginning with `GGA1-`, copy the entire line into Genie's Antigravity connection dialog within five minutes. Clear the clipboard after pairing. This code grants access to the running helper. Keep it out of chats, screenshots, shell commands and support requests.
6. Leave the terminal running and start an Antigravity chat in Genie. If Android stops the process, repeat setup and start a fresh Google conversation. Check the provider's history before resending an interrupted message.

## Disconnect or switch accounts

Press **Ctrl+C** in Termux to end the helper and invalidate its pairing code. Disconnecting Genie leaves Google's own login and history under Google's control. To [sign out](https://antigravity.google/docs/install/) of this dedicated profile after stopping the helper, run the following in Termux.

```sh
HOME="$HOME/.genie-phone-google/.genie-antigravity" "$HOME/.genie-phone-google/bin/agy" logout
```

Stop the helper before changing accounts or billing settings. A new process has a new identity and cannot resume the previous process's sessions.

## What the connection permits

- The app verifies the setup script, which checks the helper source hashes. An outdated command fails if those files change. Update Genie and copy the command again. The [Google installer](https://antigravity.google/cli/install.sh) downloads the Android package directly and verifies its archive checksum. The helper compares the [release manifest](https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/android_arm64.json) and the installed binary digest on each launch.
- The dedicated Termux directory is `~/.genie-phone-google`. Keep it private and unmodified. Only Google handles its login. The app keeps the local pairing secret in memory. Messages travel between the app and helper on IPv4 loopback, authenticated with fresh challenges and HMAC-SHA-256. This local transport does not encrypt message bodies.
- The helper accepts a status check, one explicit text turn at a time, and cancellation by message ID. It blocks unknown plans, API and Cloud routes, enabled credit fallback and tool approvals. Account-wide purchase settings still require your confirmation. Google may retain conversation data independently.
- A restart clears the helper's in-memory sessions and message IDs. It accepts up to 256 sessions and 4,096 distinct turn IDs per launch. Loss of a reply never triggers an automatic resend.

## Offline checks

Run these from the repository root. The JVM test uses a JDK and the pinned JSON jar from the local test cache. Add `--ci` to the second command to permit downloading that dependency.

```sh
python3 -B scripts/tests/test_genie_phone_google.py
python3 -B android/tests/PhoneGoogleCheck.py
```

These checks exercise the real loopback protocol with a synthetic Google process. A physical ARM64 phone and an explicit personal sign-in are still needed to verify setup and a live reply.
