# /// script
# requires-python = ">=3.11"
# dependencies = ["pywebpush==2.1.2"]
# ///
"""Offline iPhone Web Push checks. Run with uv run --script scripts/tests/test_iphone_push.py."""

import asyncio
import base64
from contextlib import redirect_stderr, redirect_stdout
import importlib.util
import io
import json
from pathlib import Path
import secrets
import stat
import tempfile
import unittest
from unittest.mock import AsyncMock, Mock, patch

import pywebpush
import requests
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat


spec = importlib.util.spec_from_file_location("genie_peer", Path(__file__).resolve().parents[2] / "docs/genie-peer.py")
peer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(peer)


def b64(data):
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def registration():
    # Every key exists only for this offline test.
    public = ec.generate_private_key(ec.SECP256R1()).public_key()
    key = public.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return dict(endpoint="https://web.push.apple.com/" + secrets.token_urlsafe(42),
                keys=dict(p256dh=b64(key), auth=b64(secrets.token_bytes(16))))


def response(code):
    result = requests.Response()
    result.status_code = code
    result._content = b""
    return result


class Push(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        # No real peer data, external calls, login service or device.
        self.blocked = self.enterContext(patch.object(requests.Session, "send", side_effect=AssertionError("network")))
        self.post = self.enterContext(patch.object(requests.Session, "post", autospec=True, return_value=response(201)))
        self.dispatch = self.enterContext(patch.object(pywebpush, "webpush", wraps=pywebpush.webpush))
        self.enterContext(patch.object(peer, "login_service"))
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(peer, "HOME", Path(tmp)))
        ref = "a" * 12
        peer.folder(ref).mkdir()
        peer.store(peer.folder(ref) / "peer.json", dict(scope="agent", via="monitor"))
        self.link = peer.Peer(ref)
        self.addCleanup(self.link.db.close)
        self.link.write = AsyncMock()
        self.alerts = self.link.alerts
        self.sub = registration()
        self.key = self.alerts.public()

    def tearDown(self):
        self.blocked.assert_not_called()

    async def request(self, op, **params):
        mid = peer.tag()
        self.link.write.reset_mock()
        await self.alerts.request(dict(kind="webPush", op=op, id=mid, **params))
        self.link.write.assert_awaited_once()
        reply = self.link.write.await_args.args[0]
        self.assertEqual(reply, dict(kind="webPushResult", id=mid, ok=reply["ok"]))
        return reply["ok"]

    async def subscribe(self):
        self.assertTrue(await self.request("subscribe", value=self.sub, key=self.key))
        self.post.assert_not_called()

    async def test_only_content_free_test_and_new_signals(self):
        await self.subscribe()
        with self.link.db:
            self.link.db.execute("INSERT INTO outgoing(body) VALUES(?)", ("private fixture",))
        for test, kind, topic in [(False, "new", "genie-message"), (True, "test", "genie-check")]:
            self.assertTrue(await (self.request("test") if test else self.alerts.notify()))
            kwargs = self.dispatch.call_args.kwargs
            self.assertEqual(json.loads(kwargs["data"]), {"type": kind})
            self.assertEqual(kwargs["subscription_info"], self.sub)
            session, endpoint = self.post.call_args.args
            self.assertFalse(session.trust_env)
            self.assertEqual(endpoint, self.sub["endpoint"])
            params = self.post.call_args.kwargs
            self.assertFalse(params["allow_redirects"])
            self.assertEqual(params["timeout"], 8)
            headers = requests.structures.CaseInsensitiveDict(params["headers"])
            self.assertEqual(headers["content-encoding"], "aes128gcm")
            self.assertEqual(headers["topic"], topic)
            self.assertEqual(int(headers["ttl"]), 120)
            self.assertTrue(headers["authorization"].startswith("vapid "))
            self.assertNotIn(b"private fixture", params["data"])
        self.assertFalse(await self.request("test"))  # Throttle repeated taps.
        self.assertEqual(self.post.call_count, 2)

    async def test_key_persists_privately_across_restart(self):
        await self.subscribe()
        for path in (self.alerts.keyfile, self.alerts.file):
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        fresh = peer.WebAlerts(self.link)
        self.assertEqual(fresh.public(), self.key)
        self.assertTrue(await fresh.notify())
        self.post.assert_called_once()

    async def test_opt_out_cancels_pending_and_survives_restart(self):
        await self.subscribe()
        self.alerts.pending.set()
        self.assertTrue(await self.request("unsubscribe"))
        self.assertFalse(self.alerts.pending.is_set())
        self.assertFalse(self.alerts.file.exists())
        self.assertFalse(await peer.WebAlerts(self.link).notify())
        self.assertFalse(await self.request("test"))
        self.assertTrue(await self.request("unsubscribe"))
        self.post.assert_not_called()

    async def test_expired_endpoint_removed_on_gone_or_not_found(self):
        for code in (404, 410):
            with self.subTest(code=code):
                self.post.reset_mock()
                self.post.return_value = response(code)
                await self.subscribe()
                self.assertFalse(await self.alerts.notify())
                self.assertFalse(self.alerts.file.exists())
                self.assertFalse(await self.alerts.notify())
                self.post.assert_called_once()

    async def test_stale_response_keeps_replacement_subscription(self):
        await self.subscribe()
        replacement = registration()

        def late_response(*args, **kwargs):
            peer.store(self.alerts.file, replacement)
            return response(410)

        self.post.side_effect = late_response
        self.assertFalse(await self.alerts.notify())
        self.assertEqual(peer.load(self.alerts.file), replacement)

    async def test_transient_failures_and_redirects_keep_subscription(self):
        await self.subscribe()
        for code in (302, 403, 429, 503):
            with self.subTest(code=code):
                self.post.return_value = response(code)
                self.assertFalse(await self.alerts.notify())
                self.assertTrue(self.alerts.file.exists())
        self.assertEqual(self.post.call_count, 4)

    async def test_transport_error_does_not_log_subscription_or_echo_private_data(self):
        await self.subscribe()
        self.post.side_effect = requests.ConnectionError(self.sub["endpoint"])
        output = io.StringIO()
        with redirect_stdout(output), redirect_stderr(output):
            self.assertFalse(await self.request("test"))
        self.assertNotIn(self.sub["endpoint"], output.getvalue())
        self.assertTrue(self.alerts.file.exists())

    async def test_invalid_or_untrusted_registration_cannot_replace_valid_one(self):
        await self.subscribe()
        token = "s" * 25
        for url in (
            "https://example.invalid/" + token,
            "https://web.push.apple.com.example.invalid/" + token,
            "https://web.push.apple.com@" + "example.invalid/" + token,
            "https://web.push.apple.com:8443/" + token,
            "http://web.push.apple.com/" + token,
            "https://web.push.apple.com/../" + token,
            "https://web.push.apple.com//" + token,
            "https://web.push.apple.com/" + token + "?tracking=true",
            "https://web.push.apple.com/" + token + "#example",
            "https://web.push.apple.com/short", None,
        ):
            with self.subTest(url=url):
                self.assertFalse(await self.request("subscribe", value=dict(self.sub, endpoint=url), key=self.key))
        for keys in [None, {}, dict(self.sub["keys"], auth="bad"), dict(self.sub["keys"], p256dh=b64(bytes(65)))]:
            self.assertFalse(await self.request("subscribe", value=dict(self.sub, keys=keys), key=self.key))
        self.assertFalse(await self.request("subscribe", value=registration(), key="wrong"))
        self.assertEqual(peer.load(self.alerts.file), self.sub)
        self.post.assert_not_called()

    async def test_only_authorized_agent_can_manage_or_send(self):
        await self.subscribe()
        for change in [dict(scope="gmail"), dict(scope="telegram"), dict(claim="pending"), dict(revoked=True)]:
            with self.subTest(fields=list(change)), patch.dict(self.link.cfg, change):
                with self.assertRaises(ValueError):
                    await self.request("subscribe", value=registration(), key=self.key)
                with self.assertRaises(ValueError):
                    await self.request("unsubscribe")
                self.assertFalse(await self.alerts.notify())
        self.assertEqual(peer.load(self.alerts.file), self.sub)
        self.post.assert_not_called()

    async def test_peer_requires_negotiation_and_unlink_clears_opt_in(self):
        self.link.reader = Mock()
        self.link.web_push = False
        request = dict(kind="webPush", op="subscribe", key=self.key, id=peer.tag(), value=self.sub)
        with patch.object(peer, "receive", AsyncMock(return_value=request)), self.assertRaises(ValueError):
            await self.link.listen()
        self.assertFalse(self.alerts.file.exists())
        self.link.web_push = True
        with patch.object(peer, "receive", AsyncMock(side_effect=[request, dict(kind="unlink")])):
            await self.link.listen()
        self.assertTrue(self.link.write.await_args.args[0]["ok"])
        self.assertTrue(self.link.cfg["revoked"])
        self.assertFalse(self.alerts.file.exists())
        self.assertFalse(await self.alerts.notify())
        self.post.assert_not_called()

    async def run_pending(self, *, online, hidden, sent):
        self.link.online = online
        await self.alerts.request(dict(kind="webPush", op="visibility", hidden=hidden))
        self.post.reset_mock()
        self.alerts.pending.set()
        # One batch only. Stop at the second wait without elapsed-time assumptions.
        with patch.object(self.alerts.pending, "wait", AsyncMock(side_effect=[True, StopAsyncIteration()])), \
                patch.object(asyncio, "sleep", AsyncMock()), self.assertRaises(StopAsyncIteration):
            await self.alerts.run()
        self.assertEqual(self.post.call_count, int(sent))
        self.assertFalse(self.alerts.pending.is_set())

    async def test_foreground_ack_suppresses_only_received_events(self):
        await self.subscribe()
        await self.run_pending(online=True, hidden=False, sent=False)
        await self.run_pending(online=False, hidden=False, sent=True)
        await self.run_pending(online=True, hidden=True, sent=True)
        with self.link.db:
            self.link.db.execute("INSERT INTO voice_notes(id,title) VALUES(?,?)", (peer.tag(), "private fixture"))
        await self.run_pending(online=True, hidden=False, sent=True)
        with self.link.db:
            self.link.db.execute("UPDATE voice_notes SET delivered=1")
        await self.run_pending(online=True, hidden=False, sent=False)
        with self.link.db:
            self.link.db.execute("INSERT INTO outgoing(body) VALUES(?)", ("private fixture",))
        await self.run_pending(online=True, hidden=False, sent=True)


if __name__ == "__main__":
    unittest.main()
