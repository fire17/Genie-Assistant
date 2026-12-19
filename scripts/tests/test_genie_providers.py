"""Synthetic subscription routes and owner-only transport. No real accounts."""

import asyncio
import base64
from contextlib import asynccontextmanager
import io
import json
from pathlib import Path
import secrets
import sys
import tempfile
import unittest
from unittest.mock import AsyncMock, Mock, call, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import genie_providers as host
import genie_runtimes as runtime
from genie_runtimes import base

peer = host.peer
ROOM = "b" * 32


def request(op, **params):
    return dict(kind="feed", id=peer.tag(), op=op, params=params, confirmed=op not in {"state", "thread"})


def send(provider="codex", text="Hello", room=ROOM):
    return request("send", room=room, provider=provider, text=text, id=peer.tag())


class Runtime:
    class RuntimeBlocked(Exception):
        reason = "limit"

    def __init__(self):
        self.calls = []
        self.ready = asyncio.Event()
        self.ready.set()
        self.status = "ready"
        self.active = self.peak = 0

    async def discover(self):
        return [
            dict(id=p, status=self.status, reason=self.status, internal="never share")
            for p in (*host.PROVIDERS, "unexpected")
        ]

    async def respond(self, provider, session, text, cwd):
        self.calls.append((provider, session, text, cwd))
        self.active += 1
        self.peak = max(self.peak, self.active)
        try:
            await self.ready.wait()
            if text == "block":
                raise self.RuntimeBlocked("private provider details")
            if text == "crash":
                raise ValueError("private provider details")
            return provider + " answer", session or peer.tag()
        finally:
            self.active -= 1


class HostTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        root = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(peer, "HOME", Path(root) / "assistants"))
        self.ref = peer.tag()[:12]
        self.directory = peer.folder(self.ref)
        self.directory.mkdir(parents=True, mode=0o700)
        self.invite = "GC1-" + base64.urlsafe_b64encode(secrets.token_bytes(48)).decode()
        cfg = host.pairing(self.invite)
        cfg.pop("claim")
        peer.store(self.directory / "peer.json", cfg)
        self.runtime = Runtime()
        await self.start()

    async def start(self):
        app = self.app = host.Host(self.ref, self.runtime)
        ready = asyncio.Event()

        async def network():
            app.online = True
            ready.set()
            await app.stop.wait()

        app.network = network
        runner = self.runner = asyncio.create_task(app.run())

        async def stop():
            app.stop.set()
            await asyncio.wait_for(runner, 3)

        self.addAsyncCleanup(stop)
        await asyncio.wait_for(ready.wait(), 3)

    async def wait(self):
        while self.app.running:
            await asyncio.gather(*(t for t, _, _ in self.app.running.values()), return_exceptions=True)
            await asyncio.sleep(0)

    async def messages(self):
        return (await self.app.request(request("thread", room=ROOM)))["messages"]

    async def test_scope_and_owner(self):
        self.assertEqual(host.channel(None), self.ref)
        self.assertFalse((peer.HOME.parent / "peers").exists())
        self.assertNotIn(self.invite, str(await self.app.request(request("state"))))
        self.assertFalse(peer.profile(self.app.cfg).keys() & {"peer", "secret", "claim", "token"})
        self.assertEqual((self.app.cfg["scope"], self.app.cfg["via"]), ("assistants", "provider"))
        self.assertTrue((await peer.client(self.ref, "status"))["paired"])
        with self.assertRaises(asyncio.IncompleteReadError):
            await peer.client(self.ref, "reply", text="This must never cross scopes")
        self.app.cfg["claim"] = "unpaired"
        self.assertEqual(await self.app.request(send()), {"error": "offline"})
        del self.app.cfg["claim"]
        for bad in (dict(scope="agent"), dict(via="codex"), dict(revoked=True)):
            peer.store(self.directory / "peer.json", dict(self.app.cfg, **bad))
            with self.assertRaises(ValueError):
                host.Host(self.ref, self.runtime)

    async def test_wrong_operation_and_injection_never_reach_runtime(self):
        payload = send()
        for bad in (
            send("shell"),
            send("gemini"),
            send("api"),
            send(room="../../escape"),
            send(text="\0"),
            send(text=" "),
            send(text="x" * 12001),
            dict(payload, confirmed=1),
            dict(payload, confirmed=False),
            dict(payload, flag="unsafe"),
            dict(payload, params=dict(payload["params"], session="other")),
            request("shell", room=ROOM),
            request("delete", room=ROOM, confirm=True),
            request("cancel", room=ROOM),
            request("cancel", room=ROOM, id="bad"),
            dict(request("cancel", room=ROOM, id=peer.tag()), confirmed=False),
        ):
            self.assertEqual(await self.app.request(bad), {"error": "invalid"})
        self.assertEqual(self.runtime.calls, [])

    async def test_provider_switch_and_private_sessions(self):
        for provider in ("codex", "antigravity", "codex"):
            self.assertEqual(await self.app.request(send(provider)), {"accepted": True})
            await self.wait()
        rows = await self.messages()
        self.assertEqual([r["mine"] for r in rows], [True, False] * 3)
        self.assertTrue(all(r["status"] == "done" for r in rows))
        first, second, third = self.runtime.calls
        self.assertIsNone(first[1])
        self.assertIsNone(second[1])
        self.assertIsNotNone(third[1])
        self.assertEqual(first[3], third[3])
        self.assertNotEqual(first[3], second[3])
        self.assertEqual(first[3].stat().st_mode & 0o077, 0)
        self.assertFalse(any(first[3].iterdir()))
        state = await self.app.request(request("state"))
        self.assertEqual([r["id"] for r in state["providers"]], list(host.PROVIDERS))
        self.assertEqual(state["rooms"][0]["provider"], "codex")
        self.assertFalse(state["rooms"][0]["pending"])
        for secret in ("never share", "private", third[1], str(first[3])):
            self.assertNotIn(secret, str(state) + str(rows))

    async def test_duplicate_in_progress_after_restart_and_after_delete(self):
        self.runtime.ready.clear()
        m = send()
        for result in await asyncio.gather(*(self.app.request(dict(m, id=peer.tag())) for _ in range(4))):
            self.assertEqual(result, {"accepted": True})
        self.assertEqual(await self.app.request(send()), {"error": "busy"})
        self.assertEqual((await self.messages())[0]["status"], "pending")
        conflict = dict(m, params=dict(m["params"], provider="antigravity"))
        self.assertEqual(await self.app.request(conflict), {"error": "conflict"})
        self.runtime.ready.set()
        await self.wait()
        self.app.stop.set()
        await self.runner
        await self.start()
        self.assertEqual(await self.app.request(m), {"accepted": True})
        self.assertEqual(len(await self.messages()), 2)
        self.assertEqual(await self.app.request(request("delete", room=ROOM)), {"ok": True})
        self.assertFalse(self.runtime.calls[0][3].exists())
        self.assertEqual(await self.app.request(m), {"error": "deleted"})
        self.assertFalse((await self.app.request(request("state")))["rooms"])
        self.assertEqual(len(self.runtime.calls), 1)

    async def test_cancel_interruption_and_failure_are_distinct(self):
        self.runtime.ready.clear()
        first = send()
        await self.app.request(first)
        cancel = request("cancel", room=ROOM, id=first["params"]["id"])
        self.assertEqual(await self.app.request(cancel), {"ok": True})
        m = send()
        await self.app.request(m)
        self.app.stop.set()
        await self.runner
        self.assertFalse(self.runtime.active)
        await self.start()
        self.runtime.ready.set()
        await self.app.request(m)
        self.assertFalse(self.app.running)
        for text in ("block", "crash"):
            await self.app.request(send(text=text))
            await self.wait()
        rows = await self.messages()
        self.assertEqual([r["status"] for r in rows], ["cancelled", "uncertain", "failed", "uncertain"])
        self.assertEqual(rows[2]["error"], "limit")
        self.assertNotIn("private", str(rows))

    async def test_late_stop_and_delete_cannot_interrupt_a_replacement(self):
        first, second = send(), send()
        await self.app.request(first)
        await self.wait()
        late = request("cancel", room=ROOM, id=first["params"]["id"])
        self.assertEqual(await self.app.request(late), {"error": "stale"})
        self.runtime.ready.clear()
        await self.app.request(second)
        self.assertEqual(await self.app.request(dict(late, id=peer.tag())), {"error": "stale"})
        self.assertEqual(await self.app.request(request("delete", room=ROOM)), {"error": "busy"})
        self.assertEqual((await self.messages())[-1]["status"], "pending")
        self.runtime.ready.set()
        await self.wait()
        self.assertEqual([m["status"] for m in await self.messages()], ["done"] * 4)

    async def test_shutdown_during_phone_stop_drains_cleanup_and_commits_cancellation(self):
        started, cleaning, release, cleaned = (asyncio.Event() for _ in range(4))

        async def delayed(*args):
            started.set()
            try:
                await asyncio.Future()
            finally:
                cleaning.set()
                await release.wait()
                cleaned.set()

        self.runtime.respond = AsyncMock(side_effect=delayed)
        turn = send()
        try:
            async with asyncio.timeout(3):
                await self.app.request(turn)
                await started.wait()
                await self.app.feed(request("cancel", room=ROOM, id=turn["params"]["id"]))
                (response,) = self.app.requests
                await cleaning.wait()
                self.app.stop.set()
                while not response.cancelling():
                    await asyncio.sleep(0)
        finally:
            release.set()
        await asyncio.wait_for(self.runner, 3)
        self.assertTrue(cleaned.is_set())
        await self.start()
        self.assertEqual((await self.messages())[-1]["status"], "cancelled")
        self.assertEqual(await self.app.request(turn), {"accepted": True})
        self.assertFalse(self.app.running)
        self.runtime.respond.assert_awaited_once()

    async def test_repeated_stop_during_normal_process_exit_still_reaps_the_group(self):
        waiting, release = asyncio.Event(), asyncio.Event()

        async def wait():
            waiting.set()
            await release.wait()

        proc = Mock(pid=123, stdout=None, wait=AsyncMock(side_effect=wait))
        with patch.object(base.os, "killpg") as signal_group:
            task = asyncio.create_task(base.reap(proc))
            await asyncio.wait_for(waiting.wait(), 2)
            for _ in range(2):
                task.cancel()
                await asyncio.sleep(0)
            release.set()
            with self.assertRaises(asyncio.CancelledError):
                await task
            proc.stdin.close.assert_called_once()
            self.assertEqual(proc.wait.await_count, 2)
            self.assertEqual(
                signal_group.call_args_list,
                [call(proc.pid, base.signal.SIGTERM), call(proc.pid, base.signal.SIGKILL)],
            )

    async def test_concurrency_limited_and_blocked_not_started(self):
        self.runtime.ready.clear()
        for _ in range(host.MAX_PENDING):
            self.assertEqual(await self.app.request(send(room=peer.tag())), {"accepted": True})
        self.assertEqual(await self.app.request(send(room=peer.tag())), {"error": "busy"})
        self.runtime.ready.set()
        await self.wait()
        self.assertEqual(len(self.runtime.calls), host.MAX_PENDING)
        self.assertEqual(self.runtime.peak, host.PARALLEL)
        self.runtime.status = "signin"
        self.app.checked = float("-inf")
        await self.app.request(send())
        await self.wait()
        self.assertEqual(len(self.runtime.calls), host.MAX_PENDING)
        self.assertEqual((await self.messages())[0]["error"], "signin")

    async def test_catalog_debounces_refresh(self):
        self.runtime.discover = AsyncMock(wraps=self.runtime.discover)
        await asyncio.gather(*(self.app.request(request("state", refresh=True)) for _ in range(4)))
        self.assertEqual(self.runtime.discover.await_count, 1)
        self.app.checked -= 6
        await self.app.request(request("state"))
        self.assertEqual(self.runtime.discover.await_count, 1)
        await self.app.request(request("state", refresh=True))
        self.assertEqual(self.runtime.discover.await_count, 2)
        self.app.checked -= 61
        await self.app.request(request("state"))
        self.assertEqual(self.runtime.discover.await_count, 3)

    async def test_history_bound_keeps_durable_dedup(self):
        original = send()
        with patch.object(host, "KEEP", 4):
            for frame in (original, send(), send(), original):
                await self.app.request(frame)
                await self.wait()
            rows = await self.messages()
        self.assertEqual(len(rows), 4)
        self.assertNotIn(original["params"]["id"], str(rows))
        self.assertEqual(len(self.runtime.calls), 3)

    async def near_capacity(self):
        # Leave just the existing schema pages and the recovery reserve.
        def size():
            db = self.app.journal.db
            return db.execute("PRAGMA page_size").fetchone()[0], db.execute("PRAGMA page_count").fetchone()[0]

        page, pages = await self.app.io(size)
        self.app.stop.set()
        await self.runner
        self.enterContext(patch.object(host, "MAX_DB_BYTES", page * (pages + host.RESERVE_PAGES)))
        await self.start()
        # The pending record fits one page. Its terminal status needs more.
        return send(text="x" * (page - 128))

    async def test_full_store_still_allows_phone_stop(self):
        turn = await self.near_capacity()
        self.runtime.ready.clear()
        self.assertEqual(await self.app.request(turn), {"accepted": True})
        too_big = send(room=peer.tag(), text=turn["params"]["text"])
        self.assertEqual(await self.app.request(too_big), {"error": "storage"})
        self.assertEqual(len((await self.app.request(request("state")))["rooms"]), 1)
        cancel = request("cancel", room=ROOM, id=turn["params"]["id"])
        self.assertEqual(await self.app.request(cancel), {"ok": True})
        self.assertEqual((await self.messages())[0]["status"], "cancelled")
        self.assertEqual(await self.app.request(turn), {"accepted": True})
        self.assertFalse(self.app.running)
        self.assertEqual(await self.app.request(request("delete", room=ROOM)), {"ok": True})
        self.assertEqual(await self.app.request(too_big), {"accepted": True})

    async def test_full_store_restarts_without_replaying_accepted_work(self):
        turn = await self.near_capacity()
        self.runtime.ready.clear()
        self.assertEqual(await self.app.request(turn), {"accepted": True})
        self.app.stop.set()
        await self.runner
        await self.start()
        self.assertEqual(await self.app.request(turn), {"accepted": True})
        self.assertFalse(self.app.running)
        row = (await self.messages())[0]
        self.assertEqual((row["status"], row["error"]), ("uncertain", "interrupted"))

    async def test_large_reply_cannot_consume_the_recovery_reserve(self):
        turn = await self.near_capacity()
        self.runtime.respond = AsyncMock(return_value=("x" * 8192, "session"))
        self.assertEqual(await self.app.request(turn), {"accepted": True})
        await self.wait()
        rows = await self.messages()
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0]["status"], rows[0]["error"]), ("uncertain", "storage"))
        self.assertEqual(await self.app.request(turn), {"accepted": True})
        self.assertFalse(self.app.running)
        self.runtime.respond.assert_awaited_once()

    async def test_workspace_cannot_be_redirected(self):
        elsewhere = self.directory / "private"
        elsewhere.mkdir(mode=0o700)
        (self.directory / "rooms").symlink_to(elsewhere, target_is_directory=True)
        await self.app.request(send())
        await self.wait()
        self.assertEqual((await self.messages())[0]["status"], "failed")
        self.assertEqual(self.runtime.calls, [])
        self.assertFalse(any(elsewhere.iterdir()))

    async def cli(self, *args):
        with patch.object(sys, "argv", [str(host.HERE), *args]), patch.object(host.os, "umask"):
            return await host.main()

    async def test_pair_requires_foreground_consent_before_invitation(self):
        prompt = self.enterContext(patch.object(host.getpass, "getpass"))
        fg = self.enterContext(patch.object(host, "foreground_terminal", return_value=False))
        adapter = self.enterContext(patch.object(runtime, "adapter"))
        identity = adapter.return_value.identity = AsyncMock(return_value="a" * 64)
        self.enterContext(patch.object(peer, "doctor_transport", AsyncMock(return_value={"ready": True})))
        start = self.enterContext(patch.object(peer, "start_pair", AsyncMock(return_value={"paired": True})))
        with self.assertRaises(SystemExit):
            await self.cli("pair")
        prompt.assert_not_called()
        fg.return_value = True
        prompt.side_effect = ["no", "yes", self.invite]
        with self.assertRaises(SystemExit):
            await self.cli("pair")
        self.assertEqual(prompt.call_count, 1)
        start.assert_not_awaited()
        identity.assert_not_awaited()
        self.assertTrue((await self.cli("pair"))["paired"])
        cfg = start.await_args.args[0]
        self.assertIs(cfg["includedOnly"], True)
        self.assertEqual(cfg["codexOwner"], "a" * 64)
        self.assertNotIn("codexOwner", peer.profile(cfg))
        self.assertNotIn(self.invite, str(cfg))
        identity.side_effect = ValueError("private identity details")
        prompt.side_effect = ["yes", ""]
        with self.assertRaises(SystemExit):
            await self.cli("pair")
        start.assert_awaited_once()
        self.assertIn("pair again", prompt.call_args.args[0])
        self.assertIn("Antigravity only", prompt.call_args.args[0])
        self.assertNotIn("private", prompt.call_args.args[0])
        prompt.side_effect = ["yes", "yes", self.invite]
        self.assertTrue((await self.cli("pair"))["paired"])
        self.assertNotIn("codexOwner", start.await_args.args[0])
        peer.store(self.directory / "peer.json", dict(self.app.cfg, includedOnly=False))
        with self.assertRaises(ValueError):
            host.Host(self.ref, self.runtime)

    async def test_google_signin_requires_explicit_foreground_run(self):
        events = []

        @asynccontextmanager
        async def connected():
            events.append("Google sign-in")
            try:
                yield
            finally:
                events.append("Google disconnected")

        async def run():
            events.append("host running")

        adapter = self.enterContext(patch.object(runtime, "adapter"))
        adapter.return_value.connected = connected
        self.enterContext(patch.object(host, "Host", return_value=Mock(run=run, cfg={})))
        self.enterContext(patch.object(sys, "stderr", io.StringIO()))
        self.enterContext(patch.dict(host.os.environ, {"GENIE_CHAT_LOGIN": ""}))
        fg = self.enterContext(patch.object(host, "foreground_terminal", return_value=False))
        with self.assertRaises(SystemExit):
            await self.cli("run", "--antigravity")
        fg.return_value = True
        for action in ("pair", "doctor", "_run", "stop", "status", "revoke", "autostart"):
            with self.assertRaises(SystemExit):
                await self.cli(action, "--antigravity")
        with host.exclusive(self.ref):
            with self.assertRaises(BlockingIOError):
                await self.cli("run", "--antigravity")
        adapter.assert_not_called()
        await self.cli("_run", self.ref)
        adapter.return_value.bind.assert_called_once_with(None)
        peer.store(self.directory / "peer.json", dict(self.app.cfg, codexOwner="b" * 64))
        await self.cli("run", "--antigravity", self.ref)
        self.assertEqual(adapter.call_args_list, [call("codex"), call("codex"), call("antigravity")])
        adapter.return_value.bind.assert_called_with("b" * 64)
        self.assertEqual(events, ["host running", "Google sign-in", "host running", "Google disconnected"])

    async def test_mac_login_is_opt_in_and_separate(self):
        # Never write a login item or call launchctl outside this temporary test.
        import plistlib

        self.enterContext(patch.object(sys, "platform", "darwin"))
        self.enterContext(patch.object(Path, "home", return_value=self.directory / "test-home"))
        self.enterContext(patch.object(peer.shutil, "which", return_value=None))
        commands = self.enterContext(patch.object(peer.subprocess, "run"))
        commands.side_effect = lambda args, **kwargs: Mock(returncode=int(args[1] == "print"))
        label, path = host.login_file(self.ref)
        self.assertTrue(label.startswith("io.akeyo.genie.providers."))
        self.assertFalse((await self.cli("autostart", "--status"))["enabled"])
        with host.exclusive(self.ref):
            with self.assertRaises(BlockingIOError):
                await self.cli("autostart", "--enable")
        commands.assert_not_called()
        self.assertTrue((await self.cli("autostart", "--enable"))["enabled"])
        job = plistlib.loads(path.read_bytes())
        self.assertEqual(job["ProgramArguments"][1:], [str(host.HERE), "_run", self.ref])
        self.assertEqual(set(job["EnvironmentVariables"]), {"GENIE_CHAT_HOME", "GENIE_CHAT_LOGIN"})
        with patch.dict(host.os.environ, job["EnvironmentVariables"]):
            self.assertTrue(peer.login_allowed(self.ref))
        self.assertFalse((await self.cli("autostart", "--disable"))["enabled"])
        self.assertFalse(path.exists())
        self.assertTrue((await self.cli("status"))["paired"])
        self.assertTrue((await self.cli("revoke"))["revoked"])
        self.assertFalse(self.directory.exists())

    async def test_no_cross_room_token_reuse_or_duplicate_after_timeout(self):
        self.runtime.respond = AsyncMock(return_value=("First", "session"))
        await self.app.request(send(room=peer.tag()))
        await self.wait()
        self.runtime.respond.return_value = ("Another room's data", "session")
        await self.app.request(send())
        await self.wait()
        rows = await self.messages()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["error"], "session-conflict")
        self.assertNotIn("Another room", str(rows))
        failure = self.runtime.RuntimeBlocked()
        failure.reason = "uncertain"
        self.runtime.respond.side_effect = failure
        m = send()
        await self.app.request(m)
        await self.wait()
        await self.app.request(m)
        self.assertEqual((await self.messages())[-1]["status"], "uncertain")
        self.assertEqual(self.runtime.respond.await_count, 3)

    async def test_wire_acks_then_foreground_change_and_refresh(self):
        packets = asyncio.Queue()

        async def write(data):
            self.assertEqual(int.from_bytes(data[:4], "big"), len(data) - 4)
            packets.put_nowait(json.loads(data[4:]))

        self.app.sender = AsyncMock(write_all=write)
        self.runtime.ready.clear()
        m = send()
        await self.app.feed(m)
        ack = await asyncio.wait_for(packets.get(), 2)
        self.assertEqual(ack, dict(kind="result", id=m["id"], response=dict(accepted=True)))
        self.assertEqual((await self.messages())[0]["status"], "pending")
        self.app.watch_task = asyncio.create_task(self.app.watch_feed())
        try:
            self.assertEqual(await asyncio.wait_for(packets.get(), 2), dict(kind="changed"))
            self.runtime.ready.set()
            self.assertEqual(await asyncio.wait_for(packets.get(), 2), dict(kind="changed"))
            await self.app.feed(request("thread", room=ROOM))
            reply = await asyncio.wait_for(packets.get(), 2)
            self.assertFalse(reply["response"]["pending"])
            self.assertEqual(reply["response"]["messages"][1]["text"], "codex answer")
        finally:
            await self.app.stop_watching()


