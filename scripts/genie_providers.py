# /// script
# requires-python = ">=3.11"
# dependencies = ["iroh==1.1.0"]
# ///
"""Private Genie subscription host. Pair one phone, never an ordinary agent invitation."""

import argparse
import asyncio
from concurrent.futures import ThreadPoolExecutor
import contextlib
import getpass
import hashlib
import importlib.util
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import sqlite3
import sys
import time
import warnings
from genie_runtimes import PROVIDERS
from genie_runtimes.base import finish_cleanup

# Reuse the reviewed transport without making the standalone agent helper a
# provider launcher. Its config, local control endpoint and worker stay separate.
HERE = Path(__file__).resolve()
spec = importlib.util.spec_from_file_location("provider_peer", HERE.parents[1] / "docs/genie-peer.py")
peer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(peer)
peer.HOME = peer.HOME.parent.resolve() / "assistants"
peer.HERE = HERE
STATES = {"ready", "signin", "missing", "blocked", "unavailable", "limit"}
ID = re.compile("[0-9a-f]{32}")
MAX_ROOMS, MAX_PENDING, PARALLEL, KEEP = 256, 12, 3, 80
MAX_DB_BYTES = 64 << 20
RESERVE_PAGES = 4 * MAX_PENDING


def slug(value):
    return value if isinstance(value, str) and re.fullmatch("[a-z][a-z0-9_-]{0,47}", value) else "unavailable"


def valid(value):
    return isinstance(value, str) and ID.fullmatch(value) is not None


def stamp():
    return time.time_ns() // 1_000_000


def owner_config(ref):
    path = peer.folder(ref)
    if path.is_symlink() or path.stat().st_mode & 0o077:
        raise ValueError("Private pairing directory required")
    cfg = peer.load(path / "peer.json")
    if (
        cfg.get("scope") != "assistants"
        or cfg.get("via") != "provider"
        or cfg.get("includedOnly") is not True
        or cfg.get("revoked")
    ):
        raise ValueError("Invalid host")
    return cfg


def login_file(ref):
    peer.folder(ref)  # Validate the channel before deriving a service identifier.
    label = "io.akeyo.genie.providers." + ref
    return label, Path.home() / "Library" / "LaunchAgents" / (label + ".plist")


def login_config(ref):
    cfg = owner_config(ref)
    if "claim" in cfg:
        raise ValueError("Pair before enabling login recovery")
    # The existing login helper uses 'via' to locate the executable directory.
    # Only the Codex binary may be discovered by a login worker.
    return {"via": "codex"}


# Keep login recovery isolated from every direct agent, including on unlink.
peer._login_file = login_file
peer._login_config = login_config


def workspace(root, room, provider):
    path = root
    for part in ("rooms", room, provider):
        path = path / part
        path.mkdir(mode=0o700, exist_ok=True)
        if path.is_symlink() or path.stat().st_mode & 0o077:
            raise ValueError("Private workspace required")
    if any(path.iterdir()):
        raise ValueError("Workspace is no longer empty")
    return path


