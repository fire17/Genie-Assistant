"""An owner-operated Codex App Server client, one process per active turn.

The official runtime owns login, sessions, model transport and history. Only
tagged final assistant messages from the specific turn can reach the phone.
"""

import asyncio
import hashlib
import json
import math
import re
import shutil
import tempfile
import uuid
from contextlib import asynccontextmanager
from decimal import Decimal, InvalidOperation

from .base import RuntimeBlocked, environment, reap

PLANS = frozenset(("plus", "pro", "prolite", "promax"))
FEATURES = (
    "shell_tool",
    "unified_exec",
    "shell_snapshot",
    "multi_agent",
    "plugins",
    "hooks",
    "apps",
    "memories",
    "in_app_browser",
    "view_image",
    "goals",
    "skill_mcp_dependency_install",
    "remote_plugin",
    "mcp_connection_sharing",
    "tool_suggest",
)
EXPORTS = ("exporter", "trace_exporter", "metrics_exporter")
FLAGS = (
    'model_provider="openai"',
    "analytics.enabled=false",
    "notify=[]",
    'web_search="disabled"',
    'approval_policy="never"',
    'sandbox_mode="read-only"',
    "otel.log_user_prompt=false",
    "otel.log_agent_responses=false",
    *("otel." + k + '="none"' for k in EXPORTS),
    *("features." + k + "=false" for k in FEATURES),
)
_binding = None


def check_account(account, response):
    if not account or account.get("type") != "chatgpt":
        raise RuntimeBlocked("signin")
    plan = account.get("planType")
    if plan not in PLANS or not isinstance(account.get("email"), str) or not account["email"].strip():
        raise RuntimeBlocked("subscription")
    limits = response.get("rateLimits")
    buckets = response.get("rateLimitsByLimitId")
    if buckets is not None:
        if not isinstance(buckets, dict) or not isinstance(buckets.get("codex"), dict):
            raise RuntimeBlocked("unavailable")
        if limits is not None and buckets["codex"] != limits:
            raise RuntimeBlocked("unavailable")
        limits = buckets["codex"]
    if (
        not isinstance(limits, dict)
        or limits.get("limitId") not in (None, "codex")
        or limits.get("planType") != plan
    ):
        raise RuntimeBlocked("unavailable")
    # Personal credits can kick in automatically after included use. Even a
    # positive balance with capacity remaining is outside this adapter's scope.
    money = limits.get("credits") or {}
    try:
        empty = Decimal(str(money.get("balance"))) == 0
    except InvalidOperation:
        empty = False
    if not empty or money.get("hasCredits") is not False or money.get("unlimited") is not False:
        raise RuntimeBlocked("credits")
    if limits.get("rateLimitReachedType") or limits.get("spendControlReached"):
        raise RuntimeBlocked("limit")
    for window in [limits.get("primary")] + (
        [limits["secondary"]] if limits.get("secondary") is not None else []
    ):
        used = (window or {}).get("usedPercent")
        if type(used) not in (float, int) or not math.isfinite(used) or not 0 <= used < 100:
            raise RuntimeBlocked("limit")
    owner = hashlib.sha256(account["email"].strip().lower().encode()).hexdigest()
    if _binding is not None and owner != _binding:
        raise RuntimeBlocked("account")
    return owner


def check_config(cfg):
    if (
        cfg.get("model_provider") != "openai"
        or cfg.get("model_providers")
        or cfg.get("openai_base_url")
        or cfg.get("chatgpt_base_url", "").rstrip("/") != "https://chatgpt.com/backend-api"
        or cfg.get("model_catalog_json")
        or cfg.get("notify")
        or cfg.get("web_search") != "disabled"
        or cfg.get("sandbox_mode") != "read-only"
        or cfg.get("approval_policy") != "never"
    ):
        raise RuntimeBlocked("unsafe")
    if any((cfg.get("features") or {}).get(f) is not False for f in FEATURES):
        raise RuntimeBlocked("unsafe")
    otel = cfg.get("otel") or {}
    if (
        any(otel.get(k) != "none" for k in EXPORTS)
        or otel.get("headers_helper")
        or otel.get("log_user_prompt") is not False
        or otel.get("log_agent_responses") is not False
    ):
        raise RuntimeBlocked("unsafe")
    overrides = {}
    for name in cfg.get("mcp_servers") or {}:
        if not re.fullmatch("[A-Za-z0-9_-]{1,100}", name):
            raise RuntimeBlocked("unsafe")
        overrides[f"mcp_servers.{name}.enabled"] = False
    return overrides


