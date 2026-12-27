"""Exercise Android's pairing codec against the Mac worker through in-memory frames.

Run python3 -B macos/Genie/tests/direct.py with JDK 21, Go and cached worker
dependencies. Only the native transport is replaced. No real QR, network, app
or account is involved. The test overlay leaves the production tree unchanged.
"""
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

tests = Path(__file__).resolve().parent
root = tests.parents[2]
android = root / "android/app"
worker = root / "src/whatsapp/cmd/genie-mac"
with TemporaryDirectory() as tmp:
    subprocess.run(
        ["javac", "--release", "8", "-encoding", "UTF-8", "-d", tmp,
         tests / "Direct.java", android / "MacWire.java", android / "MacPairApproval.java"],
        cwd=tmp, check=True, timeout=30,
    )
    overlay = Path(tmp) / "overlay.json"
    overlay.write_text(json.dumps({"Replace": {
        str(worker / "direct_test.go"): str(tests / "direct_test.go")
    }}), encoding="utf-8")
    subprocess.run(
        ["go", "test", "-count=1", "-timeout=45s", "-overlay", overlay,
         "-v", "-run", "^TestAndroidDirect$", "."],
        cwd=worker, env=dict(os.environ, GENIE_DIRECT_TEST=tmp, GOPROXY="off"),
        check=True, timeout=120,
    )