class LocalTransport(unittest.IsolatedAsyncioTestCase):
    async def test_loopback_reconnection_and_owner_revocation(self):
        # Use only ephemeral identities and a loopback address, with neither
        # relays nor discovery. The provider itself remains a synthetic double.
        import iroh

        iroh.iroh_ffi.uniffi_set_event_loop(asyncio.get_running_loop())

        async def endpoint():
            ep = await iroh.Endpoint.bind(
                iroh.EndpointOptions(
                    secret_key=secrets.token_bytes(32),
                    bind_addr="127.0.0.1:0",
                    preset=iroh.preset_minimal(),
                    relay_mode=iroh.RelayMode.disabled(),
                    alpns=[peer.ALPN],
                )
            )
            self.addAsyncCleanup(ep.close)
            return ep

        async with asyncio.timeout(15):
            phone = await endpoint()
            laptop = await endpoint()
            loopback = next(x for x in phone.bound_sockets() if x.startswith("127.0.0.1:"))
            addr = iroh.EndpointAddr(phone.id(), None, [loopback])
            root = self.enterContext(tempfile.TemporaryDirectory())
            self.enterContext(patch.object(peer, "HOME", Path(root) / "assistants"))
            ref = peer.tag()[:12]
            path = peer.folder(ref)
            path.mkdir(mode=0o700, parents=True)
            raw = bytes.fromhex(str(phone.id())) + secrets.token_bytes(16)
            cfg = host.pairing("GC1-" + base64.urlsafe_b64encode(raw).decode())
            peer.store(path / "peer.json", cfg)
            app = host.Host(ref, Runtime())

            async def network():
                # Only replace network discovery with the known loopback address.
                for _ in range(2):
                    connection = await laptop.connect(addr, peer.ALPN)
                    try:
                        await app.session(laptop, (connection, await connection.open_bi()))
                    except iroh.IrohError:
                        pass

            app.network = network
            runner = asyncio.create_task(app.run())

            async def stop():
                app.stop.set()
                await asyncio.wait_for(runner, 3)

            self.addAsyncCleanup(stop)

            m = send()
            for attempt in range(2):
                connection = await (await (await phone.accept_next()).accept()).connect()
                stream = await connection.accept_bi()
                tx, rx = stream.send(), stream.recv()

                async def send_frame(data):
                    await tx.write_all(peer.frame(data))

                async def result(msg):
                    await send_frame(msg)
                    while True:
                        response = await peer.receive(rx.read_exact)
                        if response["kind"] == "changed":
                            continue
                        self.assertEqual(response["id"], msg["id"])
                        return response["response"]

                hello = await peer.receive(rx.read_exact)
                self.assertEqual(hello["profile"]["scope"], "assistants")
                self.assertTrue(hello["watch"])
                self.assertFalse(hello["inbox"])
                self.assertEqual(hello["claim"], "" if attempt else cfg["claim"])
                await send_frame(dict(kind="welcome", v=1))
                await send_frame(dict(kind="foreground", enabled=True))
                self.assertEqual(await result(dict(m, id=peer.tag())), dict(accepted=True))
                if not attempt:
                    connection.close(0, b"")
            thread = await result(request("thread", room=ROOM))
            if thread["pending"]:
                self.assertEqual(await peer.receive(rx.read_exact), {"kind": "changed"})
                thread = await result(request("thread", room=ROOM))
            self.assertEqual(thread["messages"][-1]["text"], "codex answer")
            self.assertEqual(len(app.runtime.calls), 1)
            await send_frame(dict(kind="unlink"))
            await runner
            self.assertTrue(peer.load(path / "peer.json")["revoked"])


if __name__ == "__main__":
    unittest.main()
