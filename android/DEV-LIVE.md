# Live development proof

In Releases, enable development, start sharing with a paired Genie Link, then explicitly start Live. The existing phone subscription and Android microphone permission are required. A remembered sharing preference never starts voice. Stop, lock, loss of the active connection, or leaving the foreground ends the voice grant.

## What each indicator proves

* **Live · Codex** accepts only an explicit typed tool request on the ephemeral Codex thread behind the voice session. Ask “Show me a cat emoji” or “תציג אימוג׳י של חתול”. The badge measures from the first available user transcript event to local dispatch when timing is available. A spoken function name or printed JSON cannot move the badge.
* **Lab** is included in explicit Live start on a compatible paired phone. No extra checkbox is required. Ask “Ask the Lab to show a rocket” or “תבקש מהמוח להציג רקטה”. A single supported emoji and a short-lived request ID can be read on the active paired connection. The latest request replaces an older one. A separate explicit matching action must arrive from that connection within 45 seconds. This measures request to reply, excluding the initial speech. The badge acknowledges a matching action from the paired computer. Attribution to a particular agent requires evidence from its receiving operator as well.
* The voice prompt explains the developer, phone and computer roles and their different permissions. It contains no personal conversation. Partial user captions are temporary. They are never used to trigger tools. No general transcript, audio, picture, URL, script, or chat identity is included in the emoji request. Existing optional developer sharing and its source controls remain separate.

* **Codex task** counts structured handoffs and follow-ups locally. With the paired Lab and two-sided sharing active, a typed v3 handoff_request can also forward its bounded input_transcript. The accompanying history is excluded. The backing Codex thread can explicitly call send_to_agent. Inspect devLabSource to distinguish live and tool. Deduplication covers the pending request and its execution turn. The active paired listener can receive the request (up to 400 characters). The phone shows queued, received and returned separately. A later request replaces the earlier one. A matching reply of up to 160 characters within 45 seconds appears on the phone and is submitted to the original speech session. A returned reply does not prove audible playback.

## Boundaries

Development requests Live 1.1 through the Codex bridge with the same native media path as Jerry. The session label uses only confirmed model metadata. Jerry keeps its own model choice. A volume button opens the Android media control. User speech and Live replies have separate temporary lines. This test does not establish a direct tool call from the voice model. The checked app-server voice interface does not expose a video-input operation. Window sharing with the developer and sharing with a model are separate grants. No frames go to the model in this implementation. Automatic editing, provider switching, and further delegation are outside the proof.

A compatible companion and an actively listening operator are required for Lab. An old companion must load the updated module at its next normal start. A missing listener leads to timeout, never a simulated success. Verification includes separate checks for the actual model, returned speech, partial and final captions, the local tool call, Lab request arrival, explicit reply and rendering on the device.

During foreground sharing the paired developer can issue a temporary text-only bulletin. It expires locally. A matching Lab return requests a spoken acknowledgment through the current voice session. This confirms neither audible playback nor unrestricted delegation.

## Direct Live captions

**My mic** mutes only the microphone going to Live. **Live voice** silences Live playback while its captions keep updating. Tap each button again to restore that direction. The labels reflect the active session’s audio controls independently of Android media volume. A short Lab clip can temporarily pause the microphone. When it ends, any mute you chose remains in effect. Moving the controls or reconnecting the same media session preserves both choices.

On a supported phone the Start Live disclosure identifies the active paired developer. During that foreground session, a dedicated listener can receive partial dictation and final user text directly, independently of Codex handoffs. Each caption is limited to 1,600 characters. Partials replace the preview and never invoke tools. Up to eight final utterances remain in volatile memory for up to 30 seconds awaiting receipt. A receiver can additionally request partial and final Live replies on a separate, role-checked channel. Older listeners continue to receive only user speech. Each side has its own bounded queue. A receipt counts transport to the listening bridge only. It is separate from an agent reply. Stop, exit or loss of the grant clears the buffer. No caption enters diagnostics, update manifests, or general device inspection.

Development Live may yield to Android installation review or a safe inbox refresh. The active microphone session ends during the transition. Ordinary calls still defer activation but show an update notice and allow signed preparation.

## Action receipts

A compatible paired reader can receive an explicit multi-part request of up to 1,600 Unicode code points. The reader checks the companion’s `longHandoffRelay` flag and the phone’s `longHandoff` flag before using `handoff.extended`. The phone enables the larger limit only while it has received such a poll within the past ten seconds of the same active Live session. Older readers keep using `handoff.poll` with its 400-character limit. Oversized requests are rejected whole and emit `too-long`. The camera, microphone, transcript and reply permissions stay unchanged. Both routes share the same one-use reply and expiry.

Live hands action requests to the phone Codex thread. Its scoped tools can show a local symbol, display requested text, end the current Live session or send a Lab task or symbol request. A handoff event alone does not establish that a tool was called. Only a reply associated with the pending request on the same active link can complete a Lab result. The phone tells the original voice to introduce the Lab and read the quoted result once. A matching voice-service receipt records acceptance or rejection separately from playback. A model's verbal claim is never a receipt.

The active companion compares monotonic arrivals for user previews, final captions, delegated tasks and emoji requests. Compare only events known to refer to the same request in the same attempt. An absent handoff has no latency measurement.

## Lab voice updates

The paired developer can send one short spoken update while foreground development sharing is active, independently of a Live call or model handoff. In the Audio menu, turn off Lab voice updates to disable them across reconnects. The stop button ends just the current clip. Leaving the share discards staged audio. Normal calls, muted media, recording and loss of foreground prevent playback. When Live is quiet its microphone is temporarily held during playback. New voice activity can cut the clip short.

With a current paired companion, send an approved mono, signed PCM16-LE clip at 24 kHz on standard input using `python3 -B android/lab/device_dev.py "$PAIR_DIRECTORY" talk`. Use `talk.stop` to cancel. The transport accepts 0.1–12 seconds, checks the size and digest in memory, then permits a single matching playback command within eight seconds. Never retry an uncertain submission. A submission receipt records the start of playback. The inspection field `devTalk` reports the playback head reaching the end as `played`. Neither is proof of what the listener heard. Voice updates do not acknowledge a task or enter Live as instructions.

## Direct voice update

With both sides of Live shared and Lab voice enabled, one developer-authored note can follow a received final user caption within 45 seconds. Send a brief line through standard input to `python3 -B android/lab/device_dev.py "$PAIR_DIRECTORY" readout`. The phone rejects it during a pending task or emoji request. It is labeled separately from a delegated reply. Acceptance confirms submission to the speech session only. Never replay an uncertain delivery. Independent media clips use the separate talk channel.

Development uses an ephemeral read-only thread with no environment and five scoped actions. Realtime cannot start on an explicitly isolated thread. Only a validated tool call in the active turn can invoke an action. With bilateral Lab sharing, the phone handles returning results so an executor completion cannot serve as a Lab delivery receipt. A successful local action can announce its own outcome. A deliberate reply consisting of one supported emoji can fill the Lab card as **Agent reply** after a matching accepted handoff. It never satisfies a separate pending emoji proof. Captions and arbitrary text do not update either card. A receipt for a submitted spoken result does not establish audible playback.
