"""Exercise the Genie Chat watch stream over local socket pairs only."""
import asyncio
import importlib.util
import socket
import tempfile
import unittest
from contextlib import asynccontextmanager
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("chat_monitor_peer", ROOT / "docs/genie-peer.py")
chat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chat)


class ChatMonitor(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(chat, "HOME", Path(tmp)))
        ref = chat.tag()[:12]
        chat.folder(ref).mkdir()
        chat.store(chat.folder(ref) / "peer.json", dict(scope="agent", via="monitor"))
        self.peer = chat.Peer(ref)
        self.addCleanup(self.peer.db.close)

    @asynccontextmanager
    async def watch(self, since=0):
        local, remote = socket.socketpair()
        reader, writer = await asyncio.open_connection(sock=local)
        request, response = await asyncio.open_connection(sock=remote)
        handler = asyncio.create_task(self.peer.control(request, response))
        try:
            writer.write(chat.frame(dict(key=self.peer.key, op="watch", since=since)))
            await writer.drain()
            yield reader
        finally:
            writer.close()
            await writer.wait_closed()
            # A quiet connection must release its slot on EOF without another event.
            await asyncio.wait_for(handler, 2)
            await response.wait_closed()

    async def post(self, text, status):
        event = dict(kind="text", id=chat.tag(), text=text)
        self.assertEqual(await self.peer.incoming(event), status)
        return event

    async def expect(self, reader, event):
        item = await asyncio.wait_for(chat.receive(reader.readexactly), 2)
        self.assertEqual({k: item[k] for k in event}, event)
        return item["seq"]

    async def test_second_watch_is_closed_and_first_stays_live(self):
        saved = await self.post("before", "stored")
        async with self.watch() as first:
            await self.expect(first, saved)
            async with self.watch() as second:
                self.assertEqual(await asyncio.wait_for(second.read(1), 2), b"")
            live = await self.post("during", "monitor")
            await self.expect(first, live)

    async def test_replay_across_inbox_batches_then_live(self):
        # More than the inbox's 32-row page must arrive without a new wakeup.
        saved = [await self.post(str(i), "stored") for i in range(35)]
        async with self.watch() as stream:
            cursor = 0
            for event in saved:
                seq = await self.expect(stream, event)
                self.assertGreater(seq, cursor)
                cursor = seq
            live = await self.post("after replay", "monitor")
            self.assertGreater(await self.expect(stream, live), cursor)

    async def test_idle_disconnect_and_resume_excludes_last_seen_event(self):
        seen = await self.post("seen", "stored")
        async with self.watch() as stream:
            cursor = await self.expect(stream, seen)
        missed = await self.post("during disconnect", "stored")
        async with self.watch(since=cursor) as resumed:
            self.assertGreater(await self.expect(resumed, missed), cursor)
            live = await self.post("after reconnect", "monitor")
            await self.expect(resumed, live)
        self.assertFalse(self.peer.monitor)
