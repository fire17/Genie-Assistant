# Editing live surfaces

[App Use and the authority boundary](APP-USE.md) covers the optional signed local operation channel. Visual instructions alone never grant operation authority.

## Open presentation and explicit locks

A host grants a live surface for a bounded session. All visual elements in that scope participate by default. The shared product goal is to express new layouts, renderers and behaviors on any component without a screen-specific list of changes. A missing rendering primitive is an implementation gap. It must never be described as a decision by a window to forbid a request. Presentation grants give no authority to access private content, change business logic or perform an action.

The local voice tool can request `{"op":"tree"}` and then `{"op":"tree","name":"<returned handle>"}`. Each page returns the surface or subtree handle in `self`, up to 16 children with viewport boxes, and an optional `more` cursor for `start`. Targeted reads include computed paint. The view contains no raw selectors, labels, text, input values or record identifiers. Use `data-visual-private` for untrusted islands and record containers. The host must keep personal data out of structural keys. Repeated records stay behind the boundary and can use local template edits. No screenshots are captured. During inspection a lazy observer invalidates stale edits on structural changes. Read the current geometry on demand. Continuous image or tree broadcasting is outside this implementation.

A successful tree read returns a short-lived `cursor`. To request changes for that same page, use `{"op":"tree","since":"<cursor>"}` without any other target or offset. The host retains four recent snapshots per active grant. Each is a copy of the already permitted result with weak references to validate identity. A cursor expires in 30 seconds, on loss of its target or at session end. An expired cursor requires fresh inspection. Unchanged reads do not extend the lifetime.

A response can report `unchanged:true`, a sparse `diff`, or a new page with `reset:true` when replacement is smaller. Apply changes to parent box, paint, lock and paging fields by key. A null `more` ends paging. Drop `removed` child names, merge `updated` fields by name, append `added`, then apply `order` when supplied. Remember the resulting cursor. An invalid page publishes no new handles.

In a voice session, a fresh utterance or a successful edit may carry a `treeChange` for the last inspected page. Only this page is remeasured. A quiet page adds nothing. A pointer request or local override stops automatic follow-up. No timer, separate service call, screenshot or background transmission is required. The parent and visible page entries use the same data boundary as a direct read. These observations describe local structure, computed properties and layout, not what the physical display or microphone captured.

A speaker can ask to locate something without changing it. Use `{"op":"point","base":0,"name":"search"}` with the current revision and a unique region or visible tree handle. A successful receipt reports `indicated:true` and `applied:false`. Unknown or ambiguous targets should get a short clarification. The ring sits outside the tree, ignores pointer events, respects reduced motion and expires after 1.05 s. The host can change its appearance with `--genie-cue` and `--genie-cue-rim`. A complete valid early item for a single change can also cue the intended region. The final response still controls the edit. If the service supplies no early item, there is no guaranteed lead time.

A live target may have no known name. For “the round purple button on the left” use `{"op":"point","base":0,"match":{"kind":"button","shape":"round","color":"purple","from":"left"}}` with the live revision. Use the same match with `tree` to read the current box, paint and handle. Supply a tree handle in `name` to narrow the scope. Physical axes work the same in RTL. Specify an ordinal only when the speaker gives an order. Coarse color describes solid RGB backgrounds. Images, gradients and translucent surfaces need other clues. A tie, a missing target or an incomplete scan cannot choose a winner. Unknown fields including free text are rejected. A scan visits at most 768 elements, checks geometry on at most 320 candidates and skips private subtrees. Refine with a smaller scope on `narrow-target`.

For common Hebrew and English phrases, the local hint can request the same geometry lookup before the tool arrives. A provisional glow cannot authorize a mutation or grant a durable reference. Measure from the microphone on a real device before claiming live latency.

A provisional cue also guards a subsequent appearance lookup in the same utterance. Preserve a weak reference locally. Resolve the requested description again and require the very same visible element before reporting a match. Never assign a reference to an edit before the tool confirms it. An explicit correction such as “actually, on the right” can revise a physical attribute without repeating the entire description. A transcript repeated with only punctuation or case changes cannot select a new occupant. If a streamed single-target proposal lights a control before the final item, recheck its visibility and its semantic binding at commit. Losing the target clears the cue and prompts for clarification without changing history. An older native shell can deliver a final transcript while the first response is pending, even when partial events are unavailable.

