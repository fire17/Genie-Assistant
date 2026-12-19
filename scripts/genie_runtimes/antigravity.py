"""One owner-approved Antigravity ACP connection. Never log in from discovery."""

import asyncio
from contextlib import asynccontextmanager
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import tempfile

from .base import RuntimeBlocked, environment, reap


PLANS = {
    "g1-pro-tier": "Google AI Pro",
    "g1-ultra-tier": "Google AI Ultra",
    "g1-ultra-lite-tier": "Google AI Ultra",
}
SID = re.compile(r"[A-Za-z0-9_-]{1,128}")
_active = None


def _paths():
    env = environment()
    executable = shutil.which("agy", path=env.get("PATH", ""))
    if not executable:
        raise RuntimeBlocked("missing")
    if not os.path.isabs(executable) or not os.path.isabs(env.get("HOME", "")):
        raise RuntimeBlocked("unsafe")
    # The provider owns all login state. No copying of credentials or sharing
    # settings, private tools or workspace hooks with a general-purpose profile.
    home = Path(env["HOME"]) / ".genie-antigravity"
    env["HOME"] = str(home)
    return executable, env, home


def _unique_fields(pairs):
    # Different JSON parsers may merge or replace duplicate settings.
    data = dict(pairs)
    if len(data) != len(pairs):
        raise ValueError
    return data


def _json(path):
    if path.is_symlink():
        raise RuntimeBlocked("unsafe")
    if not path.exists():
        return {}
    if not path.is_file() or path.stat().st_size > 65536:
        raise RuntimeBlocked("unsafe")
    try:
        data = json.loads(path.read_text(encoding="utf-8") or "{}", object_pairs_hook=_unique_fields)
    except (ValueError, RecursionError):
        raise RuntimeBlocked("unsafe") from None
    if not isinstance(data, dict):
        raise RuntimeBlocked("unsafe")
    return data


def _seed(home):
    """Configure a brand new, dedicated agy profile only on explicit connect."""
    home.mkdir(mode=0o700)
    root = home / ".gemini"
    root.mkdir(mode=0o700)
    settings = root / "antigravity-cli"
    settings.mkdir(mode=0o700)
    with (settings / "settings.json").open("x", encoding="utf-8") as stream:
        json.dump({"toolPermission": "strict", "agentMode": "", "useG1Credits": False}, stream)


def _check(home):
    root = home / ".gemini"
    config = root / "config"
    settings = root / "antigravity-cli"
    if (
        any(p.is_symlink() for p in (home, root, config, settings))
        or not home.is_dir()
        or home.stat().st_mode & 0o077
    ):
        raise RuntimeBlocked("unsafe")
    # agy omits defaults from settings.json. Google's documented default for
    # useG1Credits is false. Reject unknown overrides, API/Cloud configuration,
    # hook commands and pre-approved tools, including case-variant keys.
    # The shared configuration can enable Application Default Credentials
    # independently of the CLI provider and the process environment.
    for section, values in _json(config / "config.json").items():
        if section.casefold().replace("_", "") == "usersettings":
            if not isinstance(values, dict) or any(
                key.casefold().replace("_", "") == "enableadc" and value is not False
                for key, value in values.items()
            ):
                raise RuntimeBlocked("unsafe")
    opts = _json(settings / "settings.json")
    if opts.get("useG1Credits", False) is not False:
        raise RuntimeBlocked("credits")
    if (
        opts.keys() - {"useG1Credits", "toolPermission", "agentMode", "modelProvider"}
        or opts.get("modelProvider", "") != ""
        or opts.get("agentMode", "") not in ("", "default")
        or opts.get("toolPermission") != "strict"
        or (config / "hooks.json").exists()
        or (config / "plugins").is_symlink()
        or (config / "plugins").exists()
        and any((config / "plugins").iterdir())
        or _json(config / "mcp_config.json") not in ({}, {"mcpServers": {}})
    ):
        raise RuntimeBlocked("unsafe")


