"""Local developer console. Only the foreground phone can open a lease."""
import argparse, asyncio, base64, hashlib, io, json, os, re, secrets, stat, sys, time, unicodedata, wave
from pathlib import Path

SOCKET='dev.sock'
UPDATES=('update.check','update.status')
MAX=184320
LIMIT=16777216
UPLOAD=re.compile(r'page[.]begin ([1-9][0-9]{0,9}) ([1-9][0-9]{0,7}) ([0-9a-f]{64})')
TALK_LIMIT=576000  # Twelve seconds of mono PCM16-LE at 24 kHz.
TALK_UPLOAD=re.compile(r'talk[.]begin ([0-9a-f]{16}) ([1-9][0-9]{3,5}) ([0-9a-f]{64})')
TALK_PLAY=re.compile(r'talk[.]play[.]([0-9a-f]{16})')
FILTERS=('all','unread','favorites','groups')
ACTIONS={'jerry.open':'Preview Jerry','jerry.close':'Close Jerry',
         'menu.open':'Menu','menu.close':'Close menu',
         'releases.open':'Releases','releases.close':'Close releases',
         'list.top':'Top','list.up':'Scroll up','list.down':'Scroll down','list.bottom':'Bottom',
         **{'filter.'+name:name.title() for name in FILTERS}}
OPS=('inspect','frame','audio','audio.voice','audio.mic','audio.media',*ACTIONS,
     'stop','page.status','page.restore')
ROLES=set('button header list input bubble media panel row status'.split())
ERRORS=set('inactive unavailable denied blocked busy stale oversize timeout failed unsupported invalid interrupted unsafe closed expired cancelled'.split())
MAGIC=re.compile(r'magic[.](?:poll|ack[.][a-f0-9]{16}[.][a-f0-9]{16}|tune[.][a-f0-9]{16}[.](?:[1-9]|[1-5][0-9]|6[0-4])[.](?:[89]|[1-3][0-9]|4[0-8])[.][01])')
LAB_POLL='lab.poll'
HANDOFF_POLL='handoff.poll'
LONG_HANDOFF='handoff.extended'
HANDOFF_READS=(HANDOFF_POLL,LONG_HANDOFF)
CAPTION_POLL='caption.poll'
LIVE_POLL='caption.live'
LIVE_ACK=re.compile(r'caption[.]live[.]ack[.]([0-9a-f]{16})')
CAPTION_ACK=re.compile(r'caption[.]ack[.]([0-9a-f]{16})')
LAB_ID=re.compile('[0-9a-f]{16}')
DEV_LABELS={
    'devTalk':frozenset('idle playing played stopped failed disabled'.split()),
    'devLabSource':frozenset('none live tool'.split()),
    'devLabSpeech':frozenset('idle requested accepted rejected'.split()),
    'devTool':frozenset('idle delegated text local lab ending invalid unavailable checking no-action too-long'.split()),
    'devRoute':frozenset('muted headset speaker earpiece unknown focus-denied interrupted'.split()),
    'devHandoff':frozenset('idle pending accepted returned expired failed'.split()),
    'devLive':frozenset('idle attempt requested connecting listening speaking local pending returned failed blocked ended'.split()),
    'devFault':frozenset('live-model mic busy account live-start live-sdp live-event limit blocked timeout cancelled unsafe unavailable offline live-session live-link live-version live-closed subscription credits rejected unknown none'.split()),
}
BULLETIN_HIDDEN=re.compile(r'[\u034f\u115f-\u1160\u17b4-\u17b5\u180b-\u180f\u2800\u3164\ufe00-\ufe0f\uffa0\U000e0100-\U000e01ef]')
LAB_SYMBOLS=re.compile(
    r'[\u2600-\u2604\u260e\u2611\u2614-\u2615\u2618\u261d\u2620\u2622-\u2623\u2626\u262a\u262e-\u262f'
    r'\u2638-\u263a\u2640\u2642\u2648-\u2653\u265f-\u2660\u2663\u2665-\u2666\u2668\u267b\u267e-\u267f'
    r'\u2692-\u2697\u2699\u269b-\u269c\u26a0-\u26a1\u26a7\u26aa-\u26ab\u26b0-\u26b1\u26bd-\u26be'
    r'\u26c4-\u26c5\u26c8\u26ce-\u26cf\u26d1\u26d3-\u26d4\u26e9-\u26ea\u26f0-\u26f5\u26f7-\u26fa'
    r'\u26fd\u2702\u2705\u2708-\u270d\u270f\u2712\u2714\u2716\u271d\u2721\u2728\u2733-\u2734\u2744'
    r'\u2747\u274c\u274e\u2753-\u2755\u2757\u2763-\u2764\u2795-\u2797\u27a1\u27b0\u27bf]')


