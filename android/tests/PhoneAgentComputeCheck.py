"""Offline until --ci permits fetching the one pinned JME jar."""
from pathlib import Path
import os
import runpy
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[1]
sdk = Path(os.environ["ANDROID_HOME"]) / "platforms/android-35/android.jar"
deps = runpy.run_path(str(root / "test-friend-native.py"))
entry, = (row.split() for row in (root / "native.lock").read_text().splitlines()
          if row.split()[1] == "native/luaj-jme.jar")
android = "{http://schemas.android.com/apk/res/android}"
app = ET.parse(root / "AndroidManifest.xml").find("application")
service, = (s for s in app.findall("service") if s.get(android + "name") == ".PhoneAgentComputeService")
assert service.get(android + "exported") == "false" and service.get(android + "isolatedProcess") == "true"
assert service.get(android + "process") == ":compute"
startup = (root / "app/GenieApp.kt").read_text()
assert startup.index("if (android.os.Process.isIsolated()) return") < startup.index("DebugStory.init(this)")
assert "MIT License" in (root / "app/PhoneAgentCompute-LICENSE.txt").read_text()
assert 'cp android/app/PhoneAgentCompute-LICENSE.txt "$tmp/assets/LuaJ-LICENSE.txt"' in (root / "build.sh").read_text()
with tempfile.TemporaryDirectory() as temp:
    d = Path(temp)
    (d / "native").mkdir()
    library = deps["dependency"](entry, d, "--ci" in sys.argv)
    sources = sorted((root / "app").glob("PhoneAgentCompute*.java"))
    subprocess.run(["javac", "--release", "8", "-encoding", "UTF-8", "-d", temp,
                    "-cp", os.pathsep.join([str(sdk), library]), *sources,
                    root / "tests/PhoneAgentComputeTest.java"], check=True)
    subprocess.run(["java", "-Xmx32m", "-cp", os.pathsep.join([temp, library]),
                    "io.akeyo.genie.qa.PhoneAgentComputeTest"], check=True, timeout=10)
