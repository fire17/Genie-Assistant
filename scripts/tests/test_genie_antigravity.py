"""Offline ACP transcript tests, including process lifetime and subscription gates."""

import asyncio
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from genie_runtimes import antigravity as ag


FAKE = r"""
import json, os, pathlib, sys
root = pathlib.Path(__file__).parent
assert sys.argv[1:] == ["acp", "--sandbox", "--include-default-customizations=false",
                         "--disable-telemetry", "--log-file", os.devnull]
assert pathlib.Path.home() == root / ".genie-antigravity"
settings = pathlib.Path.home() / ".gemini/antigravity-cli/settings.json"
assert json.loads(settings.read_text()) == {"toolPermission": "strict", "agentMode": "", "useG1Credits":False}
assert not any(k.startswith(("AGY_", "GOOGLE_", "GEMINI_")) for k in os.environ)
assert not list(pathlib.Path.cwd().iterdir())
def emit(**packet):
    print(json.dumps(dict(jsonrpc="2.0", **packet)), flush=True)
def update(sid, kind, text):
    emit(method="session/update", params=dict(sessionId=sid, update=dict(
        sessionUpdate=kind, content=dict(type="text", text=text))))
for line in sys.stdin:
    packet = json.loads(line)
    with (root / "wire").open("a") as f: f.write(line)
    method = packet.get("method")
    if not method: continue
    params = packet["params"]
    case = (root / "case").read_text()
    result = {}
    if method == "initialize":
        result = dict(protocolVersion=1, agentInfo=dict(name="Antigravity ACP Server", version="1.5.15"),
                      authMethods=[dict(id="gemini-api-key"), dict(id="oauth-personal")],
                      agentCapabilities=dict(sessionCapabilities=dict(resume={}, close={}),
                                             _meta=dict(antigravity=dict(tier=True))))
        if case == "old": del result["agentCapabilities"]["sessionCapabilities"]["resume"]
    elif method == "authenticate":
        assert params == dict(methodId="oauth-personal")
        tier = dict(name="Google AI Pro", id="g1-pro-tier")
        if case == "ultra": tier = dict(name="Google AI Ultra", id="g1-ultra-tier")
        if case == "ultra-lite": tier = dict(name="Google AI Ultra", id="g1-ultra-lite-tier")
        if case == "plus": tier = dict(name="Google AI Plus", id="g1-plus-tier")
        if case == "free": tier = dict(name="Google AI Pro", id="free-tier")
        if case == "business": tier = dict(name="Gemini Enterprise", id="g1-pro-tier")
        if case != "unknown":
            result = dict(_meta=dict(antigravity=dict(tier=tier)))
    elif method in ("session/new", "session/resume"):
        assert params["mcpServers"] == [] and pathlib.Path(params["cwd"]) == root / "room"
        if method == "session/new": result["sessionId"] = "private-1"
        else: assert params["sessionId"] == "private-1"
        if case == "switch":
            result["_meta"] = dict(antigravity=dict(tier=dict(id="free-tier")))
        if case == "credits":
            settings.write_text('{"toolPermission":"strict","useG1Credits":true}')
        result["modes"] = dict(currentModeId="auto")
    elif method == "session/set_mode":
        assert params == dict(sessionId="private-1", modeId="default")
    elif method == "session/prompt":
        if case == "permission":
            prompt = packet["id"]
            emit(id=45, method="session/request_permission", params=dict(sessionId="private-1"))
            continue
        if case in ("wait", "ack"):
            prompt = packet["id"]
            continue
        if case == "lost": break
        if case == "error":
            emit(id=packet["id"], error=dict(code=-32603, message="do not forward provider logs"))
            continue
        update("private-1", "agent_thought_chunk", "thoughts")
        update("another-room", "agent_message_chunk", "wrong room")
        update("private-1", "agent_message_chunk", "Test")
        update("private-1", "agent_message_chunk", " reply")
        result = dict(stopReason="cancelled" if case == "cancelled" else "end_turn")
    elif method == "session/cancel":
        if case != "wait": emit(id=prompt, result=dict(stopReason="cancelled"))
        continue
    else:
        assert method == "session/close" and params == dict(sessionId="private-1")
    emit(id=packet["id"], result=result)
"""


