"""Shared controls for the owner's local, unmodified provider processes."""

import asyncio
import os
import signal


class RuntimeBlocked(Exception):
    def __init__(self, reason):
        super().__init__(reason)
        self.reason = reason


def environment():
    # Avoid inheriting ambient API keys, gateway URLs, proxies, user shell
    # initialization, tracing, overrides and the parent agent's own session.
    keys = (
        "HOME",
        "USER",
        "LOGNAME",
        "PATH",
        "LANG",
        "LC_ALL",
        "LC_CTYPE",
        "TMPDIR",
        "TMP",
        "TEMP",
        "SYSTEMROOT",
        "XDG_RUNTIME_DIR",
    )
    return {k: os.environ[k] for k in keys if os.environ.get(k)}


async def finish_cleanup(job):
    """Drain an owned cleanup before propagating even repeated cancellation."""
    task = asyncio.ensure_future(job)
    interrupted = False
    while not task.done():
        try:
            await asyncio.shield(task)
        except asyncio.CancelledError:
            interrupted = True
    result = task.result()
    if interrupted:
        raise asyncio.CancelledError
    return result


async def reap(proc):
    # A phone stop can arrive while the normal exit path is already waiting
    # for the child. Keep the process group owned until teardown completes.
    await finish_cleanup(_reap(proc))


async def _reap(proc):
    """Children run in their own process group. Let stdio close before escalating."""
    if proc.stdin:
        proc.stdin.close()
    try:
        await asyncio.wait_for(proc.wait(), 0.7)
    except TimeoutError:
        pass
    if os.name == "posix":
        # The npm launcher may exit before its native child does.
        try:
            os.killpg(proc.pid, signal.SIGTERM)
            await asyncio.sleep(0.12)
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    elif proc.returncode is None:
        proc.kill()
    if proc.stdout and not proc.stdout.at_eof():
        try:
            async with asyncio.timeout(1):
                while await proc.stdout.read(65536):
                    pass
        except (TimeoutError, OSError):
            pass
    await asyncio.wait_for(proc.wait(), 2)
