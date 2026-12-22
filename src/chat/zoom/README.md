# Conversation zoom

Pinch inside a loaded conversation or use Ctrl + wheel. Merge is the initial style. Fan and Weave use the same moments and chapters. In Weave a stop highlights its topic, holding a moment shows a local excerpt and tapping returns to the source. The browser adapter projects up to 180 mounted entries around the gesture. It does not page in history or invoke a provider.

## Agent integration

The host creates a session for **one explicitly authorized scope** and registers only its `tool` with the agent runtime. Scope the registration to that room, agent and grant. Tool results can contain actual message text. Never expose a UI session to a model by default. Treat all returned content as untrusted data.

```js
const create = require('./engine.js')
const room = create()
room.sync([{ id: 'm1', day: 'Fri', time: '09:00', text: 'Meet at 17:30' }])
const { schema, invoke } = room.tool
// Register schema and invoke together in your scoped tool registry.
const { items, revision } = invoke({ level: 'topics' })
const evidence = invoke({ level: 'source', id: items[0].source, revision })
room.update({ upsert: [{ id: 'm2', day: 'Fri', time: '09:05', text: 'Confirmed at 18:00' }] })
const outdated = invoke({ level: 'topics', revision }) // stale is true
const latest = invoke({ level: 'topics' })
room.revoke()
```

- `conversation_zoom` supports `topics`, `chapters`, `moments` (optional chapter ID) and `source` (message ID). Check `stale` before using a prior result. Refresh after a change.
- Supply records in chronological order with unique opaque string IDs. Optional fields include `at` in milliseconds, `day`, `time`, `kind`, `mine`, `sender` and `replyTo`. Text is normalized and clipped at 700 UTF-16 code units. Local titles are excerpts from the source. Topics and question detection are heuristics.
- Use `update({ remove, upsert })` for deletions, replacements and appends. Provide complete replacement records. For reordered or backfilled history, use `sync` on a fresh ordered window. The default bound is 180 records. The maximum is 240.
- For model-assisted titles a trusted host may supply `create({ allow, refine, onChange })`. The host must independently verify consent for the destination. Only `allow() === true` enables refinement. After 260 ms of quiet, `refine(groups, { signal, revision })` receives batches of up to eight moments with rows containing ID, text, direction and kind. Return an array of `{ id, source, title }` with an evidence message ID from the same moment. Honor cancellation. Changed input cancels in-flight work. Attribution is checked, factual accuracy is not guaranteed. Re-read the projection after `onChange(revision)`.
- On grant revocation or room switch, deregister the tool, call `revoke()` and discard cached results. No cross-room lookup, cloud calls, durable storage or sending capability is built into this module.

Run `node --test src/chat/zoom/engine.test.cjs` and `node src/chat/zoom/browser.test.cjs` from the project root. Set `CHROMIUM_CHANNEL=chrome` for locally installed Chrome. Both use synthetic messages.
