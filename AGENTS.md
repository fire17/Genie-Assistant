# Keep the requirements tree current

Record each new feature, refinement, decision to defer and reported problem in `requirements.json` as part of the same change. Update an existing request when the intent is the same. For independent work, allocate a new permanent ID and keep earlier IDs intact. Preserve the intent of superseded details in the note. Use public-safe summaries only. Keep personal data, unreviewed suggestions and real voice examples out of source control.

Update `reviewed`, completion, evidence and priority as the implementation or verification changes. One item describes one observable outcome or a tightly coupled set of behaviors. Record a specific test, observation, limitation or next step. Never infer success from an unrelated test. A reported regression reopens the affected item. Do not count a candidate as shipped.

- Use 0 for unstarted, 1–99 for a partial estimate, and 100 when all requested behavior is present in its stated scope. A check means implemented. It does not imply production readiness.
- Quality is independent. Use `verified` for a supporting check, `good` for reviewed behavior, `test` for missing checks, `issue` for a known gap, and `unrated` for work that has not started.
- P0 protects users or blocks readiness. P1 covers core experience. P2 improves usability. P3 is exploratory. Give each area a distinct estimated rank. The generator ranks branches and items within their parents by priority, outstanding issues and review status, preserving request order for ties.
- Keep future ideas in `VISION.md` as bullets until the owner supplies detail. Mirror each bullet in the future scope with its 1-based `vision` position. When an idea moves to current work, preserve the ID and linked bullet.
- Run `python3 scripts/requirements.py`, then `python3 scripts/requirements.py --check`. Commit both generated views and data together. Check mobile and desktop filtering. For phone changes, rebuild with `node src/chat/build.cjs` and confirm that the static preview does not contact a local assistant.