After a confirmed `point` the host can resolve `same` for up to 30 seconds in that voice session. For example, send `{"op":"present","base":0,"changes":{"same":{"style":{"letter-spacing":"2px"}}}}` using the current base. A later `tree` or `point` can also use `name:"same"`. The glow fades independently from this weak, in-memory reference. The alias is resolved before validation and is never stored in a design. A different instance cannot inherit the reference by reusing a key, even if the owner normally saves styles by key. The shell of a scoped field can be pointed at without reporting private field geometry. Losing the target requires identifying it again. A partial cue never creates a confirmed reference.

On an opted-in native layout turn, available partial words are matched locally against public affordances. Only one visible match can light up. A transparent control can borrow the coincident outline of its in-scope shell without changing its target or hit area. No extra transcription session starts. The native bridge strips unrelated fields and ties its bounded forwarding to the current utterance. A trusted foreground chat starts the scoped Android host before any microphone frame. A permission retry uses the same launch. Even two fragments arriving before the first WebView round trip can now reach the same utterance. A matching provider failure clears a provisional cue without disclosing the error payload or performing an edit. Other calls retain their existing path. The 270 host lacks this early partial path. A compatible page can still handle completed transcripts and tool items. Full speech timing requires a microphone and a provider that supplies the relevant events.

Use the returned revision and exact handle in `present`. For example, create a live effect on an unfamiliar element by setting its style and adding a conditional variation.

```json
{"op":"present","base":3,"changes":{"part_root":{"style":{"background-color":"#173448"},"when":[{"if":"inside","set":{"style":{"background-color":"#20375a"}}}]}}}
```

The shared declaration compiler accepts literal browser presentation values. It blocks resource loading, injected rules, overlays, event handlers and changes to activation. It currently supports a subset of CSS and state composition. `over`, `inside` and `press` refer to the target. The voice driver may also use named local inputs. `tree` reads the result. `undo` and `redo` share the same history as named edits. A complete streamed item can prepare a detached candidate. Only a matching authorized final response may apply it.

Use the small lock beside the Magic Line, then tap an element. A second deliberate pick can release a personal lock. A host-owned `data-visual-lock` keeps a subtree on its original presentation. `data-visual-lock-style="background-color letter-spacing"` reserves particular properties, including shorthand writes. Legacy aliases conservatively skip the protected element. The model cannot change locks. The host keeps personal locks in a separate local namespace per surface, independent of saved styles and undo. When storage is unavailable a new lock still works in the current view and the message reflects its lifetime.

Discovery includes newly mounted elements without registration. For persistence the packer derives opaque identities from unique static IDs and unambiguous shell markup. The host can also supply a stable public `data-visual-key`. No content, list index or display name is used as identity. A compatible element can recover its lock and saved appearance on remount or cold start. Duplicate or incompatible identities cannot claim a saved appearance. A saved lock takes precedence until its owner unlocks the control. Anonymous changes can be previewed and undone immediately. Save stays disabled for a temporary design. Automatic persistence for recurring anonymous controls and native windows beyond the page remains open.

Current test scope includes the packaged inbox, New Chat address book, the shared message field and dock surfaces. A narrower grant such as a field keeps its own root. Private chat contents stay local. Browser tests exercise adding an unfamiliar element during an active turn, preserving input, rejecting late results and operating without a microphone, subscription or real contact.


The first implementation lets a user ask for a layout or a mathematical effect that was never saved as a preset. The inbox stays mounted. A voice or paired agent may propose a display change while the user keeps the only controls for saving a default. The host continues to own the input, focus, scroll, source order, routing, receipts and every action.

## Interruptions during visual work

A new utterance moves the local pointer immediately even when the previous response still owns the network turn. Dismiss any detached plan and its reference on interruption. Keep the cancellation handshake so a late response can receive its negative tool receipt. Ask for the new turn only after its own audio stop and commit. Replayed starts and delayed stops must never cut the current speaker. A local selection retires a pending utterance even before its commit. The native layout host tracks opaque item IDs only for the foreground session and clears them on shutdown.

## What the caller can verify

The host checks that a prepared stylesheet is still attached and enabled
and retains its rule count before activating it or saving a design. This
also covers discovered controls. It does not establish that a rule matched
a record or that pixels changed on a physical screen.

