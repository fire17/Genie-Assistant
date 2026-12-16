# Genie Assistant

[Open the phone](https://assistant.akeyo.io/) · [Compose Replay](https://assistant.akeyo.io/compose.html) · [Requirements](https://assistant.akeyo.io/Genie-Requirements.html) · [Vision](VISION.md)

Tap the glowing line to play or stop a sample conversation. Explore messages, projects, wishes and calls. Try an [alarm](https://assistant.akeyo.io/?view=alarm), [calendar](https://assistant.akeyo.io/?view=agenda), [timer](https://assistant.akeyo.io/?view=timer) or [settings](https://assistant.akeyo.io/?view=settings). Pull up from a compact card for more controls.

The public Pages build is a static preview of the Hebrew-first phone interface. Its chat data and Compose Replay example are for demonstration. Demo messages stay in the browser. Voice notes use the browser microphone only on request. Weather searches contact Open-Meteo. The local Realtime service, hotword listener, personal recordings, private traces, credentials and owner inbox are outside this release. No remote computer connection is enabled.

## Run the preview

Use Node.js and Python 3. From the repository root run the following commands.

```sh
node src/chat/build.cjs
python3 -m http.server 8080 --bind 127.0.0.1 --directory docs
```

Open [localhost](http://127.0.0.1:8080). GitHub Pages serves the same `docs/` directory from `main`. The [Heebo font license](src/heebo/LICENSE) covers the embedded font files.

## Maintain the tracker

[The product tree](docs/Genie-Requirements.md) covers the full prototype, including local features. Use the Current, Future and All filters to separate committed work from the wishlist. Click a request to see the assessment. “Done” is an implementation judgment, and the quality label records the available evidence.

For each request, update the [source](requirements.json) using the [maintenance rules](AGENTS.md). Regenerate and verify both views before publishing.

```sh
python3 scripts/requirements.py
python3 scripts/requirements.py --check
```

The repository check detects stale generated views, duplicate IDs, invalid progress values and mismatches between the vision bullets and the backlog.
