"""A single bounded length-prefixed stream per pinned Iroh peer."""
import asyncio, hashlib, hmac, struct
import iroh

ALPN=b'genie/android/1'
MAX=196608

def identity(seed,ticket,run):
    return hmac.digest(bytes.fromhex(seed.strip()),f'genie-lab-v1/{ticket}/{run}'.encode(),hashlib.sha256)

def public(key):
    return str(iroh.SecretKey.from_bytes(key).public())

async def bind(key,alpn=ALPN):
    iroh.iroh_ffi.uniffi_set_event_loop(asyncio.get_running_loop())
    ep=await iroh.Endpoint.bind(iroh.EndpointOptions(secret_key=key,alpns=[alpn],preset=iroh.preset_n0()))
    await asyncio.wait_for(ep.online(),25)
    return ep

def frame(data):
    if not 0<len(data)<=MAX:raise ValueError('packet size')
    return struct.pack('>I',len(data))+data

async def packet(read):
    size=struct.unpack('>I',await read(4))[0]
    if not 0<size<=MAX:raise ValueError('packet size')
    return await read(size)

class Channel:
    def __init__(self,stream):
        self.writer=stream.send()
        self.reader=stream.recv()
        self.lock=asyncio.Lock()
    async def send(self,data):
        async with self.lock:
            await asyncio.wait_for(self.writer.write_all(frame(data)),4)
    async def read(self):
        return await packet(self.reader.read_exact)

async def until_one(*jobs):
    tasks=[asyncio.create_task(job) for job in jobs]
    try:
        done,_=await asyncio.wait(tasks,return_when=asyncio.FIRST_COMPLETED)
        for task in done: task.result()
    finally:
        for task in tasks:task.cancel()
        await asyncio.gather(*tasks,return_exceptions=True)