The voice host can request a computed style check for up to six declared
numeric properties in an edit. Only signed singleton shells can opt in.
The current grants cover search and message shell radii and navigation gaps.
Preparing an edit never measures a target. On activation the host reads the
requested CSS properties in one synchronous pass before switching listeners.
A conflicting computed value restores the prior layer and leaves history,
pending alternatives and event progress intact. The model gets one retry
after a style conflict. Repeated conflicts end that attempt.

A successful receipt may list checked names and keys. The list describes
computed styles. It excludes private records, inferred control families,
conditional styles and intermediate transition values. Only the local host
sets the observation flag. Input text, selectors, conflicting values and
exception text stay out of the receipt. An installed rule without a checked
entry has no measurement. Do not infer matches, completed animations or
physical screen visibility.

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

The next request can adjust the last numeric target. A later revision supersedes any candidates prepared for the previous base. The named layout shortcuts have signed slot definitions. Other visual targets can be addressed directly through the live tree. A model can compose new functions using arithmetic, sine, cosine and absolute value. The compiler bounds input length, complexity, coordinates, gain and period. It cannot call application actions, execute JavaScript or add a network dependency.

## A scoped capability index

The signed host supplies named regions and optional semantic parent names. The index belongs to the authorized session. These names provide shortcuts independent of the live structural tree. Missing parents and cycles fail before the session reserves its root.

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

## Ordered event conditions

A drawing can depend on ordered, region-owned events. For example,
`["until",["historyScroll","fieldFocus"],"fieldBlur"]` displays the drawing
after scrolling and entering the field. Leaving the field clears even partial
progress. Replacing the drawing or its data predicate preserves the current
event state. The owner can keep a view locally and close its voice session.
The saved definition contains no event history. Hiding the view or changing
rooms resets the transient state.

At most four ordered inputs precede a stop. The inputs and stop are distinct.
Each mounted view allows eight conditions and twelve sources. Conditions
share local listeners, require no polling and have no permission to send,
mutate content or inspect text. If a new listener fails to start, existing
conditions continue to operate. A retired listener cannot advance a rule.

This rule can also drive a conditional visual property through the same
expression in `when.if` on event-enabled regions. The search field can
share a condition with a list mark, then combine it with a focus or
orientation state. Display receipts sent to the authorized voice session
summarize the installed rule and paint. A receipt cannot tell the model
which conversations matched, which event occurred or which step is active.
Staging a candidate does not start its listeners.

## Independent projection and input adapters

A decoration consumes a sampled signal. Omit `band` to keep the current
projection or send `band: null` to return to a filled contour. A band is
a pair of bounded expressions for the low and high edges. Each expression
can use `x`, `phase` and the current signal sample `y`. For example,
`{"band":{"low":["sub","y",0.25],"high":["add","y",0.25]}}` follows the
same signal with a narrow outline. A vertical row mark and a horizontal
message cue share the compiler. Only the host projects points to CSS.
A projection change preserves the signal formula, color, data predicate
and local event sequence. History contains the recipe, never event data.

A trusted local host can call `session.replaceInput({region,event,prepare,signal})`
on an existing active event. The optional signal cancels preparation.
`prepare({signal})` may load asynchronously while the prior subscription
keeps working. It must honor the abort signal and release its resources.
It returns `{version:1,listen(root,emit,signal)}`. Attach synchronously
and register disposal on the signal. Only the current owner may emit.
At most one pending adapter per port can commit and preparation expires
after five seconds. A swap applies to every rule sharing that logical
input. Removing the last consumer releases the adapter. Saving a view
restores the built-in input while preserving the local rule state.
No executable adapter passes through speech, tools, user storage or
the wire. Platform hosts still need their own adapter integration.

## Choosing a live branch

When the owner requests alternatives, a local voice host grants the
comparison capability. The session accepts two or three independent
region patches against the same current view. For example, in the inbox
an existing mark can be retargeted to drafts or unread rows without
asking for a second drawing.

```json
{"op":"compare","base":1,"variants":[{"marks":{"from":"draft"}},{"marks":{"from":"unread"}}]}
```

Each patch goes through the ordinary visual compiler and event budgets.
The original is choice 0. The first option appears only after every
sibling compiles. Each activation acquires only the currently needed
subscriptions. A listener failure leaves the current option usable.
Select by trusted tap, keyboard or an explicit voice follow-up such as
`{"op":"choose","base":2,"choice":2}`. The revision advances on every
switch. The choice bar uses host labels. A remote stream cannot opt in.
The selection and count go into the next voice context. No data values,
taps, workflow state or rendered pixels are sent to the model.

