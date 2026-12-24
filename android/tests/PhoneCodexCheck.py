"""Synthetic Codex App Server transport and account checks. No runtime or sign-in."""
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]

if __name__ == "__main__":
    deps = runpy.run_path(str(ROOT / "test-friend-native.py"))
    with tempfile.TemporaryDirectory() as tmp:
        jar = deps["dependency"](deps["DESKTOP"][1], Path(tmp), "--ci" in sys.argv)
        host = (ROOT / "app/PhoneProviders.java").read_text()
        magic = host[host.index("    private final class MagicCall "):host.index("    private void magicEvent(")]
        fixture = Path(tmp) / "MagicGrant.java"
        fixture.write_text((ROOT / "tests/MagicGrant.java.in").read_text().replace("/*MagicCall*/", magic))
        subprocess.run(["javac", "--release", "8", "-encoding", "UTF-8", "-cp", jar, "-d", tmp,
                        ROOT / "app/MagicRelay.java", ROOT / "app/PhoneAgentTools.java", ROOT / "app/PhoneCodexProtocol.java",
                        ROOT / "app/PhoneCodexTunnel.java",
                        ROOT / "app/DevObservation.java", ROOT / "tests/DevObservationTest.java",
                        ROOT / "tests/PhoneCodexTest.java", fixture], check=True)
        subprocess.run(["java", "-ea", "-cp", os.pathsep.join([tmp, jar]),
                        "io.akeyo.genie.qa.MagicGrant"], check=True, timeout=10)
        subprocess.run(["java", "-ea", "-cp", tmp, "io.akeyo.genie.qa.DevObservationTest"], check=True)
        subprocess.run(["java", "-cp", os.pathsep.join([tmp, jar]), "io.akeyo.genie.qa.PhoneCodexTest"],
                       check=True, timeout=30)
