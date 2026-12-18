"""Offline Android inbox protocol checks. The endpoint and both streams are local fakes."""
import asyncio
import importlib.util
import json
import secrets
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import iroh

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("chat_inbox", ROOT / "docs/genie-peer.py")
chat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chat)


def identity():
    return str(iroh.SecretKey.from_bytes(secrets.token_bytes(32)).public())


HELLO = {"kind": "inbox", "v": 1}


def accepted(packet):
    if packet["kind"] == "inbox":
        return {"kind": "welcome", "v": 1}
    return {"kind": "received", "id": packet.get("token") or packet["id"]}


class AndroidInbox(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(chat, "HOME", home / "peers"))
        self.enterContext(patch.object(chat, "providers", side_effect=AssertionError("provider access")))
        self.pin, self.phone = identity(), identity()
        self.ref = chat.tag()[:12]
        self.path = chat.folder(self.ref) / "peer.json"
        self.path.parent.mkdir(parents=True)
        chat.store(self.path, dict(peer=self.phone, scope="agent", via="monitor", name="Local test",
                                   secret=secrets.token_hex(32), helloId=chat.tag(), greeting="Hi",
                                   harness="Test", model="stub", about="", avatar=""))
        self.peer = self.open_peer()
        self.sent = []

    def open_peer(self):
        peer = chat.Peer(self.ref)
        self.addCleanup(peer.db.close)
        return peer

    def queue(self, kind="text", **fields):
        message = dict(kind=kind, id=chat.tag(), **fields)
        with self.peer.db:
            self.peer.db.execute("INSERT INTO outgoing(body) VALUES(?)", (json.dumps(message),))
        self.peer.changed.set()
        return message

    def pending(self):
        return [json.loads(row[0]) for row in self.peer.db.execute("SELECT body FROM outgoing ORDER BY seq")]

    async def receipt(self):
        mid = chat.tag()
        await self.peer.incoming(dict(kind="text", id=mid, text="Synthetic input"))
        self.peer.upgrade(mid, "delivered")
        token, = self.peer.db.execute("SELECT token FROM receipts WHERE id=?", (mid,)).fetchone()
        return dict(kind="receipt", id=mid, token=token, status="delivered")

    def endpoint(self, reply=accepted, remote=None):
        reader = asyncio.StreamReader()

        async def record(data):
            self.assertEqual(int.from_bytes(data[:4], "big"), len(data) - 4)
            message = json.loads(data[4:])
            self.sent.append(message)
            response = reply(message)
            if asyncio.iscoroutine(response):
                response = await response
            if response is None:
                reader.feed_eof()
            else:
                reader.feed_data(chat.frame(response))

        stream = SimpleNamespace(recv=lambda: SimpleNamespace(read_exact=reader.readexactly),
                                 send=lambda: SimpleNamespace(write_all=record))
        conn = SimpleNamespace(remote_id=lambda: remote or self.pin,
                               open_bi=AsyncMock(return_value=stream), close=Mock())
        return SimpleNamespace(connect=AsyncMock(return_value=conn))

    async def deliver(self, ep):
        await asyncio.wait_for(self.peer.inbox_session(ep), timeout=1)

    def test_inbox_pin_is_distinct_persistent_and_cannot_be_rotated(self):
        for invalid in ("", self.phone, "g" * 64, "A" * 64, self.pin[:-1], self.pin + "0", self.pin + "\n"):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                self.peer.set_inbox(invalid)
        self.assertNotIn("inbox", chat.load(self.path))
        self.peer.set_inbox(self.pin)
        self.peer = self.open_peer()
        self.assertEqual(self.peer.cfg["inbox"], self.pin)
        self.peer.set_inbox(self.pin)
        with self.assertRaises(ValueError):
            self.peer.set_inbox(identity())
        self.assertEqual(self.peer.cfg["inbox"], self.pin)
        self.assertEqual(chat.load(self.path)["inbox"], self.pin)
        self.assertEqual(chat.load(self.path)["peer"], self.phone)

    def test_only_paired_active_agent_channels_can_pin(self):
        for change in (dict(claim=chat.tag()), dict(revoked=True), dict(scope="gmail"), dict(scope="telegram")):
            with self.subTest(change=change), patch.dict(self.peer.cfg, change):
                with self.assertRaises(ValueError):
                    self.peer.set_inbox(self.pin)
                self.assertNotIn("inbox", self.peer.cfg)
                self.assertNotIn("inbox", chat.load(self.path))

    async def test_wrong_remote_never_receives_a_handshake(self):
        self.peer.set_inbox(self.pin)
        message = self.queue(text="Pending")
        ep = self.endpoint(remote=self.phone)
        with self.assertRaises(ValueError):
            await self.deliver(ep)
        ep.connect.return_value.open_bi.assert_not_awaited()
        ep.connect.return_value.close.assert_called_once()
        self.assertEqual(self.sent, [])
        self.assertEqual(self.pending(), [message])

    async def test_rejected_welcome_never_releases_data(self):
        self.peer.set_inbox(self.pin)
        message = self.queue(text="Pending")
        with self.assertRaises(ValueError):
            await self.deliver(self.endpoint(lambda _: dict(kind="reject")))
        self.assertEqual(self.sent, [HELLO])
        self.assertEqual(self.pending(), [message])

    async def test_durable_text_reaction_and_receipt_use_only_the_pinned_inbox(self):
        self.peer.set_inbox(self.pin)
        text = self.queue(text="Synthetic reply ✨")
        reaction = self.queue("reaction", target=text["id"], emoji="💚")
        receipt = await self.receipt()
        self.peer = self.open_peer()

        def acknowledge(message):
            if len(self.sent) == 4:
                self.peer.stop.set()
            return accepted(message)

        ep = self.endpoint(acknowledge)
        await self.deliver(ep)
        addr, protocol = ep.connect.await_args.args
        self.assertEqual(str(addr.id()), self.pin)
        self.assertEqual(protocol, b"genie/chat/inbox/1")
        self.assertEqual(self.sent[0], HELLO)
        self.assertCountEqual(self.sent[1:], [text, reaction, receipt])
        self.assertLess(self.sent.index(text), self.sent.index(reaction))
        self.assertEqual(self.pending(), [])
        self.assertFalse(self.peer.db.execute("SELECT 1 FROM receipts").fetchone())
        ep.connect.return_value.close.assert_called_once()

    async def test_profile_and_file_wait_for_foreground_without_blocking_text(self):
        self.peer.set_inbox(self.pin)
        profile = self.queue("profile", profile=dict(name="Foreground only"))
        file = self.queue("file", name="sample.dat", path="synthetic-path")
        text = self.queue(text="Background reply")

        def acknowledge(packet):
            if packet != HELLO:
                self.peer.stop.set()
            return accepted(packet)

        await self.deliver(self.endpoint(acknowledge))
        self.assertEqual(self.sent, [HELLO, text])
        self.assertEqual(self.pending(), [profile, file])

    async def test_disconnect_and_wrong_ack_keep_original_id_for_retry(self):
        self.peer.set_inbox(self.pin)
        message = self.queue(text="Retry once")
        for failure in (None, dict(kind="received", id=chat.tag()), dict(kind="reject", id=message["id"])):
            with self.subTest(response=failure):
                self.sent.clear()
                ep = self.endpoint(lambda m: accepted(m) if m == HELLO else failure)
                with self.assertRaises((ValueError, ConnectionError, asyncio.IncompleteReadError)):
                    await self.deliver(ep)
                self.assertEqual(self.sent, [HELLO, message])
                self.peer = self.open_peer()
                self.assertEqual(self.pending(), [message])

        def success(packet):
            if packet != HELLO:
                self.peer.stop.set()
            return accepted(packet)

        self.sent.clear()
        await self.deliver(self.endpoint(success))
        self.assertEqual(self.sent, [HELLO, message])
        self.assertEqual(self.pending(), [])

    async def test_receipt_ack_needs_token_and_cannot_erase_a_concurrent_upgrade(self):
        self.peer.set_inbox(self.pin)
        receipt = await self.receipt()

        def wrong(packet):
            if packet == HELLO:
                return accepted(packet)
            return dict(kind="received", id=receipt["id"])

        with self.assertRaises((ValueError, ConnectionError)):
            await self.deliver(self.endpoint(wrong))
        self.assertEqual(self.sent, [HELLO, receipt])
        self.peer = self.open_peer()

        def upgrade(packet):
            if packet == receipt:
                self.peer.upgrade(receipt["id"], "read")
            elif packet != HELLO:
                self.peer.stop.set()
            return accepted(packet)

        self.sent.clear()
        await self.deliver(self.endpoint(upgrade))
        hello, old, latest = self.sent
        self.assertEqual((hello, old), (HELLO, receipt))
        self.assertNotEqual(latest["token"], old["token"])
        self.assertEqual(latest, dict(receipt, token=latest["token"], status="read"))
        self.assertFalse(self.peer.db.execute("SELECT 1 FROM receipts").fetchone())

    async def test_ineligible_channels_and_online_foreground_never_dial(self):
        self.peer.set_inbox(self.pin)
        message = self.queue(text="Foreground only")
        ep = self.endpoint()
        for change in (dict(claim=chat.tag()), dict(revoked=True), dict(scope="gmail"), dict(scope="telegram")):
            with self.subTest(change=change), patch.dict(self.peer.cfg, change):
                await self.deliver(ep)
        self.peer.online = True
        await self.deliver(ep)
        ep.connect.assert_not_awaited()
        self.assertEqual(self.pending(), [message])

    async def test_foreground_taking_over_during_handshake_keeps_unsent_reply(self):
        self.peer.set_inbox(self.pin)
        message = self.queue(text="Foreground only")

        def takeover(packet):
            self.peer.online = True
            return accepted(packet)

        await self.deliver(self.endpoint(takeover))
        self.assertEqual(self.sent, [HELLO])
        self.assertEqual(self.pending(), [message])

    async def test_foreground_waits_for_background_shutdown_and_replays_unacked_id(self):
        self.peer.set_inbox(self.pin)
        message = self.queue(text="Handoff")
        started, cancelling, allow_close = asyncio.Event(), asyncio.Event(), asyncio.Event()
        foreground_writes = []

        async def background(packet):
            if packet == HELLO:
                return accepted(packet)
            started.set()
            try:
                await asyncio.Event().wait()  # Lost acknowledgment.
            finally:
                cancelling.set()
                await allow_close.wait()

        background_ep = self.endpoint(background)

        def foreground(packet):
            if packet["kind"] == "hello":
                return dict(kind="welcome", inbox=self.pin)
            foreground_writes.append(packet)
            background_ep.connect.return_value.close.assert_called_once()
            return accepted(packet)

        foreground_ep = self.endpoint(foreground, remote=self.phone)
        jobs = [asyncio.create_task(self.peer.inbox_worker(background_ep))]
        try:
            async with asyncio.timeout(2):
                await started.wait()
                jobs.append(asyncio.create_task(self.peer.session(foreground_ep)))
                await cancelling.wait()
                self.assertEqual(foreground_writes, [])
                self.assertEqual(self.pending(), [message])
                allow_close.set()
                while self.pending() and not jobs[1].done():
                    await asyncio.sleep(0)
                if jobs[1].done():
                    jobs[1].result()
                self.assertEqual(foreground_writes, [message])
                self.assertEqual(self.pending(), [])
                self.assertEqual([p["kind"] for p in self.sent], ["inbox", "text", "hello", "text"])
                self.assertEqual(self.sent[1], self.sent[-1])
        finally:
            self.peer.stop.set()
            allow_close.set()
            for job in jobs:
                job.cancel()
            await asyncio.gather(*jobs, return_exceptions=True)


if __name__ == "__main__":
    unittest.main()
