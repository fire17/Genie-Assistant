"""One personal Antigravity ACP process in a foreground Termux terminal."""

import asyncio
import base64
import fcntl
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile

# The bootstrap uses isolated mode. Import only the adjacent verified adapters.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from genie_runtimes import antigravity as ag
from genie_runtimes.base import RuntimeBlocked

MANIFEST = "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/android_arm64.json"
INSTALLER = "https://antigravity.google/cli/install.sh"
MAX_FRAME = 1 << 20
ID = re.compile("[0-9a-f]{32}")
HEX = re.compile("[0-9a-f]{64}")


def fetch(url, env):
    return subprocess.check_output(
        ["curl", "-qfsSL", "--proto", "=https", "--proto-redir", "=https",
         "--max-time", "30", "--max-filesize", "131072", url],
        env=env, stdin=subprocess.DEVNULL,
    )


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha512").hexdigest()


def install(root, env):
    """Google verifies the archive SHA-512. Cache only that verified install."""
    manifest = json.loads(fetch(MANIFEST, env))
    version, checksum = manifest["version"], manifest["sha512"]
    if (not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version)
            or not re.fullmatch("[a-f0-9]{128}", checksum)
            or not manifest["url"].startswith("https://storage.googleapis.com/antigravity-public/antigravity-cli/")
            or not manifest["url"].endswith("/android-arm/cli_android_arm64.tar.gz")):
        raise RuntimeBlocked("release")
    target = root / "bin"
    target.mkdir(mode=0o700, exist_ok=True)
    binary, receipt = target / "agy", target / "release.json"
    if target.is_symlink() or binary.is_symlink() or receipt.is_symlink():
        raise RuntimeBlocked("unsafe")
    saved = ag._json(receipt)
    if (saved.get("version") == version and saved.get("archive") == checksum
            and binary.is_file() and saved.get("binary") == digest(binary)):
        return binary

    # Use a fresh staging HOME and destination. The official installer skips
    # existing files and otherwise configures an interactive shell on install.
    print(f"Installing Antigravity {version} from Google…", flush=True)
    with tempfile.TemporaryDirectory(dir=root) as temp:
        stage = Path(temp)
        setup = stage / "install.sh"
        setup.write_bytes(fetch(INSTALLER, env))
        options = dict(cwd=stage, env=dict(env, HOME=temp), stdin=subprocess.DEVNULL)
        subprocess.run(["bash", str(setup), "--dir", temp], check=True, **options)
        official = stage / "agy"
        if (official.is_symlink() or not official.is_file()
                or subprocess.check_output([str(official), "--version"], **options).decode().strip() != version
                or json.loads(fetch(MANIFEST, env)) != manifest):
            raise RuntimeBlocked("release")
        record = {"version": version, "archive": checksum, "binary": digest(official)}
        (stage / "receipt").write_text(json.dumps(record))
        official.replace(binary)
        (stage / "receipt").replace(receipt)
    return binary


def login(binary):
    """Google reads any pasted authorization code directly from the terminal."""
    executable, env, home = ag._paths()
    if Path(executable) != binary:
        raise RuntimeBlocked("unsafe")
    if not home.exists() and not home.is_symlink():
        ag._seed(home)
    ag._check(home)
    with tempfile.TemporaryDirectory() as temp:
        status = subprocess.run([executable, "login", "--status"], cwd=temp, env=env,
                                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, timeout=30)
        if status.returncode == 1:
            print("Use your personal Pro or Ultra plan. Paste Google's code only into its prompt here.")
            ag._check(home)
            status = subprocess.run([executable, "acp", "--login", "--disable-telemetry",
                                     "--log-file", os.devnull], cwd=temp, env=env)
        if status.returncode:
            raise RuntimeBlocked("signin")
    ag._check(home)


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


async def read(reader, limit=MAX_FRAME):
    line = await reader.readline()
    if not line.endswith(b"\n") or len(line) > limit:
        raise ValueError
    obj = json.loads(line.decode())
    if not isinstance(obj, dict):
        raise ValueError
    return obj


async def write(writer, obj):
    line = encode(obj) + b"\n"
    if len(line) > MAX_FRAME:
        raise ValueError
    writer.write(line)
    await writer.drain()