class Journal:
    """Only the single storage worker touches this connection or the work dirs."""

    def __init__(self, root):
        self.root = root
        self.db = sqlite3.connect(root / "rooms.db", timeout=1)
        self.db.row_factory = sqlite3.Row
        # Bound growth including the content-free replay ledger. Never silently
        # evict an idempotency key to make room for a second copy of a turn.
        pages = MAX_DB_BYTES // self.db.execute("PRAGMA page_size").fetchone()[0]
        self.db.execute(f"PRAGMA max_page_count={pages}")
        self.write_limit = pages - RESERVE_PAGES
        self.db.executescript("""
          PRAGMA secure_delete=ON;
          CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY, title TEXT, provider TEXT, at INTEGER);
          CREATE TABLE IF NOT EXISTS sessions(room TEXT, provider TEXT, token TEXT, PRIMARY KEY(room,provider));
          CREATE UNIQUE INDEX IF NOT EXISTS owner ON sessions(provider,token);
          CREATE TABLE IF NOT EXISTS accepted(id TEXT PRIMARY KEY, digest BLOB, room TEXT);
          CREATE TABLE IF NOT EXISTS messages(seq INTEGER PRIMARY KEY, id TEXT UNIQUE, room TEXT,
            provider TEXT, text TEXT, mine INTEGER, at INTEGER, status TEXT, error TEXT);
          CREATE INDEX IF NOT EXISTS timeline ON messages(room,seq);
          CREATE UNIQUE INDEX IF NOT EXISTS running ON messages(room) WHERE status='pending';
          UPDATE messages SET status='uncertain', error='interrupted' WHERE status='pending';
        """)

    def check_capacity(self):
        # Expanding a pending record to cancelled or uncertain can split a
        # page. Keep space for each such transition, including on restart.
        # Deleted room pages are reusable even before the file shrinks.
        pages = self.db.execute("PRAGMA page_count").fetchone()[0]
        free = self.db.execute("PRAGMA freelist_count").fetchone()[0]
        if pages - free > self.write_limit:
            raise sqlite3.OperationalError("Room storage full")

    def list(self):
        return [
            dict(row, pending=bool(row["pending"]))
            for row in self.db.execute("""
            SELECT *, EXISTS(SELECT 1 FROM messages WHERE room=rooms.id AND status='pending') AS pending
            FROM rooms ORDER BY at DESC,rowid DESC""")
        ]

    def thread(self, room):
        messages, size = [], 1024
        for row in self.db.execute(
            """SELECT id,provider,text,mine,at,status,error FROM messages
                WHERE room=? ORDER BY seq DESC LIMIT ?""",
            (room, KEEP),
        ):
            msg = dict(row, mine=bool(row["mine"]))
            if not msg["error"]:
                del msg["error"]
            size += len(peer.encode(msg)) + 1
            if size > peer.MAX:
                break
            messages.append(msg)
        if not messages:
            return {"error": "unknown-room"}
        return {"messages": messages[::-1], "pending": messages[0]["status"] == "pending"}

    def enqueue(self, room, provider, mid, text, full):
        digest = hashlib.sha256(peer.encode([room, provider, text])).digest()
        db = self.db
        with db:
            seen = db.execute("SELECT digest FROM accepted WHERE id=?", (mid,)).fetchone()
            if seen:
                if seen[0] is None:
                    return "deleted"
                return "duplicate" if seen[0] == digest else "conflict"
            if (
                full
                or db.execute("SELECT 1 FROM messages WHERE room=? AND status='pending'", (room,)).fetchone()
            ):
                return "busy"
            if not db.execute("SELECT 1 FROM rooms WHERE id=?", (room,)).fetchone():
                if db.execute("SELECT count(*) FROM rooms").fetchone()[0] >= MAX_ROOMS:
                    return "room-limit"
                db.execute(
                    "INSERT INTO rooms VALUES(?,?,?,?)", (room, peer.clean(text, 64), provider, stamp())
                )
            now = stamp()
            db.execute("UPDATE rooms SET at=?,provider=? WHERE id=?", (now, provider, room))
            db.execute("INSERT INTO accepted VALUES(?,?,?)", (mid, digest, room))
            db.execute(
                """INSERT INTO messages(id,room,provider,text,mine,at,status)
                VALUES(?,?,?,?,1,?,'pending')""",
                (mid, room, provider, text, now),
            )
            self.check_capacity()
        return "new"

    def context(self, room, provider):
        row = self.db.execute(
            "SELECT token FROM sessions WHERE room=? AND provider=?", (room, provider)
        ).fetchone()
        return (row[0] if row else None, workspace(self.root, room, provider))

    def finish(self, room, provider, mid, status, error=None, answer=None, session=None):
        db = self.db
        with db:
            if not db.execute(
                """UPDATE messages SET status=?,error=?
                    WHERE room=? AND id=? AND status='pending'""",
                (status, error, room, mid),
            ).rowcount:
                return False
            now = stamp()
            if status == "done":
                # Never let an adapter bind another room's context here, or
                # reveal its answer if it returned the wrong session.
                db.execute(
                    """INSERT INTO sessions VALUES(?,?,?) ON CONFLICT(room,provider)
                      DO UPDATE SET token=excluded.token""",
                    (room, provider, session),
                )
                db.execute(
                    """INSERT INTO messages(id,room,provider,text,mine,at,status)
                    VALUES(?,?,?,?,0,?,'done')""",
                    (peer.tag(), room, provider, answer, now),
                )
            db.execute("UPDATE rooms SET at=? WHERE id=?", (now, room))
            db.execute(
                """DELETE FROM messages WHERE room=? AND seq < (
                SELECT seq FROM messages WHERE room=? ORDER BY seq DESC LIMIT 1 OFFSET ?)""",
                (room, room, KEEP - 1),
            )
            if status == "done":
                self.check_capacity()
        return True

    def delete(self, room):
        with self.db:
            self.db.execute("UPDATE accepted SET digest=NULL, room=NULL WHERE room=?", (room,))
            for table in ("messages", "sessions"):
                self.db.execute(f"DELETE FROM {table} WHERE room=?", (room,))
            self.db.execute("DELETE FROM rooms WHERE id=?", (room,))
        # Only remove this room inside this host. Never follow a replaced parent.
        rooms = self.root / "rooms"
        if not rooms.is_symlink() and (rooms / room).exists():
            shutil.rmtree(rooms / room)


