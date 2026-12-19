"""JVM client ↔ loopback Termux helper ↔ synthetic ACP, no Google account."""

import asyncio
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent / "scripts/tests"))
from test_genie_phone_google import Loopback

JAVA = shutil.which("java")


class Client(Loopback):
    async def test_native(self):
        proc = await asyncio.create_subprocess_exec(
            JAVA, "-cp", cp, "io.akeyo.genie.qa.PhoneGoogleTest",
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
        )
        try:
            async with asyncio.timeout(20):
                proc.stdin.write(f"GGA1-{self.address[1]}-{self.phone.key.hex()}\n".encode())
                self.assertEqual(await proc.stdout.readline(), b"ready\n")
                packets = [json.loads(line) for line in (self.root / "wire").read_text().splitlines()]
                prompts = [p["params"]["prompt"][0]["text"] for p in packets if p.get("method") == "session/prompt"]
                self.assertEqual(prompts, ["שלום • test / \n 😀", "follow up"])
                self.case.write_text("ack")
                proc.stdin.write(b"wait\n")
                while self.sent() < 3 and proc.returncode is None:
                    await asyncio.sleep(.01)
                proc.stdin.write(b"stop\n")
                self.assertEqual(await proc.stdout.readline(), b"reconnected\n")
                signed = self.phone.mac

                def forged_once(value):
                    self.phone.mac = signed
                    tag = signed(value)
                    return ("0" if tag[0] != "0" else "1") + tag[1:]

                self.phone.mac = forged_once
                used = len(self.phone.used)
                proc.stdin.write(b"forged\n")
                self.assertEqual(await proc.stdout.readline(), b"verified\n")
                self.assertEqual(len(self.phone.used), used)
                self.server.close()
                await self.server.wait_closed()
                proc.stdin.write(b"exit\n")
                self.assertEqual(await proc.wait(), 0)
                self.assertEqual(self.sent(), 3)
                self.assertIn('"method": "session/cancel"', (self.root / "wire").read_text())
        finally:
            if proc.returncode is None:
                proc.kill()
                await proc.wait()


if __name__ == "__main__":
    deps = runpy.run_path(str(ROOT / "test-friend-native.py"))
    with tempfile.TemporaryDirectory() as tmp:
        jar = deps["dependency"](deps["DESKTOP"][1], Path(tmp), "--ci" in sys.argv)
        cp = os.pathsep.join([tmp, jar])
        subprocess.run(["javac", "--release", "8", "-encoding", "UTF-8", "-cp", jar, "-d", tmp,
                        ROOT / "app/PhoneGoogle.java", ROOT / "tests/PhoneGoogleTest.java"], check=True)
        result = unittest.TextTestRunner().run(Client("test_native"))
        sys.exit(0 if result.wasSuccessful() else 1)
