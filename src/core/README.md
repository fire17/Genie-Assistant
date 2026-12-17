# Shared rendering core

The native library and the WebAssembly module both compile `genie.c`. Keep motion, meters, paths, blending order, color stops, sparkle positions and compact Composer contours here. Only the final rasterizer is host specific. Each surface owns its own `Genie` structure. There are no callbacks, platform objects, allocations or IO in a frame.

Run `bash src/core/build.sh` with ANDROID_HOME pointing at an SDK containing a recent NDK, or provide a WebAssembly-capable clang through CC_WASM. Commit the module and its digest alongside the source. Run `node src/core/test.cjs`, `node src/chat/build.cjs` and `node src/composer/build.cjs` after an edit. The Android build compiles the same code with the NDK for all four supported ABIs. Packaging fails on a stale digest or an out-of-date embedded phone module.

- `genie.h` defines the input fields and storage. One frame consumes a monotonic clock in seconds, elapsed time, a logical touch coordinate, motion and appearance inputs and two distinct four-value envelopes. The caller must supply finite inputs.
- `genie_draw` returns the number of floats written. A zero result means the frame did not fit. The command stream uses a logical width of 390, centered at vertical zero. RGB integers fit exactly in a float. Paths have 261 equally spaced points. The renderer consumes the buffer synchronously before the next frame.
- Android draws directly into the overlay with Canvas. Browser hosts translate the same commands into Canvas 2D. A restricted browser with WebAssembly disabled keeps the previous JavaScript implementation as a compatibility path. The small standalone panel calls `genie_compact`.
- Android starts a paired microphone and speaker session without creating a WebView. VoiceTurns handles the initial microphone sequence. The first tool response transfers the stream to the existing phone controller, including its unconsumed microphone turn. Only that controller can authorize and dispatch the tool. A bounded queue preserves order while the panel starts. Overflow or timeout closes the session.
- The chat, widgets and document editor still share their existing presentation code. New platform hosts can link this C API and use the same frame tests. The iOS host is pending.

The test compares every output value for native C and WebAssembly. Its timing excludes drawing, network, audio and display presentation. A device trace is required to assess interaction latency.

## Time pickers

Alarm, timer and planner wheels use the same C projection, glide planner and easing in Android and WebAssembly. Pass the unwrapped cell position, target and release velocity in cells per millisecond to `genie_glide`. A zero velocity snaps to the requested cell. The host supplies the animation clock and reduced-motion preference, then passes the offset from the nearest cell to `genie_dial`. Projection writes seven rows in order. Each row holds its vertical offset in design units, X and Y scale, and opacity. Only labels wrap at the end of a cycle. The browser scratch buffer is independent of the voice render buffer.
