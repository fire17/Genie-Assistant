"""Read-only session preflight with synthetic RPC frames. No live socket or session access."""
import importlib.util
import json
import os
import stat
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, Mock, patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("chat_session", ROOT / "docs/genie-peer.py")
chat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chat)


class SessionPreflight(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.target = str(uuid.uuid4())
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict(os.environ, CODEX_THREAD_ID=self.target, CODEX_HOME=str(self.home)))
        self.args = SimpleNamespace(monitor=False, codex_server=None)
        self.enterContext(patch.object(chat.shutil, "which", return_value=None))
        self.enterContext(patch.object(chat.subprocess, "Popen", side_effect=AssertionError("process launch")))
        self.calls = []
        self.thread = dict(id=self.target, status=dict(type="active"), preview="private-preview")
        self.queue_id = str(uuid.uuid4())
        self.queue = dict(data=[dict(id="sample", clientUserMessageId=self.queue_id,
                                     input=[dict(type="text", text="private-queue")])])
        self.reject = None
        ws = SimpleNamespace(send=AsyncMock(side_effect=lambda s: self.calls.append(json.loads(s))),
                             recv=AsyncMock(side_effect=self.response))
        self.connection = MagicMock()
        self.connection.__aenter__.return_value = ws
        self.sockets = SimpleNamespace(unix_connect=Mock(return_value=self.connection),
                                       connect=Mock(return_value=self.connection))
        self.enterContext(patch.dict(sys.modules, websockets=self.sockets))

    def response(self):
        request = self.calls[-1]
        method = request["method"]
        if method == self.reject:
            return json.dumps(dict(id=request["id"], error=dict(message="private-server-error")))
        results = {"initialize": {}, "thread/read": dict(thread=self.thread), "thread/queue/list": self.queue}
        return json.dumps(dict(id=request["id"], result=results[method]))

    async def check(self):
        result = await chat.doctor_route(self.args)
        encoded = json.dumps(result)
        for value in (self.target, str(self.home), "private-", self.queue_id):
            self.assertNotIn(value, encoded)
        return result

    @unittest.skipUnless(hasattr(os, "getuid"), "Unix ownership")
    async def test_default_owner_socket_without_cli_checks_only_this_thread_and_queue(self):
        info = SimpleNamespace(st_uid=os.getuid(), st_mode=stat.S_IFSOCK)
        path = self.home / "app-server-control/app-server-control.sock"
        with patch.object(Path, "lstat", return_value=info):
            self.assertEqual(chat.adapter(self.args), ("codex", self.target))
            for state in ("active", "idle", "notLoaded"):
                with self.subTest(state=state):
                    self.calls.clear()
                    self.thread["status"]["type"] = state
                    result = await self.check()
                    self.assertTrue(result["ready"])
                    self.assertEqual((result["route"], result["state"]), ("codex", state))
                    if state == "notLoaded":
                        self.assertIn("queue", result["reason"].lower())
                    self.assertEqual(self.sockets.unix_connect.call_args.args, (str(path),))
                    self.assertEqual([m["method"] for m in self.calls],
                                     ["initialize", "initialized", "thread/read", "thread/queue/list"])
                    self.assertEqual(self.calls[2]["params"], dict(threadId=self.target, includeTurns=False))
                    self.assertEqual(self.calls[3]["params"], dict(threadId=self.target, limit=1))
        self.sockets.connect.assert_not_called()

    async def test_wrong_thread_or_unavailable_status_stops_before_reading_queue(self):
        self.args.codex_server = "ws://127.0.0.1:12345"
        for change in (dict(id=str(uuid.uuid4())), dict(status=dict(type="private-unknown"))):
            with self.subTest(change=change), patch.dict(self.thread, change):
                self.calls.clear()
                result = await self.check()
                self.assertFalse(result["ready"])
                self.assertEqual(self.calls[-1]["method"], "thread/read")
                self.assertEqual(len(self.calls), 3)

    async def test_host_bound_thread_takes_precedence_over_inherited_environment(self):
        self.args.codex_server = "ws://127.0.0.1:12345"
        self.args.host_thread = str(uuid.uuid4())
        self.thread["id"] = self.args.host_thread
        self.queue["data"] = []
        result = await self.check()
        self.assertTrue(result["ready"])
        self.assertNotIn(self.args.host_thread, json.dumps(result))
        self.assertEqual([call["params"]["threadId"] for call in self.calls[2:]],
                         [self.args.host_thread, self.args.host_thread])
        self.args.host_thread = "invalid"
        self.assertFalse((await self.check())["ready"])
        self.sockets.connect.assert_called_once()

    async def test_rpc_rejection_and_malformed_queue_never_claim_readiness(self):
        self.args.codex_server = "ws://127.0.0.1:12345"
        for method in ("initialize", "thread/read", "thread/queue/list"):
            with self.subTest(method=method):
                self.reject = method
                result = await self.check()
                self.assertFalse(result["ready"])
                self.assertTrue(result["reason"])
                self.assertEqual(self.calls[-1]["method"], method)
        self.reject = None
        self.queue["data"] = [dict(id="entry-without-client-key")]
        self.assertFalse((await self.check())["ready"])
        self.queue.clear()
        self.assertFalse((await self.check())["ready"])

    async def test_missing_or_invalid_thread_never_contacts_a_server(self):
        self.args.codex_server = "ws://127.0.0.1:12345"
        for tid in ("", "-" * 36, "latest", self.target + "\n"):
            with self.subTest(tid=tid), patch.dict(os.environ, CODEX_THREAD_ID=tid):
                self.assertFalse((await self.check())["ready"])
                with self.assertRaises(chat.RouteUnavailable):
                    chat.adapter(self.args)
        self.sockets.connect.assert_not_called()

    async def test_unavailable_or_untrusted_endpoint_cannot_fall_back_to_monitor(self):
        for endpoint in (None, "ws://example.invalid:443", "ws://127.0.0.1:1/private",
                         "ws://127.0.0.1:0", "ws://127.0.0.1:65536", "unix://relative"):
            with self.subTest(endpoint=endpoint):
                self.args.codex_server = endpoint
                result = await self.check()
                self.assertFalse(result["ready"])
                self.assertEqual(result["route"], "codex")
                with self.assertRaises(chat.RouteUnavailable):
                    chat.adapter(self.args)
        self.sockets.connect.assert_not_called()
        self.sockets.unix_connect.assert_not_called()

    @unittest.skipUnless(hasattr(os, "getuid"), "Unix ownership")
    async def test_symlink_and_socket_must_both_belong_to_current_user(self):
        uid = os.getuid()
        for owner, target_owner, mode, ready in ((uid, uid, stat.S_IFSOCK, True),
                                                 (uid + 1, uid, stat.S_IFSOCK, False),
                                                 (uid, uid + 1, stat.S_IFSOCK, False),
                                                 (uid, uid, stat.S_IFREG, False)):
            self.sockets.unix_connect.reset_mock()
            link = SimpleNamespace(st_mode=stat.S_IFLNK, st_uid=owner)
            target = SimpleNamespace(st_mode=mode, st_uid=target_owner)
            with (self.subTest(owner=owner, target_owner=target_owner, mode=mode),
                  patch.object(Path, "lstat", return_value=link),
                  patch.object(Path, "stat", return_value=target)):
                self.assertEqual((await self.check())["ready"], ready)
                self.assertEqual(self.sockets.unix_connect.called, ready)

    @unittest.skipUnless(hasattr(os, "getuid"), "Unix ownership")
    async def test_denied_foreign_or_replaced_socket(self):
        other = SimpleNamespace(st_uid=os.getuid() + 1, st_mode=stat.S_IFSOCK)
        valid = SimpleNamespace(st_uid=os.getuid(), st_mode=stat.S_IFSOCK)
        for sequence in ([PermissionError("private-path")], [other], [valid, other]):
            with self.subTest(sequence=sequence), patch.object(Path, "lstat", side_effect=sequence):
                self.assertFalse((await self.check())["ready"])
        self.sockets.unix_connect.assert_not_called()

    async def test_manual_monitor_selection_and_non_codex_default(self):
        self.args.monitor = True
        self.assertEqual(chat.adapter(self.args), ("monitor", ""))
        self.args.monitor = False
        with patch.dict(os.environ, CODEX_THREAD_ID=""):
            result = await self.check()
            self.assertTrue(result["ready"])
            self.assertEqual((result["route"], result["state"]), ("monitor", "manual"))
            self.args.harness = "Codex"
            with self.assertRaises(chat.RouteUnavailable):
                chat.adapter(self.args)
        self.sockets.connect.assert_not_called()
        self.sockets.unix_connect.assert_not_called()


if __name__ == "__main__":
    unittest.main()
