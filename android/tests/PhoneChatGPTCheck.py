"""Compile the phone-only ChatGPT integration and run synthetic, local JVM checks.

Requires Android SDK 35, a JDK and pinned dependencies. --ci permits verified
downloads of missing test dependencies. Never connects to an OpenAI account.
"""
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
deps = runpy.run_path(str(ROOT / "test-friend-native.py"))
sdk = Path(os.environ["ANDROID_HOME"]) / "platforms/android-35/android.jar"

with tempfile.TemporaryDirectory() as tmp:
    ci = "--ci" in sys.argv
    json = deps["dependency"](deps["DESKTOP"][1], Path(tmp), ci)
    lib = ROOT.parent / "build/lib"
    if ci and not all((lib / name).exists() for name in ("okhttp.jar", "okio.jar")):
        subprocess.run(["bash", ROOT / "deps.sh"], cwd=tmp, check=True)
        lib = Path(tmp) / "build/lib"
    compile_path = os.pathsep.join(map(str, [sdk, lib / "okhttp.jar", lib / "okio.jar"]))
    sources = [ROOT / "app/PhoneChatGPT.java", ROOT / "app/PhoneAgentTools.java", ROOT / "app/SuperGenie.java",
               ROOT / "app/PhoneAgentWorkspace.java", ROOT / "app/PhoneAgentMedia.java",
               *sorted((ROOT / "app").glob("PhoneOpenAI*.java")),
               ROOT / "tests/PhoneChatGPTTest.java", ROOT / "tests/PhoneOpenAIReturnTest.java"]
    subprocess.run(["javac", "--release", "8", "-encoding", "UTF-8",
                    "-cp", compile_path, "-d", tmp, *sources], check=True)
    for test in ("PhoneOpenAIReturnTest", "PhoneChatGPTTest"):
        subprocess.run(["java", "-cp", os.pathsep.join([json, compile_path, tmp]),
                        "io.akeyo.genie.qa." + test], timeout=30, check=True)