def lab_emoji(code):
    """A canonical lowercase hex scalar, never a transcript or a sequence."""
    if type(code) is not str or not re.fullmatch('[1-9a-f][0-9a-f]{3,4}',code):return False
    n=int(code,16)
    return bool(LAB_SYMBOLS.fullmatch(chr(n)) or 0x1f300<=n<=0x1f64f or
                0x1f680<=n<=0x1f6ff or 0x1f900<=n<=0x1faff)


def lab_reply(op):
    if not op.startswith('emoji.'):return False
    fields=op.split('.')
    return len(fields)==3 and bool(LAB_ID.fullmatch(fields[1])) and lab_emoji(fields[2])


def plain(text,limit):
    return (type(text) is str and 1<=len(text)<=limit and text.isprintable() and not BULLETIN_HIDDEN.search(text)
            and any(c!=' ' and not unicodedata.category(c).startswith('M') for c in text))


def handoff_reply(op):
    if not op.startswith('respond.'):return False
    fields=op.split('.')
    return len(fields)==3 and bool(LAB_ID.fullmatch(fields[1])) and is_bulletin('bulletin.'+fields[2])


def is_readout(op):
    return op.startswith('readout.') and is_bulletin('bulletin.'+op[8:])


def talk_upload(op):
    fields=TALK_UPLOAD.fullmatch(op)
    if fields and 4800<=int(fields[2])<=TALK_LIMIT and int(fields[2])%2==0:return fields


def scoped(op):
    return (bool(MAGIC.fullmatch(op)) or op in (LAB_POLL,*HANDOFF_READS,CAPTION_POLL,LIVE_POLL) or bool(CAPTION_ACK.fullmatch(op) or LIVE_ACK.fullmatch(op))
            or lab_reply(op) or handoff_reply(op) or is_bulletin(op) or is_readout(op)
            or op=='talk.stop' or bool(TALK_PLAY.fullmatch(op) or talk_upload(op)))


def bulletin_op(data):
    if type(data) is not bytes or not 1<=len(data)<=640:return None
    try:text=data.decode('utf-8')
    except UnicodeDecodeError:return None
    if not plain(text,160):return None
    return 'bulletin.'+data.hex()


def is_bulletin(op):
    return bool(re.fullmatch(r'bulletin[.](?:[0-9a-f]{2}){1,640}',op) and bulletin_op(bytes.fromhex(op[9:]))==op)


def require(valid):
    if not valid:raise ValueError()


def integer(value,lo=0,hi=2147483647):
    require(type(value) is int and lo<=value<=hi)
    return value


def box(row):
    require(type(row) is list and len(row)==4)
    return [integer(n,-65535,65535) for n in row]


def observation(value):
    """Drop unknown versions and extra fields without interrupting the live feed."""
    if type(value) is not dict:return None
    seq,kind,target=(value.get(k) for k in ('seq','kind','target'))
    if type(seq) is not int or not 0<seq<=2147483647:return None
    if type(kind) is not str or type(target) is not str:return None
    if kind in ('delay','recovered','repeated'):
        allowed=('chat','calls','wishes','projects','conversation','menu','back','send')
    elif kind=='clipped':allowed=('navigation','header','composer')
    elif kind in ('slow','error'):allowed=('interface',)
    else:return None
    if target in allowed:return dict(seq=seq,kind=kind,target=target)


