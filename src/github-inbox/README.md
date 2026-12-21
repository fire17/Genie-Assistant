# GitHub sign-in and offline messages for Genie

This opt-in web build uses the shared Genie inbox and composer. Each host is a separate network. Users at the same host sign in with GitHub, enter a username and send text without editing their profiles or adding each other. A message can arrive before its recipient has ever visited Genie. The recipient signs in on the same host to retrieve it. There is no GitHub notification, email or public post.

## Deployment status

The pilot has passed tests with a simulated OAuth provider. It has no production OAuth registration, public mailbox or real-account validation in this repository. The standalone client and default static site continue to use the original live peer connection. Their device-local histories stay there. They do not silently upload existing conversations to the pilot. Verify native return paths, standalone iPhone authorization and physical devices separately before advertising native support.

## How messages are handled

- [GitHub OAuth](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) establishes account ownership with an empty scope, single-use state, a browser-bound challenge and PKCE. The backend exchanges the code, verifies the authenticated user with GitHub, discards the OAuth token and issues its own 30-day session. Sign out removes that session. Users can revoke the OAuth grant in GitHub settings.
- A username lookup uses the [public users API](https://docs.github.com/en/rest/users/users) to bind the conversation to a numeric account ID. Renaming a GitHub login preserves the conversation. Reassignment of the old handle cannot transfer message history. Anonymous GitHub lookup limits apply to new conversations across the host.
- A sent check means Genie committed the message to storage. Only the recipient's own inbox marks it read. Each participant can page through all prior messages. The app refreshes while visible and on return. Blocking hides that conversation and refuses new sends. Unblocking restores previous messages. There is a 30-message per minute limit per sender.
- The operator is trusted with content. The service encrypts message bodies using AES-256-GCM and a server-held key. It can decrypt them for either participant. Account IDs, handles, times and routing metadata are stored in the database. There is no end-to-end encryption claim. Messages, including unclaimed messages, persist across sign-out and restart. No automatic expiry or account deletion policy is enabled. Agree on retention, deletion, backups and abuse reporting before accepting real users.

## Private pilot setup

Use a dedicated HTTPS origin, a private directory outside the web root, a persistent local disk, Git and Node 24.2 or newer. The backend uses Node's built-in SQLite and listens on loopback. Run one service process per database.

1. [Register a dedicated GitHub OAuth app](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app). Use the HTTPS origin for the homepage and append `/genie-inbox/callback` for the callback. Request no additional permissions.
2. Set `GENIE_ORIGIN` to the exact HTTPS origin without a trailing slash. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in the service's private environment. Use `GENIE_INBOX_DB` for an absolute SQLite path in an owner-only directory. Generate `GENIE_INBOX_KEY` once as 32 random bytes encoded in 64 hex characters. Store the key separately in a secret manager and securely back it up. Losing the key loses the messages. Never place these values in the static build, logs, shell arguments or repository.
3. From a clean checkout run `node src/github-inbox/build-web.mjs /path/to/new-site`. The destination must be new. Serve only that output at the dedicated origin. The ordinary Pages output and native packager input stay unchanged.
4. Run `node src/github-inbox/server.mjs` in the private environment. Proxy only `/genie-inbox/` to the local service on port 8787 or the configured `PORT`. Preserve the public Host and Origin headers. Disable caching and access logs for these routes, including the OAuth callback query. Limit request rates and sizes at the proxy. Restrict framing of the sign-in surface and keep the database and its WAL files off the web server.
5. In **Channels and connections → Connect to GitHub**, sign in with a test account. Send to a second controlled account before it signs in. Close the sender, restart the service and check the full history on the recipient's first sign-in. Verify sign-out, blocking and account switching before rollout.

## Offline checks

Run `node src/github-inbox/test.mjs` to exercise persistent delivery, pagination, duplicate suppression, a recycled username, cross-account and cross-origin access, OAuth state, session expiry and blocking. With Playwright Core, Chrome, WebKit and OpenSSL available, run the following in a temporary directory from the repository root.

```sh
(
  set -eu
  scratch="$(mktemp -d)"
  trap 'rm -rf -- "$scratch"' EXIT
  node src/github-inbox/build-web.mjs "$scratch/site"
  node src/github-inbox/test-browser.mjs "$scratch/site"
  GENIE_TEST_WEBKIT=1 node src/github-inbox/test-browser.mjs "$scratch/site"
)
```

Both browser tests use disposable HTTPS loopback sessions and intercept GitHub navigation. No external accounts or messages are used.
