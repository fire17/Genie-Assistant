# Call and send confirmations

The user’s Call, Answer, Decline, Send, Share, Forward, Save edit or reaction action is the decision. A held microphone sends on release. Lock and pause to listen first. Selecting a file lets you edit and caption it before Send. Merely opening a chat, choosing a file, stopping capture or recovering a draft does not send it.

## Inventory for the change after build 202

This counts each place in the code that could show a second decision once per host. Several share the same dialog, and some actions used to encounter two layers. **30 prompt locations** means 11 Android, 6 shared chat and 13 desktop locations. One action could encounter more than one location. The counts exclude recipient pickers, OS permissions, and the first explicit action.

### Android

| # | Old decision | Covered actions |
|---|---|---|
| 1 | Incoming WhatsApp call | Answer or decline, including unlocked notification actions |
| 2 | Poll | Create, vote, change or withdraw a vote |
| 3 | Sticker | Send an existing or newly made sticker |
| 4 | Manual read receipt | Send the chosen receipt |
| 5 | General WhatsApp action | Call a person, send an attachment or voice note, send listen-once audio or view-once media, edit, add, change or remove a reaction |
| 6 | Group call | Call selected participants |
| 7 | Share | Send a contact or a static location |
| 8 | Forward | Send a single item or a selection |
| 9 | Video | Request video or accept an incoming video request |
| 10 | SMS | Send to the displayed number using the active SIM |
| 11 | Gmail | Reply to the displayed address when reply access is enabled |

Android had 31 native alert creation sites. Nine were removed. Two shared sites now serve only unrelated decisions about creating a group, unlinking or deleting. The 22 remaining sites use the shared Genie dialog theme. A single eligible WhatsApp installation opens directly for external video. With multiple installations the app picker still appears.

### Shared chat

| # | Old review after an explicit action | Applies to |
|---|---|---|
| 1 | Voice note | WhatsApp, Telegram and Genie Direct |
| 2 | Recorded video | WhatsApp, Telegram and Genie Direct, including Telegram video notes |
| 3 | Text reply | Gmail and the older Telegram text connection |
| 4 | Paired agent recording | Online paired sessions |
| 5 | Phone agent recording | Providers that accept recordings |
| 6 | Contact card | Genie Direct, with the recipient and shared name and number on the send surface |

Releasing a held mic or tapping Send submits once to the chosen conversation. If a recording is interrupted, the destination changes or delivery is uncertain, keep the draft or surface the error. Never turn an unrelated tap or recovered draft into another send. The optional chat review policy defaults off. When enabled, use the conversation’s message styling, media preview and waveform player.

### Paired WhatsApp desktop

The 13 previous second-decision sites covered view-once media, group calls, polls, mentions, locations, contacts, batch forwarding, single forwarding, new stickers, existing stickers, manual read receipts, the shared text, attachment, call, reaction and edit prompt, and incoming calls. The phone and desktop share many of these actions.

## Decisions that remain

- Choosing people, accounts, files and apps, composing before Send, and choosing permission scopes.
- Granting Android or browser permissions, camera and microphone access, and the other participant accepting a video request.
- Authorizing agent work with selected content, accessing private history or invite links, changing group membership and settings, deleting for everyone, disconnecting and unlinking.
- Opening external links, sharing coordinates with an external map and choosing where to save downloads. These keep the user in control of leaving Genie.

Use `GenieDialogs.builder` for Android decisions, the shared Genie consent dialog for browser decisions and core chat components for optional message previews. Run `python3 android/test-genie-dialogs.py` to check for new stock prompts.
