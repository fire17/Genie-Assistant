# Genie Chat updates

**Settings → Releases** and **Inbox → ⋮ → Releases** show the active version, the Android base if it differs, and previous release notes in Hebrew or English. After an upgrade the first healthy inbox shows what changed once. A new installation starts with the usual onboarding. Detection, downloading and activation are separate.

- **Check for updates automatically** defaults to on and respects the previous opt-out. Genie checks the small public channel manifest once a minute while Chat is active. Android schedules background checks at its [minimum periodic interval](https://developer.android.com/reference/android/app/job/JobInfo#getMinPeriodMillis()) or later. No pairing or account is required. GitHub receives ordinary network request metadata. Both Wi-Fi and mobile data are supported. Carrier charges may apply.
- A compact inbox banner and the Releases screen offer the discovered version. Only a tap requests a download. Genie checks the offer again before proceeding. If the channel changed, the newer version requires its own tap. Turning checks off cancels scheduled checks and ongoing transfers. It cannot undo a completed transfer or a handoff to Android.
- Compatible signed UI changes can activate immediately in an idle inbox or Releases. If a call, a draft or another task takes priority, return to the inbox and tap Continue or reopen Chat. This requires no installer permission. A network or signature failure stops the transfer.
- A native change or a failed UI trial requires the signed APK. Android can request install permission and confirmation. Declining leaves the existing version available. There is no background installation or automatic retry. Earlier clients use their existing update policy until they receive the first banner-capable APK.

The update pill at the top of the welcome screen also opens Releases. **Check now** refreshes the public offer while automatic checks are enabled. It does not require pairing and never starts an installation. An offer found in the background survives a restart. If the network is down the screen distinguishes the remembered offer from a fresh check. Disabling checks removes the saved offer.

### Returning to development Live

During developer sharing, the Live start card offers **Resume Live after updates**. The choice starts off and is remembered for that pairing. Tap **Start Live** with the option checked to allow a fresh foreground voice session after each Genie update that interrupts active Live. A muted microphone or muted Live voice prevents return. The first APK with this option cannot restore a call from an earlier build.

A signed UI update passes the request only to its recreated screen. For a signed APK, Android review and a matching package replacement must succeed on the same boot. If Android blocks automatic return, use the Genie update notification. An ordinary app launch cannot start Live. The return expires two minutes after handoff. The same paired computer must reconnect with developer sharing still enabled. Keep Genie visible and unlocked. Tap **Cancel** during the five-second countdown to leave Live off. **End Live** and **Stop developer sharing** remain independent.

The new microphone session uses Codex and shares both caption streams with that Lab. Automatic task forwarding is off again. No prior captions, tasks or screen capture permissions transfer. Check the option before your next manual start to change the preference.

### Maintaining the history

For simultaneous changes use [the worktree queue](../scripts/PARALLEL.md) with bilingual notes. It composes one entry for the batch. For a standalone manual release include reviewed, user-facing notes in `src/chat/releases.json` for each Android release before building the shared page. Use the Android build number, a brief title and concrete changes in both languages. Keep previous published versions in descending order. Remove skipped candidates. The notes ship inside the signed page, work offline and are displayed as plain text. The web demo labels its latest entry as a preview.

### Release designations

Each new Android batch from the queue has `"stage": "development"` in its release note. Existing notes without a designation stay unlabelled. The Releases screen shows the stage alongside the version, separately from installation status and the phone's Development updates switch. A signed build or a successful QA job alone never grants beta or stable status.

Record a reviewed change for an existing Android build in `src/chat/release-designations.json`. Use the exact version as the key. For example, `{"123": {"stage": "experiment", "cohort": "B2"}}` labels only build 123. Allowed stages are `development`, `qa`, `beta-ready`, `stable` and `experiment`. Only experiments can carry an optional public group code, one uppercase letter followed by an optional number from 1 to 99. Never include a recipient or device identifier. Unmatched versions fail validation. Run `node --test scripts/test-release-history.cjs` before submission.

The next signed page embeds this reviewed history. Labels do not change distribution or target devices. The web app uses its own release notes and version numbers.

## Publish once for all Android QA installs

1. Prepare an Android change and release notes. Rebuild a shared interface change with `node src/chat/build.cjs`. The owner's reviewed push to `main` starts the standard [Android build](https://github.com/fire17/Genie-Assistant/actions/workflows/android-build.yml). GitHub Actions handles signing, checks and upload. The owner's computer can go offline after the push.
2. Check **Android · Publish updates → Public QA updates**. Each promotion uploads a signed UI bundle, a smaller ARM64 APK and a universal APK. Before changing the [public feed](https://github.com/fire17/Genie-Assistant/releases/download/genie-qa/update.txt), a fresh process uses Android's download code to fetch all three anonymously and compare their bytes with the verified files. After promotion, both package selections must see the new feed before cleanup. On a timeout, rerun the failed publishing job on the automatic publisher. An identical feed is left in place.
3. Phones with automatic checks enabled discover the release directly from GitHub over an internet connection. The user taps the banner or opens **Settings → Releases**. A compatible installation receives the small OTA. A different native host uses its matching APK. No device list, Genie Link, account, running companion or messaging session is involved. For a first install or a client predating the updater, use the [public APK downloads](https://github.com/fire17/Genie-Assistant/releases/tag/genie-qa).

The read-only **QA eligibility** job waits for Checks on the build commit. Only **Public QA updates** joins the channel queue. Pending promotions can wait together. A delayed retry cannot lower the advertised version. The publisher verifies the exact build and Checks attempts again before staging packages and switching the feed. Development has its own queue and does not wait for QA eligibility.

### Parallel Android builds

The APK job prepares Kotlin, Java, DEX, native core and UI resources on the same runner while the four client jobs compile WhatsApp and Meta. With four or more logical CPUs and at least 4 GiB available, the UI and native compilers also run concurrently. Smaller runners prepare those inputs sequentially. The `abi-join` timing covers the remaining wait and verified downloads. Concurrent stage times overlap, so compare elapsed timestamps for the full build.

The join accepts only successful matrix jobs for this run and commit. It checks each archive digest, the two expected filenames and their ELF architectures before signing credentials become available. A failed client job blocks packaging. On a partial rerun, an unchanged sibling can come only from a successful attempt of the same run. Rerun all jobs if an artifact expired or the bounded join timed out. Local `android/build.sh` remains a single command.

Run `python3 -B android/test-abi-join.py` and `python3 -B android/test-build-timing.py` for offline checks.

Pushes confined to the iPhone app, its web assets or the requirements tracker skip the seven Android Checks jobs. Pages preview still checks the tracker and both browser broadcast layouts. A shared, Android or unknown path in the same push starts all seven jobs. Pull requests and manual checks retain full coverage. Public QA and direct offers still require passing Android Checks on the exact main push. A skipped push cannot qualify a manual APK for a direct offer. Use a reviewed Android revision with passing checks. Run `python3 -B android/test-workflow-paths.py` when changing either workflow.

### Owner commands

Start from a clean local `main` with the reviewed Android change committed. Use the full commit ID from the review. Run these commands from the repository root. The first command pushes exactly that commit to the public repository and starts the normal signed pipeline. It never signs on the phone or uploads arbitrary files.

```sh
python3 -B android/release_channel.py publish REVIEWED_COMMIT_SHA
python3 -B android/release_channel.py status REVIEWED_COMMIT_SHA
```

Run the status command without a revision to inspect the latest owner Android build, even after a documentation commit. A successful build is only a candidate. Check that the public version matches the build. If the automatic publisher failed transiently, use `python3 -B android/release_channel.py retry REVIEWED_COMMIT_SHA PUBLISH_RUN_ID` after the checks pass. If code needs fixing, publish a new reviewed revision. Manual builds and private delivery commands do not publish to everyone.

To audit the current release independently, run `python3 -B android/check_channel.py` from the repository root with Python 3.11+, JDK 17 on PATH and Android build tools 35.0.0 under `ANDROID_HOME`. The read-only check downloads both APKs and the UI to temporary storage, validates the signatures and ABI sets, and compares the UI with both packages. It needs no GitHub login or signing material. It does not publish or install anything.

## Public QA channel

Only standard owner pushes to main can advance the [QA prerelease](https://github.com/fire17/Genie-Assistant/releases/tag/genie-qa). The owner can still fetch the signed ARM64 artifact as soon as the build uploads it. Automatic distribution requires successful Android Checks for the exact revision and a matching build manifest. Direct device testing happens on the authorized physical phone after delivery. Device testing is independent of publication. The development operator uses the selected physical phone when its development switch is on. A fresh off signal allows a background diagnostic run. Missing or expired observations defer that choice. A manual build cannot promote to this channel.

The publisher fetches both APKs, the UI bundle and their manifest from the same owner build. It validates the commit, run, attempt, version, lengths and hashes. Both APKs are verified for signer, version, package, ABI and shared UI. The publisher verifies the packages, uploads them, checks GitHub digests, then publishes the one-line feed `qa1 VERSION ARM64_BYTES ARM64_SHA256 UNIVERSAL_BYTES UNIVERSAL_SHA256`. It retains the previous advertised release during rollout, even when an intermediate build was staged and skipped. Transient errors removing older files are retried only while the feed and file still match. Repeated failures leave older files in place for the next release and emit a warning.

The Android client builds download URLs itself and accepts only newer releases. APKs must match the application ID, version, length, SHA-256 and pinned QA certificate. The installer reads private verified files only. An APK received in a conversation is a user attachment and cannot enter this updater.

The UI bundle carries the same HTML, CSS, scripts and inline assets as the packaged page in both signed APKs. It contains no new Android bytecode, permissions or native libraries. The signer binds the revision, native input fingerprint and uncompressed page hash in a fixed 76-byte header signed with the QA RSA key. The publisher and phone check the signature. The client limits transfers to 16 MiB and unpacked pages to 32 MiB. After verification the phone atomically replaces one private file. It verifies again on a cold start. A corrupt file, failed initialization or interrupted trial returns to the bundled UI. The failed UI revision is skipped and the signed APK path remains available. A native update invalidates the previous staged copy.

Run `python3 -B android/test-updates.py`, `python3 -B android/test-ui-updates.py` and `python3 -B android/test-ui-activation.py` with Python 3.11+ and JDK 17. Signer and restart tests use disposable keys and local data. For hardware testing, start with the updater installed. Publish a compatible visual change and check that only the UI revision advances. Then change a native input. Verify that the banner waits, Android review follows only a tap, cancellation leaves the original app running, and notes appear only after upgrading.

This channel is for direct QA distribution. A Play release needs a separate review and [Play update flow](https://developer.android.com/guide/playcore/in-app-updates). The public Composer PWA stages complete offline releases and checks for a fresh page on navigation. Open editors are preserved. Native desktop packages have their own distribution path.

## Verify on the target phone

Observe the advertised revision and the connected phone’s build and UI separately. With a compatible signed update verify the active UI, release notes and persistence on reopening. With a new native host wait for Android’s installation approval and confirm the installed build. In development mode verify continuity of an existing session and respect explicit stop. An upload alone does not establish any of these outcomes.
