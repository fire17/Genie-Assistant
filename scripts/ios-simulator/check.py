"""Run only against a newly created iPhone. Leave existing simulators alone."""
import json
import queue
import re
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from uuid import UUID, uuid4

HERE = Path(__file__).resolve().parent
DOCS = HERE.parents[1] / "docs"
STEPS = ("install", "welcome", "inbox", "worker", "socket", "wake")
FAILURES = ("failed", "preflight", "binding", "runtime", "unsupported", "assets",
            "storage", "busy", "offline", "timeout", "empty", "unlinked")
TYPES = {".js": "text/javascript", ".mjs": "text/javascript", ".html": "text/html",
         ".css": "text/css", ".webmanifest": "application/manifest+json", ".png": "image/png",
         ".wasm": "application/wasm", ".gz": "application/gzip", ".json": "application/json"}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, body=b"", content_type="text/plain"):
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        # Preserve the shipped document CSP and further restrict the page AND workers.
        self.send_header("Content-Security-Policy",
                         f"connect-src 'self' blob: ws://127.0.0.1:{self.server.server_port}")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/":
            print("Safari requested the PWA", flush=True)
            # Keep /index.html byte-identical for the service worker's integrity check.
            body = (DOCS / "index.html").read_bytes().replace(
                b"<script>", b'<script src="/__smoke.js"></script><script>', 1)
            return self.reply(200, body, "text/html")
        if path == "/__wake_socket":
            if (self.headers.get("Upgrade", "").lower() == "websocket"
                    and self.headers.get("Origin") == f"http://127.0.0.1:{self.server.server_port}"):
                self.server.results.put("socket")
            return self.reply(403)
        if path == "/iphone/wa-push-sw.js":
            body = (DOCS / path[1:]).read_bytes() + b"\n" + (HERE / "wake.js").read_bytes()
            return self.reply(200, body, "text/javascript")
        if path == "/__smoke.js":
            print("Safari requested the harness", flush=True)
            return self.reply(200, (HERE / "smoke.js").read_bytes(), "text/javascript")
        if not re.fullmatch(r"/(?:index\.html|app\.webmanifest|sw\.js|device/irohman_web_bg\.wasm|iphone/(?:wa/)?[\w.-]+)", path):
            return self.reply(404)
        file = (DOCS / path[1:]).resolve()
        if DOCS not in file.parents or file.suffix not in TYPES or not file.is_file():
            return self.reply(404)
        self.reply(200, file.read_bytes(), TYPES[file.suffix])

    def do_POST(self):
        origin = "http://127.0.0.1:" + str(self.server.server_port)
        size = self.headers.get("Content-Length", "")
        if (self.path != "/__status" or self.headers.get("Origin") != origin
                or not size.isdigit() or len(size) > 2 or int(size) > 12):
            return self.reply(403)
        step = self.rfile.read(int(size)).decode("ascii", errors="replace")
        if step not in (*STEPS, *FAILURES) or step == "socket":
            return self.reply(400)
        self.reply(204)
        self.server.results.put(step)


def simctl(*args, timeout=45):
    try:
        return subprocess.run(["xcrun", "simctl", *args], check=True, timeout=timeout,
                              capture_output=True, text=True, errors="replace").stdout.strip()
    except subprocess.CalledProcessError as error:
        # Only the verb, return code and recognized categories are safe to log.
        categories = ["NSPOSIXErrorDomain", "FBSOpenApplicationServiceErrorDomain",
                      "com.apple.CoreSimulator", "unavailable", "timed out", "denied", "locked"]
        print("simctl", args[0], "failed", error.returncode,
              [label for label in categories if label in error.stderr], flush=True)
        raise
    except subprocess.TimeoutExpired:
        print("simctl", args[0], "timed out", flush=True)
        raise


def iphone():
    inventory = json.loads(simctl("list", "-j"))
    runtimes = sorted((rt for rt in inventory["runtimes"] if rt.get("isAvailable")
                       and ".SimRuntime.iOS-" in rt["identifier"]),
                      key=lambda rt: tuple(map(int, rt["version"].split("."))), reverse=True)
    for runtime in runtimes:
        types = [d if isinstance(d, str) else d["identifier"]
                 for d in runtime.get("supportedDeviceTypes", [])]
        types += [d.get("deviceTypeIdentifier", "") for d in
                  inventory["devices"].get(runtime["identifier"], []) if d.get("isAvailable")]
        for device_type in dict.fromkeys(types):
            if ".SimDeviceType.iPhone-" in device_type:
                return device_type, runtime["identifier"]
    raise RuntimeError()


def check(device):
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        server.results = queue.Queue()
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            print("Opening Mobile Safari", flush=True)
            # SpringBoard can still be registering handlers just after first boot.
            for attempt in range(3):
                try:
                    simctl("openurl", device, f"http://127.0.0.1:{server.server_port}/", timeout=90)
                    break
                except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
                    if not server.results.empty():
                        break
                    if attempt == 2:
                        raise
                    time.sleep(6)
            for expected in STEPS:
                print("Checking", expected, flush=True)
                # SpringBoard may return well before Safari finishes first launch.
                # This only affects the harness. coldCard keeps its real deadline.
                timeout = {"install": 180, "worker": 120}.get(expected, 60)
                result = server.results.get(timeout=timeout)
                if result != expected:
                    print("Unexpected stage", result, flush=True)
                    raise RuntimeError()
                print("Passed", expected, flush=True)
        finally:
            server.shutdown()


def main():
    print("Creating a fresh simulator on the newest available iOS runtime", flush=True)
    model, runtime = iphone()
    match = re.fullmatch(r"com.apple.CoreSimulator.SimRuntime.iOS-([0-9-]+)", runtime)
    if match:
        print("iOS", match.group(1).replace("-", "."), flush=True)
    device = str(UUID(simctl("create", "Genie-Smoke-" + uuid4().hex, model, runtime, timeout=120))).upper()
    try:
        print("Starting simulator", flush=True)
        simctl("boot", device, timeout=120)
        try:
            simctl("bootstatus", device, timeout=240)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            # Some runtimes report incomplete migration despite reaching SpringBoard.
            # Safari must still pass each step against the real worker.
            print("Checking whether Mobile Safari is available after startup", flush=True)
        print("Waiting for simulator services", flush=True)
        time.sleep(5)
        check(device)
    finally:
        try:
            simctl("shutdown", device)
        finally:
            simctl("delete", device, timeout=90)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("Check ended with", type(error).__name__, flush=True)
        # simctl errors can contain device identifiers. Only emit fixed status labels.
        raise SystemExit("Simulator smoke test failed at the last reported stage.") from None