class Host(peer.Peer):
    def __init__(self, ref, runtime):
        owner_config(ref)
        super().__init__(ref)
        self.runtime = runtime
        self.storage = ThreadPoolExecutor(max_workers=1, thread_name_prefix="rooms")
        self.mutations = asyncio.Lock()
        self.slots = asyncio.Semaphore(PARALLEL)
        self.requests = set()
        self.running = {}
        self.updates = asyncio.Event()
        self.discovering = asyncio.Lock()
        self.checked = float("-inf")

    async def io(self, fn, *args):
        return await asyncio.get_running_loop().run_in_executor(self.storage, fn, *args)

    async def catalog(self, refresh=False):
        async with self.discovering:
            if time.monotonic() - self.checked >= (5 if refresh else 60):
                records = {}
                try:
                    async with asyncio.timeout(8):
                        discovered = await self.runtime.discover()
                    for row in discovered:
                        key, status = row["id"], row["status"]
                        if key in PROVIDERS and status in STATES:
                            records[key] = dict(
                                id=key, status=status, reason=slug(row.get("reason") or status)
                            )
                except Exception:
                    records = {}
                self.providers = [
                    records.get(k, dict(id=k, status="unavailable", reason="unavailable")) for k in PROVIDERS
                ]
                self.checked = time.monotonic()
            return self.providers

    async def turn(self, room, provider, mid, text):
        status, error, answer, session = "failed", "unavailable", None, None
        try:
            async with self.slots:
                if self.stop.is_set():
                    return
                entry = next(row for row in await self.catalog() if row["id"] == provider)
                if entry["status"] != "ready":
                    error = entry["reason"]
                else:
                    token, cwd = await self.io(self.journal.context, room, provider)
                    if self.stop.is_set() or asyncio.current_task().cancelling():
                        return
                    # Only the local runtime adapter can select a program or resume
                    # a provider session. The phone supplies the current turn alone.
                    status, error = "uncertain", "interrupted"
                    answer, session = await self.runtime.respond(provider, token, text, cwd)
                    if (
                        isinstance(answer, str)
                        and answer.strip()
                        and len(peer.encode(answer)) < peer.MAX // 2
                        and isinstance(session, str)
                        and 0 < len(session) <= 4096
                    ):
                        status, error = "done", None
        except self.runtime.RuntimeBlocked as exc:
            error = slug(exc.reason)
            status = "uncertain" if error == "uncertain" else "failed"
            self.checked = float("-inf")
        except asyncio.CancelledError:
            # cancel() owns the durable transition, including cancellation before
            # this coroutine got its first time slice.
            raise
        except Exception:
            pass  # No provider diagnostics, terminal output or paths on the wire.
        try:
            await self.io(self.journal.finish, room, provider, mid, status, error, answer, session)
        except sqlite3.Error as exc:
            reason = "session-conflict" if isinstance(exc, sqlite3.IntegrityError) else "storage"
            await self.io(self.journal.finish, room, provider, mid, "uncertain", reason)
        self.updates.set()

    async def cancel(self, room, mid):
        current = self.running.get(room)
        if not current or current[2] != mid:
            return False
        task, provider, _ = current
        task.cancel()

        async def finish():
            await asyncio.gather(task, return_exceptions=True)
            return await self.io(self.journal.finish, room, provider, mid, "cancelled")

        # Shutdown also cancels the request waiting for this turn. Never let
        # its cancellation propagate into the adapter's cleanup a second time.
        return await finish_cleanup(finish())

    async def request(self, m):
        if self.stop.is_set() or "claim" in self.cfg or self.cfg.get("revoked"):
            return {"error": "offline"}
        if set(m) != {"kind", "id", "op", "params", "confirmed"} or m["kind"] != "feed" or not valid(m["id"]):
            return {"error": "invalid"}
        op, args = m.get("op"), m.get("params")
        if not isinstance(args, dict) or m.get("confirmed", False) is not (
            op in ("send", "cancel", "delete")
        ):
            return {"error": "invalid"}
        if op == "state" and (not args or set(args) == {"refresh"} and args["refresh"] is True):
            return dict(providers=await self.catalog(bool(args)), rooms=await self.io(self.journal.list))
        room = args.get("room")
        if not valid(room):
            return {"error": "invalid"}
        if op == "thread" and set(args) == {"room"}:
            return await self.io(self.journal.thread, room)
        async with self.mutations:
            if self.stop.is_set() or self.cfg.get("revoked"):
                return {"error": "offline"}
            if op == "cancel" and set(args) == {"room", "id"} and valid(args["id"]):
                if not await self.cancel(room, args["id"]):
                    return {"error": "stale"}
                self.updates.set()
                return {"ok": True}
            if op == "delete" and set(args) == {"room"}:
                if room in self.running:
                    return {"error": "busy"}
                await self.io(self.journal.delete, room)
                self.updates.set()
                return {"ok": True}
            if op != "send" or set(args) != {"room", "provider", "id", "text"}:
                return {"error": "invalid"}
            mid, provider, text = args["id"], args["provider"], args["text"]
            if (
                not valid(mid)
                or provider not in PROVIDERS
                or not isinstance(text, str)
                or not text.strip()
                or len(text) > 12000
                or "\0" in text
            ):
                return {"error": "invalid"}
            try:
                result = await self.io(
                    self.journal.enqueue, room, provider, mid, text, len(self.running) >= MAX_PENDING
                )
            except sqlite3.Error:
                return {"error": "storage"}
            if result == "new":
                if self.stop.is_set():
                    return {"error": "offline"}
                task = asyncio.create_task(self.turn(room, provider, mid, text))
                self.running[room] = task, provider, mid

                def finished(t):
                    if self.running.get(room, (None,))[0] is t:
                        del self.running[room]
                    if not t.cancelled() and t.exception():
                        self.stop.set()

                task.add_done_callback(finished)
                self.updates.set()
            return {"accepted": True} if result in ("new", "duplicate") else {"error": result}

    async def watch_feed(self):
        while not self.stop.is_set():
            await self.updates.wait()
            self.updates.clear()
            try:
                await self.write({"kind": "changed"})
            except Exception:
                # A fresh connection will reload the durable snapshot.
                return

    async def feed(self, m):
        # Don't stall pings, foreground changes or cancellation behind discovery.
        mid, sender = m.get("id"), self.sender
        if not valid(mid) or len(self.requests) >= 8 or len(peer.encode(m)) > 100000:
            raise ValueError("Bad frame or too many requests")

        async def respond():
            try:
                result = await self.request(m)
                packet = peer.frame(dict(kind="result", id=mid, response=result))
            except Exception:
                packet = peer.frame(dict(kind="result", id=mid, response={"error": "unavailable"}))
            async with self.serial:
                if self.sender is sender and self.online:
                    with contextlib.suppress(Exception):
                        await asyncio.wait_for(sender.write_all(packet), 12)

        task = asyncio.create_task(respond())
        self.requests.add(task)
        task.add_done_callback(self.requests.discard)

    async def stop_workers(self):
        # Don't wait for transport shutdown before interrupting local providers.
        await self.stop.wait()
        jobs = [*self.requests, *(t for t, _, _ in self.running.values())]
        for task in jobs:
            if not task.cancelling():
                task.cancel()
        await asyncio.gather(*jobs, return_exceptions=True)

    async def run(self):
        try:
            self.journal = await self.io(Journal, self.dir)
            cleanup = asyncio.create_task(self.stop_workers())
            try:
                await super().run()
            finally:
                self.stop.set()
                try:
                    await finish_cleanup(cleanup)
                finally:
                    await self.io(self.journal.db.close)
        finally:
            self.db.close()
            self.storage.shutdown()


