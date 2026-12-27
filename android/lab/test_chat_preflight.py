"""Synthetic peer startup checks. No network, installed Iroh, worker or user state."""
import importlib.util
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("chat_preflight", ROOT / "docs/genie-peer.py")
chat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chat)


class BindFailure(Exception):
    def kind(self):
        return "bind"

    def message(self):
        return "Failed to create netmon monitor"

    def debug_message(self):
        return "Operation not permitted (os error 1) sensitive-detail"


class Preflight(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(chat, "HOME", self.root))
        self.enterContext(patch.object(chat, "identity", return_value={}))
        self.enterContext(patch("os.umask"))
        self.enterContext(patch.dict("os.environ", {"GENIE_CHAT_LOGIN": ""}))
        self.server = SimpleNamespace(close=Mock(), wait_closed=AsyncMock(),
                                      sockets=[SimpleNamespace(getsockname=lambda:("127.0.0.1",1543))])
        self.writer = SimpleNamespace(close=Mock(),wait_closed=AsyncMock())
        self.loopback = self.enterContext(patch("asyncio.open_connection",return_value=(None,self.writer)))
        self.start = self.enterContext(patch("asyncio.start_server", return_value=self.server))
        self.endpoint = SimpleNamespace(close=AsyncMock())
        self.iroh = SimpleNamespace(
            Endpoint=SimpleNamespace(bind=AsyncMock(return_value=self.endpoint)),
            EndpointOptions=SimpleNamespace, preset_n0=Mock(return_value="n0"),
            iroh_ffi=SimpleNamespace(uniffi_set_event_loop=Mock()),
            IrohError=BindFailure, IrohErrorKind=SimpleNamespace(BIND="bind"))
        self.enterContext(patch.dict(sys.modules, iroh=self.iroh))
        self.proc = self.enterContext(patch("subprocess.Popen"))
        self.ref = "a" * 12

    async def command(self, *args):
        with patch.object(sys, "argv", ["genie-peer.py", *args]):
            return await chat.main()

    async def test_doctor_uses_temporary_resources_no_channel_or_invitation(self):
        with patch.object(sys, "stdin", None):
            result = await self.command("doctor", "--monitor")
        self.assertEqual(result["transport"], dict(ready=True, iroh="ok", loopback="ok", endpoint="ok"))
        self.assertTrue(result["ready"])
        self.assertEqual(result["session"]["route"], "monitor")
        self.assertEqual(self.start.await_args.args[1:], ("127.0.0.1", 0))
        self.server.close.assert_called_once()
        self.server.wait_closed.assert_awaited_once()
        options = self.iroh.Endpoint.bind.await_args.args[0]
        self.assertEqual(len(options.secret_key), 32)
        self.assertEqual(options.preset, "n0")
        self.assertEqual(options.alpns, [b"genie/chat/resume/1"])
        self.assertNotIn(options.secret_key.hex(), json.dumps(result))
        self.endpoint.close.assert_awaited_once()
        self.assertEqual(list(self.root.iterdir()), [])
        self.proc.assert_not_called()

    async def test_transport_success_does_not_imply_session_ready(self):
        with patch.object(chat, "doctor_route", return_value={"ready": False, "state": "unavailable"}) as route:
            result = await self.command("doctor", "--codex-server", "ws://127.0.0.1:1")
        self.assertEqual(route.await_args.args[0].codex_server, "ws://127.0.0.1:1")
        self.assertTrue(result["transport"]["ready"])
        self.assertFalse(result["ready"])

    async def test_missing_default_socket_offers_browser_without_consuming_invitation(self):
        env = {"CODEX_THREAD_ID": str(chat.uuid.uuid4()), "CODEX_HOME": str(self.root)}
        with patch.dict("os.environ", env), patch.object(sys, "stdin", None):
            result = await self.command("doctor")
            self.assertTrue(result["transport"]["ready"])
            for check in (result, await self.command("pair")):
                self.assertFalse(check["ready"])
                self.assertFalse(check["session"]["invitationUsed"])
                self.assertEqual(check["session"]["browser"], "https://assistant.akeyo.io/agent/")
                self.assertIn("--monitor", check["session"]["reason"])
                self.assertNotIn(env["CODEX_THREAD_ID"], json.dumps(check))
            self.assertFalse(check["paired"])
            self.assertFalse((await self.command("doctor", "--codex-server", "unix:///bad/path"))["session"].get("browser"))
        self.assertEqual(list(self.root.iterdir()), [])
        self.proc.assert_not_called()

    async def test_active_shell_reader_ignores_inherited_native_thread(self):
        with patch.dict("os.environ", {"CODEX_THREAD_ID": str(chat.uuid.uuid4())}), \
             patch.object(chat.CodexRoute, "endpoint", side_effect=AssertionError("native socket")), \
             patch.object(chat, "start_pair", new_callable=AsyncMock) as pair, \
             patch.object(sys, "stdin", io.StringIO("GC1-" + "A" * 64)):
            result = await self.command("doctor", "--monitor")
            self.assertTrue(result["ready"])
            self.assertEqual(result["session"]["route"], "monitor")
            await self.command("pair", "--monitor", "--harness", "ChatGPT")
            cfg = pair.await_args.args[0]
            self.assertEqual((cfg["via"], cfg["server"], cfg["target"]), ("monitor", None, ""))

    async def test_socket_denial_never_offers_a_second_route(self):
        with patch.dict("os.environ", {"CODEX_THREAD_ID": str(chat.uuid.uuid4())}), \
             patch.object(Path, "lstat", side_effect=PermissionError("private-path")):
            result = await self.command("doctor")
            self.assertFalse(result["ready"])
            self.assertNotIn("browser", result["session"])
            self.assertNotIn("private-path", json.dumps(result))

    async def test_connect_denial_after_successful_bind_releases_listener(self):
        self.loopback.side_effect = PermissionError("PRIVATE")
        result = await self.command("doctor", "--monitor")
        self.assertFalse(result["ready"])
        self.assertEqual(result["transport"]["loopback"],"blocked")
        self.server.close.assert_called_once()
        self.assertNotIn("PRIVATE",str(result))

    async def test_codex_preflight_failure_precedes_stdin_and_storage(self):
        with patch.object(chat,"adapter",return_value=("codex","fixture")), patch.object(
                chat,"doctor",return_value={"ready":False}), patch.object(sys,"stdin",None):
            self.assertFalse((await self.command("pair","--harness","Codex"))["paired"])
        self.proc.assert_not_called()
        self.assertFalse(list(self.root.iterdir()))

    async def test_missing_dependency_and_denied_loopback_report_independently(self):
        self.start.side_effect = PermissionError("sensitive-detail")
        with patch.dict(sys.modules, iroh=None):
            result = await self.command("doctor", "--monitor")
        self.assertFalse(result["ready"])
        self.assertEqual(result["transport"], dict(ready=False, iroh="missing", loopback="blocked", endpoint="not-tested"))
        self.assertNotIn("sensitive-detail", json.dumps(result))

    async def test_binding_failures_are_bounded_safe_categories(self):
        for error, reason in [(BindFailure(), "netmon-blocked"), (TimeoutError(), "timeout"),
                              (PermissionError(), "blocked"), (OSError("sensitive-detail"), "bind-failed")]:
            self.iroh.Endpoint.bind.side_effect = error
            result = await self.command("doctor", "--monitor")
            self.assertFalse(result["ready"])
            self.assertEqual(result["transport"]["endpoint"], reason)
            self.assertNotIn("sensitive-detail", json.dumps(result))

    async def test_worker_reports_fixed_codes_without_exception_contents(self):
        root = chat.folder(self.ref)
        root.mkdir()
        chat.store(root / "peer.json", {})
        for error, code in [(PermissionError("sensitive-detail"), 71), (BindFailure(), 72)]:
            peer = SimpleNamespace(run=AsyncMock(side_effect=error))
            with patch.object(chat, "Peer", return_value=peer), self.assertRaises(chat.StartupError) as raised:
                await self.command("_run", self.ref)
            self.assertEqual(raised.exception.code, code)
            self.assertNotIn("sensitive-detail", str(raised.exception))

    async def test_failed_pair_removes_unclaimed_state_without_second_bind(self):
        self.proc.return_value.poll.return_value = 72
        with patch.object(sys, "stdin", io.StringIO("GC1-" + "A" * 64)), self.assertRaises(chat.StartupError) as raised:
            await self.command("pair", "--monitor")
        self.assertEqual(raised.exception.reason, "netmon-blocked")
        self.assertEqual(list(self.root.iterdir()), [])
        self.start.assert_not_awaited()
        self.iroh.Endpoint.bind.assert_not_awaited()

    async def test_connector_keeps_live_bootstrap_and_returns_channel(self):
        self.proc.return_value.poll.return_value = None
        with patch.object(chat, "client", return_value={"paired": False}), patch("asyncio.sleep", new_callable=AsyncMock):
            result = await chat.start_pair({"scope": "agent", "claim": "synthetic"})
        channel = result["channel"]
        self.assertEqual(result, {"channel": channel, "connecting": True})
        self.assertTrue((chat.folder(channel) / "peer.json").is_file())
        self.assertEqual(self.proc.call_args.args[0][2:], ["_run", channel])
        self.assertNotIn("synthetic", str(self.proc.call_args))

    async def test_connector_cleans_failed_launch_and_failed_store(self):
        self.proc.side_effect = PermissionError("sensitive-detail")
        cfg = {"scope": "agent", "claim": "synthetic"}
        with self.assertRaises(chat.StartupError):
            await chat.start_pair(cfg)
        self.assertFalse(list(self.root.iterdir()))
        with patch.object(chat, "store", side_effect=OSError()), self.assertRaises(OSError):
            await chat.start_pair(cfg)
        self.assertFalse(list(self.root.iterdir()))

    async def test_launch_failure_cannot_remove_a_completed_pairing_or_resume(self):
        def completed():
            chat.store(chat.folder(self.ref) / "peer.json", {"scope": "agent"})
            return 71

        self.proc.return_value.poll.side_effect = completed
        with patch.object(chat, "tag", return_value=self.ref + "0" * 20), \
                patch.object(sys, "stdin", io.StringIO("GC1-" + "A" * 64)), self.assertRaises(chat.StartupError):
            await self.command("pair", "--monitor")
        self.proc.side_effect = OSError("sensitive-detail")
        with self.assertRaises(chat.StartupError) as raised:
            await self.command("resume", self.ref)
        self.assertEqual(raised.exception.reason, "worker")
        self.assertEqual(chat.load(chat.folder(self.ref) / "peer.json"), {"scope": "agent"})


if __name__ == "__main__":
    unittest.main()
