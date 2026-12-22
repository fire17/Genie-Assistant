# Android release controls

The operator can pause one release, withdraw it, select an audience or choose a reveal time. An eligible device still uses the existing verified OTA or Android installer. The policy carries no code, credentials, device identifiers, account details, URLs or package bytes. The operator never receives an installation's random cohort seed or chosen bucket.

## Operator procedure

1. Require a client with these controls. Keep the QA prerelease public and the signing identity unchanged. Before the first controlled rollout, dispatch the owner-only workflow from main with `action=init`. This creates an empty signed policy. Confirm the workflow succeeded. No release is restricted by initialization.
2. Dispatch one change at a time, wait for completion, then verify on representative test devices. Stage policies **before** advertising the build. Legacy clients have no controls. A private or experimental binary must not be placed on a public feed.
3. The owner workflow renews the unchanged policy monthly. If scheduled runs stop or are disabled, dispatch `action=refresh` before the policy reaches 90 days old. Every mutation also renews the policy. After expiry enrolled clients defer new installs until the next valid policy. Their active installation remains usable.

Use the repository owner's authenticated CLI. Replace the example numbers with reviewed build numbers.

~~~sh
gh workflow run release_control.yml --ref main -f action=init
gh workflow run release_control.yml --ref main -f action='freeze 501'
gh workflow run release_control.yml --ref main -f action='roll 501 42 0 500 0 0'
gh workflow run release_control.yml --ref main -f action='roll 501 42 0 5000 0 0'
gh workflow run release_control.yml --ref main -f action='open 501'
~~~

| Action | Effect |
| --- | --- |
| `freeze VERSION` | Stop new offers and activations. A verified staged file can stay on disk. Replace the freeze with a new rollout to resume a limited release. |
| `open VERSION` | Remove a freeze or limited rollout and allow the entire eligible audience. |
| `cancel VERSION` | Permanently withdraw the version. Do not reuse its version code. Installed copies remain in place. |
| `recover OTA_VERSION APK_BASE` | Withdraw this OTA permanently. On the exact matching APK base, discard the flagged overlay and return to the bundled page. A live screen reloads only at a safe idle inbox. The base must be free of restrictions. |
| `roll VERSION EXPERIMENT LOW HIGH REVEAL PRELOAD` | Select a stable half-open interval of basis points in 0–10000. REVEAL is UTC Unix seconds or 0 for now. PRELOAD is 0 or 1. |

For example, `roll 501 42 0 10000 1893456000 1` prepares a launch at midnight UTC on January 1, 2030 when issued within the preceding 90 days. Only development installations with update checks enabled in an idle foreground on an unmetered network may cache the verified release in advance. A hidden file cannot activate through that path. A fresh, eligible discovery is required after reveal. Ordinary installs retain the manual banner and Android keeps any required approvals. Eligible visible updates can use mobile data. When a direct recipient also has a regular offer, the newest eligible visible release wins. A frozen, withdrawn or ineligible version cannot suppress a lower eligible release. Preloading takes priority only when there is no eligible newer visible release.

A 5% release uses `0 500`. Increasing the upper limit with the same experiment number keeps those installations inside the wider cohort. A holdout stays on its previous version. Disjoint ranges can be used on separately eligible offers. This does not create a second public feed, run simultaneous versions on one phone or report experimental outcomes.

## Recovery and boundaries

For a bad **native** APK use `cancel VERSION`. Revert the faulty changes on main while preserving data and migration compatibility, then ship a **higher** version through the normal signed build and device checks. A control message cannot downgrade Android, bypass its installer, clear app data, undo actions already taken, recall an installer already handed to Android or run in a process that cannot start.

A received policy must match the pinned QA signing certificate, have a valid time window and follow the last persisted policy without dropping cancellation records. When the primary policy returns 404, the phone checks the signed reserve under the same verification rules. Only two explicit 404 responses before first enrollment preserve legacy discovery. After enrollment a missing pair, expired policy or invalid response defers updates. Disabled automatic checks suppress discovery, staging and recovery. The app checks the policy again before handoff. The controls operate on the next successful check after CDN propagation. Offline and older clients cannot receive them immediately.

The policy is capped at 256 restricted versions. Keep both control assets on the QA release. The reserve preserves signed restrictions during replacement. If publication was interrupted after the reserve changed, inspect the workflow and dispatch a refresh to republish its policy. Do not delete or reinitialize signed history. If a signed policy or channel appears inconsistent, pause publication and investigate.

Run the offline checks with `python3 -B android/release_control_test.py`, `python3 -B android/test-update-discovery.py`, `python3 -B android/test-ui-activation.py`, `python3 -B android/test-updates.py` and `python3 -B android/test-direct-updates.py`.
