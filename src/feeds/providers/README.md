# Gmail and Telegram in Genie Chat

Connect one account per service. Your computer runs a separate peer for each feed and must stay online for Chat to fetch messages or send replies. WhatsApp, SMS and agent chats have separate permissions.

Use a private terminal on macOS or Linux with Python 3.11+, `uv` and a full checkout. Run the commands below from the repository root as the same OS user. The standalone agent download lacks the provider adapters.

## 1. Choose the source on the phone

Open Genie Chat. If WhatsApp is unlinked, choose **Continue with WhatsApp** to link it first or **Other message sources** to skip it. In the inbox menu, open **Message sources** and tap **Gmail** or **Telegram**. If the source is unavailable, check that the app build supports personal feeds.

## 2. Connect the account on your computer

Run only the command for the chosen service. Both feeds start **read-only**. To allow reviewed text replies in existing conversations, append `--allow-send` to the **connect** command. Changing permissions later requires fresh pairing.

### Gmail

```sh
python3 src/feeds/providers/providers.py connect gmail
```

Enable the Gmail API in your Google project. Enter the path to your [desktop OAuth client](https://developers.google.com/identity/protocols/oauth2/native-app) JSON at the private prompt. Choose the intended account and approve access in the browser on this computer. Google grants mailbox-wide read access. Enabling replies requests an additional send scope.

Genie lists Inbox threads and shows plain text or a snippet. Replies go only to the displayed sender of the latest incoming message. Genie ignores Reply-To and other recipients. An ambiguous sender or missing message ID can prevent replies.

### Telegram

```sh
uv run --with 'Telethon>=1.40,<2' src/feeds/providers/providers.py connect telegram
```

Enter your [app ID and hash](https://my.telegram.org/apps), phone number with country code, login code and any two-step password at the private prompts. The Telegram session has full account privileges even when Genie is read-only. Genie lists unarchived one-to-one chats, excluding bots, deleted users, your own account and known login-code dialogs.

## 3. Pair this feed

On the phone, tap **Copy code** for the same source. Keep the pairing screen open. The invitation expires after five minutes. If setup took longer, tap **Try again** and copy a fresh code.

Run **one** matching command below in a private terminal. At the hidden prompt paste only the raw code starting with `GC1-` and press Enter. The prompt passes it to the peer on standard input. Keep it out of shell commands, URLs, files, logs and agent chats.

**Gmail**

```sh
python3 -W error -c 'import getpass; print(getpass.getpass("Paste Gmail code: "))' |
  uv run --script docs/genie-peer.py pair --scope gmail
```

**Telegram**

```sh
python3 -W error -c 'import getpass; print(getpass.getpass("Paste Telegram code: "))' |
  uv run --with 'Telethon>=1.40,<2' --script docs/genie-peer.py pair --scope telegram
```

Keep the returned `channel` value for this feed. If the result says `connecting`, check status using the command below, replacing `CHANNEL` with this value. Wait for both `paired` and `online` to be true. After a computer restart use `resume` in place of `status`. For Telegram use the same `--with` option as above when resuming.

```sh
uv run --script docs/genie-peer.py status CHANNEL
```

## 4. Check the live connection

The connection indicator alone cannot verify provider access. On an authorized test account, reopen **Message sources**, select the feed and tap **Refresh messages**. Open a known conversation and compare its latest message with the provider app. Try **More chats** and **Earlier messages** when available. Verify that read-only conversations have no send permission for that feed.

While the paired phone is connected in the foreground, the peer can send a change hint without any message data. Gmail checks the signed-in address and [mailbox history ID](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users/getProfile) every 15 to 60 seconds, backing off to two minutes on errors. This can detect changes outside the Inbox. Telegram uses [new and edited message events](https://docs.telethon.dev/en/stable/modules/events.html) on the same session used for requests. Run one Telegram peer per grant. A second worker cannot open an active session. The phone requests fresh messages separately, with the same account and conversation checks as a manual refresh.

With replies enabled, hold **Send** and choose the test feed. Tap **Send** to open **Review message**. Check the service, address and exact text. Close the review first and verify that nothing was sent. Only with permission, confirm one test reply to a consenting recipient and check the provider and recipient for a single copy. If delivery is uncertain, check before retrying. A changed destination needs another review.

## Disconnect or change accounts

The peer binds to one local grant at pairing. Before each read or reply Genie checks the provider identity against a local digest of the primary Gmail address or signed-in Telegram user ID. Replacing the grant invalidates earlier pairings, even for the same account.

1. Open **Message sources**, select the feed, tap **Disconnect** and confirm. If the computer still has that channel, run `uv run --script docs/genie-peer.py forget CHANNEL`.
2. Run `python3 src/feeds/providers/providers.py disconnect gmail` or substitute `telegram` to remove the local credentials. Revoke the grant or session in the provider’s security settings too.
3. To reconnect, repeat setup and pairing with a fresh code.

Credential files contain reusable plaintext secrets. The adapters restrict them to the OS user (0600 files in a 0700 directory). Keep the default data location or set `GENIE_CHAT_HOME` to the same private absolute path outside the checkout for every command.

## Offline checks

```sh
python3 -B -m unittest src.feeds.providers.test_providers src.feeds.providers.test_peer_integration
```

The tests use synthetic accounts, temporary storage and simulated network endpoints. They exercise pairing, feed requests, grant changes and reply safeguards. Live sign-in, phone pairing, paging and delivery still need an owner-approved device test.
