"""Offline Genie Chat checks. No bound endpoint, real account or agent process."""
import asyncio
import base64
import importlib.util
import io
import json
import os
import secrets
import struct
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import iroh

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("chat_peer", ROOT / "docs/genie-peer.py")
chat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chat)


def reader(*packets):
    stream = asyncio.StreamReader()
    for packet in packets:
        stream.feed_data(chat.frame(packet))
    stream.feed_eof()
    return SimpleNamespace(read_exact=stream.readexactly)


class Frames(unittest.IsolatedAsyncioTestCase):
    async def test_bounds_apply_to_encoded_bytes(self):
        message = dict(text="é" * ((chat.MAX - len(chat.encode(dict(text="")))) // 2))
        self.assertEqual(await chat.receive(reader(message).read_exact), message)
        with self.assertRaises(ValueError):
            chat.frame(dict(text=message["text"] + "é"))
        for size in (0, chat.MAX + 1, 0xffffffff):
            read = AsyncMock(return_value=struct.pack(">I", size))
            with self.assertRaises(ValueError):
                await chat.receive(read)
            read.assert_awaited_once_with(4)

    async def test_reject_non_object_and_truncated_body(self):
        with self.assertRaises(ValueError):
            await chat.receive(reader([]).read_exact)
        stream = asyncio.StreamReader()
        stream.feed_data(struct.pack(">I", 3) + b"{}")
        stream.feed_eof()
        with self.assertRaises(asyncio.IncompleteReadError):
            await chat.receive(stream.readexactly)


class ChatPeer(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, GENIE_CHAT_HOME=tmp))
        self.enterContext(patch.object(chat, "HOME", Path(tmp) / "peers"))
        self.enterContext(patch("shutil.disk_usage", return_value=SimpleNamespace(free=64 * 1024**2)))
        self.spawn = self.enterContext(patch("asyncio.create_subprocess_exec", new_callable=AsyncMock))
        self.phone = str(iroh.SecretKey.from_bytes(secrets.token_bytes(32)).public())
        self.claim = secrets.token_bytes(16)
        raw = bytes.fromhex(self.phone) + self.claim
        self.code = "GC1-" + base64.urlsafe_b64encode(raw).decode()
        self.args = SimpleNamespace(scope="agent", monitor=True, peer=None, name="Test peer",
                                    harness="Test", model="mock", about="", avatar="", hello="Hi")
        self.ref = chat.tag()[:12]
        self.folder = chat.folder(self.ref)
        self.folder.mkdir(parents=True)
        self.config = self.folder / "peer.json"
        chat.store(self.config, chat.config(self.args, self.code))
        self.peer = self.open_peer()
        self.sent = []
        self.peer.sender = SimpleNamespace(write_all=self.record)

    async def test_voice_waits_for_full_chat_and_receipt(self):
        mid=chat.tag()
        sample=b"OggS"+bytes(24)+b"OpusHead"+bytes(50000)
        path=self.folder/(mid+".out.ogg")
        path.write_bytes(sample)
        with self.peer.db:
            self.peer.db.execute("INSERT INTO voice_notes(id,title) VALUES(?,?)",(mid,"Take one"))
        self.assertEqual(self.peer.background_packet(),(None,None))
        task=asyncio.create_task(self.peer.deliver_voice(mid,"Take one"))
        for _ in range(50):
            if self.sent and self.sent[-1]["kind"]=="voiceEnd":break
            await asyncio.sleep(.001)
        self.assertTrue(path.exists())
        self.assertEqual([row["kind"] for row in self.sent],["voiceStart","voicePart","voicePart","voiceEnd"])
        self.assertEqual(b"".join(base64.b64decode(row["data"]) for row in self.sent[1:-1]),sample)
        self.peer.ack.set()
        await task
        self.assertFalse(path.exists())
        self.assertEqual(self.peer.db.execute("SELECT delivered FROM voice_notes WHERE id=?",(mid,)).fetchone(),(1,))

    async def test_replies_resolve_titles_from_this_channel_only(self):
        note=chat.tag()
        with self.peer.db:
            self.peer.db.execute("INSERT INTO voice_notes(id,title,delivered) VALUES(?,?,1)",(note,"Take one"))
        for target in [note,chat.tag()]:
            await self.peer.incoming(dict(kind="text",id=chat.tag(),text="A comment",replyTo=target,replyTitle="spoof"))
        a,b=self.peer.inbox()
        self.assertIn("Take one\nA comment",chat.codex_input(self.ref,a))
        self.assertNotIn("replyTitle",b)
        self.assertNotIn("spoof",chat.codex_input(self.ref,b))

    def open_peer(self):
        peer = chat.Peer(self.ref)
        self.addCleanup(peer.db.close)
        self.addCleanup(peer.cleanup_upload)
        return peer

    async def record(self, data):
        self.assertEqual(struct.unpack(">I", data[:4])[0], len(data) - 4)
        self.sent.append(json.loads(data[4:]))

    def endpoint(self, identity, *packets):
        stream = SimpleNamespace(recv=lambda: reader(*packets), send=lambda: self.peer.sender)
        conn = SimpleNamespace(remote_id=lambda: identity, open_bi=AsyncMock(return_value=stream), close=Mock())
        return SimpleNamespace(connect=AsyncMock(return_value=conn))

    async def dispatch(self, *packets):
        self.peer.reader = reader(*packets)
        with self.assertRaises(asyncio.IncompleteReadError):
            await self.peer.listen()

    async def control(self, op, **args):
        stream = asyncio.StreamReader()
        stream.feed_data(chat.frame({"key": self.peer.key, "op": op, **args}))
        stream.feed_eof()
        sink = asyncio.StreamReader()
        writer = SimpleNamespace(write=sink.feed_data, drain=AsyncMock(), close=sink.feed_eof)
        await asyncio.wait_for(self.peer.control(stream, writer), 1)
        replies = []
        while not sink.at_eof():
            replies.append(await chat.receive(sink.readexactly))
        return replies

    def codex(self):
        self.peer.cfg.update(via="codex", target=str(chat.uuid.uuid4()))
        chat.store(self.config, self.peer.cfg)
        return chat.CodexRoute(self.peer)

    async def test_phone_store_ack_and_visible_turn_are_distinct(self):
        route = self.codex()
        mid = chat.tag()
        message = dict(kind="text", id=mid, text="Hello from the phone " + self.code)
        await self.dispatch(message, message)
        self.assertEqual([m["status"] for m in self.sent], ["stored", "stored"])
        self.assertEqual(len(self.peer.inbox()), 1)
        self.spawn.assert_not_awaited()
        self.peer = self.open_peer()
        route = chat.CodexRoute(self.peer)
        thread = dict(thread=dict(id=route.target, status=dict(type="notLoaded")))
        waiting = []
        turns = []
        client = str(chat.uuid.UUID(hex=mid))
        def fake(method, **params):
            if method == "thread/read":return thread
            if method == "thread/queue/list":return dict(data=waiting)
            if method == "thread/turns/list":return dict(data=turns)
            if method == "thread/items/list":return dict(data=[])
            self.assertEqual(method, "thread/queue/add")
            self.assertEqual(params["clientUserMessageId"], client)
            self.assertIn("Hello from the phone", params["input"][0]["text"])
            self.assertNotIn(self.code, str(params))
            waiting.append(dict(id="entry", **params))
            raise ConnectionError("ack lost")
        route.call = AsyncMock(side_effect=fake)
        with self.assertRaises(ConnectionError):
            await route.flush()
        await route.flush()
        self.assertEqual(len(waiting), 1)
        self.assertEqual(await self.control("status", id=mid), [dict(id=mid, status="queued")])
        waiting.clear()
        turns.append(dict(id="one",items=[dict(type="agentMessage", clientId=client)], status="completed"))
        await route.flush()
        self.assertEqual(await self.peer.incoming(message), "queued")
        turns[0]["items"][0]["type"] = "userMessage"
        await route.flush()
        self.assertEqual(await self.peer.incoming(message), "delivered")
        self.assertEqual(self.peer.db.execute("SELECT count(*) FROM routes").fetchone(), (0,))
        await self.control("read", id=mid)
        self.assertEqual(await self.peer.incoming(message), "read")
        self.assertEqual(self.peer.upgrade(mid,"queued")["status"], "read")

    async def test_wrong_thread_never_routes_and_active_steers(self):
        route = self.codex()
        mid = chat.tag()
        await self.dispatch(dict(kind="text",id=mid,text="hello"))
        route.call = AsyncMock(return_value=dict(thread=dict(id="another thread")))
        with self.assertRaises(ValueError):
            await route.flush()
        self.assertEqual(route.call.await_count, 1)
        route.call = AsyncMock(side_effect=[
            dict(thread=dict(id=route.target,status=dict(type="active"))),
            dict(data=[]), dict(data=[dict(id="current",status="inProgress",items=[])]), dict(data=[]), {}])
        await route.flush()
        self.assertEqual(route.call.await_args.args[0], "turn/steer")
        self.assertEqual(route.call.await_args.kwargs["expectedTurnId"], "current")
        self.assertEqual(await self.control("status", id=mid), [dict(id=mid, status="accepted")])

    async def test_single_event_command_holds_only_until_ack(self):
        self.codex()
        a,b = chat.tag(),chat.tag()
        await self.dispatch(dict(kind="text", id=a, text="first"),dict(kind="text",id=b,text="second"))
        self.peer.attempt(a,1)
        events=await self.control("watch",once=True,relay=True,since=0)
        self.assertEqual([m["id"] for m in events],[b])
        self.assertTrue(self.peer.relay)
        self.assertFalse(self.peer.monitor)
        await self.control("ack",id=a,status="delivered")
        self.assertTrue(self.peer.relay)
        await self.control("ack",id=b,status="delivered")
        self.assertIsNone(self.peer.handoff_timeout)
        self.assertIsNotNone(self.peer.rearm)
        c=chat.tag()
        await self.dispatch(dict(kind="text",id=c,text="third"))
        events=await self.control("watch",once=True,relay=True,since=events[0]["seq"])
        self.assertEqual([m["id"] for m in events],[c])
        self.assertIsNone(self.peer.rearm)
        self.peer.release_handoff()  # Lost client falls back to RPC.
        self.assertFalse(self.peer.relay)

    async def test_lost_upgrade_ack_replays_only_latest_status(self):
        self.codex()
        mid = chat.tag()
        await self.dispatch(dict(kind="text",id=mid,text="sample"))
        await self.control("ack",id=mid,status="delivered")
        self.peer.receipts = True
        self.peer.write = AsyncMock(side_effect=ConnectionError)
        with self.assertRaises(ConnectionError):
            await self.peer.deliver()
        prev = self.peer.write.await_args.args[0]
        self.peer = self.open_peer()
        self.peer.receipts = True
        async def acknowledge(m):
            if m["status"]=="delivered":
                self.assertEqual(m,prev)
                await self.control("ack",id=mid,status="read")
            else:
                self.assertEqual(m["status"],"read")
                self.assertNotEqual(prev["token"],m["token"])
                await self.dispatch(dict(kind="received",id=prev["token"]))
                self.assertFalse(self.peer.ack.is_set())
                self.peer.stop.set()
            self.peer.ack.set()
        self.peer.write = acknowledge
        await asyncio.wait_for(self.peer.deliver(), 1)
        self.assertEqual(self.peer.db.execute("SELECT count(*) FROM receipts").fetchone(), (0,))

    def test_profile_limits_and_private_defaults(self):
        self.args.device="Test Laptop"
        self.args.user="Nickname"
        self.args.session="Session B"
        profile=chat.profile(chat.config(self.args,self.code))
        self.assertEqual([profile[x] for x in ("device","user","session")],
                         ["Test Laptop","Nickname","Session B"])
        for field in ("secret","claim","server","target","peer"):
            self.assertNotIn(field,profile)

    def test_invitation_and_channel_validation(self):
        self.assertEqual(chat.unseal(self.code), (self.phone, self.claim.hex()))
        for bad in ("", self.code[1:], self.code[:-1], self.code + "A", self.code[:-1] + "/", self.code + "\n"):
            with self.assertRaises(ValueError):
                chat.unseal(bad)
        for bad in ("../" + self.ref, self.ref[:-1], self.ref + "0", "g" * 12):
            with self.assertRaises(ValueError):
                chat.folder(bad)

    async def test_pair_bootstrap_uses_stdin_and_launches_with_channel_only(self):
        self.enterContext(patch("sys.argv", ["genie-peer.py", "pair", "--monitor"]))
        self.enterContext(patch("sys.stdin", io.StringIO(self.code + "\n")))
        self.enterContext(patch("os.umask"))
        start = self.enterContext(patch("subprocess.Popen"))
        start.return_value.poll.return_value = None
        with patch.object(chat, "client", return_value={"paired": True}):
            result = await chat.main()
        channel = result["channel"]
        self.assertEqual(start.call_args.args[0][2:], ["_run", channel])
        self.assertEqual(chat.load(chat.folder(channel) / "peer.json")["claim"], self.claim.hex())
        self.assertNotIn(self.code, json.dumps(result))

    async def test_local_key_required_for_read_reply_watch_and_stop(self):
        mid = chat.tag()
        await self.peer.incoming(dict(kind="text", id=mid, text="sample"))
        for op in ("read", "watch", "reply", "stop"):
            self.assertEqual(await self.control(op, key="wrong", id=mid, text="reply"), [])
        self.assertFalse(self.peer.stop.is_set())
        self.assertEqual(self.peer.db.execute("SELECT count(*) FROM outgoing").fetchone(), (0,))
        self.assertEqual((await self.control("read", id=mid))[0]["text"], "sample")
        self.assertEqual(await self.control("watch"), self.peer.inbox())
        self.assertFalse(self.peer.monitor)

    async def test_queued_reply_survives_disconnect_until_matching_receipt(self):
        receipt, = await self.control("reply", text="hello")
        self.assertTrue(receipt["queued"])
        self.peer.write = AsyncMock(side_effect=ConnectionError)
        with self.assertRaises(ConnectionError):
            await self.peer.deliver()
        self.peer = self.open_peer()

        async def acknowledge(message):
            self.assertEqual(message, dict(id=receipt["id"], kind="text", text="hello"))
            self.peer.reader = reader(dict(kind="received", id=chat.tag()))
            with self.assertRaises((ValueError, asyncio.IncompleteReadError)):
                await self.peer.listen()
            self.assertFalse(self.peer.ack.is_set())
            await self.dispatch(dict(kind="received", id=message["id"]))
            self.peer.stop.set()

        self.peer.write = acknowledge
        await asyncio.wait_for(self.peer.deliver(), 1)
        self.assertEqual(self.peer.db.execute("SELECT count(*) FROM outgoing").fetchone(), (0,))

    async def test_wrong_identity_never_receives_claim_or_profile(self):
        other = str(iroh.SecretKey.from_bytes(secrets.token_bytes(32)).public())
        ep = self.endpoint(other, dict(kind="welcome"))
        with self.assertRaises(ValueError):
            await self.peer.session(ep)
        ep.connect.return_value.open_bi.assert_not_awaited()
        ep.connect.return_value.close.assert_called_once()
        self.assertFalse(self.sent)
        self.assertEqual(chat.load(self.config)["claim"], self.claim.hex())

    async def test_claim_only_consumed_after_welcome_and_unlink_persists(self):
        with self.assertRaises(ValueError):
            await self.peer.session(self.endpoint(self.phone, dict(kind="reject")))
        self.assertEqual(chat.load(self.config)["claim"], self.claim.hex())
        await self.peer.session(self.endpoint(self.phone, dict(kind="welcome"), dict(kind="unlink")))
        hello = self.sent[-1]
        self.assertEqual(hello["claim"], self.claim.hex())
        self.assertEqual(hello["profile"]["name"], self.args.name)
        self.assertNotIn(self.peer.cfg["secret"], json.dumps(hello))
        config = chat.load(self.config)
        self.assertNotIn("claim", config)
        self.assertTrue(config["revoked"])
        self.assertFalse(self.peer.online)

    async def test_text_and_reaction_replays_survive_reopening(self):
        text = dict(kind="text", id=chat.tag(), text="first ☀")
        reaction = dict(kind="reaction", id=chat.tag(), target=text["id"], emoji="💚")
        self.peer.notify = AsyncMock(return_value="accepted")
        await self.dispatch(text, reaction, dict(text, text="changed"), reaction)
        self.assertEqual(self.peer.notify.await_count, 2)
        self.assertEqual([m["status"] for m in self.sent], ["accepted"] * 4)
        reopened = self.open_peer()
        self.assertEqual(await reopened.incoming(reaction), "accepted")
        first, second = reopened.inbox()
        self.assertEqual(first["text"], text["text"])
        self.assertEqual((second["target"], second["emoji"]), (first["id"], "💚"))
        self.assertEqual(reopened.inbox(first["seq"]), [second])

    async def test_invalid_events_never_reach_agent(self):
        for packet in (dict(kind="text", id="../path", text="test"),
                       dict(kind="text", id=chat.tag(), text="x" * 65537),
                       dict(kind="reaction", id=chat.tag(), target=chat.tag(), emoji="x" * 33),
                       dict(kind="file", id=chat.tag(), path="../path"),
                       dict(kind="feed", id=chat.tag(), op="list")):
            with self.assertRaises(ValueError):
                await self.dispatch(packet)
        self.assertFalse(self.peer.inbox())
        self.spawn.assert_not_awaited()

    async def test_notification_arguments_exclude_content_and_secrets(self):
        proc = SimpleNamespace(communicate=AsyncMock(return_value=(b"", None)), returncode=0)
        self.spawn.return_value = proc
        for via in ("codex", "peer"):
            self.peer.cfg.update(via=via, target="test-target")
            for event in (dict(kind="text", text="private-body"),
                          dict(kind="file", name="private-name", path="private-path")):
                mid = chat.tag()
                await self.peer.notify(dict(event, id=mid))
                if via == "codex":
                    self.spawn.assert_not_awaited()
                    self.assertTrue(self.peer.route.is_set())
                    continue
                cmd = " ".join(self.spawn.await_args.args)
                stdin = proc.communicate.await_args.args[0] or b""
                hint = cmd + stdin.decode()
                self.assertIn(mid, hint)
                for forbidden in ("private-", self.code, self.claim.hex(), self.peer.cfg["secret"]):
                    self.assertNotIn(forbidden, hint)
        self.assertEqual(self.spawn.await_count, 2)

    async def test_upload_uses_event_id_and_duplicate_cannot_replace_blob(self):
        mid = chat.tag()
        chunks = [b"x" * 49152, b"tail"]
        payload = b"".join(chunks)
        begin = dict(kind="begin", id=mid, name="../peer.json", size=len(payload), voice=True)
        parts = [dict(kind="part", id=mid, data=base64.b64encode(buf).decode()) for buf in chunks]
        await self.dispatch(begin, *parts, dict(kind="finish", id=mid), begin)
        self.assertEqual([m["kind"] for m in self.sent], ["ready", "receipt", "receipt"])
        event, = self.peer.inbox()
        self.assertTrue(event["voice"])
        self.assertEqual(Path(event["path"]), self.folder / (mid + ".blob"))
        self.assertEqual(Path(event["path"]).read_bytes(), payload)
        self.assertFalse(self.peer.upload)
        self.assertFalse(list(self.folder.glob("*.part")))

    async def test_codex_voice_turn_points_only_to_the_approved_event(self):
        route = self.codex()
        mid = chat.tag()
        begin = dict(kind="begin", id=mid, name="Voice.webm", size=4, voice=True)
        await self.dispatch(begin, dict(kind="part", id=mid, data="dGVzdA=="), dict(kind="finish", id=mid), begin)
        self.assertEqual([m["kind"] for m in self.sent], ["ready","receipt","receipt"])
        waiting = []
        def fake(method, **params):
            if method=="thread/read":return dict(thread=dict(id=route.target,status=dict(type="notLoaded")))
            if method=="thread/queue/list":return dict(data=waiting)
            self.assertEqual(method,"thread/queue/add")
            waiting.append(dict(id="entry",**params))
            return dict(queuedSubmission=waiting[-1])
        route.call = AsyncMock(side_effect=fake)
        await route.flush()
        entry, = waiting
        body = entry["input"][0]["text"]
        self.assertIn("Voice note",body)
        self.assertIn(f"genie-peer.py read {self.ref} --id {mid}",body)
        for private in (str(self.folder), self.code, self.peer.cfg["secret"], "dGVzdA=="):
            self.assertNotIn(private,body)
        event, = self.peer.inbox()
        self.assertEqual(Path(event["path"]).read_bytes(), b"test")

    async def test_upload_rejects_wrong_id_bad_encoding_oversize_and_short_body(self):
        mid = chat.tag()
        begin = dict(kind="begin", id=mid, name="photo", size=49153)
        for packet in (dict(kind="part", id=chat.tag(), data="YQ=="),
                       dict(kind="part", id=mid, data="?!"),
                       dict(kind="part", id=mid, data=base64.b64encode(b"x" * 49153).decode()),
                       dict(kind="finish", id=mid)):
            with self.assertRaises(ValueError):
                await self.dispatch(begin, packet)
        with self.assertRaises(ValueError):
            await self.dispatch(dict(begin, size=1), dict(kind="part", id=mid, data="YWI="))
        self.peer.cleanup_upload()
        self.assertFalse(list(self.folder.glob("*.part")))
        self.assertFalse(list(self.folder.glob("*.blob")))
        self.assertFalse(self.peer.inbox())

    async def test_no_space_and_interrupted_upload_leave_no_files(self):
        begin = dict(kind="begin", id=chat.tag(), name="photo", size=64 * 1024**2)
        await self.dispatch(begin)
        self.assertEqual(self.sent[-1]["status"], "no-space")
        self.assertFalse(self.peer.upload)
        ep = self.endpoint(self.phone, dict(kind="welcome"), dict(begin, size=2),
                           dict(kind="part", id=begin["id"], data="YQ=="))
        with self.assertRaises(asyncio.IncompleteReadError):
            await self.peer.session(ep)
        self.assertEqual(self.sent[-1]["kind"], "ready")
        self.assertFalse(self.peer.upload)
        self.assertFalse(list(self.folder.glob("*.part")))
        self.assertFalse(list(self.folder.glob("*.blob")))
        self.assertFalse(self.peer.inbox())

    async def test_feed_pins_account_and_requires_explicit_confirmation(self):
        self.enterContext(patch("sys.path", sys.path.copy()))
        providers = chat.providers()
        self.args.scope = "gmail"
        with self.assertRaises(ValueError):
            chat.config(self.args, self.code)
        binding = secrets.token_hex(32)
        with patch.object(providers, "connection_id", return_value=binding):
            self.peer.cfg = chat.config(self.args, self.code)
        self.assertNotIn(binding, chat.profile(self.peer.cfg).values())
        self.assertEqual(await self.control("reply", text="sample"), [])
        params = dict(text="sample", address="reader@example.invalid")
        send = dict(kind="feed", scope="telegram", op="send", id=chat.tag(), params=params)
        with patch.object(providers, "request", return_value={"sent": True}) as request:
            for event in (dict(kind="text", id=chat.tag(), text="sample"), send, dict(send, confirmed=1)):
                with self.assertRaises(ValueError):
                    await self.dispatch(event)
            request.assert_not_awaited()
            await self.dispatch(dict(send, confirmed=True))
            request.assert_awaited_once_with("gmail", "send", params, connection=binding)
        self.assertEqual(self.sent[-1]["response"], {"sent": True})
        with patch.object(providers, "request", side_effect=TimeoutError) as request:
            await self.dispatch(dict(send, confirmed=True, id=chat.tag()))
            request.assert_awaited_once()
        self.assertEqual(self.sent[-1]["response"], {"error": "unknown"})
        self.assertFalse(self.peer.inbox())
        self.spawn.assert_not_awaited()
