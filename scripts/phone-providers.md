# AI conversations on an Android phone

Open **New chat** and choose ChatGPT, Codex or Antigravity. **Manage** opens the full provider list and recent chats. A new install also has **AI providers** below WhatsApp on the welcome screen. An internet connection is necessary. The optional computer connection has its own conversations.

| Choice | What runs on the phone | First connection |
| --- | --- | --- |
| Codex | OpenAI’s unmodified ARM64 Codex App Server, installed as a signed add-on without a launcher icon | Tap **Set up**, download and open the add-on, approve Android’s installer, then return to Genie and tap **Sign in**. Use the device code only on the OpenAI page Genie opens. Use a personal Plus or Pro account with device-code authorization enabled. Turn off automatic purchases. A positive or unverifiable extra credit balance stops this route. |
| ChatGPT | A direct [ChatGPT plan connection for open-source apps](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) | Tap **Continue with ChatGPT** and authorize plan sharing in the system browser. Genie asks Android to close the sign-in tab. If your browser stays open, tap **Open Genie Chat**. Confirm your personal Plus or Pro plan only when app credit use and automatic purchases are off. [Usage settings](https://chatgpt.com/settings/usage) is available if you need to check. |
| Antigravity | Google’s official Android CLI inside Termux on this same phone | Use **Sign in** to get Termux, copy the setup command, complete Google sign-in and paste the local pairing code into the protected Genie field. Keep Termux running. [Google walkthrough](phone-google.md) |

You can start with any single connection. Codex and direct ChatGPT have separate authorizations. A ChatGPT login in another app does not authorize Genie. Usage counts toward your provider's plan. No Genie API key or cloud worker is involved. The direct route relies on your accurate confirmation and continued settings. OpenAI documents that an [app limit below 100% blocks credit use](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites). Genie cannot independently read your tier or that preference on the direct route. Leave it disconnected if the controls are missing. Review settings again before changing your account, plan or spending limits.

## Continue a conversation

Genie waits for the [completion event](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) before showing an answer. If the stream cuts out, the request may already have reached ChatGPT. Genie shows the interruption and never resends it automatically. A new message starts a new request. Previous incomplete requests stay out of the conversation history sent to ChatGPT.

1. Tap a connected provider to start a chat. A new chat creates a fresh session.
2. Tap the name at the top to change who answers. Each provider sees its own history. The new provider gets your next message. To include the last exchange, select the checkbox, review the excerpt and edit it before choosing the provider. You can still remove it before sending.
3. The chat stays on this phone. Reopen it in **Recent chats** or in the Agents inbox. An interrupted turn remains marked uncertain. Check before sending it again. A cancel request cannot recall information the provider has already received.
4. Use **Manage** or **Manage usage** to disconnect. A different account cannot reuse an old session. After a new Google helper session or a Codex logout, start a fresh chat with that provider. Delete a room with the trash icon. Provider history and local runtime data have separate retention.

## Models, effort and attachments

In a ChatGPT or Codex chat, tap **Model & effort** beside the provider name. Choose a model and a reasoning level, then tap **Use in this chat**. The header shows the saved choice. Tap it again to change it. Genie remembers this per provider and chat. The account's catalog determines which levels are available.

Use the paperclip for Gallery, Camera, Document or Audio. The camera shortcut takes a photo. Check each preview and tap **Send**. Remove pending attachments before switching providers or models. Unsent files stay in a private cache with idle expiry. The chat retains the names and types of sent files.

### Agent mode on this phone

ChatGPT and Codex start in Agent mode. Tap **Agent · Files** near the composer to change modes or manage files. Genie remembers the mode per conversation and provider. Codex has separate runtime sessions for Agent and Chat. Direct ChatGPT uses prior completed messages for context in either mode.

* Send a recording or video to keep the original under `inbox/` for the selected provider in this chat. Ask for a still, an MP4 clip or a WAV track. Ask a follow-up about the same file without uploading it again. Keyframe boundaries and Android codec support affect the result.
* The provider receives the filenames and requested tool results, including text, media properties, audio levels or still images. Supported still images, documents and Codex recordings marked as model inputs also go directly to the model. Direct ChatGPT does not receive raw audio or video. Levels and extracted audio do not tell the model what was said.
* The agent can read and write UTF-8 text, and run short calculations in an isolated Lua runtime with no network, shell or general file access. It can use up to 24 tools per turn. Generated media is limited to 64 MiB per file and 128 MiB per turn. These limits apply to output processing. Longer recordings can be processed in sections.
* Expand **Agent activity** for the tool history. Use **Stop** to interrupt a running turn. Already completed files can remain. Open **Agent · Files** and tap **Save** to export an original or an `out/` file to a destination you choose. **Clear files** removes this provider’s working copies for the chat. Deleting the chat clears working copies for every provider in the room. Neither operation recalls exported copies or provider history.

### Chat mode

| Connection | What the recipient gets |
| --- | --- |
| ChatGPT | Original still images and supported documents. For video, four still frames without sound. The [plan connection](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) excludes audio, video and transcription. |
| Codex | Images when supported, four still frames for video, text file contents and original recordings on models marked **Voice**. |
| Antigravity and computer providers | Text, including the contents of supported plain text files. |
| Paired agent | The original file or recording. The agent's own tools determine which formats it can open. |

In Chat mode on a phone model without voice input, tap the microphone to try on-device dictation. Review the resulting text and tap **Send**. This requires an available Android on-device recognizer for the language. Genie never sends the recording to a separate transcription service.

## Privacy and storage

This personal Android build keeps provider rooms in the app’s private, backup-excluded database. It records the prompt, answer, times, provider, status, a local account fingerprint and a session reference. A foreground action supplies each message. There is no automatic routing of WhatsApp, SMS, Gmail, contact or computer content. Anything you paste or explicitly share goes to the provider you choose. Provider-specific sign-ins and requests are subject to that provider's terms and privacy policy.

The direct ChatGPT path asks for OpenID identity, profile and email scopes, renewable access, resource invocation and direct plan use. It uses Android Keystore to protect the stored grant. Disconnect clears tokens and attempts revocation. A registration and host identifier support later sign-in. If revocation cannot be confirmed, remove Genie in ChatGPT settings. OpenAI's [plan inference interface](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) receives the current prompt and a bounded window of completed ChatGPT turns with storage disabled. Codex owns its private login inside Genie’s no-backup directory. The Google CLI owns its login inside Termux. Its link secret lives in Genie memory only. Clear your clipboard after pasting it. Stop the helper with Ctrl+C to invalidate the code. Provider secrets are excluded from the rendered chat.

The app serializes database writes, limits concurrent work to one turn per provider and room, and closes idle worker threads. The local room database has a 48 MiB budget and up to 256 rooms. Delete unwanted rooms if it fills up. The current view loads up to 80 recent turns within a display budget. Direct ChatGPT can include up to 40 recent completed turns within its context budget. Standalone runtime files and provider data use additional space.

## Official runtime updates

The [release workflow](../.github/workflows/codex-runtime.yml) checks OpenAI’s latest stable release every six hours and can run manually. It checks release digests and the Sigstore workflow identity, packages the unchanged binary, boots the ARM64 server for a signed-out protocol check on a separate Linux runner and compares binary digests before signing. [Download the optional ARM64 package](https://github.com/fire17/Genie-Assistant/releases/download/genie-codex/Genie-Codex-arm64.apk) or [check the packaged version](https://github.com/fire17/Genie-Assistant/releases/download/genie-codex/runtime-version.txt). Genie verifies the signing identity on-device. It checks the release when the runtime is installed, caches the result for six hours and blocks use of a known outdated version. Android must approve installation. A failed upstream build, offline device or cached check can delay a new version. A runtime update does not require reinstalling the chat app.

The Google setup checks the latest Android release on each new helper launch. Restart it to pick up a newer release. Direct ChatGPT uses the provider's current plan catalog. There is no downloaded executable for direct ChatGPT.

## Verification boundary

A disposable ARM64 Android 14 emulator ran OpenAI Codex App Server 0.179.0 from the add-on with a temporary matching test signer. It passed initialization, configuration and signed-out account checks. A separate test reached the actual device authorization prompt and stopped before authorization. No user code was retained. The Intel Linux executable failed on an Intel Android emulator, so the add-on is ARM64 only. The on-device database passed duplicate, cancellation, restart, account isolation and context checks. Live signed-in Android replies remain unverified.

Run `ANDROID_SERIAL=emulator-N bash android/provider/probe.sh /path/to/runtime.apk` on a fresh disposable ARM64 emulator using the unsigned workflow artifact. This installs two test-signed packages and checks the signed-out runtime and room database. The routine probe makes no sign-in request. Use an empty emulator without an installed Genie runtime. The native protocol checks under `android/tests/Phone*Check.py` and browser test `node android/test-phone-providers.cjs` use synthetic accounts.
