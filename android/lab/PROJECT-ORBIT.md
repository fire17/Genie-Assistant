# Orbit in Projects

A paired Android QA client can show an owner's live project view. It requires
a compatible local Orbit reader installed separately, a matching companion
and an explicit export grant for that pairing. Creating a beta program or
selecting an admin label never grants access. A new pairing needs a new grant.

The local reader lives at `~/Library/Application Support/Orbit/OrbitMobile`.
It must implement the display contract in `project_orbit.py`. The companion
sends a fixed `snapshot` line on stdin and expects one line of JSON on stdout.
The reader chooses the single authorized project. The base view accepts no queries or actions. The optional interactive reader
accepts bounded operations for that same project using opaque row references. No reader ships in the APK.

Run locally for one private pairing directory.

```sh
python3 -B android/lab/project_orbit.py "$PAIR_DIRECTORY" allow
# Optional. Enables project transcripts and controls, including sending.
python3 -B android/lab/project_orbit.py "$PAIR_DIRECTORY" enable-desk
# Return to viewing activity only, or remove both grants.
python3 -B android/lab/project_orbit.py "$PAIR_DIRECTORY" disable-desk
python3 -B android/lab/project_orbit.py "$PAIR_DIRECTORY" revoke
```

A new companion must be loaded after upgrading the Python sources. Existing
connections can stay open until their normal restart. The grant pins the
paired device and must be readable only by its owner. Revocation closes the
project stream. It does not revoke Genie Link. Presence and developer sharing
use independent streams. No screen, voice or developer share is needed.

Open **Projects → Genie Chat**. Orbit requests a snapshot while that page is
visible. Session display labels, topic labels, pseudonymous relationships,
turn states, activity times and evidence counts are visible on the granted
phone. Keep labels suitable for that audience. Status estimates are not
approvals. Counts cover the displayed window, up to 640 sessions within a
120 KiB projection. The page indicates partial coverage. The reader exits
when idle. This base view has no write path or conversation transcript.

## Interactive Orbit

The second grant requires both the base grant and a compatible client. It allows
the owner of that phone to read visible conversation text and project data,
direct Codex work under the existing desktop permissions and change shared
project preferences. Treat the grant like access to the project itself. Keep
the pairing directory private. The companion invokes the reader with
`--desk` only after both checks pass. Removing either grant ends that stream.
Previously submitted work can still finish.

Open a session to read its history. Main and side chats use the original
conversation. A follow-up for a worker goes to its managing session. Check
the destination above the composer. Select passages to prepare a handoff
and review them before sending. An interrupt targets the selected current
turn. Parking affects the work list. Approvals remain on desktop.

Open Aspects, Features and Stack to inspect related work, review requirements
and follow component uses. Surface maps are available from Stack. Activity
and the visible page refresh while open. Large indexes use cached scans.
Both desktop and mobile readers need the updated software for edits to sync.

Writes require a recent foreground touch. Closing the view clears its local
drafts. If the link drops after submission, check the original session before
resending. The phone never automatically repeats a write. The companion does
not accept executable commands, file paths or arbitrary RPC methods.

## Activity view

**Now** separates active work from open sessions with no recent activity.
**Review** distinguishes explicit requests and failures from inferred follow-ups.
Failed check commands remain in a session's evidence even if a retry succeeds.
**Topics** groups sessions across the latest turns. **All** includes inactive
sessions. Search covers the full displayed window. Open a row for evidence and
related sessions. The back action unwinds nested filters before closing Orbit.

Run `node android/test-project-orbit.cjs` after rebuilding the shared page.
From this directory run `python3 -B -m unittest test_project_orbit test_phone test_story`.
On hardware verify the card is absent for a different pairing. Check a live
status change on the paired phone, background, return, revoke, and confirm
ordinary link status remains available.
