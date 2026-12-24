# Direct Android QA offers

This is an opt-in discovery channel for **public-safe** QA APKs. Both APKs and the number of recipients are visible on a public prerelease. Anyone can download them. Never use it for private content, owner-only assets, signing material, credentials or personal builds. Targeting controls which phones see an offer in Genie. It confers no access to a phone, data or account.

## On the phone

Install a Genie version that includes direct updates. Keep update checks enabled. Copy the recipient code from the update controls and share it privately with the release operator. The copy action opts this installation in. The clip is marked sensitive and Genie tries to clear its own clip after a minute. Treat it as private even after that time. Disabling direct offers discards the installation's random salt and cancels pending discovery. Copying again after disabling creates a different code. Normal updates remain available.

There is no CCVoice or Genie Link requirement. The code is derived with a local Android Keystore key and never sent to GitHub. All opted-in installations poll the same HTTPS object. Per-offer HMACs cover a fresh nonce, time window, build number, sizes and both APK hashes. They provide recipient matching. Trust in the APK still comes from the pinned Android signer, package, version and integrity checks. Android installation approvals remain in effect. Development mode, if previously enabled, also applies to these offers.

## Release operator

Use a private terminal with the repository owner's existing GitHub CLI access, Python 3.11+, OpenSSL, Android SDK Build Tools 35 and ANDROID_HOME. Never put recipient codes in arguments, files, logs, workflow inputs or shell history. Use the hidden interactive prompt, one code per line, then a blank line.

1. For the first use only, create the dedicated prerelease with explicit publication approval.

   ~~~sh
   gh release create genie-direct --repo fire17/Genie-Assistant --target main --prerelease --title 'Direct Android QA' --notes 'Public signed QA packages. Discovery is opt-in.'
   ~~~

2. Dispatch the build manually from an approved main revision with passing Android Checks for that exact push. iPhone-only and tracker-only pushes skip Android Checks. A manual check cannot qualify those revisions for a direct offer. The manual run produces a new build number that the automatic public publisher excludes. A **push to main** still triggers the ordinary release pipeline separately. Never assume this workflow isolates features already pushed there.

   ~~~sh
   gh workflow run android-build.yml --ref main
   ~~~

   Use the successful build’s numeric run ID. Its package manifest must match the exact commit, attempt, version and signed files. Verify behavior on the intended phone.

3. Validate without uploading by default.

   ~~~sh
   python3 -B android/direct_updates.py --run BUILD_RUN_ID
   ~~~

4. With authorization to publish the public-safe APKs and replace the single active audience, run the same command with `--publish`. Use one operator at a time. Provide all 1–64 recipients together. The default lifetime is 60 minutes. Set `--ttl-minutes` to a value from 1 to 1440. The command verifies the APKs, UI and package manifest, checks the anonymous package downloads and replaces only the direct offer after rechecking approval. It never advances the ordinary release. A failed feed replacement may leave no active offer. Check the direct prerelease before retrying. Remove `offers.txt` there to withdraw discovery early. CDN propagation and the next phone check can delay changes.

This path delivers the full APK only. Ordinary signed OTA updates still use their existing channel. A higher or equal normal build takes priority. Expiry and revocation prevent future acceptance in Genie after revalidation. They cannot retract downloads, undo an installation or recall a handed-off Android installer. Publication does not confirm installation.

Run `python3 -B android/test-direct-updates.py` for the offline synthetic checks.
