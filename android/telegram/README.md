# Telegram on Android

Open **Message sources → Telegram**. The phone talks directly to Telegram over MTProto. Use your international number and the code Telegram delivers, or scan the QR from Telegram on another signed-in device. Enter your two-step password on this phone if Telegram asks. You can return to Message sources to disconnect. If the phone is offline during removal, also end the session from **Telegram → Settings → Devices**.

Telegram [requires application credentials](https://core.telegram.org/api/obtaining_api_id). The public build includes none. On first use, open [API development tools](https://my.telegram.org/apps) on the phone, register an application if needed and enter its API ID and API hash in Genie. Keep these values, sign-in codes, QR images and passwords private. A private distribution can skip this setup by setting both `GENIE_TELEGRAM_API_ID` and `GENIE_TELEGRAM_API_HASH` in its build environment. These are application settings only. **Anyone with that APK can extract both values.** Never put private values into public artifacts, source control, test data or command arguments.

The Android package includes the locked web client, WASM and QR renderer. It loads them locally only on request or session restore. The Telegram SDK keeps conversation data in memory. For quick reopening, Genie can cache the most recent 40 messages in each of up to 32 visited chats on the device. The browser and Android use encrypted IndexedDB records with non-extractable keys. Saved pages expire after 24 hours and are cleared at disconnect. Genie skips private visits and pages containing protected or expiring messages. A cached view cannot issue read receipts until live history has been checked. After successful sign-in, the account binding, app credentials and session are encrypted with Android Keystore. The phone number, password, confirmation code and QR are excluded from the saved record.

Genie shows history for existing private dialogs and for groups and channels you’ve joined. Opening a conversation can mark displayed messages as read. Replies and reactions require user action and a fresh check of the destination. Broadcast channels and forum groups are read-only. Bots, service accounts, archived chats and Saved Messages are excluded. Live alerts use the shared message preview setting and respect Telegram mute, content protection and preview controls. They require an active client. New registration, email setup, secret chats and delivery while the client is stopped remain outside this implementation.

From the repository root, run `node android/test-telegram.cjs` with playwright-core and Chrome available. The test installs locked packages into a disposable directory, starts the bundled library offline and simulates authorization and message operations without an account. It cannot verify Telegram delivery, server challenges or the device keystore.

## Attachments

Telegram conversations support photos, GIFs, videos, files, audio tracks, voice notes and stickers. Genie uses embedded image previews when available. Opening an attachment resolves the current message in the same account and conversation before downloading it. Protected or self-destructing attachments are excluded. Spoilers have no automatic preview. Animated TGS stickers use Telegram’s still thumbnail where available. Audio and video playback depend on the phone’s codecs.

The Android client can send selected files, photos, videos, audio tracks, recorded voice notes and static WebP stickers, including replies to a message. Telegram’s chat permissions and size limits apply. Genie repackages recorded WebM Opus into Ogg Opus on the phone, preserving the original audio packets. One-time uploads are unsupported.

Run `node android/test-telegram-media.cjs` for offline media checks. The tests exercise download and upload handling with simulated peers and verify playback using a synthetic Chromium recording without microphone access.

## Message display and checks

Opening a chat requests 40 recent messages. **Earlier messages** fetches the next page. A failed request can be retried from the thread. Inbox updates reuse overlapping history and preserve a playing message through changes to its read state or reactions. Telegram previews and small profile pictures are loaded on demand. Profile pictures use a bounded memory cache that clears on disconnect.

Message formatting, reply snippets, emoji reactions, shared albums, documents, voice playback and the attachment tray use the shared Genie conversation. Polls display available results without voting. Shared contacts and static locations are displayed without importing contacts or requesting a map. Tap a document to choose where to save it. Broadcast channels and forum topics do not expose the send bar.

In a Telegram conversation, open the menu for **Search in chat** or **Media and files**. These use the loaded Telegram history, with a separate action for earlier pages. Filters include author, date, links, documents and audio. Results keep spoilers hidden. Select a result to jump to its original message. The sticker editor also supports sending a new static sticker from a chosen photo. Up to twelve stickers created in that conversation remain available until you leave it.

Run the offline checks from the repository root with Chrome and playwright-core available.

```sh
node android/test-telegram.cjs
for suite in room media ui cards portraits stickers; do
  node "android/test-telegram-$suite.cjs" || exit 1
done
```