def pairing(code):
    address, claim = peer.unseal(code)
    return dict(
        peer=address,
        claim=claim,
        secret=secrets.token_hex(32),
        scope="assistants",
        via="provider",
        name="AI providers",
        harness="Genie",
        greeting="",
        helloId=peer.tag(),
        includedOnly=True,
    )


async def pairing_config(runtime):
    if not foreground_terminal():
        sys.exit("Pair from a foreground terminal on your own computer.")
    # Abort on terminals without a non-echoing prompt.
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        consent = getpass.getpass(
            "Use included subscription usage only. Confirm you disabled auto-reload, paid top-ups "
            "and overage on all connected accounts and will stop the host before changing billing. "
            "Type yes to confirm (hidden): "
        )
        if consent.strip().lower() != "yes":
            sys.exit("Pairing cancelled.")
        try:
            owner = await asyncio.wait_for(runtime.adapter("codex").identity(), 8)
        except Exception:
            owner = None
        if not isinstance(owner, str) or not re.fullmatch("[0-9a-f]{64}", owner):
            owner = None
            google_only = getpass.getpass(
                "Codex unavailable. To enable it later, you will need to pair again. "
                "Type yes to continue with Antigravity only, or press Enter to cancel (hidden): "
            )
            if google_only.strip().lower() != "yes":
                sys.exit("Pairing cancelled.")
        cfg = pairing(getpass.getpass("Provider invitation (hidden): ").strip())
        if owner:
            cfg["codexOwner"] = owner
        return cfg