class _ACP:
    def __init__(self, proc, home):
        self.proc, self.home = proc, home
        self.seq = 0
        self.lock = asyncio.Lock()
        self.synced = False
        self.reaped = False
        # ACP exposes a tier, but no stable account identity. Never carry a
        # session across a later login which might be a different subscriber.
        self.login = secrets.token_hex(16)
        self.tier = None

    async def stop(self):
        if not self.reaped:
            await reap(self.proc)
            self.reaped = True

    async def send(self, **packet):
        wire = json.dumps({"jsonrpc": "2.0", **packet}, allow_nan=False).encode()
        self.proc.stdin.write(wire + b"\n")
        await self.proc.stdin.drain()

    def check_tier(self, obj):
        tier = obj.get("_meta", {}).get("antigravity", {}).get("tier")
        if self.tier and tier is not None:
            if (
                not isinstance(tier, dict)
                or tier.get("id") != self.tier
                or tier.get("name") != PLANS[self.tier]
            ):
                raise RuntimeBlocked("subscription")

    async def request(self, method, params):
        self.seq += 1
        await self.send(id=self.seq, method=method, params=params)

    async def call(self, method, params):
        await self.request(method, params)
        return await self.receive(params)

    async def receive(self, params, reply=None):
        size = 0
        denied = False
        while True:
            line = await self.proc.stdout.readline()
            if not line:
                raise EOFError
            data = json.loads(line)
            if data.get("jsonrpc") != "2.0":
                raise ValueError
            if "method" in data:
                if "id" in data:
                    # No client filesystem, shell, approval or sign-in services.
                    if data["method"] == "session/request_permission":
                        await self.send(id=data["id"], result={"outcome": {"outcome": "cancelled"}})
                        if (
                            reply is not None
                            and not denied
                            and data["params"].get("sessionId") == params["sessionId"]
                        ):
                            denied = True
                            await self.send(
                                method="session/cancel", params={"sessionId": params["sessionId"]}
                            )
                            continue
                    else:
                        await self.send(
                            id=data["id"], error={"code": -32601, "message": "Unavailable"}
                        )
                    raise RuntimeBlocked("unsafe")
                event = data.get("params", {})
                self.check_tier(event)
                if (
                    reply is None
                    or data["method"] != "session/update"
                    or event.get("sessionId") != params["sessionId"]
                ):
                    continue
                update = event["update"]
                kind = update["sessionUpdate"]
                if kind == "current_mode_update" and update["currentModeId"] != "default":
                    raise RuntimeBlocked("unsafe")
                if kind == "agent_message_chunk" and update["content"]["type"] == "text":
                    chunk = update["content"]["text"]
                    size += len(chunk.encode())
                    if size > 128 * 1024:
                        raise RuntimeBlocked("uncertain")
                    reply.append(chunk)
                continue
            if data["id"] != self.seq:
                raise ValueError
            if "error" in data:
                code = data["error"].get("code")
                reason = {-32000: "signin", -32002: "resume"}.get(code)
                raise RuntimeBlocked(
                    reason or ("uncertain" if reply is not None else "unavailable")
                )
            result = data["result"]
            self.check_tier(result)
            return {"stopReason": "denied"} if denied else result

    async def connect(self):
        hello = await self.call(
            "initialize",
            {
                "protocolVersion": 1,
                "clientCapabilities": {},
                "clientInfo": {"name": "Genie Chat", "version": "1.0"},
            },
        )
        caps = hello["agentCapabilities"]
        if (
            hello["protocolVersion"] != 1
            or hello["agentInfo"]["name"] != "Antigravity ACP Server"
            or not {"resume", "close"} <= caps["sessionCapabilities"].keys()
            or caps.get("_meta", {}).get("antigravity", {}).get("tier") is not True
            or not any(m["id"] == "oauth-personal" for m in hello["authMethods"])
        ):
            raise RuntimeBlocked("blocked")
        auth = await self.call("authenticate", {"methodId": "oauth-personal"})
        tier = auth.get("_meta", {}).get("antigravity", {}).get("tier", {})
        if (
            not isinstance(tier, dict)
            or not tier.get("name")
            or PLANS.get(tier.get("id")) != tier["name"]
        ):
            raise RuntimeBlocked("subscription")
        self.tier = tier["id"]
        _check(self.home)

    async def turn(self, session, text, cwd):
        self.synced = False
        setup = {"cwd": str(cwd), "mcpServers": []}
        if session is None:
            info = await self.call("session/new", setup)
            sid = info["sessionId"]
        else:
            sid = session.partition(":")[2]
            info = await self.call("session/resume", {**setup, "sessionId": sid})
        if not SID.fullmatch(sid) or info.get("sessionId", sid) != sid:
            raise RuntimeBlocked("resume")
        # agy may select Auto by default even in an empty workspace.
        if info.get("modes", {}).get("currentModeId") != "default":
            await self.call("session/set_mode", {"sessionId": sid, "modeId": "default"})
        _check(self.home)
        chunks = []
        params = {"sessionId": sid, "prompt": [{"type": "text", "text": text}]}
        await self.request("session/prompt", params)
        pending = asyncio.create_task(self.receive(params, chunks))
        try:
            result = await asyncio.shield(pending)
        except asyncio.CancelledError:
            # ACP cancellation is a notification. Drain its terminal prompt
            # result before letting a second room use this same connection.
            try:
                async with asyncio.timeout(1.5):
                    await self.send(method="session/cancel", params={"sessionId": sid})
                    if (await pending).get("stopReason") == "cancelled":
                        await self.call("session/close", {"sessionId": sid})
                        self.synced = True
            except Exception:
                pass  # Discard the whole connection below on a missing ACK.
            finally:
                pending.cancel()
                await asyncio.gather(pending, return_exceptions=True)
            raise
        await self.call("session/close", {"sessionId": sid})
        self.synced = True
        if result["stopReason"] == "denied":
            raise RuntimeBlocked("unsafe")
        answer = "".join(chunks).strip()
        if result["stopReason"] != "end_turn" or not answer:
            raise RuntimeBlocked("uncertain")
        return answer, f"{self.login}:{sid}"


