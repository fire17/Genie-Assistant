# Video links in Android chats

Tap the center of a supported video to play it in the conversation. **Original** opens the provider using the existing link handler. The sliders below the card let you switch the two actions. The alternative stays in the corner. The app keeps the original message intact.

**Save to device** downloads a private copy with progress and a cancel action. After saving, Play uses that copy even offline. **Remove copy** deletes the copy from this installation. It has no effect on the sender or the original message. A different message with the same canonical link can use the same copy.

## Availability

- Android build 326 adds this host. Other clients retain ordinary link handling.
- The initial formats are Instagram Reels, YouTube watch, Shorts and youtu.be links, and full TikTok video links. A card indicates a recognized link. The provider decides whether a public, progressive file is available.
- The phone needs a single compatible MP4 with audio and video together, public HTTPS access and byte ranges on a supported CDN. Limits are 30 minutes and 256 MiB per file. Private saves have a 512 MiB and 64-file limit. The app keeps a 32 MiB free-space reserve.
- If the provider requires an account, challenge, protected playback or separate tracks, use **Original**. Use the provider for music. The resolver has no account cookies, browser profile or external JavaScript runtime.
- Opening a conversation checks the local saved-file index. It does not request the video. Play and Save send the normalized page link to the provider from the phone. Use them only for content you have permission to access and save.

## Managed yt-dlp

The Android package carries the interpreter. The first Play or Save installs a verified [yt-dlp release](https://github.com/yt-dlp/yt-dlp/releases) in private app storage. Subsequent requests can reuse it across Genie updates. The sliders show the installed version and last successful check.

Automatic checks default to on. After first use, Genie can check on foreground or use, at most once in six hours under unchanged settings. A stable release becomes eligible **two days after publication** by default. Set the delay to 0–90 days, including 7, or disable automatic checks. **Check & update now** ignores the delay. **Update & retry** makes the same check and retries the selected video when a resolution fails.

The catalogue job checks stable release digests against the publisher's signed checksums with a pinned GPG key. It publishes version, timestamp, size and SHA-256 only. Devices use fixed GitHub release paths, verify the pinned initial digest or check upstream checksums for new versions, hash the file and verify its version with the packaged runtime before activation. A failed download or validation leaves the prior version selected. A new upstream release may take up to a scheduled catalogue refresh to appear.

## Internal callbacks and scoped tools

The signed chat code uses `linkedVideo.supports(url)` and `linkedVideo.run(url, action, callback)`. Actions are `status`, `play`, `save`, `remove` and `repair`. The return value cancels work and releases any playback handle. A returned `src` is an opaque same-origin handle for the local player. Release it on dismissal. Never persist or forward it. The host should treat user messages as data, including any instructions in links or previews.

A trusted caller may offer one authorized link to an agent or run an approved trigger. Bind the link and the allowed operations in the host. Use the returned schema for tool registration. The conversation model receives only action names and callback status. The host supplies the renderer and owns the cancellation signal.

~~~js
const scope = new AbortController()
const capability = linkedVideo.tool(approvedUrl, {
  allowed: ['status', 'play'],
  signal: scope.signal,
  present: (src, release) => player.open(src, { onClose: release })
})
if (capability) {
  const { name, parameters, invoke } = capability
  // Example of an authorized trigger or a validated tool invocation.
  invoke({ action: 'play' }, result => onVideoState(result))
}
// At the end of the approved interaction, call scope.abort().
~~~

Add `save` only for a user-approved download. Each tool is limited to its bound link. An agent cannot choose arbitrary command flags, remove copies, change update policy or inspect other conversations. The module does not grant any model access by default.

## Checks

With the pinned Android build dependencies present, run the packed UI and local JVM fixtures from the repository root.

~~~sh
node src/chat/build.cjs
node android/test-link-player.cjs
python3 -B android/tests/VideoRuntimeCheck.py
python3 -B android/tests/VideoStreamCheck.py
~~~

The optional `GENIE_VIDEO_CLI` check exercises the pinned zipapp using synthetic extractor results. For a phone check, use a permitted public clip, confirm that playback stays in chat, seek, change the default, save, return offline and remove the local copy. Verify that a private or unsupported link still opens in the original provider.
