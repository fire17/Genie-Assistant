"""Compile native Workspace adapters and run synthetic JVM checks, without a Google account.
Set ANDROID_HOME to an SDK containing android-35. --ci allows verified jar downloads.
"""
from pathlib import Path
import os
import runpy
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent
deps = runpy.run_path(str(ROOT / "test-friend-native.py"))
platform = Path(os.environ["ANDROID_HOME"]) / "platforms/android-35/android.jar"
tests = ["GoogleWorkspaceTest", "WorkspaceFilesTest", "WorkspaceActionsTest", "GmailMailboxTest"]
with tempfile.TemporaryDirectory() as tmp:
    out = Path(tmp)
    ci = "--ci" in sys.argv
    cp = [deps["dependency"](deps["DESKTOP"][1], out, ci)]
    lib = ROOT.parent / "build/lib"
    if ci and not all((lib / name).exists() for name in ("okhttp.jar", "okio.jar")):
        subprocess.run(["bash", ROOT / "deps.sh"], cwd=tmp, check=True)
        lib = out / "build/lib"
    cp.extend([str(lib / "okhttp.jar"), str(lib / "okio.jar")])
    cp.extend([str(platform), tmp])
    app = ["GenieDialogs", "GoogleWorkspace", "GmailRules", "GmailMailbox", "ChatGmail", "WorkspaceFiles",
           "WorkspaceActionRules", "WorkspaceActions"]
    sources = [ROOT / "app" / (name + ".java") for name in app]
    sources.extend(ROOT / "tests" / (name + ".java") for name in tests)
    subprocess.run(["javac", "--release", "8", "-encoding", "UTF-8", "-cp", os.pathsep.join(cp[1:]),
                    "-d", tmp, *sources], check=True)
    for test in tests:
        subprocess.run(["java", "-cp", os.pathsep.join(cp), "io.akeyo.genie.qa." + test], check=True)
