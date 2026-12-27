# Messenger and Instagram on Android

Choose Messenger or Instagram on the welcome screen or under Message sources.
Genie opens the provider's HTTPS sign-in page on this phone. Complete verification
there. The two unofficial clients use [Messagix](https://pkg.go.dev/go.mau.fi/mautrix-meta/pkg/messagix)
and [Instameow](https://pkg.go.dev/go.mau.fi/mautrix-meta/pkg/instameow) from
[mautrix/meta](https://github.com/mautrix/meta/tree/v0.2612.0).
Meta can change or restrict access. Resolve challenges with the provider.

The browser runs in a non-exported sign-in Activity with a separate WebView data
directory. The chat WebView has no password or cookie API. The provider session
is sealed with a separate Android Keystore key per connection. One local
companion runs per active account. The app supplies a private working directory
and communicates over process pipes. No hosted bridge or pairing computer is
required. After a minute away from Genie the companion stops and reconnects
when you return. Live updates depend on an active connection.

A connected inbox supports recent conversations, available history and sending
text to writable threads. The clients do not mark a conversation read remotely.
Unsupported media appear as descriptions. Protected content remains protected.
Each inbox row carries an `alertAllowed` flag. Messenger checks the latest
incoming message against the indexed preview and honors thread mute updates.
Instagram requires explicit mute status, a known sender and a new message after
the read watermark. A missing flag never authorizes an alert. Muting a chat
still lets you read it in Genie.

Messenger can register a device for encrypted chats. Device keys are kept
in the private, backup-excluded account directory. Recent encrypted messages
are cached under a wrapped account key. Restoring older PIN-protected history
is not implemented. Disconnect deletes this local connection. To revoke
server sessions or linked devices, use the provider's account settings.

## Build and test

Use Go 1.27 or Go 1.26 with GOEXPERIMENT=jsonv2. The module pins the same
HTTP dependency replacement as the upstream release. From the repository root
run the following with the Android SDK, NDK and Java installed.

```sh
(cd src/meta && go test -race -mod=readonly ./...)
python3 android/test-meta.py
node android/test-meta.cjs
bash android/meta.sh build/meta arm64-v8a
```

The Android build packages the client as a standalone executable. The disposable
emulator lab uses a separate app with no network permission to test its startup,
session rejection and cleanup. Test live sign-in only with an authorized account.
Check provider challenges, cancellation, return, reopening the app and unlinking.
Never submit passwords, session content, real inboxes or recordings as fixtures.
