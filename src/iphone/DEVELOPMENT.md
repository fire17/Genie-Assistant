# iPhone Dev Mode

Use a private directory on the developer's Mac. From the project root run
`uv run scripts/iphone_view.py listen "$dir"` with a short path, for example
a fresh directory from `mktemp -d`. The script creates a one-session Iroh
endpoint, a local Unix socket and a QR image named `display.png`. The QR
contains its public address only. Keep it between participants and compare
the printed suffix before sharing. The listener accepts one session, waits
at most 30 minutes and removes the image when a viewer connects.

On the installed iPhone open the inbox menu, choose Dev Mode, scan this
image with the in-app scanner and compare the suffix. The scan is local.
Diagnostics only sends tab gestures, viewport and renderer state, frame
intervals and error signals. No arbitrary text, contacts or identifiers
are collected by the diagnostics schema. Share screen & diagnostics also
requests iOS screen capture on supported devices. Grant only the intended
surface. By default screen sharing sends the lower third as JPEG frames,
up to 15 per second. Full screen is a separate option for each session.
Images can include private messages and system overlays. Use a safe test
screen. Share microphone is independently opt-in, even without images.
It includes nearby speech. Obtain permission from everyone present first.
There is no system audio, remote command channel or input injection.

The red stop button counts acknowledged packets. No frame means that no
recent image has been acknowledged. Stop sharing before handling private
data. Leaving the foreground, ending the capture or ten minutes of
sharing ends the session. A stalled connection expires automatically.
The session does not resume after an update.

Use `python3 -B scripts/iphone_view.py status "$dir"` for current readings.
The optics value describes the configured filter. It cannot prove that
WebKit painted any pixels. The frame flag requires a recent image.
Pipe the output of `python3 -B scripts/iphone_view.py frame "$dir"` only to
a trusted ephemeral image viewer. It returns the latest JPEG as base64 or
nothing when stale. Do not log, record, upload or archive it. The receiver
keeps only the most recent image and twelve short transition records in
memory. With microphone sharing, `python3 -B scripts/iphone_view.py audio "$dir"`
drains up to ten seconds of recent 16 kHz mono audio as a base64 WAV.
Treat this as ephemeral too. The receiver never stores the media on disk.
Use `python3 -B scripts/iphone_view.py stop "$dir"` to end early.

Run `node scripts/test-iphone-view.cjs` and `node scripts/test-iphone-liquid.cjs`
with Chrome or with `GENIE_TEST_WEBKIT=1` and Playwright WebKit. These checks
use generated data and do not establish physical iPhone fidelity.
