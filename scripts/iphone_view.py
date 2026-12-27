#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = ["iroh==1.1.0", "qrcode[pil]>=7.4"]
# ///
"""One foreground iPhone diagnostics session. See src/iphone/DEVELOPMENT.md."""
import argparse
import asyncio
import base64
import json
import os
from pathlib import Path
import secrets
import stat
import struct
import sys
import time

ALPN = b"genie/iphone/view/1"
LIMIT = 192 * 1024
FIELDS = {
    "view": {"chat", "wishes", "projects", "calls", "other"},
    "look": {"liquid", "classic", "frosted", "unknown"},
    "event": {"start", "down", "drag", "up", "cancel", "switch", "scroll", "idle", "error", "resize"},
    "optics": {"on", "off", "unsupported", "contrast", "geometry", "failed", "covered"},
    "source": {"metrics", "screen"},
}
NUMBERS = {"version", "width", "height", "scroll", "x", "y", "lens", "motion", "rim",
           "focus", "lag", "seq", "ms", "dock", "display", "css", "standalone", "ratio"}


def parse(packet):
    header, _, image = packet.partition(b"\n")
    if len(header) > 1000:
        raise ValueError()
    data = json.loads(header)
    if type(data) is not dict or set(data) != NUMBERS | set(FIELDS):
        raise ValueError()
    for key, values in FIELDS.items():
        if data[key] not in values:
            raise ValueError()
    for key in NUMBERS:
        if type(data[key]) is not int or not -10000 <= data[key] <= 100000000:
            raise ValueError()
    if image and (data["source"] == "metrics" or not image.startswith(b"\xff\xd8") or not image.endswith(b"\xff\xd9")):
        raise ValueError()
    return data, image


async def read(reader):
    size, = struct.unpack(">I", await reader.read_exact(4))
    if not 0 < size <= LIMIT:
        raise ValueError()
    return parse(await reader.read_exact(size))


async def listen(folder):
    import iroh
    import qrcode
    iroh.iroh_ffi.uniffi_set_event_loop(asyncio.get_running_loop())
    key = secrets.token_bytes(32)
    ep = await iroh.Endpoint.bind(iroh.EndpointOptions(secret_key=key, preset=iroh.preset_n0(), alpns=[ALPN]))
    sock, qr = folder / "view.sock", folder / "display.png"
    if sock.exists() or qr.exists():
        raise SystemExit("Choose a new private directory.")
    state = {"phase": "waiting"}
    stopped = asyncio.Event()
    image = b""
    last = last_image = 0
    events = []

    async def client(reader, writer):
        try:
            op = await asyncio.wait_for(reader.readexactly(1), 2)
            if op == b"x":
                stopped.set()
            elif op == b"f":
                if time.monotonic() - last_image < 2:
                    writer.write(image)
            else:
                msg = dict(state, recent=events[-12:], frame=bool(image) and time.monotonic() - last_image < 2)
                if last:
                    msg["age_ms"] = int((time.monotonic() - last)*1000)
                writer.write(json.dumps(msg).encode())
            await writer.drain()
        finally:
            writer.close()

    async def receive():
        nonlocal image, last, last_image
        while not stopped.is_set():
            incoming = await ep.accept_next()
            if not incoming:
                return
            conn = None
            try:
                async with asyncio.timeout(8):
                    accepting = await incoming.accept()
                    conn = await accepting.connect()
                    stream = await conn.accept_bi()
                    reader, sender = stream.recv(), stream.send()
                    data, body = await read(reader)
                    if data["event"] != "start" or data["seq"] != 0 or body:
                        raise ValueError()
                state["phase"] = "live"
                qr.unlink(missing_ok=True)
                async with asyncio.timeout(600):
                    while not stopped.is_set():
                        state.update(data)
                        if data["event"] not in {"idle", "drag", "scroll"}:
                            events.append([data["ms"], data["event"], data["view"]])
                            del events[:-12]
                        last = time.monotonic()
                        if body:
                            image, last_image = body, last
                        elif last - last_image >= 2:
                            image = b""
                        await asyncio.wait_for(sender.write_all(b"\x01"), 3)
                        data, body = await asyncio.wait_for(read(reader), 9)
                        if data["seq"] <= state["seq"]:
                            return
            except Exception:
                pass
            finally:
                if conn:
                    conn.close(0, b"")
            if state["phase"] == "live":
                return

    server = await asyncio.start_unix_server(client, path=str(sock))
    try:
        await asyncio.wait_for(ep.online(), 18)
        # Only the public transport address is displayed. No long-term device ID.
        address = str(ep.id())
        qrcode.make("GD1:" + address).save(qr)
        print("Ready. Match", address[-8:], "on iPhone.", flush=True)
        tasks = {asyncio.create_task(receive()), asyncio.create_task(stopped.wait())}
        try:
            await asyncio.wait(tasks, timeout=1800, return_when=asyncio.FIRST_COMPLETED)
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
    finally:
        image = b""
        state.clear()
        events.clear()
        server.close()
        await server.wait_closed()
        qr.unlink(missing_ok=True)
        sock.unlink(missing_ok=True)
        await ep.close()


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["listen", "status", "frame", "stop"])
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    folder = args.directory
    os.umask(0o077)
    if args.action == "listen":
        folder.mkdir(mode=0o700, exist_ok=True)
    facts = folder.lstat()
    if not stat.S_ISDIR(facts.st_mode) or facts.st_uid != os.getuid() or facts.st_mode & 0o077:
        raise SystemExit("Use a private directory owned by this user.")
    if args.action == "listen":
        await listen(folder)
    else:
        reader, writer = await asyncio.open_unix_connection(str(folder / "view.sock"))
        writer.write({"status": b"s", "frame": b"f", "stop": b"x"}[args.action])
        await writer.drain()
        reply = await reader.read()
        writer.close()
        if args.action == "frame":
            if sys.stdout.isatty():
                raise SystemExit("Send frames only to a private in-memory viewer.")
            sys.stdout.buffer.write(base64.b64encode(reply))
        elif reply:
            print(reply.decode())


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
    except Exception as error:
        raise SystemExit("Viewer unavailable: " + type(error).__name__) from None