A correction to an option branches from its own current recipe. The
original stays immutable. Editing the original starts a new ordinary
preview. Undo visits previous edits. Switching options does not append
history steps. One session retains at most twelve steps and sixteen
distinct history sheet IDs plus three pending candidates. Closing
releases unchosen views. Saving retains only the selected recipe.

This permission covers a reversible presentation choice. It conveys
no authority over the user's text, system actions or conversation.
Wider actions require their own trusted local capability contracts.

## A host-owned local control

A local session can offer a versioned shortcut on an explicitly authorized text target. Structural discovery alone grants no actions. A remote layout stream has no control port. The model sees two names and a gesture requirement in the region description. It cannot supply a handler, target, selector, label, text or cursor position. The following changes add a control after browsing and returning to the field.

```json
{"field":{"shortcut":{"action":"caretStart","during":["until",["historyScroll","fieldFocus"],"fieldBlur"]}}}
```

The search region has the same contract with its own event names. The surface exposes a local button while a matching input has focus. The signed host owns the presentation, icon and implementation. Only an explicit trusted activation can move the caret. Switching the action to `caretEnd` retains the gate. Setting `shortcut` to null removes it. A stored recipe contains no live permission or event progress. Saving detaches the stream, and restoring validates the recipe against the local contract.

Validation checks the version and action before attachment. One active control per session shares the existing event subscription budget. A replaced control cannot finish an earlier press. Revocation, leaving a field, typing through an active composition, a hidden surface or a missing grant prevent activation. The browser clamps a move to the end without sharing the field value. Local use sends no receipt. The model receives the chosen recipe only. Physical keyboard, accessibility and device checks are still required.

## Semantic selection and independent rendering

The host can opt into local state projection per grant with `indicatorInputs`. An empty object enables only control state. Optional `events` and `states` expose names for gating as in the existing rule engine. Each discovered family of controls receives the same descriptor. Local inbox and eligible page grants opt in. A field-only grant and paired design access remain narrower.

For any offered family, `indicator` accepts a condition in `from`, one or more logical edges, an RGB color in hex and a width of 1–3 pixels in `size`. Optional `during` conditions use the surface event plan. For example, the following change applies a leading stroke to selected controls that are available.

```json
{"groupButtons":{"indicator":{"from":["all","active",["not","disabled"]],"edges":["start"],"size":2,"color":"#8050E0"}}}
```

Send only the changed keys to refine it. Set `indicator` to null to remove the program. The current choice, labels, text, selectors and matching count never enter the state descriptor. The browser reevaluates the condition after remounts without polling or per-button observers. The inset replaces the control shadow while matched. Keyboard focus and forced colors take precedence.

The local host may substitute a renderer via `replaceRenderer({region,prepare,signal})`. The trusted factory receives only version, kind and a cancellation signal. It supplies a portable program with version 1, kind inset, and one to three numeric layers. No executable code or raw CSS is accepted in a recipe. A newer request, revision, expiry, or cancellation discards any outstanding result. Preparation times out after five seconds. The validator, history and local snapshot path are shared by both inputs. Undo reapplies an earlier drawing to the current selection. A new rendering vocabulary still requires support from the host.

Run `node src/visual/discovery.test.cjs` for unrecognized screens in both directions. The packaged tests in `src/visual/test.cjs` reuse one rule on the inbox and the call log through independent host grants. Both exercise real touches with synthetic data.

## Discovering visual choices on the active page

The host offers one entry on the existing Magic Line for a top-level dock route. A trusted tap brings up a short disclosure. Only another trusted tap starts speech. The host checks the active route, voice grant, foreground state and ownership again before handling results. A configuration key is derived only from the host's fixed navigation keys. The current page title, rows, selection, field values and names of people never form a tool descriptor.

The same `visualPages` adapter covers mounted primary routes. It supplies the container, permitted semantic families, a local scroll source and a storage lifetime. It does not install a per-screen recipe. Role discovery is repeated at the boundary of a turn and command, including after remount. The grant cannot move to a detail view, a form or a different page. Only host-marked local filter groups keep speech alive on a tap. List scrolling may continue. A tap on other content ends the preview first. The list boundary hides its descendants from discovery. No hidden or dormant page gets a live microphone.