def project(op,value):
    """Project only bounded, recognized values for each explicit request."""
    require(type(value) is dict)
    if op.startswith('bulletin.'):
        require(is_bulletin(op))
        return dict(ok=value.get('ok') is True and 'error' not in value)
    if 'error' in value:
        e=value['error']
        return dict(error=e if e in ERRORS else 'failed')
    if op.startswith('talk.'):
        require(scoped(op) and type(value.get('ok')) is bool)
        return dict(ok=value['ok'])
    if op.startswith('magic.'):
        require(MAGIC.fullmatch(op) and value.get('ok') is True)
        if op.startswith('magic.ack.'):return dict(ok=True)
        out=dict(ok=True,version=integer(value['version'],0,64))
        if op.startswith('magic.tune.'):
            require(out['version']==int(op.split('.')[3]))
            return out
        require(LAB_ID.fullmatch(value['session']) and type(value['preview']) is bool)
        out.update(session=value['session'],preview=value['preview'])
        if 'id' in value:
            require(LAB_ID.fullmatch(value['id']) and value.get('role') in ('user','assistant','tool'))
            require(type(value.get('done')) is bool and type(value.get('input')) is str and len(value['input'])<=1600)
            # Transcripts can legitimately contain line breaks, bidi controls and
            # emoji selectors. Never let them terminate the development lease.
            text=''.join(c if c.isprintable() and not BULLETIN_HIDDEN.search(c) else ' ' for c in value['input'])
            out.update(id=value['id'],role=value['role'],input=text if plain(text,1600) else '[...]',done=value['done'])
        return out
    if op in (CAPTION_POLL,LIVE_POLL):
        require(value.get('ok') is True)
        if not value.keys() & {'id','seq','done','input'}:return dict(ok=True)
        require(type(value.get('id')) is str and LAB_ID.fullmatch(value['id']))
        require(type(value.get('done')) is bool and plain(value.get('input'),1600))
        out=dict(ok=True,id=value['id'],seq=integer(value.get('seq'),1),done=value['done'],input=value['input'])
        if op==LIVE_POLL:
            require(value.get('role')=='live')
            out['role']='live'
        else:require('role' not in value)
        return out
    if op.startswith('caption.'):require(CAPTION_ACK.fullmatch(op) or LIVE_ACK.fullmatch(op))
    if op in HANDOFF_READS:
        require(value.get('ok') is True)
        if 'id' not in value and 'input' not in value:return dict(ok=True)
        require(type(value.get('id')) is str and LAB_ID.fullmatch(value['id']) and plain(value.get('input'),1600 if op==LONG_HANDOFF else 400))
        return dict(ok=True,id=value['id'],input=value['input'])
    if op.startswith('respond.'):require(handoff_reply(op))
    if op==LAB_POLL:
        require(value.get('ok') is True)
        if 'id' not in value and 'emoji' not in value:return dict(ok=True)
        require(type(value.get('id')) is str and LAB_ID.fullmatch(value['id']) and lab_emoji(value.get('emoji')))
        return dict(ok=True,id=value['id'],emoji=value['emoji'])
    if op.startswith('emoji.'):require(lab_reply(op))
    if op.startswith('audio'):
        require(value.get('format')=='pcm16' and value.get('rate')==16000 and value.get('channels')==1)
        data=value['data']
        require(type(data) is str and len(data)<=21336)
        n=len(base64.b64decode(data,validate=True))
        require(n<=16000 and n%2==0)
        return dict(format='pcm16',rate=16000,channels=1,data=data,seq=integer(value['seq']))
    if op in ('inspect','frame'):
        screen,phase=value['screen'],value['phase']
        require(screen in ('inbox','menu','jerry','releases','other') and phase in ('idle','preview','setup','waiting','active'))
        out=dict(screen=screen,phase=phase)
        if op=='inspect':
            if value.get('magicRelay') is True:out['magicRelay']=True
            if value.get('captions') is True:out['captions']=True
            if type(value.get('labTalk')) is bool:out['labTalk']=value['labTalk']
            if value.get('readout') is True:out['readout']=True
            if value.get('liveCaptions') is True:out['liveCaptions']=True
            if value.get('handoff') is True:
                out['handoff']=True
                if value.get('longHandoff') is True:out['longHandoff']=True
            if value.get('lab') is True:out['lab']=True
            if type(value.get('bulletin')) is bool:out['bulletin']=value['bulletin']
            for field in ('devAttempt','devStep','firstPreviewMs','lastFinalMs','lastTaskMs','lastEmojiMs'):
                n=value.get(field)
                if type(n) is int and 0<=n<=2147483647:out[field]=n
            for field,allowed in DEV_LABELS.items():
                label=value.get(field)
                if type(label) is str and label in allowed:out[field]=label
        for key in ('width','height','build','ui','playback','rx','level','age','seconds','errors','errorLine'):
            if key in value:out[key]=integer(value[key],-1 if key=='age' else 0)
        fact=observation(value.get('observation'))
        if fact:out['observation']=fact
        fault=value.get('fault','none')
        if re.fullmatch(r'(?:page|reload)-(?:type|reference|syntax|promise|resource|policy|console)',fault):
            out['fault']=fault
        for key in ('voice','mic','media'):
            if key in value:out[key]=value[key] is True
        if 'filter' in value:
            require(value['filter'] in (*FILTERS,'other'))
            out['filter']=value['filter']
        for key in ('scrollY','scrollMax'):
            if key in value:
                n=value[key]
                require(type(n) in (int,float) and 0<=n<=2147483647)
                out[key]=n
        if 'rect' in value:out['rect']=box(value['rect']) if value['rect'] is not None else None
        actions=value.get('actions',[])
        require(type(actions) is list and len(actions)<=len(OPS))
        out['actions']=list(dict.fromkeys(a for a in actions if a in ACTIONS))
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
    if op in UPDATES:
        state=value['status']
        require(state in ('online','checking','disabled','limited','busy','unconfirmed'))
        out['status']=state
        if 'build' in value:out['build']=integer(value['build'],44,2100000000)
        if 'chatUi' in value:out['chatUi']=integer(value['chatUi'],out['build'],2100000000)
        if (op=='update.status' and out['ok'] and state=='online' and 'chatUi' in out
                and type(value.get('development')) is bool):
            out['development']=value['development']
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


