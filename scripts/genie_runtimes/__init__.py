"""The wire can choose a registered provider, never a command or runtime flags."""

import asyncio
import importlib
from pathlib import Path

from .base import RuntimeBlocked

PROVIDERS = ("codex", "antigravity")


def adapter(key):
    if key not in PROVIDERS:
        raise RuntimeBlocked("blocked")
    return importlib.import_module(f".{key}", __name__)


async def inspect_provider(key):
    try:
        async with asyncio.timeout(5.5):
            return await adapter(key).probe()
    except RuntimeBlocked as exc:
        status = exc.reason if exc.reason in ("limit", "signin", "missing", "unavailable") else "blocked"
        return dict(id=key, status=status, reason=exc.reason)
    except Exception:
        return dict(id=key, status="unavailable", reason="unavailable")


async def discover():
    return list(await asyncio.gather(*(inspect_provider(k) for k in PROVIDERS)))


async def respond(provider: str, session: str | None, text: str, cwd: Path) -> tuple[str, str]:
    if not isinstance(text, str) or not text.strip() or len(text) > 12000:
        raise RuntimeBlocked("invalid")
    if not cwd.is_absolute() or cwd.is_symlink() or not cwd.is_dir():
        raise RuntimeBlocked("unsafe")
    try:
        async with asyncio.timeout(300):
            return await adapter(provider).respond(session, text, cwd)
    except TimeoutError:
        raise RuntimeBlocked("uncertain") from None