The device keeps previews separate for each top-level page. Leaving the route cancels outstanding requests and removes the active sheet, event sources, local storage listener, controls and grant. On return the signed host validates the saved configuration against its current contract. The only offered controls for authoring are declared in the filtered directory. Additional host actions cannot be requested through the visual protocol.

Checks in the synthetic Android browser verify the painted line relative to its resting position, stable header, private boundaries, unknown tabs that appear after voice entry, filter redraw, cancellation on navigation, undo and restore. The calls and wishes tests use their actual list controls. The projects test adds temporary semantic tabs at runtime. It does not demonstrate editing tasks, settings, system views or arbitrary native code.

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

## Private collection overview

The host registers a finite set of dimensions with a local, versioned collection.
A route publishes the list it currently displays and marks incomplete pages. The
model only sees a structural contract. A renderer receives counts and localized
labels on this device. The streaming tool, inspection, undo, storage and local
comparison keep a recipe containing the dimension, presentation and ordering.
They never receive the counts or any individual record. An unregistered list
has no overview capability, including the contacts directory and media library.

A generic implementation supports counts and percentages with one segmented
strip, separate bars or numbers. Retain a rule while changing the input, switch
the chart while keeping the grouping or request alternatives. For example,
send this changes object through a current, user-granted session.

```json
{"overview":{"by":"direction","format":"percent","chart":"bars","order":"largest","limit":2}}
```

A truncated view keeps an explicit remainder. The denominator is the current
filtered set of loaded events. The call log groups events into rows, but each
event contributes once. A newer publication cancels unfinished work. A change
to presentation reuses the cached counts for that list generation. Closing a
session cancels outstanding chunks. A locally saved design reconnects to fresh
data. No call, row click, message or network operation can be initiated here.

The current bindings cover call direction and medium, work status and category,
and project progress. The producer must publish again after updating items.
Host mappings are trusted functions. Additional dimensions require a reviewed
binding. This does not provide arbitrary access to a user's data or a universal
layout system. Confirmation means the recipe was installed. It does not prove
that every frame has painted or every page has loaded.

Run `node src/visual/collection.test.cjs` to check a new domain under load,
cancellation, fresh-data undo, independent presentation and cleanup.

### Collection layout, version 1

A host can opt a list into the generic row program through collection.publish.
It labels its reorder-free items with data-rt-tile. Other direct children,
including headings, remain full width. A row specifies relative tile widths,
e.g. [[1],[1,1]] alternates full and paired rows. The compiler emits scoped
grid rules only from checked integers. Width limits apply to both the physical
viewport and the available container. The host remains responsible for inner
card layout and accessible controls. No reparenting or row data enters the tool.
A transient DOM reference preserves a reading anchor with logarithmic search.
At scroll boundaries the browser clamps the offset. Programmatic compensation
does not count as a browse gesture. Per-route persistence stores the validated
recipe alone. Contacts, detail pages and app libraries are outside this grant.

The route decides whether to publish a collection. An unknown signed host can
use the same layout grammar with no categorical projections. See collection.test.cjs
for the independent renderer, synthetic record and revocation checks. This is
partial coverage. Unregistered layouts and native windows require further work.

### Data access and scoped source replacement

An overview may narrow its local input independently of its grouping and
drawing. For example, an overview by medium can use a population of missed
and declined calls without changing the underlying log.

```json
{"overview":{"by":"medium","where":{"direction":["missed","declined"]},"chart":"bars"}}
```

Each value must be a declared category of its dimension. A key selects any of
its values. Multiple keys must all match. At most three other dimensions may
participate. Grouping by the filter dimension is refused before painting so
a confused breakdown can be corrected in the same voice turn. Omit where to
retain a previous subset or pass null to clear it. The local label makes the
scope visible even if a category is empty. The denominator is the selected
subset. No membership, count, winner, or empty-state result enters a receipt.

The host may independently call session.replaceSource({prepare,signal}).
This method is absent from the voice and remote command schemas. The signed
adapter receives {version,domain,signal} and must supply a finite, stable
snapshot {version:1,domain,length,read(i),more?} for the existing list scope.
Only an owner that already has access may provide it. The owner enforces
membership, consistency with the list and authorization. The engine checks
the current list identity, scope generation, grant and categorical schema.
A domain name alone is never a record-level access check.

