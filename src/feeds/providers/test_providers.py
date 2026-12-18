"""Offline checks. No account, browser, network or Telethon installation needed."""

import asyncio
import base64
import hashlib
import json
import os
import tempfile
import unittest
from datetime import datetime, timezone
from email import policy
from email.parser import BytesParser
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from urllib.parse import parse_qs, urlsplit

if __package__:
    from . import providers as p
else:
    import providers as p


def mail_row(n, sender="Example <reader@example.invalid>", labels=None):
    headers = [{"name": key, "value": value} for key, value in (
        ("From", sender), ("Subject", "Weekend"), ("Message-ID", f"<{n}@example.invalid>"),
        ("Reply-To", "other@example.invalid"), ("Cc", "third@example.invalid"))]
    body = {"mimeType": "text/plain", "body": {"data": p._b64(f"Message {n}".encode())}}
    return dict(id=str(n), internalDate=str(n * 1000), labelIds=labels or ["INBOX", "UNREAD"],
                snippet="Example &amp; sample", payload=dict(headers=headers, mimeType="multipart/mixed",
                    parts=[dict(body, filename="file", body={"data": p._b64(b"private attachment")}), body]))


def dialog(n):
    user = SimpleNamespace(id=n, username="reader", bot=False, deleted=False, is_self=False)
    message = SimpleNamespace(id=n, raw_text="test", date=datetime.fromtimestamp(n, timezone.utc), out=False)
    return SimpleNamespace(is_user=True, entity=user, input_entity=object(), message=message, name="Example", unread_count=2)


