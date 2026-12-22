# Parallel Genie releases

Agents on the same development machine use separate worktrees and one local queue per clone. Any submitting agent can start the publisher. No lead agent, continuously running service or shared working copy is required. The publisher sends a single ordinary fast-forward to the owner's public main branch for each compatible batch. Other clones can advance the branch independently. A rejected fast-forward triggers a fresh integration.

## One task per worktree

Run from the public repository. Use a unique short lowercase task name.

~~~sh
python3 -B scripts/parallel.py start inbox-spacing
~~~

Work only in the returned directory. Start each independent task here, including tasks from side chats. Avoid writing into another checkout. The large asset gallery is excluded. Use a separate reviewed checkout for gallery changes.

- Update the appropriate stable IDs in `requirements.json`. For independent new items prefer a descriptive unique ID. Review the generated views with `python3 scripts/requirements.py` and `python3 scripts/requirements.py --check` in this worktree.
- Review the full change against the reported base, including new files. Run the relevant source checks. Stage only public-safe files and commit locally. Use a linear branch. The submission author owns the review, including sensitive data and publication authority. Do not submit credentials, personal traces or private files.
- Leave `src/chat/releases.json` to the publisher. Supply one concise user-facing change in each language for an Android change, including shared chat changes. The publisher creates one history entry across the accepted submissions using the Android build counter. Check the assigned build number after the push. A separately dispatched build can also consume a number.
- New Android batches start at `development`. Keep the publisher current. To record a later review of a specific build, follow [release designations](../android/UPDATES.md#release-designations). No individual task can promote the rest of its batch with a submission flag.
- Add a shared `--contract` only for an exclusive decision such as incompatible implementations of the same gesture. Use matching names for the same decision. Disjoint edits to the same file can merge without a contract. No algorithm can infer every product-level conflict.

~~~sh
git status --short
git diff --stat origin/main...HEAD
python3 -B scripts/parallel.py submit --reviewed "$(git rev-parse HEAD)" --detach \
  --he "מרווחים ברורים יותר בתיבת השיחות" --en "Improved inbox spacing"
python3 -B scripts/parallel.py status
~~~

Omit the notes for work that does not ship Android changes. Omit `--detach` for an immediate publication result after a short collection window. Neither path waits for signing, device tests or installation. The reviewed SHA is the receipt key. Repeating it never creates a second publication.

## Integration and recovery

Submission pins the source and records it under the common Git directory. A detached temporary worktree applies only the reviewed net source changes. The publisher merges tracker fields by stable ID, rebuilds known generated outputs, verifies the integrated result, then publishes one single-parent commit. A failing combination falls back to incremental checks to isolate the rejected task. Git and contract conflicts leave the original working copy intact. Launching a new task always uses the latest remote main even when the local main checkout is busy.

- A result of `published` identifies a verified remote commit. Look up that SHA in the normal build and update channel. A private local observer may follow delivery independently. A build, an advertised version, a running phone version and a verified feature are distinct observations.
- For `conflict` or `invalid`, the submitting agent reads the reason, fetches main, rebases the task, resolves the actual disagreement, reviews and submits a new SHA. Preserve both changes where compatible. Never choose an entire side by default.
- After a network or worker interruption use `python3 -B scripts/parallel.py drain`. This checks whether the pending candidate already reached main before retrying. If a candidate was permanently rejected, `hold FULL_CANDIDATE_SHA` checks the remote again and sets aside that exact unpublished batch. Run `drain` to continue unrelated submissions.
- From the original checkout run `python3 -B scripts/parallel.py finish inbox-spacing` after publication. It only removes the exact published local branch and clean task checkout. Local files, including ignored files, prevent cleanup.

The per-clone journal is private. Never copy it or device configuration into Git. For offline queue regression checks run `python3 -B -m unittest discover -s scripts/tests -p 'test_parallel*.py'`. The Git fixtures restrict pushes to disposable local bare repositories.
