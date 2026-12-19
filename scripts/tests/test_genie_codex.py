"""Offline Codex App Server transcripts. No installed CLI or account required."""

import asyncio
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from genie_runtimes import codex, inspect_provider


FAKE = r"""
import json, os, pathlib, signal, sys, time
root = pathlib.Path(__file__).parent
script = json.loads((root / "script").read_text())
assert sys.argv[1:3] == ["app-server", "--stdio"]
assert "-p" not in sys.argv and "--print" not in sys.argv
assert not any(k.startswith(("OPENAI_", "CODEX_", "HTTPS_PROXY")) for k in os.environ)
assert not list(pathlib.Path.cwd().iterdir())
def emit(packet):
    print(json.dumps(packet), flush=True)
for line in sys.stdin:
    packet = json.loads(line)
    with (root / "wire").open("a") as f:
        f.write(line)
    if "id" not in packet or "method" not in packet:
        continue
    method = packet["method"]
    for event in script.get("before", {}).get(method, []):
        emit(event)
    result = script[method].pop(0)
    if result is None:
        break
    emit(dict(id=packet["id"], **result))
    if method == "turn/start":
        if script.get("stall"):
            signal.signal(signal.SIGTERM, signal.SIG_IGN)
            (root / "waiting").touch()
            time.sleep(8)
        for event in script["events"]:
            emit(event)
"""

THREAD = "00000000-0000-4000-8000-000000000001"
OTHER = "00000000-0000-4000-8000-000000000002"
ACCOUNT = dict(type="chatgpt", email="owner@example.invalid", planType="plus")
ZERO = dict(balance="0.00", hasCredits=False, unlimited=False)
LIMIT = dict(limitId="codex", planType="plus", credits=ZERO, primary=dict(usedPercent=25),
             secondary=dict(usedPercent=0), rateLimitReachedType=None, spendControlReached=False)
POLICY = dict(type="readOnly", networkAccess=False)
DISABLED = dict(name="example", runtimeStatus="disabled", tools={}, resources=[], resourceTemplates=[])


def rates(limit=LIMIT):
    return dict(rateLimits=limit, rateLimitsByLimitId=dict(codex=limit))


def item(text, thread=THREAD, turn="current", phase="final_answer", kind="agentMessage"):
    return dict(method="item/completed", params=dict(threadId=thread, turnId=turn,
                item=dict(type=kind, phase=phase, text=text)))


def done(thread=THREAD, turn="current", status="completed"):
    return dict(method="turn/completed", params=dict(threadId=thread, turn=dict(id=turn, status=status)))


def replies(*results):
    return [dict(result=r) for r in results]


