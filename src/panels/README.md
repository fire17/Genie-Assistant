# Shared panel layout

Chat and widgets have one layout and state owner in `src/chat`. The browser presents it directly. The Android package also includes `scene.js`, which reads settled layout, typography, actions and draft versions. Android consumes the resulting records through `NativePanels`, `PanelInk`, `PanelEdit` and `PanelWheel`.

The adapter does not send screenshots to the native painter. It transfers text runs, colors, rounded boxes, gradient stops, small icon assets, references to bundled photos and hit targets. Coordinates use the same 390-unit logical width as the Magic Line. The host scales both axes by the display width and rounds the edges once. Text runs retain the browser's line breaks. The two variable Heebo fonts in `android/app/fonts` are the uncompressed sfnt versions of the matching WOFF2 files in `src/heebo/files`. The APK includes the license.

## Presentation boundaries

- Native Android scroll views and custom drawing own supported inbox and conversation lists. Android buttons use their original element IDs and labels. The native text fields keep their IME connection across incoming scene updates. Revisions prevent an old scene from overwriting an in-progress edit.
- Widget text, controls, list regions and time dials can be native. The opal backdrop, SVG decorations outside lists and reversible transitions remain in the shared renderer. Wheel selection updates the existing alarm or planner draft.
- The current Android adapter depends on WebView to resolve layout and run the shared controller. The original renderer remains available for special interactions such as recording, media playback, permission-sensitive confirmations and transitional frames. A scene failure restores the original paint and interaction path.
- Treat the host as a renderer. Never add a route from an arbitrary node ID to sending a message or approving a sensitive setting. Pass a UI action only to a currently bound control. Do not persist scene records or emit their contents in diagnostics.

## Regression checks

Run `node android/test-panels.cjs` with Playwright Core and Chrome to exercise bindings, both layout directions, keyboard resizing, wheel changes, contact search, stale edits and a synthetic send. The Android device lab checks actual controls on a disposable emulator and compares native and browser paint using the same data. Its numerical thresholds detect regressions. Exact equality is tracked separately. Inspect both images for any changed regions. A future native iOS host needs equivalent rendering and its own matched-device comparisons.

## Incremental updates

A packet supplies an ordered list of full layer objects or numeric IDs from the last accepted revision. The receiver resolves references before skipping intermediate display frames. A full refresh has base zero and no references. Omission removes a layer. A stale or unknown reference fails closed to the shared renderer. Only the visible history can reuse a measured list. Changes to its content, layout, direction or fonts invalidate it. The editable draft, selection and button visibility still update independently.

The native control test measures the wire size against a full scene on the same edit and checks that typing does not remeasure chat history. The device lab also taps the time inside a compact alarm and checks the step change on the first Android dial. The standalone PNG rendition used in the Android web layer is generated at package time from the bundled ProPhoto JPEG to support WebView decoders that ignore its ICC profile.