class Server:
    def __init__(self, proc):
        self.proc, self.seq = proc, 0
        self.started = False
        self.early = []
        self.account_checked = False

    async def send(self, frame):
        self.proc.stdin.write(json.dumps(frame, ensure_ascii=False).encode() + b"\n")
        await self.proc.stdin.drain()

    async def receive(self):
        while True:
            line = await self.proc.stdout.readline()
            if not line:
                raise EOFError()
            data = json.loads(line)
            if self.account_checked and data.get("method") == "account/updated":
                raise RuntimeBlocked("uncertain" if self.started else "account")
            if (
                self.account_checked
                and not self.started
                and data.get("method") == "account/rateLimits/updated"
            ):
                self.check_limits(data.get("params") or {})
            if "id" in data and "method" in data:
                # This is a text channel. No credentials, approvals, external
                # tools, elicitation, file access requests or remote commands.
                await self.send({"id": data["id"], "error": {"code": -32601, "message": "Not available"}})
                continue
            return data

    async def call(self, method, params):
        self.seq += 1
        await self.send({"id": self.seq, "method": method, "params": params})
        while True:
            data = await self.receive()
            if data.get("id") != self.seq:
                if method == "turn/start" and data.get("method") in ("item/completed", "turn/completed"):
                    if len(self.early) >= 8:
                        raise RuntimeBlocked("uncertain")
                    self.early.append(data)
                continue
            if "error" in data:
                raise RuntimeBlocked(
                    "resume" if method == "thread/resume" else "uncertain" if self.started else "unavailable"
                )
            return data["result"]

    async def prepare(self):
        await self.call(
            "initialize", {"clientInfo": {"name": "genie_chat", "title": "Genie Chat", "version": "1.0"}}
        )
        await self.send({"method": "initialized", "params": {}})
        cfg = (await self.call("config/read", {}))["config"]
        overrides = check_config(cfg)
        return await self.owner(), overrides

    async def owner(self):
        account = (await self.call("account/read", {"refreshToken": False})).get("account")
        if not account or account.get("type") != "chatgpt":
            raise RuntimeBlocked("signin")
        self.account = account
        self.account_checked = True
        return self.check_limits(await self.call("account/rateLimits/read", {}))

    def check_limits(self, data):
        return check_account(self.account, data)

    async def turn(self, session, text, cwd):
        owner, overrides = await self.prepare()
        options = {
            "cwd": str(cwd),
            "modelProvider": "openai",
            "approvalPolicy": "never",
            "sandbox": "read-only",
            "config": overrides,
            "developerInstructions": "This is a text-only conversation. Answer directly. Do not invoke any tools, open files or run commands.",
        }
        if session:
            handle, _, saved = session.partition(":")
            if saved != owner or str(uuid.UUID(handle)) != handle:
                raise RuntimeBlocked("resume")
            info = await self.call("thread/resume", dict(options, threadId=handle, excludeTurns=True))
        else:
            info = await self.call("thread/start", options)
        tid = info["thread"]["id"]
        policy = info.get("sandbox") or {}
        if (
            str(uuid.UUID(tid)) != tid
            or (session and tid != handle)
            or info.get("modelProvider") != "openai"
            or info.get("approvalPolicy") != "never"
            or policy.get("type") != "readOnly"
            or policy.get("networkAccess") is not False
        ):
            raise RuntimeBlocked("unsafe")
        # Check the effective thread. Plugins and MCP must also be inert when
        # resuming an older session with an updated configuration.
        services = await self.call("mcpServerStatus/list", {"threadId": tid, "limit": 100})
        if (
            services.get("nextCursor")
            or not isinstance(services.get("data"), list)
            or any(
                s.get("runtimeStatus") != "disabled"
                or s.get("tools")
                or s.get("resources")
                or s.get("resourceTemplates")
                for s in services["data"]
            )
        ):
            raise RuntimeBlocked("unsafe")
        if await self.owner() != owner:
            raise RuntimeBlocked("account")
        self.started = True
        turn = await self.call(
            "turn/start",
            {
                "threadId": tid,
                "input": [{"type": "text", "text": text}],
                "approvalPolicy": "never",
                "sandboxPolicy": {"type": "readOnly", "networkAccess": False},
            },
        )
        turn_id = turn["turn"]["id"]
        answer = ""
        while True:
            event = self.early.pop(0) if self.early else await self.receive()
            data = event.get("params") or {}
            if data.get("threadId") != tid:
                continue
            if event.get("method") == "item/completed" and data.get("turnId") == turn_id:
                item = data["item"]
                if item.get("type") == "agentMessage" and item.get("phase") == "final_answer":
                    answer = item["text"]
            if event.get("method") == "turn/completed" and data["turn"].get("id") == turn_id:
                if data["turn"].get("status") != "completed" or not answer.strip():
                    raise RuntimeBlocked("uncertain")
                return answer, f"{tid}:{owner}"


@asynccontextmanager
async def client(cwd):
    binary = shutil.which("codex")
    if not binary:
        raise RuntimeBlocked("missing")
    if not binary.startswith("/"):
        raise RuntimeBlocked("unsafe")
    args = [arg for flag in FLAGS for arg in ("-c", flag)]
    proc = await asyncio.create_subprocess_exec(
        binary,
        "app-server",
        "--stdio",
        *args,
        cwd=cwd,
        env=environment(),
        start_new_session=True,
        limit=2**21,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
    )
    server = Server(proc)
    try:
        yield server
    except RuntimeBlocked:
        raise
    except (KeyError, TypeError, ValueError, EOFError, AttributeError, OSError):
        raise RuntimeBlocked("uncertain" if server.started else "unavailable") from None
    finally:
        await reap(proc)


async def identity():
    with tempfile.TemporaryDirectory(prefix="genie-check-") as d:
        async with client(d) as server:
            owner, _ = await server.prepare()
            return owner


def bind(owner):
    global _binding
    _binding = owner or "unpaired"


async def probe():
    await identity()
    return dict(id="codex", status="ready", reason="ready")


async def respond(session, text, cwd):
    async with client(cwd) as server:
        return await server.turn(session, text, cwd)
