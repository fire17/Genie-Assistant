"""Rebuild checked-in views once from an integrated, reviewed source tree."""

import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


# Only files completely replaced by these offline generators. The optional
# Telegram and WhatsApp bundles, icons and hardware bridge are build inputs.
_TRACKER = {
    "docs/Genie-Requirements.html", "docs/Genie-Requirements.json",
    "docs/Genie-Requirements.md", "docs/VISION.md", "docs/vision.html",
}
_CHAT = {
    "docs/demo/index.html", "docs/mesh/index.html", "docs/index.html",
    "docs/app.webmanifest", "docs/sw.js", "docs/web-release.json",
    "docs/iphone/app.css", "docs/iphone/app.html", "docs/iphone/app.webmanifest",
    "docs/iphone/google-auth.html", "docs/iphone/google-auth.js",
    "docs/iphone/index.html", "docs/iphone/irohman_web.js", "docs/iphone/sw.js",
    "docs/iphone/wa-push-sw.js",
}
_COMPOSER = {
    "docs/composer/192.png", "docs/composer/512.png", "docs/composer/index.html",
    "docs/composer/app.webmanifest", "docs/composer/sw.js",
}
_OUTPUTS = _TRACKER | _CHAT | _COMPOSER


def generated(path: str) -> bool:
    """True only for repository-relative files safe to replace during integration."""
    return path in _OUTPUTS


def _run(root, *args):
    # Keep private build overrides, credentials and interpreter hooks out.
    env = {k: os.environ[k] for k in ("PATH", "NODE_PATH", "TMPDIR", "SystemRoot") if k in os.environ}
    try:
        subprocess.run(args, cwd=root, env=env, check=True, timeout=45,
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        task = next((a for a in args[1:] if not a.startswith("-")), "syntax")
        raise RuntimeError(f"Check failed for {task}") from None


def check(root: Path, paths: set[str]) -> None:
    """Check changed sources and refresh affected views. Caller owns Git and recovery."""
    root = root.resolve()

    def touched(*prefixes):
        return any(p.startswith(prefixes) for p in paths)

    tracker = paths & (_TRACKER | {
        "requirements.json", "VISION.md", "scripts/requirements.py", "scripts/tree.html", "scripts/vision.html",
    })
    shared = paths & {"src/home.webp", "scripts/pages.cjs", "docs/demo/index.html"} or touched(
        "src/chat/", "src/core/", "src/heebo/", "src/duplex/", "src/visual/", "src/composer/engine/")
    chat = shared or touched("src/iphone/", "scripts/iphone", "docs/iphone/") or paths & (_CHAT | {
        "scripts/mesh.html", "scripts/wa-client.cjs", "scripts/web-pairing.cjs",
        "src/whatsapp/cmd/desktop/desktop.js", "android/app/telegram.js",
        "docs/device/LICENSE.txt", "docs/device/irohman_web.js", "docs/device/irohman_web_bg.wasm",
    })
    composer = paths & _COMPOSER or touched("src/composer/", "src/core/")
    android = shared or touched("src/panels/", "android/jerry/") or paths & {
        "android/pack.cjs", "android/protocol.cjs",
    } or any(p.startswith("android/app/") and p.endswith((".js", ".css")) for p in paths)

    outputs = (_TRACKER if tracker else set()) | (_CHAT if chat else set()) | (_COMPOSER if composer else set())
    try:
        for name in sorted(paths | outputs):
            file = root / name
            if Path(name).is_absolute() or ".." in file.parts or file.resolve() != file:
                raise ValueError("Expected a repository-relative, unlinked build path")
            if not file.exists():  # Deleted inputs still trigger the corresponding build.
                continue
            if name in outputs:
                if not file.is_file() or file.stat().st_nlink > 1:
                    raise ValueError(f"Unsafe build output {name}")
            elif file.suffix in (".js", ".cjs", ".mjs"):
                _run(root, "node", "--check", "--", name)
            elif file.suffix == ".sh":
                _run(root, "bash", "-n", "--", name)
            elif file.suffix == ".py":
                compile(file.read_bytes(), name, "exec", dont_inherit=True)
            elif file.suffix in (".json", ".webmanifest"):
                json.loads(file.read_bytes())

        if paths & {"docs/agent.txt", "docs/genie-peer.py"}:
            digest = hashlib.sha256((root / "docs/genie-peer.py").read_bytes()).hexdigest()
            if digest + "  peer.tmp" not in (root / "docs/agent.txt").read_text():
                raise ValueError("Update the peer checksum in docs/agent.txt")
        if tracker:
            build = (sys.executable, "-I", "-B", "scripts/requirements.py")
            _run(root, *build)
            _run(root, *build, "--check")
        if chat:
            _run(root, "node", "src/chat/build.cjs")
            _run(root, "node", "scripts/test-link-preview.cjs")
        if composer:
            _run(root, "node", "src/composer/build.cjs")
        if android:
            with tempfile.TemporaryDirectory() as tmp:
                _run(root, "node", "android/pack.cjs", str(Path(tmp) / "index.html"),
                     "--apk-font", "--apk-art")
        for name in sorted(outputs):
            if not (root / name).stat().st_size:
                raise ValueError(f"Empty build output {name}")
            if name.endswith(".js"):
                _run(root, "node", "--check", "--", name)
    except (SyntaxError, json.JSONDecodeError) as exc:
        raise ValueError(f"{name} line {exc.lineno}: {exc.msg}") from None
    except OSError as exc:
        raise RuntimeError(f"Build file error: {exc.strerror}") from None
