# Editing live surfaces

A host grants a root for a bounded session. Standard HTML and ARIA families can be discovered as the screen changes. Narrow contracts can opt out. The model sees the permitted roles and operations. Content and input values stay local. A complete streamed tool item can warm a detached preview. The matching authorized final response controls application. Screen changes, interruption and revocation invalidate outstanding work. The inbox opts in today. Message fields use a narrower contract. Additional native surfaces still need a host boundary.

The first implementation lets a user ask for a layout or a mathematical effect that was never saved as a preset. The inbox stays mounted. A voice or paired agent may propose a display change while the user keeps the only controls for saving a default. The host continues to own the input, focus, scroll, source order, routing, receipts and every action.

## Paths through the system

1. In Realtime, a paired Android chat task with voice access can start **Talk to Genie**. This starts the existing direct voice connection with an isolated response tool. It requires access to the existing voice service. It does not run an offline model. Each utterance starts with the current revision, direction, last target, allowed slots and numeric ranges, so a clear request can be applied on the first tool call. When the voice model omits a revision, the driver binds that edit to the revision supplied before inference. It never substitutes the current state at arrival. Selector moves share the same revision, undo and redo history as layout edits. The driver follows a spoken request with up to eight visual tool results within a fifteen-second continuation budget. It stops accepting edits on interruption and never forwards these calls to general phone actions. It does not share a screenshot.
2. With a compatible connected Codex agent, enable inbox layout previews at the start of a foreground Realtime session. Only the latest user event in that grant can use the view tool. Older connectors retain the original controls. A group grant does not authorize custom view programs. A response that timed out has unknown outcome and must not be replayed automatically.
3. Both paths use the same region contracts. The first voice request includes a compact index of available controls, the current revision, changed region names and the most recent numeric edit. Only an explicit inspect request expands a single branch with its current edit and any allowed measurements. Discover regions, inspect one, then present a complete edit or prepare alternatives and apply a chosen candidate. The model receives structured presentation data such as dimensions, slot names, ranges, revision and the active edit. Contact names, message bodies, draft text, raw URLs, screenshots, CSS, device paths and credentials are outside the contract. Entering this mode never grants general access to the inbox.
4. Save, cancel, revisit a step or restore Stock Genie with local controls. Disconnect, expiry or losing the foreground ends the live grant. The local revision library is bounded. It is independent of the account's transport or an official release.

## Conditional previews

Open Realtime from the inbox, or **Edit in real time** in a connected Codex conversation. Choose **Talk to Genie** to use the direct voice service. The phone starts a separate voice session without forwarding the open conversation or its draft. A spoken interruption cancels the prior response. A new request supersedes earlier edits, including delayed replies to paired messages. An unresponsive voice session closes without replaying speech.

Ask for a line under search while it has focus and a thinner line in landscape. From the inbox, focus and blur search to try the rule before saving. The existing Magic Line rises above a docked control area. The regular call strip stays reserved for ordinary calls. The host measures the controls on resize and releases the observer on close. Leaving the inbox ends the voice preview. From a connected conversation, the underlying inbox remains read-only until you return to it. The host supplies state names. Conditions are evaluated on the device and do not stream the input, state transitions or conversation text. Stock Genie restores the standard layout. See [the vision](VISION.md) for the wider scope.

## Example

After inspecting the shelf and search regions, use the current revision as the base.

```json
{
  "op": "present",
  "base": 0,
  "changes": {
    "shelf": {"order": ["search", "sources"], "spacing": 3},
    "search": {
      "radius": 11,
      "effect": {
        "height": 5, "color": "#5ef3e7", "period": 2400,
        "curve": ["mul", ["sin", ["add", ["mul", 22, "x"], ["mul", 3, "phase"]]], ["sin", ["mul", 3.14, "x"]]]
      }
    }
  }
}
```

The next request can adjust the last numeric target. A later revision supersedes any candidates prepared for the previous base. Every region and slot is registered in signed host code. A model can compose new functions using arithmetic, sine, cosine and absolute value. The compiler bounds input length, complexity, coordinates, gain and period. It cannot call application actions, execute JavaScript or add a network dependency.

## A scoped capability index

The signed host supplies named regions and optional semantic parent names. The index belongs to the authorized session. Each host defines its own tree, independent of how the current screen lays out the components. Missing parents and cycles fail before the session reserves its root.

The first voice turn and targeted inspection use the same capability descriptions. `catalog` lists the region names and the parent links. `inspect` requests one name and returns its direct children, mutable ranges, input names, current edit and permitted geometry. Building the index reads no DOM nodes. Host selectors, native property names, event handlers and message content stay local. Changes to the returned data cannot alter the host contract. Revoking the session prevents further access.

## Independent data and display

A trusted surface can expose local Boolean signals on its records. The model gets a list of names through the index. It can supply a predicate, a drawing, or change one while keeping the other. The host matches rows as normal provider updates arrive. A view revision holds the expression and its input binding. It cannot take a snapshot of the matching chats. Restoring a revision uses current rows.

For example, pass these changes in successive requests using the latest revision each time.

```json
{"marks":{"from":"draft","effect":{"height":5,"color":"#64eede","curve":["cos",["mul","x",12]]}}}
```

```json
{"marks":{"from":["all","unread",["not","muted"]]}}
```

