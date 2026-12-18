"""Ephemeral Android QA. A viewer can send bounded touches and mic frames only."""
import asyncio, json, os, time, struct, io, contextlib, math
from PIL import Image, ImageChops
from stream import ScreenStream
from launcher import is_unified, launch_args
from wire import Channel, bind, frame, packet, identity, until_one

def gesture(data):
    # No shell strings. The only remote controls are screen coordinates and two keys.
    if data==b'H':return ['genie']
    if data==b'K':return ['keyevent','4']
    if data[:1]!=b'X' or len(data)!=11:raise ValueError('gesture')
    x,y,a,b,ms=struct.unpack('>5H',data[1:])
    if max(x,a)>=540 or max(y,b)>=1170 or ms>1600:raise ValueError('bounds')
    if not ms:return ['tap',str(x),str(y)]
    return ['swipe',str(x),str(y),str(a),str(b),str(ms)]

def display(raw):
    if raw[:4]==b'\x89PNG':
        im=Image.open(io.BytesIO(raw)).convert('RGB')
    else:
        if len(raw)<540*1170*4+12:raise ValueError('frame')
        w,h,fmt=struct.unpack_from('<III',raw)
        if (w,h)!=(540,1170) or fmt not in (1,2):raise ValueError('orientation')
        im=Image.frombytes('RGBA',(w,h),raw[-w*h*4:]).convert('RGB')
    return im.resize((432,936),Image.Resampling.BILINEAR)

