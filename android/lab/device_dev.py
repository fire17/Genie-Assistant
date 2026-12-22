"""Local developer console. Only the foreground phone can open a lease."""
import argparse, asyncio, base64, hashlib, io, json, os, re, secrets, stat, sys, time, wave
from pathlib import Path

SOCKET='dev.sock'
MAX=184320
LIMIT=16777216
UPLOAD=re.compile(r'page[.]begin ([1-9][0-9]{0,9}) ([1-9][0-9]{0,7}) ([0-9a-f]{64})')
OPS=('inspect','frame','audio','audio.voice','audio.mic','audio.media','jerry.open','jerry.close',
     'releases.open','releases.close','stop','page.status','page.restore')
ROLES=set('button header list input bubble media panel row status'.split())
ERRORS=set('inactive unavailable denied blocked busy stale oversize timeout failed unsupported invalid interrupted unsafe closed expired cancelled'.split())


def require(valid):
    if not valid:raise ValueError()


def integer(value,lo=0,hi=2147483647):
    require(type(value) is int and lo<=value<=hi)
    return value


def box(row):
    require(type(row) is list and len(row)==4)
    return [integer(n,-65535,65535) for n in row]


def project(op,value):
    """Project only bounded, recognized values for each explicit request."""
    require(type(value) is dict)
    if 'error' in value:
        e=value['error']
        return dict(error=e if e in ERRORS else 'failed')
    if op.startswith('audio'):
        require(value.get('format')=='pcm16' and value.get('rate')==16000 and value.get('channels')==1)
        data=value['data']
        require(type(data) is str and len(data)<=21336)
        n=len(base64.b64decode(data,validate=True))
        require(n<=16000 and n%2==0)
        return dict(format='pcm16',rate=16000,channels=1,data=data,seq=integer(value['seq']))
    if op in ('inspect','frame'):
        screen,phase=value['screen'],value['phase']
        require(screen in ('inbox','jerry','releases','other') and phase in ('idle','preview','setup','waiting','active'))
        out=dict(screen=screen,phase=phase)
        for key in ('width','height','build','ui','playback','rx','level','age','seconds'):
            if key in value:out[key]=integer(value[key],-1 if key=='age' else 0)
        for key in ('voice','mic','media'):
            if key in value:out[key]=value[key] is True
        if 'rect' in value:out['rect']=box(value['rect']) if value['rect'] is not None else None
        actions=value.get('actions',[])
        require(type(actions) is list and len(actions)<=len(OPS))
        out['actions']=[a for a in actions if a in OPS]
        nodes=value.get('nodes',[])
        require(type(nodes) is list and len(nodes)<=40)
        out['nodes']=[]
        for row in nodes:
            require(type(row) is list and len(row)==5 and row[0] in ROLES)
            out['nodes'].append([row[0],*box(row[1:])])
        if op=='frame' and 'image' in value:
            require(value['format']=='jpeg' and type(value['image']) is str)
            image=base64.b64decode(value['image'],validate=True)
            require(image.startswith(b'\xff\xd8') and image.endswith(b'\xff\xd9'))
            out.update(format='jpeg',image=value['image'])
        return out
    require(type(value.get('ok')) is bool)
    out=dict(ok=value['ok'])
    if op.startswith('page.'):
        state=value['status']
        require(state in ('base','preview','loading','restoring','blocked','wrong-host','invalid','timeout'))
        out['status']=state
        if 'revision' in value:out['revision']=integer(value['revision'])
        for key,size in (('host',64),('digest',64),('challenge',32)):
            if key in value:
                require(re.fullmatch('[0-9a-f]{%d}'%size,value[key]))
                out[key]=value[key]
    return out


def endpoint(root):
    directory=Path(root).resolve(strict=True)
    info=directory.stat()
    require(stat.S_ISDIR(info.st_mode) and info.st_uid==os.getuid() and not info.st_mode&0o022)
    return directory/SOCKET


def identity(path):
    info=path.lstat()
    require(stat.S_ISSOCK(info.st_mode) and info.st_uid==os.getuid() and not info.st_mode&0o077)
    return info.st_dev,info.st_ino


