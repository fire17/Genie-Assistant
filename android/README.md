# Genie on Android

The Android QA package is `io.akeyo.genie.qa`. It registers a digital assistant and a system-bound voice interaction session. It leaves the Home role to your existing launcher. The magic line, widgets and chat renderer load from bundled assets on an isolated origin. The chat history is demonstration data and the widgets use the same local storage as the preview.

## Set up your phone

1. Install the signed APK, open Genie and tap **Set as assistant**. In the Android dialog choose **Genie** and confirm. If Android skips the dialog, open **Settings → Android defaults** in Genie and select Genie under **Digital assistant app**.
2. Choose **Connect Genie Link** or **Skip for now**. Pair later with **Settings → Genie Link**. The Android speech recognizer handles unpaired commands where available.
3. On the owner computer open **More → Genie Link · Android** on the local Genie site. Generate a private five-minute code and enter it on the phone. Compare all eight fingerprint characters, then approve on your computer only if they match.
4. Invoke the system assistant or tap the light. Allow microphone access when prompted. Tap the light again to end. The active call stops when the app backgrounds.

The phone and computer derive separate Iroh identities from a random 100-bit code. The computer verifies a challenge encrypted to the phone's Android Keystore key. After explicit approval, it wraps a dedicated app credential and session configuration for that phone. The APK contains no APIPlan key. Direct Realtime 2.1 then works while the computer is offline. The phone uses a native microphone, TLS WebSocket with an authorization header, the shared phone action handler and local reply playback. Direct calls do not use the computer's transcript archive or Compose editor.

**Share diagnostics** is optional. It sends assistant selection, call state and a limited set of errors for up to 15 minutes. Close it from either device or leave Genie. The connection cannot read messages, audio or screens or send remote commands. **Remove voice access** deletes the local key and encrypted credential. Revoke the dedicated key at the provider if you lose your phone. This is a private owner build. Account sign-in is planned.

## Three separate workflows

- **Android · Build APK** packages and signs the app on main. It uploads `Genie-APK/Genie.apk`. It has no dependency on checks and no test step. The signing secrets are a dedicated base64 QA keystore and its password. Local builds without secrets use a temporary key.
- **Android · Checks** runs in parallel. It validates Java, shell and UI integration and exercises the peer protocol. Pages and Composer checks keep their own workflow.
- **Android · Device lab** runs on owner dispatch only. Give it a successful main APK workflow run ID for a proof-only test. It installs that exact artifact on a disposable Android 14 x86_64 emulator with KVM. The runner interacts with Android’s system chooser and records the welcome, selection, Genie Link and assistant screens in `Genie-proof`. It checks the system invocation, magic line, sound routing and a one-time cryptographic challenge without provisioning any account. An interactive QA run requires an authenticated owner bridge and viewer. Sessions end after 20 minutes at most. The job has a 30 minute limit including setup. No external ADB port is exposed.

Use JDK 17 and an Android SDK containing platform 35 and build-tools 35.0.0. Run `android/build.sh` from the repository. For a CI artifact use an authenticated GitHub CLI and Python 3.11 or newer. The delivery helper checks the workflow, QA certificate and package name before handing the APK to the paired local transfer utility. The installer still needs phone-side consent.

```sh
python3 android/ship.py --phone --proof
python3 android/ship.py --run BUILD_RUN_ID --phone
```

## Using Genie Link with the disposable emulator

Open Android beside the phone preview or in More. On the paired Mac, choose **Start Android lab**. After startup, use **Test sound**, enable the microphone and tap the magic line. Taps and drags on the screen drive the emulator. Use Home to return to Genie. To switch to another browser, copy the private Pages link, disconnect the current viewer and open the link on the other device. Anyone with the link can control this test device while it is valid. Keep the link private. Do not use personal accounts or sensitive content in a shared CI environment.

The bridge can also be launched from a trusted local checkout with `iroh==1.1.0`, `websockets==13.1`, Python 3.11+ and the authenticated GitHub CLI. Configure a dedicated random 32-byte hex seed as the repository secret `GENIE_LAB_SEED` and a matching private file outside the checkout. Keep the invitation outside the checkout too. The local Genie service must be listening on port 43721 for voice.

```sh
python3 android/lab/link.py --seed "$PRIVATE_SEED_FILE" --invite "$PRIVATE_INVITE_FILE"
```

The browser uses the Irohman WebAssembly bindings in `docs/device` from [fire17/irohman](https://github.com/fire17/irohman) under its included MIT license. The browser's encrypted Iroh traffic uses a relay. The runner terminates that connection, handles touch and display, and connects to a shell-only abstract socket on the emulator. A second pinned Iroh connection carries voice between the runner and the local Realtime service. The browser does not get service credentials. Both public keys and a random session ID are public workflow parameters. The invitation holds the viewer's private key in a URL fragment which the page removes from history. One viewer at a time can connect.

Microphone input is 24 kHz mono PCM. The app receives it via its QA adapter, animates the user waves and forwards it to the local service. The reply passes through the guest Web Audio player. The guest returns the same PCM to the viewer. This tests Genie audio routing. It cannot attest to Android's physical microphone, the speaker, echo cancellation, other apps' audio or the quality of every network. Calls use the local service's normal archive policy. The workflow uploads no interactive screenshots, user audio, transcripts or invites. Connection health is visible only during a session. To end a session immediately, cancel its workflow in Actions.

## Repeat the checks

Run `python3 -m unittest discover -s android/lab` with Pillow and the bridge dependencies installed. To measure the live browser connection, use a fresh guest with no other viewer. Install Playwright Core and Chromium for the test host, then run the following commands. The test uses a synthetic audio device, confirms an actual frame and returned audio samples, and disconnects.

```sh
GENIE_LAB_INVITE="$PRIVATE_INVITE_FILE" node scripts/device-browser.cjs
GENIE_LAB_INVITE="$PRIVATE_INVITE_FILE" node scripts/device-browser.cjs --pages
```

The UI displays the latest heartbeat round trip, the screen capture rate and cumulative seconds of guest mic and reply PCM. Only changed regions cross the display channel after the first image. Up to two images can be outstanding before capture waits for the viewer. A low capture rate or missing voice link triggers an in-session diagnostic. Check the GitHub job summary for step-specific recovery suggestions after a failed preflight.