def delta(current,previous,lossy=False):
    # Lossless change detection, independent JPEG rectangles, full frame on join.
    if previous:
        change=ImageChops.difference(current,previous)
        if lossy:
            # Ignore compression noise outside the moving region.
            change=change.convert('L').point([0]*14+[255]*242)
        box=change.getbbox()
    else:box=(0,0,*current.size)
    if not box:return None
    x,y,right,bottom=box
    x=x//8*8;y=y//8*8
    region=current.crop((x,y,min(432,(right+7)//8*8),min(936,(bottom+7)//8*8)))
    stream=io.BytesIO()
    region.save(stream,'JPEG',quality=71 if region.height<380 else 60)
    return b'D'+struct.pack('>HH',x,y)+stream.getvalue()

async def adb(*args):
    binary=os.path.join(os.environ['ANDROID_HOME'],'platform-tools','adb')
    p=await asyncio.create_subprocess_exec(binary,*args,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL)
    try:
        raw,_=await asyncio.wait_for(p.communicate(),5)
        if p.returncode:raise IOError('adb')
        return raw
    finally:
        if p.returncode is None:
            with contextlib.suppress(ProcessLookupError):p.kill()
            await p.wait()

class Lab:
    def __init__(self,keys):
        self.keys=keys
        self.peers={}
        self.end=time.monotonic()+1200
        self.active=False
        self.guest=None
        self.calls=0
        self.frames=0
        self.last_fault=''
        self.errors=0
        self.levels={}
        self.mic=self.speaker=0
        self.started=time.monotonic()
        self.last_audio=time.monotonic()
        self.events=asyncio.Queue(8)
        self.clients=set()

    async def send(self,name,data):
        ch=self.peers.get(name)
        if ch:
            try:await ch.send(data)
            except Exception:pass

    async def device(self,data):
        if self.guest:
            self.guest.write(frame(data))
            await asyncio.wait_for(self.guest.drain(),2)

    async def stop(self):
        if self.active:
            self.active=False
            await self.send('owner',b'E')
            await self.device(b'D')
            await self.send('viewer',b'E')
        if self.guest:await self.device(b'L')

    async def guest_loop(self):
        while True:
            try:
                reader,writer=await asyncio.open_connection('127.0.0.1',37111)
                self.guest=writer
                await self.device(b'L')
                while True:
                    data=await asyncio.wait_for(packet(reader.readexactly),8)
                    k=data[:1]
                    if k==b'B':
                        if not all(key in self.peers for key in ['owner','viewer']):
                            await self.device(b'J{"type":"error","code":"connection"}')
                        elif not self.active:
                            self.active=True
                            self.calls+=1
                            self.last_audio=time.monotonic()
                            await self.send('viewer',b'B')
                            await self.send('owner',b'B')
                    elif k==b'E':await self.stop()
                    elif k==b'T' and data.startswith(b'T{"type":"health"'):
                        obj=json.loads(data[1:])
                        self.levels={key:float(obj[key]) for key in ('user','ai')}
                    elif self.active and k in (b'U',b'T'):
                        if k==b'U':self.mic+=len(data)-1
                        await self.send('owner',data)
                    elif k==b'S':
                        self.speaker+=len(data)-1
                        await self.send('viewer',data)
            except (OSError,ValueError,asyncio.IncompleteReadError):
                self.errors+=1
                if self.guest:self.guest.close()
                self.guest=None
                await self.stop()
                await asyncio.sleep(1)

    async def screen(self,ch):
        png=False
        previous=None
        ch.video=asyncio.Semaphore(2)
        ch.pending_frames=0
        video=ScreenStream()
        try:
            while True:
                t=time.monotonic()
                if video:
                    try:current=await video.read()
                    except (OSError,asyncio.IncompleteReadError):
                        await video.close()
                        video=ScreenStream() if time.monotonic()-video.started>165 else None
                        previous=None
                        continue
                else:
                    try:
                        raw=await adb('exec-out','screencap',*(['-p'] if png else []))
                        current=await asyncio.to_thread(display,raw)
                    except (ValueError,OSError) as err:
                        self.last_fault='capture-'+type(err).__name__
                        if png:self.errors+=1
                        png=True
                        await asyncio.sleep(.2)
                        continue
                data=await asyncio.to_thread(delta,current,previous,bool(video))
                if data:
                    await asyncio.wait_for(ch.video.acquire(),10)
                    ch.pending_frames+=1
                    await ch.send(data)
                    previous=current
                self.frames+=1
                await asyncio.sleep(max(0,.068-(time.monotonic()-t)))
        finally:
            if video:await video.close()

    async def inputs(self):
        while True:
            args=await self.events.get()
            try:
                if args==['genie']:await adb('shell',*launch_args(is_unified()))
                else:await adb('shell','input',*args)
            except OSError:self.errors+=1

    async def route(self,name,ch):
        while True:
            data=await asyncio.wait_for(ch.read(),15)
            k=data[:1]
            if k==b'I' and len(data)<=16:
                await ch.send(data)
            elif k==b'E':
                await self.stop()
            elif name=='viewer':
                if data==b'F' and getattr(ch,'pending_frames',0)>0:
                    ch.pending_frames-=1
                    ch.video.release()
                elif k in (b'H',b'K',b'X'):
                    self.events.put_nowait(gesture(data))
                elif k==b'M' and self.active and 1<len(data)<=8193 and len(data)%2:
                    self.last_audio=time.monotonic()
                    await self.device(data)
                elif k==b'P' and not self.active and len(data)==1:
                    pcm=b''.join(struct.pack('<h',int(2100*math.sin(i*.14))) for i in range(4800))
                    await self.device(b'P'+pcm)
                elif k!=b'M':raise ValueError('viewer')
            elif self.active and k in (b'J',b'A'):
                await self.device(data)

    async def accept(self,inc):
        conn=None;name=None;ch=None
        try:
            async with asyncio.timeout(12):
                conn=await (await inc.accept()).connect()
                name=self.keys.get(str(conn.remote_id()))
                if not name or name in self.peers:return
                ch=Channel(await conn.accept_bi())
                if await ch.read()!=b'G1' or name in self.peers:return
                self.peers[name]=ch
            jobs=[self.route(name,ch),conn.closed()]
            if name=='viewer':jobs.append(self.screen(ch))
            await until_one(*jobs)
        except Exception as exc:
            if name and type(exc).__name__!='IrohError':
                self.errors+=1
                self.last_fault=name+'-'+type(exc).__name__
                print('Link interrupted',self.last_fault)
        finally:
            if conn:conn.close(0,b'finished')
            if name and ch and self.peers.get(name) is ch:
                self.peers.pop(name)
                await self.stop()

    async def telemetry(self):
        prev=0
        while True:
            await asyncio.sleep(2)
            if self.active and time.monotonic()-self.last_audio>12:await self.stop()
            await self.device(b'Q')
            fps=(self.frames-prev)/2;prev=self.frames
            state=dict(guest=bool(self.guest),voice='owner' in self.peers,screen='viewer' in self.peers,
                seconds=max(0,int(self.end-time.monotonic())),fps=fps,mic=self.mic,output=self.speaker,
                errors=self.errors,fault=self.last_fault,active=self.active,levels=self.levels)
            for name in tuple(self.peers):
                await self.send(name,b'Z'+json.dumps(state,separators=(',',':')).encode())

    async def run(self,ep):
        while True:
            inc=await ep.accept_next()
            if not inc:return
            if len(self.clients)>=8:
                await inc.refuse();continue
            t=asyncio.create_task(self.accept(inc))
            self.clients.add(t);t.add_done_callback(self.clients.discard)

async def main():
    seed=os.environ.pop('LAB_SEED')
    key=identity(seed,os.environ['TICKET'],os.environ['GITHUB_RUN_ID'])
    ep=await bind(key)
    lab=Lab({os.environ['VIEWER']:'viewer',os.environ['OWNER']:'owner'})
    try:
        async with asyncio.timeout(1200):
            await until_one(lab.guest_loop(),lab.inputs(),lab.telemetry(),lab.run(ep))
    except TimeoutError:pass
    finally:
        for task in tuple(lab.clients):task.cancel()
        await asyncio.gather(*lab.clients,return_exceptions=True)
        await ep.close()
        print('QA ended. Transport interruptions:',lab.errors)
        if lab.errors:print('::warning::Link interruption detected. Check the guest port and relay reachability before repeating the test.')
if __name__=='__main__':asyncio.run(main())
