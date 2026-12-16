# Genie Composer

[Install or open the web editor](https://assistant.akeyo.io/composer/) · [Open the phone](https://assistant.akeyo.io/)

## Choose a host

| Host | Voice and editing | Moving text |
| --- | --- | --- |
| Mac panel on macOS 14 or later | Live Genie through a running local service. Manual editing and device readback also work without the service. | Select or insert in a compatible focused field via Accessibility, or use Copy. |
| Connected browser | The same Genie session and voice trace protocol as the assistant, served alongside the private service. | Copy or use the system share sheet. |
| Public web app on macOS, Windows, Linux, iPhone and Android | Local draft editor, readback, simple voice commands on supported browsers and keyboard dictation. Browser recognition may use a browser provider. | Copy or share. |

On a phone use Add to Home Screen. On a desktop use the browser’s install command where available. The app shell works offline after the first successful load. Device speech availability depends on the browser, network and installed voices. The public site has no connection to a personal Genie service.

Try “change Monday to Friday”, “add a red heart”, “undo” or “read it back” in device dictation. Use “write literally” before a phrase that sounds like a command. Select a passage to limit an edit. A connected Genie session additionally handles open-ended instructions, clarifications, corrections, contextual readback and private audio replay. Device-mode speech and clipboard actions do not create private Genie traces.

## Mac

1. Open Genie Composer. Drag the small bar anywhere. Click the wave to open the draft or tap the microphone to dictate. The waveform in the menu bar also has a show or hide command.
2. Focus a destination field. Press **Option + Shift + Space** to start and again to finish. Click the destination name when you want to bring its selected text into Composer. The app never imports the full surrounding document automatically.
3. Review the draft. Press **Command + Return** or click **Insert**. Insertion replaces the selection or writes at the caret. It does not send a message. Use **Escape** to finish listening or fold the panel. To change destinations, focus the new field and choose **Use current text field** from the menu bar.
4. Give microphone permission on first use. For insertion, choose **Allow insertion** in preferences and enable Genie Composer in macOS Accessibility, then refocus the field and reopen. Protected inputs and controls that cannot expose a writable selection are excluded. Copy remains available for manual paste.

A folded empty panel releases its web view. A folded draft stays in memory while the app is running. Copy important unsent drafts before quitting. Completed connected voice turns can be reviewed in local Compose Replay. There is no auto-send or global keyboard monitor.

## One editor

The assistant and standalone builds include the same `src/composer/engine/writer.js` and `language.js`. They own turn order, stale-result rejection, selection checks, undo and redo, caption classification and readback scope. The connected hosts also share `compose-trace.js`. `app/session.js` adapts the standalone UI to this contract. `browser.js`, `device.js` and `mac.js` supply transport and host actions. The private Realtime editor runs once in the owner's service, outside the Pages release.

The Mac app uses an AppKit panel and system WebKit. Only the packaged view can invoke native actions. The microphone capture path sends PCM from AVAudioEngine to the loopback session without forwarding audio samples through the web view. The static web service worker is scoped to Composer. It caches only shipped assets. Never put tokens, transcripts, local configuration or a public proxy to the owner's computer in the static build.

Change the shared sources once, then rebuild each host. CI checks that each contains the same engine. Existing installed Mac binaries need a rebuild to receive new client code. A future native input extension on another system should provide only its own insertion and permission adapter. A PWA does not grant system-wide access to other apps.

## Build and test

From the repository root with Node.js, rebuild and check the public assets.

```sh
node src/chat/build.cjs
node src/composer/build.cjs
node scripts/composer.cjs
node scripts/library.cjs
```

For the browser check serve `docs` with a local static server and run `node scripts/composer-browser.cjs http://127.0.0.1:8080/` with Playwright Core and Chromium installed. It feeds synthetic transcript events into a fresh profile.

On a Mac with Swift and the Command Line Tools, run `macos/build.sh`. The local build is ad hoc signed and lands in `build/Genie Composer.app`. This is a source build, without distribution notarization. The linked owner service runs separately on loopback port 43721. If the private service is installed, set `GENIE_SERVICE_DIR` to its absolute directory during the build to enable launch on demand. This optional path stays in the local bundle. Do not distribute a configured bundle. Build the connected browser host with `node src/composer/build.cjs local OUTPUT_DIRECTORY` and serve it at `/composer/` on the private service origin.
