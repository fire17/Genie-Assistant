# Live development proof

In Releases, enable development, start sharing with a paired Genie Link, then explicitly start Live. The existing phone subscription and Android microphone permission are required. A remembered sharing preference never starts voice. Stop, lock, loss of the active connection, or leaving the foreground ends the voice grant.

## What each indicator proves

* **Live · Codex** accepts only an explicit typed tool request on the ephemeral Codex thread behind the voice session. Ask “Show me a cat emoji” or “תציג אימוג׳י של חתול”. The badge measures from the first available user transcript event to local dispatch when timing is available. A spoken function name or printed JSON cannot move the badge.
* **Lab** is included in explicit Live start on a compatible paired phone. No extra checkbox is required. Ask “Ask the Lab to show a rocket” or “תבקש מהמוח להציג רקטה”. A single supported emoji and a short-lived request ID can be read on the active paired connection. The latest request replaces an older one. A separate explicit matching action must arrive from that connection within 45 seconds. This measures request to reply, excluding the initial speech. The badge acknowledges a matching action from the paired computer. Attribution to a particular agent requires evidence from its receiving operator as well.
* The voice prompt explains the developer, phone and computer roles and their different permissions. It contains no personal conversation. Partial user captions are temporary. They are never used to trigger tools. No general transcript, audio, picture, URL, script, or chat identity is included in the emoji request. Existing optional developer sharing and its source controls remain separate.

* **Codex task** counts structured handoffs and follow-ups locally. It never forwards the transcript. For an explicit Lab request, the backing Codex thread calls send_to_agent. The active paired listener can receive the request (up to 400 characters). The phone shows queued, received and returned separately. A later request replaces the earlier one. A matching reply of up to 160 characters within 45 seconds appears on the phone and is submitted to the original speech session. A returned reply does not prove audible playback.

## Boundaries

The app uses the same automatic model choice and native media playback as Jerry. It only names a model confirmed by the session. A volume button opens the Android media control. User speech and Live replies have separate temporary lines. This test does not establish a direct tool call from the voice model. The checked app-server voice interface does not expose a video-input operation. Window sharing with the developer and sharing with a model are separate grants. No frames go to the model in this implementation. Automatic editing, provider switching, and further delegation are outside the proof.

A compatible companion and an actively listening operator are required for Lab. An old companion must load the updated module at its next normal start. A missing listener leads to timeout, never a simulated success. Verification includes separate checks for the actual model, returned speech, partial and final captions, the local tool call, Lab request arrival, explicit reply and rendering on the device.

During foreground sharing the paired developer can issue a temporary text-only bulletin. It expires locally. A matching Lab return requests a spoken acknowledgment through the current voice session. This confirms neither audible playback nor unrestricted delegation.