class ArrivalTimes:
    """Comparable arrival times on this bridge only. Never store speech."""
    def __init__(self):
        self.at={}
        self.ids={}
        self.attempt=None
        self.origin=time.monotonic_ns()
    def observe(self,op,data):
        if op=='inspect':
            attempt=data.get('devAttempt')
            if attempt!=self.attempt:
                self.attempt=attempt
                self.at.clear()
                self.ids.clear()
            data.update(self.at)
            return
        uid=data.get('id')
        if not uid:return
        if op==CAPTION_POLL:
            if self.ids.get('utterance')!=uid:
                self.ids['utterance']=uid
                self.at.pop('firstPreviewMs',None)
                self.at.pop('lastFinalMs',None)
            key='lastFinalMs' if data['done'] else 'firstPreviewMs'
        elif op in HANDOFF_READS:key='lastTaskMs'
        elif op==LAB_POLL:key='lastEmojiMs'
        else:return
        if self.ids.get(key)!=uid:
            self.ids[key]=uid
            self.at[key]=(time.monotonic_ns()-self.origin)//1000000


class Session:
    """Single request in flight. A lost response never causes an automatic replay."""
    def __init__(self,channel):
        self.channel=channel
        self.arrivals=ArrivalTimes()
        # Local continuity guard. Never pass this generation to the phone or logs.
        self.generation=secrets.token_hex(8)
        self.slot=asyncio.Lock()
        self.seq=0
        self.pending=None
        self.open=True
        self.readout_capable=False
        self.talk_capable=False
        self.talk_expected=None
        self.talk_until=0
        self.magic_capable=False
        self.live_capable=False
        self.live_expected=None
        self.live_consumed=None
        self.caption_capable=False
        self.caption_expected=None
        self.caption_consumed=None
        self.handoff_capable=False
        self.long_handoff_capable=False
        self.handoff_expected=None
        self.handoff_consumed=None
        self.lab_capable=False
        self.bulletin_capable=False
        self.lab_expected=None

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
        # Drop competing polls. Let an action or signed preview take a slot after
        # one viewer read, without replaying a request already sent to Android.
        action=op in ACTIONS or lab_reply(op) or op.startswith(('bulletin.','readout.','respond.','caption.ack.','caption.live.ack.','talk.'))
        if self.slot.locked() and not action and not op.startswith('page.'):return dict(error='busy')
        try:await asyncio.wait_for(self.slot.acquire(),.35 if action else 1.8)
        except TimeoutError:return dict(error='busy')
        try:return await self.dispatch(op,reader,writer,owns)
        finally:self.slot.release()

    async def dispatch(self,op,reader,writer,owns):
        if not self.open or not owns():return dict(error='inactive')
        # Unknown operations close legacy streams. Only probe a phone which
        # explicitly advertised support on this lease. Consume before sending.
        if op.startswith('magic.') and (not self.magic_capable or not MAGIC.fullmatch(op)):
            return dict(error='unsupported')
        if op.startswith('readout.'):
            if not self.readout_capable or not is_readout(op):return dict(error='unsupported')
            self.readout_capable=False
        clip=talk_upload(op)
        if op.startswith('talk.'):
            if not self.talk_capable:return dict(error='unsupported')
            if clip:
                if self.talk_expected and time.monotonic()<self.talk_until:return dict(error='busy')
            elif op!='talk.stop' and (op!=self.talk_expected or time.monotonic()>=self.talk_until):
                return dict(error='stale')
            # Consume before dispatch. A lost play or stop receipt must never cause a replay.
            self.talk_expected=None
        if op==LIVE_POLL:
            if not self.live_capable:return dict(error='unsupported')
            self.live_expected=None
        elif op.startswith('caption.live.'):
            ack=LIVE_ACK.fullmatch(op)
            if not self.live_capable or not ack or ack[1]!=self.live_expected:return dict(error='stale')
            self.live_consumed=self.live_expected
            self.live_expected=None
        elif op==CAPTION_POLL:
            if not self.caption_capable:return dict(error='unsupported')
            self.caption_expected=None
        elif op.startswith('caption.'):
            ack=CAPTION_ACK.fullmatch(op)
            if not self.caption_capable or not ack or ack[1]!=self.caption_expected:return dict(error='stale')
            self.caption_consumed=self.caption_expected
            self.caption_expected=None
        if op in HANDOFF_READS and not self.handoff_capable:return dict(error='unsupported')
        if op==LONG_HANDOFF and not self.long_handoff_capable:return dict(error='unsupported')
        if op.startswith('respond.'):
            if not self.handoff_capable or not handoff_reply(op) or op.split('.')[1]!=self.handoff_expected:
                return dict(error='stale')
            self.handoff_consumed=self.handoff_expected
            self.handoff_expected=None
        if op==LAB_POLL and not self.lab_capable:return dict(error='unsupported')
        if op.startswith('bulletin.'):
            if not self.bulletin_capable or not is_bulletin(op):return dict(ok=False)
            self.bulletin_capable=False
        if op.startswith('emoji.'):
            if not self.lab_capable or op!=self.lab_expected:return dict(error='stale')
            self.lab_expected=None
        self.seq+=1
        upload=clip or UPLOAD.fullmatch(op)
        try:
            self.pending=asyncio.get_running_loop().create_future()
            await self.channel.send(f'{self.seq} {op}'.encode())
            result=await asyncio.wait_for(asyncio.shield(self.pending),6)
            if upload and result==b'ready':
                self.pending=asyncio.get_running_loop().create_future()
                writer.write(b'ready\n')
                await writer.drain()
                remaining=int(upload[2])
                async with asyncio.timeout(12 if clip else 40):
                    while remaining:
                        block=await asyncio.wait_for(reader.readexactly(min(remaining,131072)),4)
                        require(owns() and self.open)
                        await asyncio.wait_for(self.channel.writer.write_all(block),5)
                        remaining-=len(block)
                result=await asyncio.wait_for(asyncio.shield(self.pending),12)
            elif clip:
                # Android may deny the header. A positive response without the body is invalid.
                data=project(op,json.loads(result))
                return data if not data.get('ok') else dict(error='invalid')
            require(owns())
            data=project(op,json.loads(result))
            self.arrivals.observe(op,data)
            if op=='inspect':
                self.readout_capable=data.get('readout') is True
                self.talk_capable=data.get('labTalk') is True and data.get('devTalk')!='disabled'
                if not self.talk_capable:self.talk_expected=None
                self.caption_capable=data.get('captions') is True
                self.magic_capable=data.get('magicRelay') is True
                self.live_capable=self.caption_capable and data.get('liveCaptions') is True
                if not self.live_capable:self.live_expected=None
                if not self.caption_capable:self.caption_expected=None
                self.handoff_capable=data.get('handoff') is True
                self.long_handoff_capable=self.handoff_capable and data.get('longHandoff') is True
                if not self.handoff_capable:self.handoff_expected=None
                self.bulletin_capable=data.get('bulletin') is True
                self.lab_capable=data.get('lab') is True
                if not self.lab_capable:self.lab_expected=None
            elif clip and data.get('ok') is True:
                self.talk_expected='talk.play.'+clip[1]
                self.talk_until=time.monotonic()+8
            elif op==LIVE_POLL and 'id' in data:
                if data['id']==self.live_consumed:return dict(ok=True)
                if data['done']:self.live_expected=data['id']
            elif op==CAPTION_POLL and 'id' in data:
                # Do not retain input. A preview never authorizes an ACK or a tool.
                if data['id']==self.caption_consumed:return dict(ok=True)
                if data['done']:self.caption_expected=data['id']
            elif op in HANDOFF_READS:
                self.handoff_expected=data.get('id')
                if self.handoff_expected and self.handoff_expected==self.handoff_consumed:
                    self.handoff_expected=None
                    return dict(ok=True)
            elif op==LAB_POLL:
                self.lab_expected=f"emoji.{data['id']}.{data['emoji']}" if 'id' in data else None
            return data
        except (Exception,asyncio.CancelledError) as exc:
            self.open=False
            # Discard stream on malformed input or a partial transfer.
            try:await asyncio.wait_for(self.channel.writer.finish(),1)
            except Exception:pass
            return dict(error='timeout' if isinstance(exc,TimeoutError) else 'interrupted')
        finally:self.pending=None


