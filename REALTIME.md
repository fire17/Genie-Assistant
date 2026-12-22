# Realtime visual editing

Open **Realtime** in the inbox menu. Local editing works without an agent. To talk through a change, use **Edit in real time** in a connected Codex room or choose the agent from the editor. A phone starts each session. Closing the editor returns to the conversation. Leaving that room, backgrounding the page, losing the link, or reaching 20 minutes ends streaming. Choose **Finish** to stop without making the preview permanent.

**My library** lists each session by its latest appearance and base version. Expand a session and choose a revision to preview it. Editing a restored revision starts a new history. **Set as default** saves on this device. **Stock Genie** removes the overrides and retains the last saved design in the library. **Cancel** restores the active default. Unsaved previews end on reload. Storage retains up to 20 sessions and 50 revisions per session, plus the saved design. The editor reports unavailable storage or concurrent writes.

### Watch the inbox while editing

Choose **Preview inbox** in the editor to uncover the real, read-only inbox underneath the controls. The same chat stays mounted, so you can see changes while a session is active. No inbox contents are streamed. Use the component menu to try the same options on the phone without a connection. Close the panel to return to your chat. To test the Android selector, choose Near, Wide, Center, then Normal. Normal restores your manual alignment. The selector is available only with the Android glass renderer.

Use the selector arrows to move two CSS pixels per tap, within the available space. In an active Codex editing session, try “move the selector away” followed by “left” or “again”. The phone handles these short follow-ups locally while that component is selected. A saved revision records the resulting position relative to its alignment, so reopening it never repeats a step.

Updated helpers can submit one relative property per frame through `genie_ui_patch`. Use `left`, `right`, `closer` or `further` for `selectorGap`, and `next` or `previous` for the other controls. A new helper takes effect on its next start. The local arrows are available independently.

## Boundaries and compatibility

The normal signed release supplies the editor, CSS rules and allowed properties. A live frame selects values for these rules. No frame carries CSS, selectors, HTML, executable code or a URL. Unspecified properties follow the current official release. Setting a property to `stock` removes its override. Changing the set of supported controls requires shipping the compatible renderer. Keep the same property meanings in subsequent versions. Use a new negotiated protocol version and a tested migration before changing their meaning.

Both the phone UI and the installed Codex helper need the Realtime changes. The dedicated foreground pairing negotiates `design: 1`. Each new session has an ephemeral random ID. A new text or file event may be associated with that ID in memory. Existing chat messages, background deliveries and previously queued events cannot grant edit access. The `genie_ui_patch` tool uses the existing thread and current turn authorization for that exact phone event. It has no target parameter. The phone verifies the grant, ordered sequence, recipient scope and values before applying a frame. An acknowledgement reports a preview, never an installation or a saved preference. There is no offline patch queue. An unconfirmed frame may have been applied.

| Property | Choices in addition to stock |
| --- | --- |
| palette | lagoon, orchid, apricot, ice |
| text | small, large, larger |
| shape | square, soft, round |
| spacing | compact, relaxed |
| wallpaper | night, plum, ocean |
| selectorGap | near, small, wide, far, center (Android glass only) |
| searchShape | square, soft, round |
| rowSpacing | compact, relaxed |

The catalog in `src/chat/realtime-options.json` supplies the localized controls, permitted values, version summaries and renderer bindings. Register new visual properties there with a signed CSS rule or component listener. The standalone host advertises the same enums in `DESIGN`. A regression test compares the two catalogs. An unsupported property rejects the entire frame. Expanding capabilities on the phone requires a compatible release. Existing sessions cannot enable new permissions.

## Operator streaming

The optional group checkbox grants access only to this session. The operator on the paired host can run `python3 -B scripts/genie_realtime.py` and provide newline-delimited JSON on standard input. The first line chooses one or more local paired channel identifiers, or all currently consenting peers on that host. The following example uses synthetic identifiers.

```json
{"targets":["aaaaaaaaaaaa","bbbbbbbbbbbb"]}
{"palette":"lagoon","spacing":"compact"}
{"text":"large"}
{"spacing":"stock"}
```

For every consenting session use `{"targets":"all"}` as the first line. Start a new run to change the audience. The initial snapshot stays fixed to the original grants. New pairings, later opt-ins and reopened sessions are excluded. Progress is reported as aggregate acknowledgement counts. No channel directory or broadcast tool is exposed through the agent. There is no account directory across hosts. Multi-device account rollout would require membership and device authorization at each host, scoped grants, and revocation before accepting any fan-out. Permanent shared changes still go through the regular release process.

## Local checks

- `node android/test-realtime.cjs`
- `node android/test-chat-link.cjs`
- `python3 -B -m unittest android.lab.test_realtime android.lab.test_chat_connector android.lab.test_chat_subagents android.lab.test_chat_peer`

Use synthetic peers for tests. Before rollout, verify an actual paired phone, an official release upgrade over a saved design, and disconnect during a live edit.
