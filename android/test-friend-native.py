"""Run production FriendLink.kt on the JVM with real loopback Iroh + SQLite.

No phone, emulator, relay or account required. Install iroh==1.1.0, use JDK 21
and the Android build's pinned jars or Gradle cache. By default everything is
offline. --ci may fetch only the two small, pinned desktop test dependencies.
"""
import base64
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import urllib.request


ROOT = Path(__file__).resolve().parent
DESKTOP = [
    ("a564158d28ab5127fc6a958028ed54279fe0999662c46425b6a3b09a2a52094d",
     "jna.jar", "net/java/dev/jna/jna/5.15.0/jna-5.15.0.jar"),
    ("3cf6cd6892e32e2b4c1c39e0f52f5248a2f5b37646fdfbb79a66b46b618414ed",
     "json.jar", "org/json/json/20240303/json-20240303.jar"),
]


def database():
    """Tiny pipe for the JVM Cursor adapter. Execute the app's unmodified SQL."""
    db = sqlite3.connect(":memory:", isolation_level=None)
    for line in sys.stdin:
        sql, params = json.loads(line)
        args = [base64.b64decode(v["blob"]) if isinstance(v, dict) else v for v in params]
        try:
            cursor = db.execute(sql, args)
            print(json.dumps([cursor.rowcount, cursor.fetchall()],
                             default=lambda b: base64.b64encode(b).decode()), flush=True)
        except sqlite3.Error as error:
            print(json.dumps([str(error)]), flush=True)
    db.close()


def dependency(item, directory, download=False):
    digest, name, artifact = item
    parts = artifact.split("/")
    cache = Path.home() / ".gradle/caches/modules-2/files-2.1"
    pattern = "/".join([".".join(parts[:-3]), *parts[-3:-1], "*", parts[-1]])
    candidates = [ROOT.parent / "build" / name, Path.home() / ".m2/repository" / artifact,
                  *cache.glob(pattern)]
    path = next((p for p in candidates if p.is_file()), None)
    if not path and download:
        path = directory / name
        # Shared CI runner IPs sometimes receive HTTP 429 from one mirror.
        # Verify the pinned bytes before placing anything on the classpath.
        for origin in ("https://maven-central.storage-download.googleapis.com/maven2/",
                       "https://repo.maven.apache.org/maven2/", "https://repo1.maven.org/maven2/"):
            try:
                with urllib.request.urlopen(origin + artifact, timeout=15) as jar:
                    data = jar.read(2_100_000)
            except OSError:
                continue
            if hashlib.sha256(data).hexdigest() == digest:
                path.write_bytes(data)
                break
        else:
            raise RuntimeError(f"Cannot fetch verified {name} from any Maven mirror")
    if not path or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise RuntimeError(f"Missing or mismatched {artifact}")
    return str(path)


def run(directory, ci):
    import iroh
    if importlib.metadata.version("iroh") != "1.1.0":
        raise RuntimeError("Install iroh==1.1.0 to match android/native.lock")
    native = Path(iroh.__file__).parent
    deps = [line.split() for line in (ROOT / "native.lock").read_text().splitlines()]
    # The Android AARs and Android dispatcher must not load on a desktop JVM.
    jars = [dependency(row, directory) for row in deps
            if row[1].endswith(".jar") and "coroutines-android" not in row[1]]
    jars.extend(dependency(row, directory, ci) for row in DESKTOP)
    cp = os.pathsep.join(jars)
    sources = [ROOT / "app/FriendLink.kt", ROOT / "app/FriendMedia.kt", *sorted((ROOT / "tests").glob("Friend*.kt"))]
    subprocess.run(["java", "-cp", cp, "org.jetbrains.kotlin.cli.jvm.K2JVMCompiler",
                    "-no-stdlib", "-no-reflect", "-jvm-target", "1.8", "-classpath", cp,
                    "-d", directory, *sources], cwd=directory, check=True, timeout=60)
    subprocess.run(["java", "-cp", str(directory) + os.pathsep + cp,
                    "-Djna.library.path=" + str(native), "-Djava.io.tmpdir=" + str(directory),
                    "io.akeyo.genie.qa.FriendNativeTestKt", sys.executable, str(Path(__file__).resolve())],
                   cwd=directory, check=True, timeout=45)


if __name__ == "__main__":
    if sys.argv[1:] == ["--sql"]:
        database()
    elif sys.argv[1:] in ([], ["--ci"]):
        with tempfile.TemporaryDirectory() as temp:
            run(Path(temp), "--ci" in sys.argv)
    else:
        raise SystemExit("Usage: python3 android/test-friend-native.py [--ci]")