Preparing a replacement is explicit. The loader has five seconds and should
release resources on abort, which also signals completion. Reads are
synchronous local lookups over an already prepared snapshot. The conversion
yields after 256 records. A newer request, a list publication, an external
abort or closure invalidates the pending replacement. On success, only the
joint category frequencies remain. At most 250000 records, 8 dimensions and
1024 distinct tuples can be prepared. The ordinary list stays lazy. Only 12
completed aggregates per generation are cached. Saved views persist their
recipe alone. Reloading reconnects to current host data. An owner changing
account or permission scope must revoke the old publication immediately.

Voice schema terms come only from the static dictionary registered by the
signed host, never from visible records. The tool asks the model to choose
a population and a grouping separately when creating an overview. A later
correction can change only one. Verify interpretation against the actual
rendered subset. An available capability does not guarantee correct intent.

### Resolving one of several rows of controls

A signed factory for static controls can give the runtime its fixed option
vocabulary with `visualStrips.declare(group, codes)`. The dock's shared
choice factory does this once. Do not use fields from contacts, messages,
searches, selected options or any other dynamic record. Two to sixteen
distinct ASCII enum names, at most 96 characters combined including
separators, identify one kind of chooser within a route. Renaming a code
starts a new kind. The host must use different vocabularies for unrelated
kinds or leave them available only as families.

During discovery the session can distinguish direct child groups it owns,
even in a previously unseen order. The tool receives a short alias and
`strip.order` in document order starting at one. Only rely on this order
where the factory keeps document and visual order aligned. Reordering
invalidates pending decisions. Selecting a filter preserves its scope.
Other instances of the same shape, including duplicate siblings, disable
the individual decoration while ambiguous. Rows in content, list, private,
auth or editor regions are outside this contract.

Up to twelve aliases live in one grant. They cannot be reassigned to a new
kind. Use the alias listed for the current order and the same radius or
indicator program as for the full family. The model receives neither a
selector nor the vocabulary. A saved design uses local semantic keys
and is revalidated on open. A dormant saved row has order zero. Its rule
can return on remount, and no new edit should target it until then.
No polling or persistent per-button event listeners are needed.

Run the bidirectional discovery test for reorder, duplicates and replay.
The packaged Android page scenario also taps a filter, swaps an entire
sibling at the same position, returns to the original, undoes and redoes
the change and restores it after leaving the route.

### Linking regions in the current grant

The page adapter can now expose two independent facts. A structural
`within` list describes the outer-to-inner roles of a control family.
A registered row's `strip.event` names its local activation. A drawing
can use one region's event to gate another region's indicator. Use the
names offered for the current revision. For example, if the first row
offers `tapA` and the second row currently has the alias `stripBButtons`:

```json
{"stripBButtons":{"indicator":{"from":"active","edges":["bottom"],"color":"#9348F0","during":["recent","tapA",2000]}}}
```

A patch containing just `indicator.during` can switch to
`["until","tapA","tapB"]`. An ordered sequence can use multiple distinct
inputs. A single start event has one canonical form in the receipt. On
save, the device replaces event and destination aliases independently
with the host's static vocabulary. Reopening can assign different aliases
without redirecting the interaction. No input value, selected option,
record, event notification or click handler is available to the model.
Only a trusted click on an enabled control in a signed static chooser
counts. All other regions remain presentation targets only. Rule
installation cannot invoke a control. Subscriptions follow the existing
plan budget and are released on expiry or removal. A saved local
design can continue working after speech stops until it is unmounted.

Nested families need no per-screen mapping. The local compiler derives
an exact child path from approved landmark types, including structural
wrappers. Ancestor order, depth and private boundaries are rechecked
in the installed selector. Matching controls on the same path remain
one family. This does not single out individual records. The path
contains at least two landmarks and at most seven steps. The page
contract caps the result at twelve nested paths per pass and twenty-four
during a grant. Existing traversal and visibility limits still apply.
The signed host is responsible for marking private or non-semantic
content. A CSS-only rearrangement does not change the document order.

Use the packaged tests for trusted activation, synthetic event rejection,
replacement, teardown, privacy and nested branches mounted after the
grant begins. The timing sample measures from browser click capture to
computed paint in the next animation callback. It excludes touch dispatch,
physical display latency and any remote model inference.
