"""Run only against a newly created iPhone. Leave existing simulators alone."""
import json
import queue
import re
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from uuid import UUID, uuid4

HERE = Path(__file__).resolve().parent
DOCS = HERE.parents[1] / "docs"
STEPS = ("install", "welcome", "inbox", "worker")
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
        self.send_header("Content-Security-Policy", "connect-src 'self' blob:")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/":
            # Keep /index.html byte-identical for the service worker's integrity check.
            body = (DOCS / "index.html").read_bytes().replace(
                b"<script>", b'<script src="/__smoke.js"></script><script>', 1)
            return self.reply(200, body, "text/html")
        if path == "/__smoke.js":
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
        if step not in (*STEPS, "failed"):
            return self.reply(400)
        self.reply(204)
        self.server.results.put(step)


def simctl(*args, timeout=45):
    return subprocess.run(["xcrun", "simctl", *args], check=True, timeout=timeout,
                          capture_output=True, text=True).stdout.strip()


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
            simctl("openurl", device, f"http://127.0.0.1:{server.server_port}/")
            for expected in STEPS:
                print("Checking", expected, flush=True)
                if server.results.get(timeout=120 if expected == "worker" else 45) != expected:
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
        simctl("bootstatus", device, "-b", timeout=240)
        check(device)
    finally:
        try:
            simctl("shutdown", device)
        finally:
            simctl("delete", device, timeout=90)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # simctl errors can contain device identifiers. Only emit fixed status labels.
        raise SystemExit("Simulator smoke test failed at the last reported stage.") from None