class Providers(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.enterContext(patch.dict(os.environ, GENIE_CHAT_HOME=folder.name))
        self.token = self.enterContext(patch.object(p, "_token", return_value={"access_token": "synthetic"}))
        self.mail = self.enterContext(patch.object(p, "_mail", side_effect=self.fake_mail))
        self.client = self.enterContext(patch.object(p, "_client")).return_value
        self.client.connect = AsyncMock()
        self.client.disconnect = AsyncMock()
        self.client.get_me = AsyncMock(return_value=SimpleNamespace(id=42, bot=False))
        self.mailbox = "owner@example.invalid"
        self.grants = {}
        self.client.send_message = AsyncMock(return_value=SimpleNamespace(id=7))
        self.dialogs = [dialog(777000), dialog(10), dialog(11)]
        self.dialogs[1].entity.bot = True
        self.client.iter_dialogs.side_effect = self.iter_dialogs
        self.rows = [mail_row(1), mail_row(2, labels=["SENT"])]
        self.sent = []

    async def iter_dialogs(self, archived):
        self.assertFalse(archived)
        for item in self.dialogs:
            yield item

    def fake_mail(self, token, resource, data=None, **query):
        if resource == "profile":
            self.assertEqual(query, {"fields": "emailAddress"})
            return dict(emailAddress=self.mailbox)
        if resource == "threads":
            self.assertEqual(query["labelIds"], "INBOX")
            return dict(threads=[dict(id="fa43")], nextPageToken="next")
        if resource == "threads/fa43":
            return dict(id="fa43", messages=self.rows)
        if resource == "messages/send":
            self.sent.append(data)
            return {"id": "new"}
        raise ValueError()

    def pair(self, provider, enabled):
        if provider == "gmail":
            config = dict(refresh_token="synthetic", account=p._account(self.mailbox))
        else:
            config = dict(session="synthetic", account=p._account(42))
        p._save(provider, config, enabled)
        self.grants[provider] = p.connection_id(provider)

    async def request(self, provider, op, params):
        return await p.request(provider, op, params, connection=self.grants.get(provider, ""))

    async def first(self, provider, enabled=True):
        self.pair(provider, enabled)
        result = await self.request(provider, "list", {})
        return result["chats"][0]

    async def test_watch_ignores_agents_and_reports_local_replacement(self):
        changed = AsyncMock()
        with patch.object(asyncio, "sleep", new_callable=AsyncMock):
            await p.watch("agent", connection="", changed=changed)
            changed.assert_not_awaited()
            for provider in p.PROVIDERS:
                self.pair(provider, False)
                old = self.grants[provider]
                self.pair(provider, False)
                await p.watch(provider, connection=old, changed=changed)
                changed.assert_awaited_once_with()
                changed.reset_mock()
        self.token.assert_not_called()
        self.client.connect.assert_not_called()

    async def test_gmail_watch_metadata_backoff_and_account_pin(self):
        self.pair("gmail", False)
        changed = AsyncMock()
        self.mail.side_effect = [
            *[dict(emailAddress=self.mailbox, historyId=n) for n in ("1", "1", "1", "1", "2")],
            OSError(), OSError(), OSError(), OSError(),
            dict(emailAddress="other@example.invalid", historyId="3"),
        ]
        with patch.object(asyncio, "sleep", new_callable=AsyncMock) as pause:
            await asyncio.wait_for(p.watch("gmail", connection=self.grants["gmail"], changed=changed), 2)
        self.assertEqual([c.args[0] for c in pause.await_args_list], [0.5, 15, 30, 60, 60, 15, 30, 60, 120, 120])
        self.assertEqual(changed.await_count, 2)  # New history and invalidated account.
        self.assertEqual(self.token.call_count, 5)
        for call in self.mail.call_args_list:
            self.assertEqual(call.args[1:], ("profile",))
            self.assertEqual(call.kwargs, dict(fields="emailAddress,historyId"))

    async def test_gmail_revoked_refresh_stops_watch(self):
        self.pair("gmail", False)
        self.token.side_effect = p.HTTPError("", 400, "revoked", {}, None)
        changed = AsyncMock()
        await asyncio.wait_for(p._watch_gmail(p._load("gmail"), changed), 1)
        changed.assert_awaited_once_with()
        self.mail.assert_not_called()

    async def test_telegram_watch_skips_grant_owned_by_another_worker(self):
        import fcntl
        self.pair("telegram", False)
        changed = AsyncMock()
        with (patch.dict("sys.modules", telethon=SimpleNamespace(events=None)),
              patch.object(asyncio, "sleep", new_callable=AsyncMock),
              p._path("telegram").open("rb") as grant):
            fcntl.flock(grant, fcntl.LOCK_EX | fcntl.LOCK_NB)
            await p.watch("telegram", connection=self.grants["telegram"], changed=changed)
        self.client.connect.assert_not_called()
        changed.assert_not_awaited()

    async def test_gmail_watch_cancelled_before_next_check(self):
        self.pair("gmail", False)
        self.mail.side_effect = [dict(emailAddress=self.mailbox, historyId="1")]
        changed = AsyncMock()
        with patch.object(asyncio, "sleep", side_effect=[None, asyncio.CancelledError()]):
            with self.assertRaises(asyncio.CancelledError):
                await p.watch("gmail", connection=self.grants["gmail"], changed=changed)
        self.mail.assert_called_once()
        changed.assert_not_awaited()

    async def test_telegram_watch_coalesces_and_shares_session(self):
        self.pair("telegram", False)
        ready, notified = asyncio.Event(), asyncio.Event()
        self.client.add_event_handler.side_effect = lambda *_: ready.set()
        changed = AsyncMock(side_effect=notified.set)
        events = SimpleNamespace(NewMessage=object, MessageEdited=object)
        with (patch.dict("sys.modules", telethon=SimpleNamespace(events=events)),
              patch.object(asyncio, "sleep", new_callable=AsyncMock)):
            task = asyncio.create_task(p.watch("telegram", connection=self.grants["telegram"], changed=changed))
            try:
                await asyncio.wait_for(ready.wait(), 2)
                self.client.iter_dialogs.assert_not_called()
                self.assertIn("chats", await self.request("telegram", "list", {}))
                self.client.connect.assert_awaited_once()
                self.client.disconnect.assert_not_awaited()
                hint = self.client.add_event_handler.call_args.args[0]
                event = SimpleNamespace(is_private=True, chat_id=11, chat=self.dialogs[-1].entity)
                await hint(event)
                await hint(event)
                await asyncio.wait_for(notified.wait(), 2)
                changed.assert_awaited_once_with()
                self.client.send_message.assert_not_called()
            finally:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
        self.client.disconnect.assert_awaited_once()
        self.assertFalse(p._telegram_clients)

    async def test_telegram_watch_identity_failure_stops_before_events(self):
        self.pair("telegram", False)
        self.client.get_me.return_value = SimpleNamespace(id=43, bot=False)
        changed = AsyncMock()
        with patch.dict("sys.modules", telethon=SimpleNamespace(events=None)):
            await p._watch_telegram(p._load("telegram"), changed)
        changed.assert_awaited_once_with()
        self.client.add_event_handler.assert_not_called()
        self.client.disconnect.assert_awaited_once()

    async def test_disabled_and_unsafe_file(self):
        for provider in p.PROVIDERS:
            self.assertEqual(await self.request(provider, "state", {}), {"enabled": False})
            self.assertEqual(await self.request(provider, "list", {}), {"error": "disabled"})
            self.pair(provider, False)
            path = p._path(provider)
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            self.assertEqual(path.parent.stat().st_mode & 0o777, 0o700)
            path.chmod(0o644)
            self.assertIn("error", await self.request(provider, "list", {}))
            path.unlink()
            path.symlink_to("other")
            self.assertIn("error", await self.request(provider, "list", {}))
        self.mail.assert_not_called()
        self.client.connect.assert_not_called()

    async def test_peer_is_scoped_to_grant(self):
        self.assertFalse(p.connection_id("gmail"))
        self.pair("gmail", False)
        grant = p.connection_id("gmail")
        self.assertTrue(grant)
        self.assertEqual(await p.request("gmail", "state", {}, connection=grant), {"enabled": True})
        self.pair("gmail", False)
        for previous in (grant, ""):
            self.assertEqual(await p.request("gmail", "state", {}, connection=previous), {"enabled": False})
            self.assertEqual(await p.request("gmail", "list", {}, connection=previous), {"error": "disabled"})
        self.token.assert_not_called()

    async def test_missing_and_wrong_grant_fail_closed(self):
        for provider in p.PROVIDERS:
            self.pair(provider, True)
        for provider, other in (("gmail", "telegram"), ("telegram", "gmail")):
            for kwargs in ({}, {"connection": None}, {"connection": self.grants[other]}):
                self.assertEqual(await p.request(provider, "state", {}, **kwargs), {"enabled": False})
                for op in ("list", "thread", "send"):
                    self.assertEqual(await p.request(provider, op, {}, **kwargs), {"error": "disabled"})
        self.token.assert_not_called()
        self.client.connect.assert_not_called()

    async def test_in_place_session_or_consent_change_requires_new_pairing(self):
        for provider, field in (("gmail", "refresh_token"), ("telegram", "session")):
            self.pair(provider, False)
            path, config = p._path(provider), p._load(provider)
            for update in ({field: "new"}, {"send": True}):
                path.write_text(json.dumps(dict(config, **update)))
                self.assertNotEqual(self.grants[provider], p.connection_id(provider))
                self.assertEqual(await self.request(provider, "list", {}), {"error": "disabled"})
        self.token.assert_not_called()
        self.client.connect.assert_not_called()

    async def test_provider_account_mismatch_prevents_reads_and_replies(self):
        gmail = await self.first("gmail")
        telegram = await self.first("telegram")
        self.mail.reset_mock()
        self.client.iter_dialogs.reset_mock()
        self.mailbox = "other@example.invalid"
        self.client.get_me.return_value = SimpleNamespace(id=43, bot=False)
        for provider, chat in (("gmail", gmail), ("telegram", telegram)):
            for op in ("list", "thread", "send"):
                result = await self.request(provider, op, dict(chat, text="example"))
                self.assertEqual(result, {"error": "reconnect"})
        self.assertEqual([call.args[1] for call in self.mail.call_args_list], ["profile"] * 3)
        self.client.iter_dialogs.assert_not_called()
        self.client.send_message.assert_not_called()
        self.assertFalse(self.sent)

    async def test_authorization_and_account_rotation(self):
        for provider in p.PROVIDERS:
            chat = await self.first(provider, enabled=False)
            self.assertFalse(chat["canSend"])
            params = dict(chat, text="hello")
            self.assertEqual(await self.request(provider, "send", params), {"error": "read_only"})
            self.pair(provider, True)
            self.assertIn("error", await self.request(provider, "send", params))
            self.assertIn("error", await self.request(provider, "thread", {"jid": "../profile"}))
        self.assertFalse(self.sent)
        self.client.send_message.assert_not_called()

    async def test_gmail_inbox_reply_and_page(self):
        chat = await self.first("gmail")
        self.assertTrue(chat["mine"])
        self.assertEqual(chat["address"], "reader@example.invalid")
        self.assertEqual(chat["lastInbound"], 1000)
        self.assertEqual(chat["unread"], 1)
        self.assertEqual(chat["at"], 2000)
        self.assertEqual(chat["text"], "Example & sample")
        page = await self.request("gmail", "list", {"before": "next"})
        self.assertEqual(page["before"], "next")
        self.assertEqual(self.mail.call_args_list[-2].kwargs["pageToken"], "next")
        self.assertEqual(await self.request("gmail", "send", dict(chat, text="שלום")), {"sent": True})
        sent, = self.sent
        self.assertEqual(sent["threadId"], "fa43")
        msg = BytesParser(policy=policy.default).parsebytes(base64.urlsafe_b64decode(sent["raw"] + "=="))
        self.assertEqual(msg["To"], chat["address"])
        self.assertEqual(msg["Subject"], "Weekend")
        self.assertEqual(msg["References"], "<1@example.invalid>")
        self.assertEqual(msg["In-Reply-To"], msg["References"])
        self.assertEqual(msg.get_content().strip(), "שלום")
        self.assertIsNone(msg["Cc"])
        self.assertIsNone(msg["Bcc"])

    async def test_gmail_pagination_and_exclusions(self):
        chat = await self.first("gmail")
        self.rows = [mail_row(n) for n in range(1, p.PAGE + 3)]
        self.rows.extend(mail_row(90, labels=[label]) for label in ("DRAFT", "TRASH", "SPAM"))
        recent = await self.request("gmail", "thread", chat)
        self.assertEqual(len(recent["messages"]), p.PAGE)
        self.assertEqual(recent["messages"][0]["text"], "Message 3")
        older = await self.request("gmail", "thread", dict(chat, before=recent["before"]))
        self.assertEqual([m["id"] for m in older["messages"]], ["1", "2"])
        self.rows = [mail_row(1, labels=["SENT"])]
        self.assertIn("error", await self.request("gmail", "thread", chat))

    async def test_gmail_multiple_senders(self):
        self.rows.append(mail_row(3, "second@example.invalid"))
        chat = await self.first("gmail")
        self.assertEqual(chat["address"], "second@example.invalid")
        result = await self.request("gmail", "thread", chat)
        self.assertEqual(result["messages"][0]["text"], "reader@example.invalid\nMessage 1")
        self.assertEqual(result["messages"][-1]["text"], "second@example.invalid\nMessage 3")

    async def test_gmail_rechecks_target(self):
        chat = await self.first("gmail")
        for sender in ("changed@example.invalid", "reader@example.invalid, other@example.invalid",
                       "reader@example.invalid\r\nBcc: other@example.invalid"):
            self.rows = [mail_row(3, sender)]
            self.assertIn("error", await self.request("gmail", "send", dict(chat, text="test")))
        self.assertFalse(self.sent)

    async def test_telegram_read_and_send(self):
        chat = await self.first("telegram")
        self.assertEqual(chat["address"], "@reader #11")
        self.assertEqual(chat["at"], 11000)
        self.assertNotIn("verifiedPhone", chat)
        messages = [dialog(n).message for n in range(p.PAGE + 1, 0, -1)]
        self.client.get_messages = AsyncMock(return_value=messages)
        recent = await self.request("telegram", "thread", chat)
        self.assertEqual(recent["before"], "2")
        self.assertEqual(recent["messages"][0]["id"], "2")
        params = dict(chat, text="**literal**")
        self.assertEqual(await self.request("telegram", "send", params), {"sent": True})
        self.client.send_message.assert_awaited_once_with(self.dialogs[-1].input_entity, params["text"],
                                                         parse_mode=None, link_preview=False)
        self.dialogs[-1].entity.username = "changed"
        self.assertIn("error", await self.request("telegram", "send", params))
        self.client.send_message.assert_awaited_once()

    async def test_revoked_in_flight(self):
        chat = await self.first("telegram")

        async def revoke(archived):
            p._path("telegram").unlink()
            yield self.dialogs[-1]

        self.client.iter_dialogs.side_effect = revoke
        self.assertIn("error", await self.request("telegram", "send", dict(chat, text="hello")))
        self.client.send_message.assert_not_called()

    async def test_telegram_two_step_login_binds_account(self):
        class PasswordRequired(Exception):
            pass

        self.enterContext(patch.dict("sys.modules", {"telethon.errors": SimpleNamespace(
            SessionPasswordNeededError=PasswordRequired)}))
        self.enterContext(patch.object(p, "getpass", side_effect=[
            "123", "local", "+15550100100", "example", "temporary"]))
        self.client.send_code_request = AsyncMock()
        self.client.sign_in = AsyncMock(side_effect=[PasswordRequired(), SimpleNamespace(id=42, bot=False)])
        self.client.session.save.return_value = "synthetic"
        config = await p._connect_telegram()
        self.assertEqual(config, dict(api_id=123, api_hash="local", session="synthetic", account=p._account(42)))
        self.client.disconnect.assert_awaited_once()

    async def test_private_error(self):
        self.pair("gmail", True)
        self.token.side_effect = ValueError("sensitive details")
        self.assertEqual(await self.request("gmail", "list", {}), {"error": "provider_unavailable"})

    def test_desktop_login_pkce_and_scopes(self):
        client_path = Path(os.environ["GENIE_CHAT_HOME"]) / "desktop.json"
        client_path.write_text(json.dumps({"installed": dict(client_id="example", client_secret="local")}))
        server = self.enterContext(patch.object(p, "HTTPServer")).return_value.__enter__.return_value
        server.server_port, server.code = 12345, "callback"
        launch = self.enterContext(patch.object(p.webbrowser, "open", return_value=True))
        self.enterContext(patch.object(p, "getpass", return_value=str(client_path)))
        for send in [False, True]:
            scope = p.READ + (" " + p.SEND if send else "")
            self.token.return_value = dict(scope=scope, refresh_token="grant", access_token="temporary")
            config = p._connect_gmail(send)
            self.assertEqual(config["refresh_token"], "grant")
            self.assertEqual(config["account"], p._account(self.mailbox))
            self.assertNotIn("access_token", config)
            query = parse_qs(urlsplit(launch.call_args.args[0]).query)
            self.assertIn("select_account", query["prompt"][0].split())
            self.assertEqual(query["scope"], [scope])
            self.assertEqual(query["redirect_uri"], ["http://127.0.0.1:12345/"])
            self.assertNotIn("client_secret", query)
            verifier = self.token.call_args.kwargs["code_verifier"]
            self.assertEqual(query["code_challenge"], [p._b64(hashlib.sha256(verifier.encode()).digest())])
            self.assertEqual(query["code_challenge_method"], ["S256"])


if __name__ == "__main__":
    unittest.main()
