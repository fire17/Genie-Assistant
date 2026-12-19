# AI providers in Genie Chat

[Start on Android](phone-providers.md) · [Optional computer pairing](genie-provider-host.md) · [Google sign-in](genie_runtimes/antigravity.md) · [Other providers and activation criteria](provider-candidates.md)

In **New chat → AI providers**, choose **This phone** and select a connected provider to start a new conversation. Use the name at the top to change who answers next. Sending is always explicit. The same chat reopens from the provider list and the Agents inbox. Computer-hosted chats require a connected computer.

## What crosses the boundary

A new chat starts with a new room ID and separate provider sessions. The transcript is stored locally on your selected device. Each provider receives your messages to it and can resume its own session there. Switching preserves that separation. To bring something across, check **Include last exchange**, edit the preview and select a provider. The reviewed text goes with the next send only. It is quoted as reference material and does not recursively include a previous handoff. A provider may retain received context, including anything you choose to share. Removing the attachment before sending sends no new context.

There is no automatic provider selection, polling of other accounts, or switch on quota errors. A draft remembers the intended provider in phone memory. Closing a chat drops an unsent context attachment. Use your own device and keep it private. See [phone sign-in and data controls](phone-providers.md#privacy-and-storage). The optional computer path keeps its credentials on that computer. Deleting the Genie room cannot delete a provider's own copy.

## Runtime decisions

Reviewed 19 December 2026. Recheck plan rules and the official interfaces before extending access, redistributing runtimes or offering a managed service. This implementation is for individual use on the subscriber's own device. The [phone workspace](phone-providers.md#agent-mode-on-this-phone) runs tools locally when Agent mode is selected. The optional paired computer has its own permissions.

| Interface | Decision and boundary |
| --- | --- |
| [Codex App Server](https://developers.openai.com/codex/app-server/) | Use the installed client over stdio with [ChatGPT sign-in](https://developers.openai.com/codex/auth/). Require an eligible personal Plus or Pro account, matching identity, available included usage, and explicit absence of other credits. [OpenAI can automatically draw on credits](https://help.openai.com/en/articles/12642688-chatgpt-rate-card-for-plus-pro-and-business). A positive balance is blocked even when allowance remains. No API sign-in or workspace billing. |
| [Google Antigravity ACP](https://antigravity.google/docs/cli/acp/) | [Google permits a third-party UI](https://antigravity.google/terms/) around the official harness. Require an eligible Google AI Pro or Ultra sign-in, a private profile and [credit fallback off](https://antigravity.google/docs/cli/credits/). The provider chooses its model. Google resume is limited to the current authenticated process because ACP does not supply a dependable account ID. |
| Claude Code | Leave consumer Claude in its own client. [Anthropic's rules](https://code.claude.com/docs/en/legal-and-compliance) restrict third-party consumer routing, with separate conditions on hosting the unmodified binary. Terminal automation does not resolve those restrictions. A commercial API connection would change the billing model. |
| Direct ChatGPT plan sign-in | [Open source plan sharing](https://developers.openai.com/siwc/token-sharing-open-source) is separate from both ordinary identity login and the Codex integration. The [per-app credit preference](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites) must remain below 100%. Android requires a personal account, a settings visit and explicit confirmation. The setting has no programmatic readback. This path is for personal local use under the [plan terms](https://openai.com/policies/sign-in-with-chatgpt-terms/). |
| Grok Build, Copilot and other runtimes | [Grok ACP](https://docs.grok.com/build/cli/headless-scripting) supports several authentication paths. Verify the exact [included model and plan](https://docs.grok.com/build/agents-window/models-and-pricing) before enabling. [Copilot user authentication](https://docs.github.com/en/copilot/how-tos/copilot-sdk/auth/authenticate) also needs proof that [additional credit purchases](https://docs.github.com/en/copilot/concepts/billing-and-usage/individuals/billing) are disabled. See the [candidate matrix](provider-candidates.md) for Gemini Neon, Kimi, Qwen and OpenCode Go. |

Genie has no purchase path. A status check is a snapshot. No adapter can lock account settings while you use other software. Disable automatic reload, credit purchases and overages before pairing. Stop the host before changing accounts, settings or plans. If you cannot confirm the billing policy, leave the route disconnected.

## Android design

The [Android runtime guide](phone-providers.md) covers the default path. A native bridge routes local turns to the selected provider, isolates account state and persists receipts. It can run alongside the optional computer link. They have separate rooms and drafts.

## Optional computer design and alternatives

* **Execution and presentation.** The phone is a thin client to a separately paired local worker. This keeps credentials and native runtime dependencies off the phone, avoids a multi-tenant inference proxy and lets the same UI run in the packaged renderer. A browser tab cannot promise durable local execution after suspension. No browser Linux VM, privileged native phone process or cloud service is required. The launcher and login recovery target macOS. Native iOS, Windows hosting and always-on cloud workers are outside this release.
* **Protocols.** JSON-RPC over local pipes provides typed requests, turn identifiers, cancellation, explicit errors and final responses. PTY and tmux remain options for an authorized human terminal experience. They would require parsing a visual prompt and cannot establish billing eligibility or prove that a turn succeeded. No print-mode prompts, permission bypass, keystroke injection, terminal scraping, credential forwarding or raw inference endpoint.
* **Isolation.** The phone can request state, a transcript, a send, cancellation and deletion. A separate pairing grants this scope alone. Commands, account hints, flags, session IDs and work directories are host-owned. Each text turn uses a separate private workspace. The adapters decline tool requests. This release has no host actions, external tools, voice or file inputs in provider rooms.
* **Durability.** The host records a turn and its ID in SQLite before acknowledging it. Acceptance means queued. The matched provider reply and session handle commit together. Room-specific cancellation checks the pending message ID. A dropped acknowledgement allows explicit retry using the identical ID. After a host crash, previously pending sends become uncertain. Check the runtime before manually sending again. Exactly-once execution inside a third-party provider cannot be guaranteed.
* **Resource budget.** A single database worker serializes writes off the event loop. The host runs at most three active turns across rooms, one at a time in a given room. Google serializes its one authenticated stream. Codex workers exit after their turn. Discovery runs in parallel on demand with a short cache. Foreground state changes come over the paired link. The [host guide](genie-provider-host.md#storage-and-resources) lists storage, history and process limits. Large histories remain subject to the provider's own context window.
* **Extending.** Add a reviewed adapter to the local registry with `probe()` and `respond(session, text, cwd)`. Give it one fixed provider ID in the phone catalog and transport allowlist. Bind authentication to the owner, process or session. Fail closed on unknown billing, availability or session ownership. Never accept an executable, endpoint, environment, workspace or provider token from a phone. Add fixtures for account changes, saturation, overage, cancellation, out-of-order results, cross-room isolation and cleanup before enabling it.

## Verification

Run these from the repository root with Chrome and playwright-core available for the packaged tests. No account is required for the tests.

```sh
uv run --with iroh==1.1.0 python -B -m unittest discover -s scripts/tests -p 'test_genie_*.py'
node src/chat/build.cjs
node android/test-chat-link.cjs
node android/test-provider-chats.cjs
node android/test-phone-providers.cjs
```

The suite uses synthetic accounts. Separate local checks exercised a live Codex response and resume, a signed-out Google handshake and an Iroh loopback pair. Confirm live Google sign-in, a real two-provider handoff and recovery on a second physical device before expanding rollout.