async def watch_connection(conn,directory,owns,update=None):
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
            require(op in (*OPS,*UPDATES,'status') or upload and int(upload[1])<=2147483647 and int(upload[2])<=LIMIT
                    or scope and scoped(op))
            target=session
            require(owns())
            if op=='status':
                result=dict(state='active',session=target.generation,magicRelay=True,readoutRelay=True,talkRelay=True,labRelay=True,handoffRelay=True,longHandoffRelay=True,captionRelay=True,liveCaptionRelay=True) if target and target.open else dict(state='waiting')
            elif op in UPDATES:
                # Independent of the optional UI-sharing lease, no access to its stream.
                require(scope is None and update)
                result=await update(op)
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
    server=await asyncio.start_unix_server(local,path=str(path),limit=1340,backlog=4)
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
        clip=talk_upload(op)
        upload=clip or UPLOAD.fullmatch(op)
        if clip:
            require(scope and type(body) is bytes and len(body)==int(clip[2]) and hashlib.sha256(body).hexdigest()==clip[3])
        elif upload:require(body is not None and len(body)==int(upload[2])<=LIMIT)
        else:require((op in (*OPS,*UPDATES,'status') or scope and scoped(op)) and body is None)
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
                status=dict(state='active',session=reply['session'])
                if reply.get('magicRelay') is True:status['magicRelay']=True
                if reply.get('talkRelay') is True:status['talkRelay']=True
                if reply.get('readoutRelay') is True:status['readoutRelay']=True
                if reply.get('captionRelay') is True:status['captionRelay']=True
                if reply.get('liveCaptionRelay') is True:status['liveCaptionRelay']=True
                if reply.get('handoffRelay') is True:
                    status['handoffRelay']=True
                    if reply.get('longHandoffRelay') is True:status['longHandoffRelay']=True
                if reply.get('labRelay') is True:status['labRelay']=True
                return status
            return dict(state=reply['state'])
        return project(op,reply)
    except Exception as exc:
        if op=='status':return dict(state='offline')
        return dict(error='timeout' if isinstance(exc,TimeoutError) else 'unavailable')
    finally:
        if writer:writer.close()