class Phone:
    """One account, one live prompt and one new challenge per TCP connection."""

    def __init__(self, owner, root):
        self.owner, self.root = owner, root
        self.key = secrets.token_bytes(32)
        self.paired = asyncio.Event()
        self.sessions = {}
        self.used = set()
        self.pending = None
        self.clients = set()

    def mac(self, value):
        return hmac.digest(self.key, value.encode("ascii"), "sha256").hex()

    async def handle(self, reader, writer):
        if len(self.clients) >= 8:
            writer.close()
            return
        current = asyncio.current_task()
        self.clients.add(current)
        try:
            async with asyncio.timeout(5):
                hello = await read(reader, 256)
                if hello.keys() != {"nonce"} or not HEX.fullmatch(hello["nonce"]):
                    return
                server = secrets.token_hex(32)
                context = hello["nonce"] + ":" + server
                await write(writer, {"nonce": server, "mac": self.mac("server:" + context)})
                frame = await read(reader)
                if frame.keys() != {"data", "mac"} or not HEX.fullmatch(frame["mac"]):
                    return
                expected = self.mac("request:" + context + ":" + frame["data"])
                if not hmac.compare_digest(frame["mac"], expected):
                    return
                packet = json.loads(base64.b64decode(frame["data"], validate=True).decode())
            response = await self.dispatch(packet)
            data = base64.b64encode(encode(response)).decode()
            async with asyncio.timeout(5):
                await write(writer, {"data": data, "mac": self.mac("response:" + context + ":" + data)})
        except (TimeoutError, OSError, KeyError, TypeError, ValueError, RecursionError):
            pass  # No diagnostics for untrusted input or disconnected clients.
        finally:
            writer.close()
            self.clients.discard(current)

    async def dispatch(self, packet):
        if not isinstance(packet, dict) or not all(isinstance(v, str) for v in packet.values()):
            return {"error": "invalid"}
        if packet == {"op": "probe"}:
            status = await ag.probe()
            if status["status"] != "ready":
                return {"error": status["reason"]}
            self.paired.set()
            return {"ok": True, "owner": self.owner}
        mid = packet.get("id", "")
        if not self.paired.is_set() or not ID.fullmatch(mid):
            return {"error": "invalid"}
        if packet == {"op": "cancel", "id": mid}:
            if self.pending and self.pending[0] == mid:
                task = self.pending[1]
                if task.done():
                    return {"error": "uncertain"}
                if not task.cancelling():
                    task.cancel()
                return {"ok": True}
            # Stop can reach us before send on another socket.
            if mid not in self.used and len(self.used) < 4096:
                self.used.add(mid)
                return {"ok": True}
            return {"error": "uncertain"}
        if packet.keys() != {"op", "id", "text", "session"} or packet["op"] != "send":
            return {"error": "invalid"}
        text, token = packet["text"], packet["session"]
        if not text.strip() or len(text) > 12000 or re.search(r"[\ud800-\udfff]", text):
            return {"error": "invalid"}
        if mid in self.used:
            return {"error": "uncertain"}
        if len(self.used) >= 4096 or (not token and len(self.sessions) >= 256):
            return {"error": "limit"}
        if self.pending:
            return {"error": "busy"}
        if token and token not in self.sessions:
            return {"error": "resume"}
        self.used.add(mid)
        address = token or secrets.token_hex(16)
        workspace = self.root / address
        previous = self.sessions.get(address)
        try:
            if not previous:
                workspace.mkdir(mode=0o700)
            task = asyncio.create_task(ag.respond(previous, text, workspace))
            self.pending = mid, task
            answer, sid = await asyncio.wait_for(task, 180)
            if (previous and sid != previous) or (not previous and sid in self.sessions.values()):
                return {"error": "uncertain"}
            self.sessions[address] = sid
            return {"ok": True, "text": answer, "session": address}
        except asyncio.CancelledError:
            if asyncio.current_task().cancelling():
                raise
            return {"error": "cancelled"}
        except RuntimeBlocked as exc:
            return {"error": exc.reason}
        except Exception:
            return {"error": "uncertain"}
        finally:
            self.pending = None

    async def run(self, proc):
        server = await asyncio.start_server(self.handle, "127.0.0.1", 0, limit=MAX_FRAME,
                                            backlog=8, reuse_address=False)
        paired = asyncio.create_task(self.paired.wait())
        exited = asyncio.create_task(proc.wait())
        try:
            port = server.sockets[0].getsockname()[1]
            # Alternate screen avoids leaving the pairing key in scrollback.
            try:
                print("\033[?1049h\033[2J\033[HCopy this private code into Genie within five minutes.")
                print(f"GGA1-{port}-{self.key.hex()}", flush=True)
                done, _ = await asyncio.wait((paired, exited), timeout=300, return_when=asyncio.FIRST_COMPLETED)
                if exited in done:
                    raise RuntimeBlocked("unavailable")
                if paired not in done:
                    raise TimeoutError
            finally:
                print("\033[2J\033[H\033[?1049l", end="", flush=True)
            print("Connected. Leave Termux running. Press Ctrl+C to disconnect.", flush=True)
            await exited
            server.close()
            # Give a failed ACP request time to return its signed error.
            if self.clients:
                await asyncio.wait(self.clients, timeout=3)
            raise RuntimeBlocked("unavailable")
        finally:
            server.close()
            pending = [paired, exited, *self.clients]
            for task in pending:
                task.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
            await server.wait_closed()


async def serve():
    with tempfile.TemporaryDirectory() as temp:
        async with ag.connected():
            await Phone(ag._active.login, Path(temp)).run(ag._active.proc)


def main():
    if not (sys.stdin.isatty() and sys.stdout.isatty() and sys.stderr.isatty()):
        raise RuntimeBlocked("terminal")
    print("Use only your personal Google AI Pro or Ultra subscription on this phone.")
    print("Turn off AI credit overages, automatic top-ups and pay-as-you-go first.")
    if input("Type yes to confirm and start Google sign-in, or press Enter to cancel. ").strip() != "yes":
        return
    os.umask(0o077)
    root = Path.home() / ".genie-phone-google"
    root.mkdir(mode=0o700, exist_ok=True)
    if root.is_symlink() or root.stat().st_mode & 0o077:
        raise RuntimeBlocked("unsafe")
    with os.fdopen(os.open(root / "lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600), "r+") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeBlocked("busy") from None
        path = str(Path(sys.executable).parent) + ":/system/bin"
        with tempfile.TemporaryDirectory(dir=root) as temp:
            env = dict(HOME=str(root), PATH=path, TMPDIR=temp, LANG="C.UTF-8")
            binary = install(root, env)
            os.environ.clear()
            os.environ.update(env, PATH=str(binary.parent) + ":" + path)
            tempfile.tempdir = temp
            login(binary)
            asyncio.run(serve())


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        sys.exit("Disconnected.")
    except RuntimeBlocked as error:
        sys.exit(f"Google unavailable ({error.reason}).")
    except TimeoutError:
        sys.exit("Timed out. Start again to get a new code.")
    except Exception:
        sys.exit("Could not start Google. Check Termux, storage, network and sign-in.")