class Session:
    """Single request in flight. A lost response never causes an automatic replay."""
    def __init__(self,channel):
        self.channel=channel
        # Local continuity guard. Never pass this generation to the phone or logs.
        self.generation=secrets.token_hex(8)
        self.slot=asyncio.Lock()
        self.seq=0
        self.pending=None
        self.open=True

    async def receive(self):
        try:
            while True:
                data=await self.channel.read()
                prefix=f'{self.seq} '.encode()
                require(self.pending and not self.pending.done() and data.startswith(prefix))
                require(0<len(data)-len(prefix)<=MAX)
                self.pending.set_result(data[len(prefix):])
        finally:
            self.open=False
            if self.pending and not self.pending.done():self.pending.cancel()

    async def rpc(self,op,reader,writer,owns):
        # Drop competing polls. Let a signed preview take the next slot after
        # one viewer read, without replaying a request already sent to Android.
        if self.slot.locked() and not op.startswith('page.'):return dict(error='busy')
        try:await asyncio.wait_for(self.slot.acquire(),1.8)
        except TimeoutError:return dict(error='busy')
        try:return await self.dispatch(op,reader,writer,owns)
        finally:self.slot.release()

    async def dispatch(self,op,reader,writer,owns):
        if not self.open or not owns():return dict(error='inactive')
        self.seq+=1
        upload=UPLOAD.fullmatch(op)
        try:
            self.pending=asyncio.get_running_loop().create_future()
            await self.channel.send(f'{self.seq} {op}'.encode())
            result=await asyncio.wait_for(asyncio.shield(self.pending),6)
            if upload and result==b'ready':
                self.pending=asyncio.get_running_loop().create_future()
                writer.write(b'ready\n')
                await writer.drain()
                remaining=int(upload[2])
                async with asyncio.timeout(40):
                    while remaining:
                        block=await asyncio.wait_for(reader.readexactly(min(remaining,131072)),4)
                        require(owns() and self.open)
                        await asyncio.wait_for(self.channel.writer.write_all(block),5)
                        remaining-=len(block)
                result=await asyncio.wait_for(asyncio.shield(self.pending),12)
            require(owns())
            return project(op,json.loads(result))
        except (Exception,asyncio.CancelledError) as exc:
            self.open=False
            # Discard stream on malformed input or a partial transfer.
            try:await asyncio.wait_for(self.channel.writer.finish(),1)
            except Exception:pass
            return dict(error='timeout' if isinstance(exc,TimeoutError) else 'interrupted')
        finally:self.pending=None


async def watch_connection(conn,directory,owns):
    """Only the Android application initiates a second owner-authenticated stream."""
    from wire import Channel
    session=None
    workers=set()
    async def local(reader,writer):
        task=asyncio.current_task()
        try:
            if len(workers)>=4:return
            workers.add(task)
            line=await asyncio.wait_for(reader.readuntil(b'\n'),1)
            op=line[:-1].decode('ascii')
            scope=None
            if op.startswith('@'):
                scope,op=op[1:].split(' ',1)
                require(re.fullmatch('[a-f0-9]{16}',scope))
            upload=UPLOAD.fullmatch(op)
            require(op in (*OPS,'status') or upload and int(upload[1])<=2147483647 and int(upload[2])<=LIMIT)
            target=session
            require(owns())
            if op=='status':
                result=dict(state='active',session=target.generation) if target and target.open else dict(state='waiting')
            elif not target or scope and target.generation!=scope:result=dict(error='inactive')
            else:result=await target.rpc(op,reader,writer,owns)
            if owns():
                writer.write(json.dumps(result,separators=(',',':')).encode()+b'\n')
                await asyncio.wait_for(writer.drain(),1)
        except Exception:pass
        finally:
            workers.discard(task)
            writer.close()

    path=endpoint(directory)
    # Exclusive monitor.lock is held throughout the companion lifetime.
    if path.exists():
        identity(path)
        path.unlink()
    server=await asyncio.start_unix_server(local,path=str(path),limit=128,backlog=4)
    os.chmod(path,0o600)
    bound=identity(path)
    try:
        while owns():
            channel=Channel(await conn.accept_bi())
            try:
                require(await asyncio.wait_for(channel.read(),4)==b'genie/device-dev/1' and owns())
                await channel.send(b'ready')
                session=Session(channel)
                await session.receive()
            except Exception:pass
            finally:
                session=None
                try:await asyncio.wait_for(channel.writer.finish(),1)
                except Exception:pass
    finally:
        server.close()
        for worker in tuple(workers):worker.cancel()
        await asyncio.gather(*tuple(workers),return_exceptions=True)
        await server.wait_closed()
        if path.exists() and identity(path)==bound:path.unlink()