class GoogleACP(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.room = self.root / "room"
        self.room.mkdir(mode=0o700)
        self.profile = self.root / ".genie-antigravity"
        self.exe = self.root / "agy"
        self.exe.write_text("#!" + sys.executable + "\n" + FAKE)
        self.exe.chmod(0o700)
        self.case = self.root / "case"
        self.case.write_text("ok")
        self.enterContext(
            patch.dict(
                os.environ,
                {
                    "HOME": str(self.root),
                    "PATH": str(self.root),
                    "GOOGLE_CLOUD_PROJECT": "disabled",
                    "AGY_ADC_AUTH": "disabled",
                    "GEMINI_API_KEY": "disabled",
                    "GOOGLE_API_KEY": "disabled",
                },
            )
        )

    def packets(self):
        wire = self.root / "wire"
        return [json.loads(line) for line in wire.read_text().splitlines()] if wire.exists() else []

    def methods(self):
        return [p.get("method") for p in self.packets()]

    async def test_no_background_sign_in(self):
        self.assertEqual((await ag.probe())["status"], "signin")
        with self.assertRaisesRegex(ag.RuntimeBlocked, "signin"):
            await ag.respond(None, "hello", self.room)
        self.assertFalse(self.profile.exists())
        self.exe.unlink()
        self.assertEqual((await ag.probe())["status"], "missing")
        self.assertEqual([], self.packets())

    async def test_unsafe_profile_stops_before_startup(self):
        self.profile.symlink_to(self.room, target_is_directory=True)
        with self.assertRaisesRegex(ag.RuntimeBlocked, "unsafe"):
            async with ag.connected():
                self.fail("Followed a profile symlink")
        self.profile.unlink()
        ag._seed(self.profile)
        config = self.profile / ".gemini/config"
        config.mkdir(mode=0o700)
        for name in ("hooks.json", "mcp_config.json"):
            target = config / name
            target.write_text('{"tools":"blocked"}')
            with self.assertRaisesRegex(ag.RuntimeBlocked, "unsafe"):
                async with ag.connected():
                    self.fail("Launched with external tools")
            target.unlink()
        self.assertEqual([], self.packets())

    async def test_one_login_then_new_and_resume(self):
        async with ag.connected():
            proc = ag._active.proc
            self.assertEqual((await ag.probe())["status"], "ready")
            self.assertEqual(self.methods(), ["initialize", "authenticate"])
            text = 'hello\nשלום " --print'
            answer, sid = await ag.respond(None, text, self.room)
            self.assertEqual(answer, "Test reply")
            self.assertEqual(
                self.packets()[-2]["params"]["prompt"], [{"type": "text", "text": text}]
            )
            self.assertEqual((answer, sid), await ag.respond(sid, "more", self.room))
            self.assertEqual(
                self.methods()[2:],
                [
                    "session/new",
                    "session/set_mode",
                    "session/prompt",
                    "session/close",
                    "session/resume",
                    "session/set_mode",
                    "session/prompt",
                    "session/close",
                ],
            )
        self.assertIsNotNone(proc.returncode)
        async with ag.connected():
            with self.assertRaisesRegex(ag.RuntimeBlocked, "resume"):
                await ag.respond(sid, "wrong account", self.room)
        self.assertEqual(self.methods().count("session/prompt"), 2)

    async def test_supported_ultra_tiers(self):
        for case in ("ultra", "ultra-lite"):
            self.case.write_text(case)
            async with ag.connected():
                self.assertEqual((await ag.respond(None, "hello", self.room))[0], "Test reply")

    async def test_shared_cloud_auth_disabled_before_prompt(self):
        async with ag.connected():
            config = self.profile / ".gemini/config"
            config.mkdir()
            path = config / "config.json"
            for settings in (
                '{"userSettings":{"enableAdc":true}}',
                '{"user_settings":{"enable_adc":true}}',
                '{"USERSETTINGS":{"enableADC":"false"}}',
                '{"userSettings":{"enableAdc":true},"userSettings":{}}',
                '{"userSettings":[]}',
            ):
                path.write_text(settings)
                with self.assertRaisesRegex(ag.RuntimeBlocked, "unsafe"):
                    await ag.respond(None, "blocked", self.room)
            self.assertNotIn("session/new", self.methods())
            path.write_text('{"userSettings":{"enableAdc":false}}')
            self.assertEqual((await ag.respond(None, "hello", self.room))[0], "Test reply")

    async def test_fail_closed_without_plan(self):
        for case in ("old", "free", "plus", "unknown", "business"):
            self.case.write_text(case)
            with self.subTest(case=case), self.assertRaises(ag.RuntimeBlocked):
                async with ag.connected():
                    self.fail("Unexpected authorization")
        self.assertNotIn("session/new", self.methods())

    async def test_no_overages_no_projects_no_tool_grants(self):
        async with ag.connected():
            settings = self.profile / ".gemini/antigravity-cli/settings.json"
            for opts in (
                {"useG1Credits": True},
                {"USEG1CREDITS": True},
                {"gcp": {"project": "bill"}},
                {"modelProvider": "gemini"},
                {"permissions": {"allow": ["command(*)"]}},
                {"toolPermission": "always-proceed"},
                {"agentMode": "auto"},
                [],
            ):
                if isinstance(opts, dict):
                    opts.setdefault("toolPermission", "strict")
                settings.write_text(json.dumps(opts))
                self.assertEqual((await ag.probe())["status"], "blocked")
                with self.assertRaises(ag.RuntimeBlocked):
                    await ag.respond(None, "skip", self.room)
            settings.write_text('{"toolPermission":"strict"}')
            self.assertEqual((await ag.probe())["status"], "ready")
            with self.assertRaises(ag.RuntimeBlocked):
                await ag.respond(None, " /credits", self.room)
        self.assertNotIn("session/new", self.methods())

    async def test_recheck_before_send(self):
        for case in ("switch", "credits"):
            self.case.write_text(case)
            async with ag.connected():
                with self.assertRaises(ag.RuntimeBlocked):
                    await ag.respond(None, "skip", self.room)
        self.assertNotIn("session/prompt", self.methods())

    async def test_no_tool_approval(self):
        self.case.write_text("permission")
        async with ag.connected():
            with self.assertRaisesRegex(ag.RuntimeBlocked, "unsafe"):
                await ag.respond(None, "hello", self.room)
            self.assertEqual(self.packets()[-3]["result"]["outcome"], {"outcome": "cancelled"})
            self.assertEqual(self.methods()[-2:], ["session/cancel", "session/close"])
            self.assertEqual((await ag.probe())["status"], "ready")

    async def test_failures_do_not_retry_or_forward_provider_output(self):
        for case in ("lost", "error", "cancelled"):
            self.case.write_text(case)
            async with ag.connected():
                with self.assertRaisesRegex(ag.RuntimeBlocked, "^uncertain$"):
                    await ag.respond(None, "hello", self.room)
        self.assertEqual(self.methods().count("session/prompt"), 3)

    async def cancel_pending(self):
        task = asyncio.create_task(ag.respond(None, "hello", self.room))
        async with asyncio.timeout(3):
            while "session/prompt" not in self.methods():
                await asyncio.sleep(0.01)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task

    async def test_cancellation_preserves_connection_on_ack(self):
        self.case.write_text("ack")
        async with ag.connected():
            await self.cancel_pending()
            self.assertEqual(self.methods()[-2:], ["session/cancel", "session/close"])
            self.case.write_text("ok")
            self.assertEqual((await ag.respond(None, "next", self.room))[0], "Test reply")

    async def test_missing_cancel_ack_reaps_server(self):
        self.case.write_text("wait")
        async with ag.connected():
            proc = ag._active.proc
            await self.cancel_pending()
            self.assertIsNotNone(proc.returncode)
            self.assertIsNone(ag._active)


if __name__ == "__main__":
    unittest.main()
