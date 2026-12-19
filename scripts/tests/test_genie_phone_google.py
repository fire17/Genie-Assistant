"""Synthetic personal subscription, Termux bootstrap and real loopback sockets."""

import asyncio
import base64
import hashlib
import hmac
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SCRIPTS = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("phone_google", SCRIPTS / "phone-google.py")
google = importlib.util.module_from_spec(spec)
spec.loader.exec_module(google)
sys.path.insert(0, str(SCRIPTS / "tests"))
from test_genie_antigravity import FAKE


class Bootstrap(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()

    def test_files_pinned_and_terminal_required(self):
        script = SCRIPTS / "phone-google.sh"
        subprocess.run(["bash", "-n", str(script)], check=True)
        dialogs = (SCRIPTS.parent / "android/app/PhoneProviderDialogs.java").read_text()
        self.assertIn(hashlib.sha256(script.read_bytes()).hexdigest(), dialogs)
        self.assertIn("https://raw.githubusercontent.com/fire17/Genie-Assistant/main/scripts/phone-google.sh", dialogs)
        pins = dict(re.findall(r"^download (\S+) ([a-f0-9]{64})$", script.read_text(), re.MULTILINE))
        self.assertEqual(set(pins), {"phone-google.py", "genie_runtimes/__init__.py",
                                     "genie_runtimes/antigravity.py", "genie_runtimes/base.py"})
        for name, digest in pins.items():
            self.assertEqual(digest, hashlib.sha256((SCRIPTS / name).read_bytes()).hexdigest())
        blocked = subprocess.run([sys.executable, "-I", "-S", "-B", str(SCRIPTS / "phone-google.py")],
                                 input=b"yes\n", capture_output=True, env={"HOME": str(self.root)})
        self.assertNotEqual(blocked.returncode, 0)
        self.assertIn(b"terminal", blocked.stderr)
        self.assertFalse(list(self.root.iterdir()))

    def test_official_update_check_on_resume_and_binary_repair(self):
        release = {"version": "1.6.1", "sha512": "1" * 128,
                   "url": "https://storage.googleapis.com/antigravity-public/antigravity-cli/"
                          "1.6.1-100/android-arm/cli_android_arm64.tar.gz"}
        visits = []

        def fake(url, env):
            visits.append(url)
            if url == google.MANIFEST:
                return json.dumps(release).encode()
            self.assertEqual(url, google.INSTALLER)
            return ('set -eu\n[ "$1" = "--dir" ] && [ "$2" = "$HOME" ] || exit 1\n'
                    'printf "#!/bin/sh\\necho ' + release["version"] + '\\n" > agy\nchmod 700 agy\n').encode()

        env = {"HOME": str(self.root), "PATH": "/usr/bin:/bin"}
        with patch.object(google, "fetch", fake), patch("builtins.print"):
            binary = google.install(self.root, env)
            self.assertEqual(binary, self.root / "bin/agy")
            visits.clear()
            self.assertEqual(google.install(self.root, env), binary)
            self.assertEqual(visits, [google.MANIFEST])
            binary.write_text("stale")
            google.install(self.root, env)
            self.assertIn("1.6.1", binary.read_text())
            release.update(version="1.6.2", sha512="2" * 128)
            google.install(self.root, env)
            self.assertIn("1.6.2", binary.read_text())
            release["url"] = "https://example.invalid/test"
            with self.assertRaisesRegex(google.RuntimeBlocked, "release"):
                google.install(self.root, env)
            with patch.object(google, "fetch", side_effect=OSError):
                with self.assertRaises(OSError):
                    google.install(self.root, env)

    def test_google_alone_reads_login_and_settings_fail_closed(self):
        exe = self.root / "agy"
        exe.touch(mode=0o700)
        env = {"HOME": str(self.root), "PATH": str(self.root), "GOOGLE_API_KEY": "unused",
               "GEMINI_API_KEY": "unused", "AGY_ADC_AUTH": "unused"}
        with patch.dict(os.environ, env), patch("builtins.print"), patch.object(subprocess, "run") as cli:
            cli.side_effect = [subprocess.CompletedProcess([], status) for status in (1, 0, 0)]
            google.login(exe)
            google.login(exe)
            self.assertEqual([call.args[0][1:3] for call in cli.call_args_list],
                             [["login", "--status"], ["acp", "--login"], ["login", "--status"]])
            self.assertNotIn("stdin", cli.call_args_list[1].kwargs)
            for call in cli.call_args_list:
                self.assertFalse(any(k.startswith(("GOOGLE_", "GEMINI_", "AGY_")) for k in call.kwargs["env"]))
            settings = self.root / ".genie-antigravity/.gemini/antigravity-cli/settings.json"
            self.assertEqual(json.loads(settings.read_text()),
                             {"toolPermission": "strict", "agentMode": "", "useG1Credits": False})
            settings.write_text('{"toolPermission":"strict","useG1Credits":true}')
            with self.assertRaisesRegex(google.RuntimeBlocked, "credits"):
                google.login(exe)
            self.assertEqual(cli.call_count, 3)


class Loopback(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.work = self.root / "work"
        self.work.mkdir()
        self.case = self.root / "case"
        self.case.write_text("ok")
        exe = self.root / "agy"
        body = FAKE.replace('pathlib.Path(params["cwd"]) == root / "room"',
                            'pathlib.Path(params["cwd"]).parent == root / "work"')
        exe.write_text("#!" + sys.executable + "\n" + body)
        exe.chmod(0o700)
        self.enterContext(patch.dict(os.environ, {"HOME": str(self.root), "PATH": str(self.root)}))
        await self.enterAsyncContext(google.ag.connected())
        self.phone = google.Phone(google.ag._active.login, self.work)
        self.server = await self.enterAsyncContext(await asyncio.start_server(
            self.phone.handle, "127.0.0.1", 0, limit=google.MAX_FRAME, reuse_address=False))
        self.address = self.server.sockets[0].getsockname()

    def tag(self, value):
        return hmac.new(self.phone.key, value.encode("ascii"), hashlib.sha256).hexdigest()

    async def request(self, packet, attack=None):
        reader, writer = await asyncio.open_connection(*self.address)
        try:
            nonce = "a" * 64
            writer.write(json.dumps({"nonce": nonce}).encode() + b"\n")
            hello = json.loads(await reader.readline())
            self.assertRegex(hello["nonce"], r"^[a-f0-9]{64}$")
            context = nonce + ":" + hello["nonce"]
            self.assertEqual(hello["mac"], self.tag("server:" + context))
            data = base64.b64encode(json.dumps(packet, ensure_ascii=False).encode()).decode()
            frame = {"data": data, "mac": self.tag("request:" + context + ":" + data)}
            if attack == "replay":
                frame = self.old_frame
            if attack == "tamper":
                frame["data"] += "x"
            if attack == "reflect":
                frame["mac"] = hello["mac"]
            self.old_frame = frame
            writer.write(json.dumps(frame).encode() + b"\n")
            response = await asyncio.wait_for(reader.readline(), 5)
            if attack:
                self.assertEqual(response, b"")
                return
            signed = json.loads(response)
            self.assertEqual(signed["mac"], self.tag("response:" + context + ":" + signed["data"]))
            self.assertEqual(await reader.read(), b"")
            return json.loads(base64.b64decode(signed["data"]))
        finally:
            writer.close()
            await writer.wait_closed()

    async def probe(self):
        self.assertEqual(await self.request({"op": "probe"}), {"ok": True, "owner": self.phone.owner})

    def turn(self, **overrides):
        return {"op": "send", "text": "hello שלום", "session": "", "id": secrets.token_hex(16), **overrides}

    def sent(self):
        return (self.root / "wire").read_text().count('"method": "session/prompt"')

    async def test_foreground_pair_once_close_on_exit(self):
        ready = asyncio.Event()
        codes = 0

        def terminal(message, **kwargs):
            nonlocal codes
            if message.startswith("GGA1-"):
                codes += 1
                _, port, key = message.split("-")
                self.assertTrue(hmac.compare_digest(bytes.fromhex(key), self.phone.key))
                self.address = ("127.0.0.1", int(port))
                ready.set()

        with patch("builtins.print", terminal):
            server = asyncio.create_task(self.phone.run(google.ag._active.proc))
            await asyncio.wait_for(ready.wait(), 2)
            await self.probe()
            await self.probe()
            self.assertEqual(codes, 1)
            self.case.write_text("lost")
            self.assertEqual(await self.request(self.turn()), {"error": "uncertain"})
            with self.assertRaisesRegex(google.RuntimeBlocked, "unavailable"):
                await asyncio.wait_for(server, 5)
        self.assertFalse(self.phone.clients)
        with self.assertRaises(OSError):
            await asyncio.open_connection(*self.address)

    async def test_loopback_probe_and_replay_resistance(self):
        self.assertEqual(self.address[0], "127.0.0.1")
        self.assertEqual(await self.request(self.turn()), {"error": "invalid"})
        await self.probe()
        for attack in ("replay", "tamper", "reflect"):
            await self.request(self.turn(), attack)
        self.assertEqual(self.sent(), 0)
        await self.probe()

    async def test_real_acp_transcript_resumes_and_never_repeats(self):
        await self.probe()
        packet = self.turn()
        response = await self.request(packet)
        token = response["session"]
        self.assertRegex(token, r"^[0-9a-f]{32}$")
        self.assertEqual(response, {"ok": True, "session": token, "text": "Test reply"})
        self.assertEqual(await self.request(self.turn(session=token)), response)
        self.assertEqual(await self.request(packet), {"error": "uncertain"})
        self.assertEqual(await self.request(self.turn(session="d" * 32)), {"error": "resume"})
        self.assertEqual(self.sent(), 2)
        self.assertEqual(len(list(self.work.iterdir())), 1)

    async def test_cross_session_collision_hidden(self):
        await self.probe()
        await self.request(self.turn())
        # Synthetic agent returns the same ACP id for a second new session.
        self.assertEqual(await self.request(self.turn()), {"error": "uncertain"})

    async def test_no_overages_commands_or_unknown_fields(self):
        await self.probe()
        for packet in (self.turn(text="/credits"), self.turn(text="!run"), self.turn(text="x" * 12001),
                       self.turn(text=""), self.turn(command="anything"), self.turn(session=None)):
            self.assertIn("error", await self.request(packet))
        self.case.write_text("credits")
        self.assertEqual(await self.request(self.turn()), {"error": "credits"})
        self.assertEqual(self.sent(), 0)

    async def test_only_matching_turn_cancelled(self):
        await self.probe()
        self.case.write_text("ack")
        packet = self.turn()
        pending = asyncio.create_task(self.request(packet))
        async with asyncio.timeout(3):
            while not self.sent():
                await asyncio.sleep(.01)
        later = self.turn()
        self.assertEqual(await self.request({"op": "cancel", "id": later["id"]}), {"ok": True})
        self.assertEqual(await self.request(self.turn()), {"error": "busy"})
        self.assertFalse(pending.done())
        self.assertEqual(await self.request({"op": "cancel", "id": packet["id"]}), {"ok": True})
        self.assertEqual(await pending, {"error": "cancelled"})
        self.assertEqual(await self.request(later), {"error": "uncertain"})
        self.assertEqual(self.sent(), 1)
        await self.probe()


if __name__ == "__main__":
    unittest.main()