class CodexServer(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.enterContext(patch.object(codex, "_binding", None))
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.room = self.root / "room"
        self.room.mkdir(mode=0o700)
        self.exe = self.root / "codex"
        self.exe.write_text("#!" + sys.executable + "\n" + FAKE)
        self.exe.chmod(0o700)
        self.enterContext(patch.dict(os.environ, dict(
            HOME=str(self.root), PATH=str(self.root), OPENAI_API_KEY="unused",
            CODEX_API_KEY="unused", OPENAI_BASE_URL="unused", CODEX_HOME="unused",
            CODEX_THREAD_ID="unused", HTTPS_PROXY="unused",
        ), clear=True))
        self.config = dict(model_provider="openai", chatgpt_base_url="https://chatgpt.com/backend-api",
                           sandbox_mode="read-only", approval_policy="never", web_search="disabled",
                           features=dict.fromkeys(codex.FEATURES, False),
                           otel=dict(dict.fromkeys(codex.EXPORTS, "none"), log_user_prompt=False,
                                     log_agent_responses=False),
                           mcp_servers={"example": {"enabled": False}})
        self.thread = dict(thread=dict(id=THREAD), approvalPolicy="never", modelProvider="openai",
                           sandbox=POLICY)
        self.script = {
            "initialize": replies({}),
            "config/read": replies(dict(config=self.config)),
            "account/read": replies(dict(account=ACCOUNT), dict(account=ACCOUNT)),
            "account/rateLimits/read": replies(rates(), rates()),
            "thread/start": replies(self.thread),
            "thread/resume": replies(self.thread),
            "mcpServerStatus/list": replies(dict(data=[DISABLED])),
            "turn/start": replies(dict(turn=dict(id="current"))),
            "events": [item("Answer"), done()],
        }
        self.wire = self.root / "wire"

    def prepare(self):
        self.wire.write_text("")
        (self.root / "script").write_text(json.dumps(self.script))

    def packets(self):
        return [json.loads(line) for line in self.wire.read_text().splitlines()]

    def methods(self):
        return [p.get("method") for p in self.packets()]

    async def send(self, session=None, text="test"):
        self.prepare()
        async with asyncio.timeout(5):
            return await codex.respond(session, text, self.room)

    async def blocked(self, reason, session=None):
        with self.assertRaises(codex.RuntimeBlocked) as error:
            await self.send(session)
        self.assertEqual(error.exception.reason, reason)
        self.assertNotIn("turn/start", self.methods())

    async def test_probe_never_signs_in_or_starts_a_thread(self):
        self.prepare()
        self.assertEqual((await inspect_provider("codex"))["status"], "ready")
        self.assertEqual(self.methods(), ["initialize", "initialized", "config/read", "account/read",
                                          "account/rateLimits/read"])
        for account in (None, dict(type="apiKey")):
            self.script["account/read"] = replies(dict(account=account))
            self.prepare()
            self.assertEqual((await inspect_provider("codex"))["status"], "signin")
            self.assertEqual(self.methods()[-1], "account/read")
            await self.blocked("signin")
        self.exe.unlink()
        self.assertEqual((await inspect_provider("codex"))["status"], "missing")

    async def test_private_turn_then_resume(self):
        text = 'שלום\n" -p --print'
        answer, session = await self.send(text=text)
        self.assertEqual(answer, "Answer")
        self.assertNotIn(ACCOUNT["email"], session)
        self.assertEqual(self.methods()[-3:], ["account/read", "account/rateLimits/read", "turn/start"])
        self.assertEqual(self.packets()[-1]["params"], dict(
            threadId=THREAD, input=[dict(type="text", text=text)], approvalPolicy="never",
            sandboxPolicy=POLICY))
        self.assertEqual(await self.send(session), (answer, session))
        self.assertNotIn("thread/start", self.methods())
        params = self.packets()[self.methods().index("thread/resume")]["params"]
        self.assertEqual((params["threadId"], params["excludeTurns"]), (THREAD, True))
        self.assertEqual((params["cwd"], params["sandbox"]), (str(self.room), "read-only"))
        self.assertIs(params["config"]["mcp_servers.example.enabled"], False)

    async def test_resume_bound_to_owner_and_thread_without_fallback(self):
        _, session = await self.send()
        self.script["thread/resume"] = [dict(error=dict(code=-1, message="private"))]
        await self.blocked("resume", session)
        self.assertNotIn("thread/start", self.methods())
        self.script["thread/resume"] = replies(dict(self.thread, thread=dict(id=OTHER)))
        await self.blocked("unsafe", session)
        self.script["account/read"] = replies(dict(account=dict(ACCOUNT, email="other@example.invalid")))
        await self.blocked("resume", session)
        self.assertNotIn("thread/resume", self.methods())

    async def test_paired_identity_required_even_for_new_rooms(self):
        self.prepare()
        owner = await codex.identity()
        codex.bind(None)
        await self.blocked("account")
        codex.bind(owner)
        self.assertEqual((await self.send())[0], "Answer")
        self.script["account/read"] = replies(dict(account=dict(ACCOUNT, email="other@example.invalid")))
        await self.blocked("account")
        self.assertNotIn("thread/start", self.methods())

    async def test_only_included_personal_plan_with_available_windows(self):
        for plan in ("free", "team", "enterprise", None):
            with self.subTest(plan=plan):
                self.script["account/read"] = replies(dict(account=dict(ACCOUNT, planType=plan)))
                self.script["account/rateLimits/read"] = replies(rates(dict(LIMIT, planType=plan)))
                await self.blocked("subscription")
                self.assertNotIn("thread/start", self.methods())
        self.script["account/read"] = replies(dict(account=ACCOUNT), dict(account=ACCOUNT))
        for credit in (None, {}, dict(ZERO, balance="0.01"), dict(ZERO, balance="unknown"),
                       dict(ZERO, unlimited=True), dict(ZERO, hasCredits=True)):
            with self.subTest(credit=credit):
                self.script["account/rateLimits/read"] = replies(rates(dict(LIMIT, credits=credit)))
                await self.blocked("credits")
        for change in (dict(primary=None), dict(primary=dict(usedPercent=100)),
                       dict(secondary=dict(usedPercent=True)), dict(secondary=dict(usedPercent=100)),
                       dict(rateLimitReachedType="rateLimitReached"), dict(spendControlReached=True)):
            with self.subTest(change=change):
                self.script["account/rateLimits/read"] = replies(rates(dict(LIMIT, **change)))
                await self.blocked("limit")

    async def test_ambiguous_limits_never_fall_back_to_a_passing_record(self):
        for limits in ({}, [], {"other": LIMIT}, {"codex": {}}, {"codex": "invalid"},
                       {"codex": dict(LIMIT, limitId="other")}, {"codex": dict(LIMIT, planType="pro")}):
            with self.subTest(limits=limits):
                self.script["account/rateLimits/read"] = replies(dict(rateLimits=LIMIT, rateLimitsByLimitId=limits))
                await self.blocked("unavailable")
                self.assertNotIn("thread/start", self.methods())
        self.script["account/rateLimits/read"] = replies(dict(
            rateLimits=dict(LIMIT, credits=dict(ZERO, hasCredits=True)), rateLimitsByLimitId=dict(codex=LIMIT)))
        await self.blocked("unavailable")
        self.assertNotIn("thread/start", self.methods())

    async def test_account_and_credits_rechecked_after_thread_setup(self):
        self.script["account/rateLimits/read"] = replies(rates(), rates(dict(LIMIT, credits=dict(ZERO, balance="2"))))
        await self.blocked("credits")
        self.assertEqual(self.methods().count("account/rateLimits/read"), 2)
        self.script["account/rateLimits/read"] = replies(rates(), rates())
        self.script["account/read"][1] = dict(result=dict(account=dict(ACCOUNT, email="other@example.invalid")))
        await self.blocked("account")
        self.assertEqual(self.methods().count("account/read"), 2)

    async def test_account_notifications_abort_before_and_after_dispatch(self):
        switch = dict(method="account/updated", params={})
        self.script["before"] = {"thread/start": [switch]}
        await self.blocked("account")
        limit = dict(method="account/rateLimits/updated",
                     params=rates(dict(LIMIT, primary=dict(usedPercent=100))))
        self.script["before"] = {"mcpServerStatus/list": [limit]}
        await self.blocked("limit")
        self.script["before"] = {"turn/start": [switch]}
        with self.assertRaisesRegex(codex.RuntimeBlocked, "^uncertain$"):
            await self.send()
        self.assertEqual(self.methods().count("turn/start"), 1)

    async def test_reject_unsafe_runtime_and_active_or_unknown_mcp(self):
        for change in (dict(openai_base_url="https://example.invalid"), dict(notify=["test"]),
                       dict(otel=dict(self.config["otel"], log_agent_responses=True)),
                       dict(features=dict(self.config["features"], shell_tool=True))):
            with self.subTest(change=change):
                self.script["config/read"] = replies(dict(config=dict(self.config, **change)))
                await self.blocked("unsafe")
                self.assertNotIn("thread/start", self.methods())
        self.script["config/read"] = replies(dict(config=self.config))
        for change in (dict(sandbox=dict(POLICY, networkAccess=True)), dict(modelProvider="other"),
                       dict(approvalPolicy="on-request")):
            with self.subTest(change=change):
                self.script["thread/start"] = replies(dict(self.thread, **change))
                await self.blocked("unsafe")
        self.script["thread/start"] = replies(self.thread)
        for services in (dict(data=[dict(DISABLED, runtimeStatus="ready")]),
                         dict(data=[dict(DISABLED, tools=dict(example={}))]),
                         dict(data=[{}]), dict(data=[], nextCursor="more")):
            with self.subTest(services=services):
                self.script["mcpServerStatus/list"] = replies(services)
                await self.blocked("unsafe")

    async def test_matching_final_only_even_when_notifications_precede_ack(self):
        self.script["before"] = {"turn/start": [item("Answer")]}
        self.script["events"] = [
            item("other", thread=OTHER), done(thread=OTHER, status="failed"),
            item("previous", turn="old"), done(turn="old", status="failed"),
            item("commentary", phase="commentary"), item("private", kind="reasoning"),
            item("untagged", phase=None), done(),
        ]
        self.assertEqual((await self.send())[0], "Answer")
        self.script["before"] = {"turn/start": [item("Early"), done()]}
        self.assertEqual((await self.send())[0], "Early")

    async def test_server_requests_get_no_approval_or_credentials(self):
        self.script["before"] = {"turn/start": [
            dict(id=50, method="item/commandExecution/requestApproval", params={}),
            dict(id=51, method="account/chatgptAuthTokens/refresh", params={}),
        ]}
        await self.send()
        errors = [(p["id"], p["error"]["code"]) for p in self.packets() if "error" in p]
        self.assertEqual(errors, [(50, -32601), (51, -32601)])

    async def test_unconfirmed_turn_is_never_retried(self):
        for events in ([item("partial"), done(status="failed")], [item("thinking", phase="commentary"), done()],
                       [item("other", thread=OTHER), done()], [done(), item("late")]):
            with self.subTest(events=events):
                self.script["events"] = events
                with self.assertRaisesRegex(codex.RuntimeBlocked, "^uncertain$"):
                    await self.send()
                self.assertEqual(self.methods().count("turn/start"), 1)
        for result in (None, dict(error=dict(code=-1, message="private provider logs"))):
            self.script["turn/start"] = [result]
            with self.assertRaisesRegex(codex.RuntimeBlocked, "^uncertain$"):
                await self.send()
            self.assertEqual(self.methods().count("turn/start"), 1)

    async def test_cancellation_reaps_server_ignoring_eof_and_termination(self):
        self.script["stall"] = True
        with patch.object(codex, "reap", wraps=codex.reap) as reap:
            task = asyncio.create_task(self.send())
            async with asyncio.timeout(3):
                while not (self.root / "waiting").exists() and not task.done():
                    await asyncio.sleep(0.01)
                task.cancel()
                with self.assertRaises(asyncio.CancelledError):
                    await task
            reap.assert_awaited_once()
            self.assertIsNotNone(reap.await_args.args[0].returncode)
        self.assertEqual(self.methods().count("turn/start"), 1)


if __name__ == "__main__":
    unittest.main()
