# Keep the requirements tree current

Record each new feature, refinement, decision to defer and reported problem in `requirements.json` as part of the same change. Update an existing request when the intent is the same. For independent work, allocate a new permanent ID and keep earlier IDs intact. Preserve the intent of superseded details in the note. Use public-safe summaries only. Keep personal data, unreviewed suggestions and real voice examples out of source control.

Update `reviewed`, completion, evidence and priority as the implementation or verification changes. One item describes one observable outcome or a tightly coupled set of behaviors. Record a specific test, observation, limitation or next step. Never infer success from an unrelated test. A reported regression reopens the affected item. Do not count a candidate as shipped.

- Use 0 for unstarted, 1–99 for a partial estimate, and 100 when all requested behavior is present in its stated scope. A check means implemented. It does not imply production readiness.
- Quality is independent. Use `verified` for a supporting check, `good` for reviewed behavior, `test` for missing checks, `issue` for a known gap, and `unrated` for work that has not started.
- P0 protects users or blocks readiness. P1 covers core experience. P2 improves usability. P3 is exploratory. Give each area a distinct estimated rank. The generator ranks branches and items within their parents by priority, outstanding issues and review status, preserving request order for ties.
- Keep future ideas in `VISION.md` as bullets until the owner supplies detail. Mirror each bullet in the future scope with its 1-based `vision` position. When an idea moves to current work, preserve the ID and linked bullet.
- Run `python3 scripts/requirements.py`, then `python3 scripts/requirements.py --check`. Commit both generated views and data together. Check mobile and desktop filtering. For phone changes, rebuild with `node src/chat/build.cjs` and confirm that the static preview does not contact a local assistant.

## Storage

Use GitHub Actions for Android builds and the silent signed QA channel for routine updates. Use `python3 android/ship.py --run BUILD_RUN_ID --abi arm64 --dest TEMP_DIR` for an explicitly requested file. Use the built-in signed channel for Genie updates. Do not transfer installers via the voice link. Do not copy delivered APKs into outputs or keep numbered archives unless explicitly requested. Reuse the CI run ID for resends. Use temporary directories for generated tests, extracted archives and comparison frames, and clear them on exit. Prefer hosted checks for large native builds. Protect user data, recordings, models, pairing state, source, signing keys and caches from unrelated projects.

## Delivery

The owner wants completed Genie changes pushed after every task. Verify the public diff, rebuild all affected targets, commit the public-safe sources and generated views, submit through the parallel queue and verify its remote revision on origin/main. Keep device configuration, private services, signing material, recordings and actual traces out of source control. The phone, standalone web app and macOS panel share the editor in `src/composer/engine`. Make writing behavior changes there and test the hosts together.

## Parallel delivery

Each independent agent starts a separate worktree with `python3 -B scripts/parallel.py start UNIQUE-SLUG`. Follow [the parallel release procedure](scripts/PARALLEL.md). Change source and tracker entries only in your assigned worktree. Submit your reviewed local commit with `python3 -B scripts/parallel.py submit --reviewed "$(git rev-parse HEAD)" --detach`. Supply `--he` and `--en` release notes for Android or shared UI changes. Leave version assignment and publication to the queue. Check the receipt with `status` while continuing independent work. Resolve only conflicts returned to your task. Never force push, publish private history or wait on another agent for routine integration.

Verify device behavior on the selected physical phone in development mode. An explicit off signal may schedule an independent background comparison. Missing or stale status must never count as off. Device tests and diagnostic comparisons never gate publication. Keep package identity, signature, source and integrity checks in place.
