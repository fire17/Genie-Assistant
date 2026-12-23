"""Optional local Wisp adapter. Serve behind an authenticated TLS ingress, never as a public relay.

Only the three fixed provider names and TCP/443 are supported. OpenAI TLS terminates in
the Linux guest. No user-provided destination, plaintext credentials, or request logs.
"""
import argparse
import asyncio
import contextlib
import struct
import websockets

HOSTS = {b"auth.openai.com", b"chatgpt.com", b"api.openai.com"}
CREDIT = 32


def frame(kind, stream, payload):
    return struct.pack("<BI", kind, stream) + payload


async def relay(ws):
    streams = {}
    async def downstream(stream, reader, writer):
        try:
            while chunk := await asyncio.wait_for(reader.read(32768), timeout=180):
                await ws.send(frame(2, stream, chunk))
        except (OSError, asyncio.TimeoutError, websockets.ConnectionClosed):
            pass
        finally:
            writer.close()
            if streams.pop(stream, None):
                with contextlib.suppress(websockets.ConnectionClosed):
                    await ws.send(frame(4, stream, b'\x02'))

    await ws.send(frame(3, 0, struct.pack('<I', CREDIT)))
    try:
        async for msg in ws:
            if not isinstance(msg, bytes) or len(msg) < 5:
                return
            kind, stream = struct.unpack_from('<BI', msg)
            payload = msg[5:]
            if kind == 1:
                if not stream or stream in streams or len(streams) >= 8:
                    return
                if payload[:3] != struct.pack('<BH', 1, 443) or payload[3:] not in HOSTS:
                    await ws.send(frame(4, stream, b'\x41'))
                    continue
                try:
                    pair = await asyncio.wait_for(asyncio.open_connection(payload[3:].decode('ascii'),443),10)
                except (OSError, asyncio.TimeoutError):
                    await ws.send(frame(4, stream, b'\x42'))
                    continue
                streams[stream] = (pair[1], asyncio.create_task(downstream(stream, *pair)))
            elif stream in streams:
                writer, task = streams[stream]
                if kind == 4:
                    writer.close()
                    task.cancel()
                elif kind == 2:
                    writer.write(payload)
                    await asyncio.wait_for(writer.drain(),10)
                    await ws.send(frame(3, stream, struct.pack('<I', CREDIT)))
                else:
                    return
    except (OSError, asyncio.TimeoutError, websockets.ConnectionClosed):
        pass
    finally:
        for writer, task in list(streams.values()):
            writer.close()
            task.cancel()


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--origin',default='https://assistant.akeyo.io')
    parser.add_argument('--port',type=int,default=0)
    args=parser.parse_args()
    async with websockets.serve(relay,'127.0.0.1',args.port,origins=[args.origin],
                                max_size=262144,compression=None,max_queue=16) as server:
        print(server.sockets[0].getsockname()[1],flush=True)
        await asyncio.Future()


if __name__ == '__main__':
    asyncio.run(main())