@asynccontextmanager
async def connected():
    """Explicit foreground host operation only. Google may open its sign-in page."""
    global _active
    executable, env, home = _paths()
    if _active is not None:
        raise RuntimeBlocked("blocked")
    if not home.exists() and not home.is_symlink():
        _seed(home)
    _check(home)
    with tempfile.TemporaryDirectory(prefix="genie-agy-") as temp:
        proc = await asyncio.create_subprocess_exec(
            executable,
            "acp",
            "--sandbox",
            "--include-default-customizations=false",
            "--disable-telemetry",
            "--log-file",
            os.devnull,
            cwd=temp,
            env=env,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
            start_new_session=True,
            limit=1 << 20,
        )
        client = _ACP(proc, home)
        try:
            try:
                async with asyncio.timeout(180):
                    await client.connect()
            except TimeoutError:
                raise RuntimeBlocked("timeout") from None
            except (EOFError, OSError, ValueError, KeyError, AttributeError, TypeError):
                raise RuntimeBlocked("unavailable") from None
            _active = client
            yield
        finally:
            _active = None
            await client.stop()


async def probe():
    try:
        _, _, home = _paths()
        if home.exists() or home.is_symlink():
            _check(home)
        if _active is None or _active.proc.returncode is not None:
            raise RuntimeBlocked("signin")
        return dict(id="antigravity", status="ready", reason="ready")
    except RuntimeBlocked as exc:
        state = exc.reason if exc.reason in ("missing", "signin") else "blocked"
        return dict(id="antigravity", status=state, reason=exc.reason)


async def respond(session: str | None, text: str, cwd: Path) -> tuple[str, str]:
    global _active
    client = _active
    if client is None or client.proc.returncode is not None:
        raise RuntimeBlocked("signin")
    if session is not None:
        owner, _, sid = session.partition(":")
        if owner != client.login or not SID.fullmatch(sid):
            raise RuntimeBlocked("resume")
    if (
        text.lstrip().startswith(("/", "!"))
        or "\0" in text
        or not cwd.is_absolute()
        or cwd.is_symlink()
        or cwd.stat().st_mode & 0o077
        or any(cwd.iterdir())
    ):
        raise RuntimeBlocked("unsafe")
    async with client.lock:
        if client is not _active:
            raise RuntimeBlocked("signin")
        _check(client.home)
        try:
            return await client.turn(session, text, cwd)
        except (Exception, asyncio.CancelledError) as exc:
            # Never reuse a stream after an interrupted request. A late reply
            # must not surface in a different room or get replayed as a prompt.
            if not client.synced:
                _active = None
                await client.stop()
            if isinstance(exc, (RuntimeBlocked, asyncio.CancelledError)):
                raise
            raise RuntimeBlocked("uncertain") from None