async def request(root,op,body=None,*,scope=None):
    """One operation per local connection. Results stay in caller memory."""
    writer=None
    try:
        path=endpoint(root)
        identity(path)
        reader,writer=await asyncio.wait_for(asyncio.open_unix_connection(str(path),limit=MAX+256),1)
        upload=UPLOAD.fullmatch(op)
        if upload:require(body is not None and len(body)==int(upload[2])<=LIMIT)
        else:require(op in (*OPS,'status') and body is None)
        if scope is not None:require(re.fullmatch('[a-f0-9]{16}',scope))
        prefix='@'+scope+' ' if scope else ''
        writer.write((prefix+op).encode('ascii')+b'\n')
        await writer.drain()
        line=await asyncio.wait_for(reader.readuntil(b'\n'),12)
        if upload and line==b'ready\n':
            for offset in range(0,len(body),131072):
                writer.write(body[offset:offset+131072])
                await asyncio.wait_for(writer.drain(),8)
            line=await asyncio.wait_for(reader.readuntil(b'\n'),55)
        reply=json.loads(line)
        if op=='status':
            require(reply.get('state') in ('waiting','active'))
            if reply['state']=='active' and 'session' in reply:
                require(re.fullmatch('[a-f0-9]{16}',reply['session']))
                return dict(state='active',session=reply['session'])
            return dict(state=reply['state'])
        return project(op,reply)
    except Exception as exc:
        if op=='status':return dict(state='offline')
        return dict(error='timeout' if isinstance(exc,TimeoutError) else 'unavailable')
    finally:
        if writer:writer.close()


async def listen(root,seconds,source):
    """Pull only explicitly granted new samples. A WAV can go to a pipe, never to a file."""
    require(stat.S_ISFIFO(os.fstat(sys.stdout.fileno()).st_mode))
    operation='audio' if source=='mix' else 'audio.'+source
    scope=(await request(root,'status')).get('session')
    if not scope:return False
    pcm=bytearray()
    last=-1
    deadline=time.monotonic()+seconds
    while len(pcm)<seconds*32000:
        left=deadline-time.monotonic()
        if left<=0:break
        try:reply=await asyncio.wait_for(request(root,operation,scope=scope),left)
        except TimeoutError:break
        if reply.get('error')=='busy':
            await asyncio.sleep(.05)
            continue
        if 'error' in reply:return False
        if reply['data'] and reply['seq']>last:
            last=reply['seq']
            pcm.extend(base64.b64decode(reply['data'],validate=True))
        await asyncio.sleep(.09)
    if not pcm or (await request(root,'status')).get('session')!=scope:return False
    output=io.BytesIO()
    with wave.open(output,'wb') as record:
        record.setparams((1,2,16000,0,'NONE',''))
        record.writeframes(pcm[:seconds*32000])
    sys.stdout.buffer.write(output.getbuffer())
    return True


async def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory',type=Path)
    parser.add_argument('operation',choices=(*OPS,'status','page.begin','listen'))
    parser.add_argument('revision',nargs='?',type=int)
    parser.add_argument('file',nargs='?',type=Path)
    parser.add_argument('--seconds',type=int,choices=range(1,21),default=5)
    parser.add_argument('--source',choices=('voice','mic','media','mix'),default='mix')
    args=parser.parse_args()
    op=args.operation
    body=None
    if op=='page.begin':
        require(args.revision and 0<args.revision<=2147483647 and args.file and args.file.is_file())
        require(0<args.file.stat().st_size<=LIMIT)
        with args.file.open('rb') as handle:body=handle.read(LIMIT+1)
        require(0<len(body)<=LIMIT)
        op=f'page.begin {args.revision} {len(body)} {hashlib.sha256(body).hexdigest()}'
    else:require(args.revision is None and args.file is None)
    if op=='listen':
        return 0 if await listen(args.directory,args.seconds,args.source) else 1
    result=await request(args.directory,op,body)
    result.pop('session',None)
    print(json.dumps(result,separators=(',',':')))
    return int('error' in result or result.get('ok') is False)


if __name__=='__main__':
    try:sys.exit(asyncio.run(main()))
    except (Exception,KeyboardInterrupt):
        print('Development request unavailable.',file=sys.stderr)
        sys.exit(1)
