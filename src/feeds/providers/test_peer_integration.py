"""Pair a real feed worker and exchange framed phone requests without external I/O."""

import asyncio
import base64
import importlib.util
import io
import os
import secrets
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

if __package__:
    from .test_providers import dialog, mail_row
else:
    from test_providers import dialog, mail_row


ROOT = Path(__file__).resolve().parents[3]
spec = importlib.util.spec_from_file_location("feed_peer", ROOT / "docs/genie-peer.py")
chat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chat)


class FeedPairing(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        home = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, GENIE_CHAT_HOME=home))
        self.enterContext(patch.object(chat, "HOME", Path(home) / "peers"))
        self.enterContext(patch("sys.path", sys.path.copy()))
        self.enterContext(patch.dict(sys.modules, iroh=Mock()))
        self.api = chat.providers()
        self.token = self.enterContext(patch.object(self.api, "_token", return_value={"access_token": "dummy"}))
        self.mail = self.enterContext(patch.object(self.api, "_mail", side_effect=self.mail_request))
        self.client = self.enterContext(patch.object(self.api, "_client")).return_value
        self.client.connect = AsyncMock()
        self.client.disconnect = AsyncMock()
        self.client.get_me = AsyncMock(return_value=SimpleNamespace(id=42, bot=False))
        self.client.iter_dialogs.return_value.__aiter__.return_value = [dialog(15)]
        self.client.get_messages = AsyncMock(return_value=[dialog(15).message])
        self.client.send_message = AsyncMock(return_value=SimpleNamespace(id=3))
        self.accounts = {
            "gmail": dict(account=self.api._account("owner@example.invalid"), refresh_token="dummy"),
            "telegram": dict(account=self.api._account(42), session="dummy"),
        }

    @staticmethod
    def mail_request(token, resource, **kwargs):
        return {
            "profile": dict(emailAddress="owner@example.invalid"),
            "threads": dict(threads=[dict(id="ab")]),
            "threads/ab": dict(id="ab", messages=[mail_row(1)]),
            "messages/send": dict(id="sent"),
        }[resource]

    async def pair(self, scope):
        code = "GC1-" + base64.urlsafe_b64encode(secrets.token_bytes(48)).decode()
        with (patch.object(sys, "argv", ["genie-peer.py", "pair", "--scope", scope]),
              patch.object(sys, "stdin", io.StringIO(code + "\n")), patch("os.umask"),
              patch.object(chat, "launch", side_effect=lambda ref: ref)):
            ref = await chat.main()
        peer = chat.Peer(ref)
        self.addCleanup(peer.db.close)
        self.assertEqual(peer.cfg["connection"], self.api.connection_id(scope))
        return peer

    async def exchange(self, peer, op, params=None, **extra):
        # One connection per request, including the phone's welcome and subsequent EOF.
        request = dict(kind="feed", id=chat.tag(), op=op, params=params or {})
        request.update(extra)
        inbound, outbound = asyncio.StreamReader(), asyncio.StreamReader()
        inbound.feed_data(chat.frame(dict(kind="welcome", v=1)) + chat.frame(request))
        inbound.feed_eof()
        stream = SimpleNamespace(recv=lambda: SimpleNamespace(read_exact=inbound.readexactly),
                                 send=lambda: SimpleNamespace(write_all=AsyncMock(side_effect=outbound.feed_data)))
        connection = Mock(remote_id=lambda: peer.cfg["peer"], open_bi=AsyncMock(return_value=stream))
        endpoint = SimpleNamespace(connect=AsyncMock(return_value=connection))
        with self.assertRaises(asyncio.IncompleteReadError):
            await asyncio.wait_for(peer.session(endpoint), 2)
        outbound.feed_eof()
        hello = await chat.receive(outbound.readexactly)
        self.assertEqual(hello["profile"]["scope"], peer.cfg["scope"])
        self.assertNotIn(peer.cfg["connection"], str(hello))
        self.assertNotIn("claim", chat.load(peer.dir / "peer.json"))
        result = await chat.receive(outbound.readexactly)
        self.assertEqual((result["kind"], result["id"]), ("result", request["id"]))
        self.assertTrue(outbound.at_eof())
        return result["response"]

    async def test_missing_replaced_and_removed_grants(self):
        for scope, account in self.accounts.items():
            with self.subTest(scope=scope):
                with self.assertRaises(ValueError):
                    await self.pair(scope)
                self.api._save(scope, account, False)
                first = await self.pair(scope)
                self.assertEqual(await self.exchange(first, "state"), {"enabled": True})
                self.api._save(scope, account, True)
                second = await self.pair(scope)
                self.assertEqual(await self.exchange(second, "state"), {"enabled": True})
                self.assertEqual(await self.exchange(first, "state"), {"enabled": False})
                # A request cannot substitute the new grant for the one saved at pairing.
                self.assertEqual(await self.exchange(first, "list", connection=second.cfg["connection"]),
                                 {"error": "disabled"})
                self.api._path(scope).unlink()
                self.assertEqual(await self.exchange(second, "list"), {"error": "disabled"})
        self.token.assert_not_called()
        self.client.connect.assert_not_awaited()

    async def test_scope_and_read_only_are_bound_to_pairing(self):
        for scope, account in self.accounts.items():
            self.api._save(scope, account, False)
        for scope, other, address in (("gmail", "telegram", "reader@example.invalid"),
                                      ("telegram", "gmail", "@reader #15")):
            with self.subTest(scope=scope):
                peer = await self.pair(scope)
                chat_row, = (await self.exchange(peer, "list", scope=other))["chats"]
                self.assertEqual(chat_row["address"], address)
                self.assertFalse(chat_row["canSend"])
                thread = await self.exchange(peer, "thread", {"jid": chat_row["jid"]})
                message, = thread["messages"]
                self.assertEqual(message["text"], "Message 1" if scope == "gmail" else "test")
                reply = dict(jid=chat_row["jid"], address=address, text="sample")
                result = await self.exchange(peer, "send", reply, confirmed=True)
                self.assertEqual(result, {"error": "read_only"})
        self.client.send_message.assert_not_awaited()
        self.assertNotIn("messages/send", [call.args[1] for call in self.mail.call_args_list])

    async def test_confirmed_reply_and_replay_after_restart(self):
        for scope, account in self.accounts.items():
            with self.subTest(scope=scope):
                self.api._save(scope, account, True)
                peer = await self.pair(scope)
                row, = (await self.exchange(peer, "list"))["chats"]
                reply = dict(jid=row["jid"], address=row["address"], text="sample")
                with self.assertRaises(ValueError):
                    await self.exchange(peer, "send", reply)
                token = chat.tag()
                result = await self.exchange(peer, "send", reply, confirmed=True, id=token)
                self.assertEqual(result, {"sent": True})
                peer.db.close()
                restarted = chat.Peer(peer.ref)
                self.addCleanup(restarted.db.close)
                replay = await self.exchange(restarted, "send", reply, confirmed=True, id=token)
                self.assertEqual(replay, {"error": "unknown"})
        self.client.send_message.assert_awaited_once()
        self.assertEqual([call.args[1] for call in self.mail.call_args_list].count("messages/send"), 1)


if __name__ == "__main__":
    unittest.main()