def observed(op,before,after):
    """Require the particular transition, never just an accepted action."""
    item,command=op.split('.')
    if command=='open':
        return (before['screen']!=item and after['screen']==item and
                (item!='jerry' or after['phase']=='preview'))
    if command=='close':return before['screen']==item and after['screen']=='inbox'
    if before['screen']!=after['screen']:return False
    if item=='filter':
        return 'filter' in before and before['filter']!=command and after.get('filter')==command
    if 'scrollY' not in before or 'scrollY' not in after:return False
    a,b=before['scrollY'],after['scrollY']
    if command=='up':return b<a
    if command=='down':return b>a
    if command=='top':return b<a and b<=1
    return command=='bottom' and b>a and 'scrollMax' in after and abs(after['scrollMax']-b)<=1


async def action(root,op,*,verify=False,scope=None,expected=None):
    """Read the current offer, dispatch once, and optionally check a new observation."""
    require(op in ACTIONS)
    started=time.monotonic()
    result=dict(action=op,ok=False)
    if verify:result['verified']=False
    if scope is None:scope=(await request(root,'status')).get('session')
    if not scope:return dict(result,error='inactive')

    async def sample(until):
        while (left:=until-time.monotonic())>0:
            try:data=await asyncio.wait_for(request(root,'inspect',scope=scope),left)
            except TimeoutError:break
            if data.get('error')!='busy':return data
            await asyncio.sleep(.05)
        return dict(error='timeout')

    def summary(data):
        return {k:data[k] for k in ('build','ui','screen','phase','filter','scrollY','scrollMax') if k in data}

    before=await sample(started+1.8)
    if 'error' in before:return dict(result,error=before['error'])
    if verify:result['before']=summary(before)
    if expected and expected!=(before['screen'],before['phase']):return dict(result,error='stale')
    if op not in before['actions']:return dict(result,error='not-offered')
    # The phone rechecks the offer at execution time. Never retry a mutation,
    # even when a busy response, timeout or disconnect leaves its outcome unclear.
    ack=await request(root,op,scope=scope)
    if not verify:return ack
    result['accepted']=ack.get('ok') is True
    if not result['accepted']:return dict(result,error=ack.get('error','denied'))
    deadline=time.monotonic()+3
    while time.monotonic()<deadline:
        after=await sample(deadline)
        if 'error' in after:return dict(result,error=after['error'])
        result['after']=summary(after)
        if observed(op,before,after):
            if (await request(root,'status')).get('session')!=scope:return dict(result,error='stale')
            return dict(result,ok=True,verified=True,elapsedMs=round((time.monotonic()-started)*1000))
        await asyncio.sleep(.08)
    return dict(result,error='unconfirmed')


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