The same drawing now follows unread rows without a mute indicator. These signals reflect the displayed conversation row, including any unified summary. They do not establish the mute setting on every linked account. Contact picker results have no bindings. Change just the effect to redraw it. The row marker stays inside the gutter, including in RTL. It is static, has no hit target and creates no JavaScript listener for each record. The first port covers existing inbox flags. New data types, provider subscriptions and active operations each require an explicit host contract.

## Local event bindings

A host can provide a named source with a stable ID and a synchronous `listen(root, pulse, signal)` method. It emits a pulse with no payload and releases on abort. The host owns the node mapping. A model sees only the available names. The source, the time window and the paint function are replaceable independently. For example, show a line while scrolling and for half a second afterwards when the selector is closed.

```json
{"op":"present","base":0,"changes":{"search":{
  "effect":{"height":3,"color":"#8beaff","curve":["sin",["mul",12,"x"]]},
  "during":["all",["not","selectorOpen"],["recent","listScroll",500]]
}}}
```

Switch the event while preserving the drawing. Use the current base revision from the host.

```json
{"op":"present","base":1,"changes":{"search":{"during":["recent","sourceScroll",500]}}}
```

Preparing alternatives installs no listeners. Activation retains matching subscriptions and rolls back newly connected ones on setup failure. Only the active view owns listeners. A local save can retain them until the saved style is removed. Each of at most eight active windows has at most one timer. A new pulse extends its deadline without a render loop. The window lasts 100 to 5000 milliseconds. Setting `during` to null removes the condition. No event payload, activity count or hook is returned to the model. The signed inbox exposes list and source scrolling for a search decoration. Other surfaces need their own approved bindings.

## A second live surface

On a paired Android phone with voice access, open a person's conversation and choose **Message bar style** in the conversation menu. On an agent or provider chat, tap the sparkle on the Magic Line. Only **Speak** starts a voice session. Say “Make the field a little squarer and draw a small gold ripple along its bottom while I scroll.” Follow with “Keep that ripple but show it briefly when I focus the text field instead.” The design is local to this device. Save applies it across shared chat fields. Cancel discards the current trial. Reset removes the saved style.

The host supplies placement, identity, permission, storage and the available regions. The same view session, command validation, capability index and voice turns serve the inbox and the message field. The field grant advertises only `surface_view`. It has no message command, navigation, clipboard, screen access or access to draft values, field dimensions or recipients. Spoken audio and limited visual instructions go to the voice service. Scroll and focus stay local. Pausing, closing or changing rooms releases the active grant. A saved drawing retains only the local subscriptions it needs.

For example, this device-only preview reuses the same drawing after changing its input.

```json
{"op":"present","base":0,"changes":{"field":{"radius":9,"effect":{"height":3,"color":"#FFD490","curve":["sin",["mul",14,"x"]]},"during":["recent","historyScroll",900]}}}
```

```json
{"op":"present","base":1,"changes":{"field":{"during":["recent","fieldFocus",900]}}}
```

Use the revision returned by the current session. An existing saved design may start above zero. Loading a saved design validates it again. Unsupported or corrupt data leaves the stock field available. A field has a local default and session undo/redo. The inbox library is separate. Other views and workflow actions require their own signed contracts.

## Progressive quality

Prepare a complete usable view off the activation path. Switch a single scoped attribute without replacing the live inputs or calculating layout inside the swap. The host can resample a visible curve at higher resolution with spare time. A new revision cancels the old refinement. Reduced motion suppresses animation. Avoid switching the entire display when only one element changes.

The provider-neutral adapters in `turn.js` and `progress.js` are exercises for future runtimes. The latter permits bounded extra passes only when a host evaluator requests them. It can keep an earlier result after an error and stop refinement on a new request, cancellation or a deadline. Its synthetic score test checks ordering, not subjective visual quality. Production voice uses the event driver in `voice.js` and a remote agent uses the existing session connection. Neither path silently delegates to another model.

## Verification and remaining work

Run from the repository root with the shared page built, Chrome installed and Playwright Core available.

```sh
node src/chat/build.cjs
node src/visual/test.cjs
node src/visual/behavior.test.cjs
node --test src/visual/voice.test.cjs
node android/test-realtime.cjs
node --test android/test-turns.cjs
python3 -B -m unittest android.lab.test_chat_connector android.lab.test_realtime
```

The browser tests inject synthetic voice events and an in-memory peer. They exercise both reading directions, stale answers, turn interruption, permissions, ordinary inputs and scroll, preview history and recovery. Report activation time, layout, paint and the end-to-end speech path separately. A sub-millisecond activation target does not describe inference or display latency.

Synthetic speech checks with a live service applied three successive requests in English and Hebrew. They marked drafts, moved the same drawing to unread rows, then changed only the shape. Each turn checked the rendered rows, audio and a matching phrase in the reply. Further work includes physical microphone testing, a capability index spanning more screens, provider-independent data bindings, richer isolated drawing programs and device budgets, explicit optional image context, selectable local and remote models, automatic model effort selection, accessible focus order across rearrangements and personal version migration. A future promotion flow needs separate authorization for an exact reviewed version, a consenting audience, compatibility checks, signed release, staged rollout and rollback. The visual tool has no publishing authority.
