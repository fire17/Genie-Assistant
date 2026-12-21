# Genie Chat updates

**Settings → Releases** and **Inbox → ⋮ → Releases** show the active version, the Android base if it differs, and previous release notes in Hebrew or English. After an upgrade the first healthy inbox shows what changed once. A new installation starts with the usual onboarding. Detection, downloading and activation are separate.

- **Check for updates automatically** defaults to on and respects the previous opt-out. Genie checks the small public channel manifest once a minute while Chat is active. Android schedules background checks at its [minimum periodic interval](https://developer.android.com/reference/android/app/job/JobInfo#getMinPeriodMillis()) or later. No pairing or account is required. GitHub receives ordinary network request metadata. Both Wi-Fi and mobile data are supported. Carrier charges may apply.
- A compact inbox banner and the Releases screen offer the discovered version. Only a tap requests a download. Genie checks the offer again before proceeding. If the channel changed, the newer version requires its own tap. Turning checks off cancels scheduled checks and ongoing transfers. It cannot undo a completed transfer or a handoff to Android.
- Compatible signed UI changes can activate immediately in an idle inbox or Releases. If a call, a draft or another task takes priority, return to the inbox and tap Continue or reopen Chat. This requires no installer permission. A network or signature failure stops the transfer.
- A native change or a failed UI trial requires the signed APK. Android can request install permission and confirmation. Declining leaves the existing version available. There is no background installation or automatic retry. Earlier clients use their existing update policy until they receive the first banner-capable APK.

The update pill at the top of the welcome screen also opens Releases. **Check now** refreshes the public offer while automatic checks are enabled. It does not require pairing and never starts an installation. An offer found in the background survives a restart. If the network is down the screen distinguishes the remembered offer from a fresh check. Disabling checks removes the saved offer.

### Maintaining the history

Include reviewed, user-facing notes in `src/chat/releases.json` for each Android release before building the shared page. Use the Android build number, a brief title and concrete changes in both languages. Keep previous published versions in descending order. Remove skipped candidates. The notes ship inside the signed page, work offline and are displayed as plain text. The web demo labels its latest entry as a preview.

## Publish once for all Android QA installs

1. Prepare an Android change and release notes. Rebuild a shared interface change with `node src/chat/build.cjs`. The owner's reviewed push to `main` starts the standard [Android build](https://github.com/fire17/Genie-Assistant/actions/workflows/android-build.yml). GitHub Actions handles signing, checks and upload. The owner's computer can go offline after the push.
2. Check **Android · Device lab → Public QA updates**. Each promotion uploads a signed UI bundle, a smaller ARM64 APK and a universal APK. Before changing the [public feed](https://github.com/fire17/Genie-Assistant/releases/download/genie-qa/update.txt), a fresh process uses Android's download code to fetch all three anonymously and compare their bytes with the verified files. After promotion, both package selections must see the new feed before cleanup. On a timeout, rerun the failed publishing job on the original automatic lab. An identical feed is left in place.
3. Phones with automatic checks enabled discover the release directly from GitHub over an internet connection. The user taps the banner or opens **Settings → Releases**. A compatible installation receives the small OTA. A different native host uses its matching APK. No device list, Genie Link, account, running companion or messaging session is involved. For a first install or a client predating the updater, use the [public APK downloads](https://github.com/fire17/Genie-Assistant/releases/tag/genie-qa).

### Owner commands

Start from a clean local `main` with the reviewed Android change committed. Use the full commit ID from the review. Run these commands from the repository root. The first command pushes exactly that commit to the public repository and starts the normal signed pipeline. It never signs on the phone or uploads arbitrary files.

```sh
python3 -B android/release_channel.py publish REVIEWED_COMMIT_SHA
python3 -B android/release_channel.py status REVIEWED_COMMIT_SHA
```

Run the status command without a revision to inspect the latest owner Android build, even after a documentation commit. A successful build is only a candidate. Check that the public version matches the build. If the original automatic lab failed transiently, use `python3 -B android/release_channel.py retry REVIEWED_COMMIT_SHA LAB_RUN_ID` after the checks pass. If code needs fixing, publish a new reviewed revision. Manual builds and private delivery commands do not publish to everyone.

To audit the current release independently, run `python3 -B android/check_channel.py` from the repository root with Python 3.11+, JDK 17 on PATH and Android build tools 35.0.0 under `ANDROID_HOME`. The read-only check downloads both APKs and the UI to temporary storage, validates the signatures and ABI sets, and compares the UI with both packages. It needs no GitHub login or signing material. It does not publish or install anything.

## Public QA channel

Only standard owner pushes to main can advance the [QA prerelease](https://github.com/fire17/Genie-Assistant/releases/tag/genie-qa). The owner can still fetch the signed ARM64 artifact as soon as the build uploads it. Automatic distribution waits for the full **Android · Device lab** to pass. Its separate **Public QA updates** job is the only publisher. Failed, cancelled or skipped tests leave the feed unchanged. Manual labs, interactive sessions and isolated agent tests never publish. After a transient failure, rerun the original automatic lab for the same build attempt.

The publisher fetches both APKs and the UI bundle from the original build run. It rejects a superseded run attempt and checks the universal APK against the SHA-256 recorded by the emulator lab. The ARM64 APK is verified separately by signer, version, package, ABI and shared UI. The emulator exercises the universal APK. The publisher verifies the packages, uploads them, checks GitHub digests, then publishes the one-line feed `qa1 VERSION ARM64_BYTES ARM64_SHA256 UNIVERSAL_BYTES UNIVERSAL_SHA256`. It retains the previous advertised release during rollout, even when an intermediate build was staged and skipped. Transient errors removing older files are retried only while the feed and file still match. Repeated failures leave older files in place for the next release and emit a warning.

The Android client builds download URLs itself and accepts only newer releases. APKs must match the application ID, version, length, SHA-256 and pinned QA certificate. The installer reads private verified files only. An APK received in a conversation is a user attachment and cannot enter this updater.

The UI bundle carries the same HTML, CSS, scripts and inline assets as the packaged page in both signed APKs. It contains no new Android bytecode, permissions or native libraries. The signer binds the revision, native input fingerprint and uncompressed page hash in a fixed 76-byte header signed with the QA RSA key. The publisher and phone check the signature. The client limits transfers to 16 MiB and unpacked pages to 32 MiB. After verification the phone atomically replaces one private file. It verifies again on a cold start. A corrupt file, failed initialization or interrupted trial returns to the bundled UI. The failed UI revision is skipped and the signed APK path remains available. A native update invalidates the previous staged copy.

Run `python3 -B android/test-updates.py`, `python3 -B android/test-ui-updates.py` and `python3 -B android/test-ui-activation.py` with Python 3.11+ and JDK 17. Signer and restart tests use disposable keys and local data. For hardware testing, start with the updater installed. Publish a compatible visual change and check that only the UI revision advances. Then change a native input. Verify that the banner waits, Android review follows only a tap, cancellation leaves the original app running, and notes appear only after upgrading.

This channel is for direct QA distribution. A Play release needs a separate review and [Play update flow](https://developer.android.com/guide/playcore/in-app-updates). The public Composer PWA stages complete offline releases and checks for a fresh page on navigation. Open editors are preserved. Native desktop packages have their own distribution path.

## Repeating the Android check

Run **Android · UI update proof** on main with the Actions run ID of a previous successful banner-capable Android build. Choose one with the same native inputs as the current channel and an unexpired universal artifact. The workflow installs the older APK on an empty Android 14 guest, opens the demo and leaves the update banner untouched for another polling interval. It checks for premature transfers, taps the exact release, verifies the active page and its notes, then restarts offline with the original APK. No pairing or personal account is used.

For the full package path, select **apk** and choose an earlier build with a different native host. The disposable guest checks the downloaded APK against the public manifest and stops at Android’s confirmation screen. The installed version must remain unchanged until the user approves.