async def update_check(root,targets,seconds):
    """Send one hint. An optional wait reads only live local heartbeat metadata."""
    def pairing():
        p=(Path(root)/'owner.json').stat()
        return p.st_dev,p.st_ino,p.st_mtime_ns
    owner=pairing()
    receipt=await request(root,'update.check')
    if not targets or receipt.get('status') not in ('checking','busy','limited'):return receipt
    deadline=time.monotonic()+seconds
    latest=receipt
    while True:
        if owner!=pairing():return dict(ok=False,error='stale')
        if all(latest.get(k)==v for k,v in targets.items()):
            return dict(latest,ok=True,verified=True,check=receipt['status'])
        if time.monotonic()>=deadline:
            return dict(ok=False,verified=False,error='unconfirmed',check=receipt['status'])
        await asyncio.sleep(.75)
        latest=await request(root,'update.status')
        latest.pop('development',None)


async def talk(root,pcm=None,*,expected_scope=None):
    """Stop or submit one bounded clip. Acknowledgement does not prove audible output."""
    if pcm is not None and (type(pcm) is not bytes or not 4800<=len(pcm)<=TALK_LIMIT or len(pcm)%2):
        return dict(ok=False,error='invalid')
    state=await request(root,'status')
    scope=state.get('session')
    if expected_scope is not None and scope!=expected_scope:return dict(ok=False,error='stale')
    if not scope or state.get('talkRelay') is not True:return dict(ok=False,error='unsupported')
    # Retry only the availability check if another reader holds the transport.
    for _ in range(16):
        view=await request(root,'inspect',scope=scope)
        if view.get('error')!='busy':break
        await asyncio.sleep(.05)
    if view.get('labTalk') is not True or view.get('devTalk')=='disabled':
        return dict(ok=False,error=view.get('error','denied'))
    op='talk.stop'
    if pcm is not None:
        uid=secrets.token_hex(8)
        op=f'talk.begin {uid} {len(pcm)} {hashlib.sha256(pcm).hexdigest()}'
        stage=await request(root,op,pcm,scope=scope)
        if stage.get('ok') is not True:return dict(ok=False,error=stage.get('error','failed'))
        op='talk.play.'+uid
    ack=await request(root,op,scope=scope)
    if ack.get('ok') is not True:return dict(ok=False,error=ack.get('error','failed'))
    if (await request(root,'status')).get('session')!=scope:return dict(ok=False,error='stale')
    return dict(ok=True,submitted=True) if pcm is not None else dict(ok=True)