def channel(ref):
    if ref is None:
        options = [
            p.parent.name
            for p in peer.HOME.glob("*/peer.json")
            if re.fullmatch("[a-f0-9]{12}", p.parent.name)
        ]
        if len(options) != 1:
            raise ValueError("Select a channel")
        ref = options[0]
    path = peer.folder(ref)
    if path.is_symlink() or peer.load(path / "peer.json").get("scope") != "assistants":
        raise ValueError("Unknown host")
    return ref


@contextlib.contextmanager
def exclusive(ref, wait=False):
    import fcntl

    with (peer.folder(ref) / "worker.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | (0 if wait else fcntl.LOCK_NB))
        yield


def foreground_terminal():
    try:
        return sys.stdin.isatty() and os.tcgetpgrp(sys.stdin.fileno()) == os.getpgrp()
    except (AttributeError, OSError, ValueError):
        return False


async def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument(
        "action", choices=("pair", "run", "doctor", "status", "stop", "revoke", "autostart", "_run")
    )
    parser.add_argument("channel", nargs="?")
    parser.add_argument(
        "--antigravity",
        action="store_true",
        help="only with run in a foreground terminal, enable Google sign-in",
    )
    login_action = parser.add_mutually_exclusive_group()
    for mode in ("enable", "disable", "status"):
        login_action.add_argument(
            "--" + mode,
            action="store_const",
            const=mode,
            dest="login_action",
            help="only with autostart, for this macOS user",
        )
    args = parser.parse_intermixed_args()
    if bool(args.login_action) != (args.action == "autostart"):
        parser.error("Use autostart with --enable, --disable or --status.")
    if args.antigravity and (args.action != "run" or not foreground_terminal()):
        parser.error("--antigravity requires run in a foreground terminal.")
    if args.action in {"doctor", "pair", "run", "_run"}:
        import genie_runtimes as runtime
    if args.action in {"pair", "doctor"}:
        if args.channel is not None:
            raise ValueError("No arguments")
        transport = await peer.doctor_transport()
        if args.action == "doctor":
            choices = await runtime.discover()
            return dict(transport=transport, providers=choices)
        if not transport["ready"]:
            return dict(paired=False, transport=transport)
        return await peer.start_pair(await pairing_config(runtime))
    login = args.action == "_run" and bool(os.getenv("GENIE_CHAT_LOGIN"))
    if login and not peer.login_allowed(args.channel):
        return None
    if login and sys.platform == "darwin":
        # launchd only retains the CLI's directory. Homebrew's Node may
        # live elsewhere when the official Codex launcher uses env node.
        os.environ["PATH"] = os.environ.get("PATH", os.defpath) + ":/opt/homebrew/bin:/usr/local/bin"
    ref = channel(args.channel)
    root = peer.folder(ref)
    if args.action == "autostart" and args.login_action != "disable":
        if args.login_action == "enable":
            with exclusive(ref):
                return peer.login_service(ref, "enable")
        return peer.login_service(ref, "status")
    if args.action in {"run", "_run"}:
        with exclusive(ref, wait=login):
            if login and not peer.login_allowed(ref):
                return None
            cfg = owner_config(ref)
            runtime.adapter("codex").bind(cfg.get("codexOwner"))
            async with contextlib.AsyncExitStack() as stack:
                loop = asyncio.get_running_loop()
                loop.add_signal_handler(signal.SIGTERM, asyncio.current_task().cancel)
                stack.callback(loop.remove_signal_handler, signal.SIGTERM)
                if args.antigravity:
                    if "claim" in cfg:
                        parser.error("Pair this phone first.")
                    try:
                        await stack.enter_async_context(runtime.adapter("antigravity").connected())
                    except runtime.RuntimeBlocked as exc:
                        sys.exit("Antigravity unavailable (" + slug(exc.reason) + ").")
                host = Host(ref, runtime)
                loop.add_signal_handler(signal.SIGTERM, host.stop.set)
                try:
                    await host.run()
                finally:
                    if host.cfg.get("revoked"):
                        shutil.rmtree(root, ignore_errors=True)
        return None
    if args.action == "status":
        try:
            state = await asyncio.wait_for(peer.client(ref, "status"), 4)
        except (OSError, asyncio.IncompleteReadError):
            state = dict(online=False, phase="stopped", paired="claim" not in peer.load(root / "peer.json"))
        return {k: state[k] for k in ("phase", "online", "paired")}
    if args.action == "autostart":
        current = peer.login_service(ref, "status")
        if not current["enabled"]:
            return current
    with contextlib.suppress(OSError, asyncio.IncompleteReadError):
        await asyncio.wait_for(peer.client(ref, "stop"), 4)
    # Respect the worker's exclusive lock through subprocess cleanup. Never
    # remove a live DB if the control channel is unavailable.
    for _ in range(120):
        if not root.exists():
            break
        try:
            with exclusive(ref):
                service = peer.login_service(ref, "disable")
                if args.action == "autostart":
                    return service
                if args.action == "revoke":
                    shutil.rmtree(root)
                break
        except BlockingIOError:
            await asyncio.sleep(0.05)
    else:
        raise ValueError("Host still busy")
    return {"revoked" if args.action == "revoke" else "stopped": True}


if __name__ == "__main__":
    try:
        result = asyncio.run(main())
        if result is not None:
            print(peer.encode(result).decode())
    except (KeyboardInterrupt, asyncio.CancelledError):
        pass
    except peer.StartupError as exc:
        sys.exit(str(exc))
    except BlockingIOError:
        sys.exit("Host is already running.")
    except Exception:
        sys.exit("Provider host unavailable. Use doctor, check the channel or pair with a fresh invitation.")