async def bulletin(root,data,*,readout=False):
    """One fresh offer and one send on the same active lease. Never retry."""
    op=bulletin_op(data)
    if not op:return dict(ok=False)
    status=await request(root,'status')
    scope=status.get('session')
    if not scope:return dict(ok=False)
    if readout:
        if status.get('readoutRelay') is not True:return dict(ok=False)
        op='readout.'+op[9:]
    # Contended reads may retry before the sole mutation on this lease.
    for _ in range(16):
        view=await request(root,'inspect',scope=scope)
        if view.get('readout' if readout else 'bulletin') is True:break
        if view.get('error')!='busy':return dict(ok=False)
        await asyncio.sleep(.05)
    else:return dict(ok=False)
    ack=await request(root,op,scope=scope)
    return dict(ok=ack.get('ok') is True and (await request(root,'status')).get('session')==scope)


async def main():
    # Keep message content out of command lines, argument errors and diagnostics.
    if sys.argv[2:3] in (['talk'],['talk.stop']):
        result=dict(ok=False,error='invalid')
        if len(sys.argv)==3:
            pcm=sys.stdin.buffer.read(TALK_LIMIT+1) if sys.argv[2]=='talk' else None
            result=await talk(Path(sys.argv[1]),pcm)
        print(json.dumps(result,separators=(',',':')))
        return int(not result['ok'])
    if sys.argv[2:3] in (['bulletin'],['readout']):
        result=dict(ok=False)
        if len(sys.argv)==3:result=await bulletin(Path(sys.argv[1]),sys.stdin.buffer.read(641),readout=sys.argv[2]=='readout')
        print(json.dumps(result,separators=(',',':')))
        return int(not result['ok'])
    parser=argparse.ArgumentParser(description=__doc__,epilog='DIR bulletin reads up to 160 printable UTF-8 characters from stdin without a newline. '
        'DIR talk reads 0.1–12 seconds of raw mono PCM16-LE at 24000 Hz from stdin. DIR talk.stop stops Lab audio.')
    parser.add_argument('directory',type=Path)
    parser.add_argument('operation',choices=(*OPS,*UPDATES,'status','page.begin','listen'))
    parser.add_argument('revision',nargs='?',type=int)
    parser.add_argument('file',nargs='?',type=Path)
    parser.add_argument('--seconds',type=int)
    parser.add_argument('--wait-build',type=int,help='Wait for the exact installed APK build after update.check')
    parser.add_argument('--wait-ui',type=int,help='Wait for a healthy active UI with timing permission')
    parser.add_argument('--source',choices=('voice','mic','media','mix'),default='mix')
    parser.add_argument('--verify',action='store_true',help='Observe the effect of one offered UI action')
    args=parser.parse_args()
    op=args.operation
    if args.verify and op not in ACTIONS:parser.error('--verify requires a UI action')
    targets={k:integer(v,44,2100000000) for k,v in (('build',args.wait_build),('chatUi',args.wait_ui)) if v is not None}
    if targets and op!='update.check':parser.error('Version targets require update.check')
    if args.seconds is None:args.seconds=90 if targets else 5
    require(1<=args.seconds<=(300 if targets else 20))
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
    if op=='update.check':result=await update_check(args.directory,targets,args.seconds)
    elif op in ACTIONS:result=await action(args.directory,op,verify=args.verify)
    else:result=await request(args.directory,op,body)
    result.pop('session',None)
    result.pop('magicRelay',None)
    result.pop('readoutRelay',None)
    result.pop('talkRelay',None)
    result.pop('captionRelay',None)
    result.pop('liveCaptionRelay',None)
    result.pop('handoffRelay',None)
    result.pop('longHandoffRelay',None)
    result.pop('labRelay',None)
    print(json.dumps(result,separators=(',',':')))
    return int('error' in result or result.get('ok') is False)


if __name__=='__main__':
    try:sys.exit(asyncio.run(main()))
    except (Exception,KeyboardInterrupt):
        print('Development request unavailable.',file=sys.stderr)
        sys.exit(1)
