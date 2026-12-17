"""Dial an invitation issued by the phone. No shell, file access or media channel."""
import re, iroh
import asyncio, base64, hashlib, json, os, secrets, sys, time
from pathlib import Path
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from wire import Channel, bind, public
from companion import keys, save, health

ALPN=b'genie/phone/2'
ENVELOPE=b'genie/phone/1'
ALPHABET='23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
def identity(code,side):
    return hashlib.sha256(('genie/phone/2/'+side+'/'+code).encode()).digest()
def key_info(key):
    raw=base64.b64decode(key,validate=True)
    pub=serialization.load_der_public_key(raw)
    if not isinstance(pub,rsa.RSAPublicKey) or pub.key_size!=2048:raise ValueError()
    return pub,hashlib.sha256(raw).hexdigest()[:8].upper()
def seal(pub,payload):
    secret,iv=os.urandom(32),os.urandom(12)
    key=pub.encrypt(secret,padding.OAEP(mgf=padding.MGF1(hashes.SHA1()),algorithm=hashes.SHA256(),label=None))
    body=AESGCM(secret).encrypt(iv,json.dumps(payload).encode(),ENVELOPE)
    return {k:base64.b64encode(v).decode() for k,v in dict(key=key,iv=iv,body=body).items()}
async def prove_device(ch,pub):
    challenge=secrets.token_hex(32)
    await ch.send(json.dumps(seal(pub,dict(challenge=challenge))).encode())
    if not secrets.compare_digest(await asyncio.wait_for(ch.read(),12),challenge.encode()):raise ValueError()

def publish(phase,**values):
    tmp=out.with_suffix('.tmp')
    tmp.write_text(json.dumps(dict(phase=phase,**values)))
    tmp.replace(out)
def parse_invite(text):
    """Copy/Share includes a key pin. A manually entered code needs visual verification."""
    if not isinstance(text,str) or len(text)>160:raise ValueError('invalid invitation')
    payload=text.strip().removeprefix('GENIE-ASSISTANT ').strip()
    pin,sep,code=payload.partition(':')
    if not sep:pin,code='',payload
    elif not re.fullmatch('[0-9a-f]{64}',pin):raise ValueError('invalid fingerprint')
    code=re.sub(r'[ -]','',code).upper()
    if len(code)!=20 or any(c not in ALPHABET for c in code):raise ValueError('invalid code')
    return code,pin

async def dial(ep,code,pin):
    expected=public(identity(code,'phone'))
    addr=iroh.EndpointAddr(iroh.EndpointId.from_string(expected),None,[])
    for attempt in range(4):
        try:
            conn=await asyncio.wait_for(ep.connect(addr,ALPN),12)
            break
        except Exception:
            if attempt==3:raise
            await asyncio.sleep(1+attempt)
    if str(conn.remote_id())!=expected:raise ValueError('wrong peer')
    ch=Channel(await conn.open_bi())
    # The accepting endpoint needs a first outgoing frame to see our stream.
    await ch.send(ALPN)
    data=json.loads(await asyncio.wait_for(ch.read(),25))
    pub,check=key_info(data['key'])
    actual=hashlib.sha256(base64.b64decode(data['key'],validate=True)).hexdigest()
    if pin and not secrets.compare_digest(pin,actual):raise ValueError('wrong phone')
    await prove_device(ch,pub)
    return conn,ch,pub,check,data.get('diagnostics') is True,data.get('persistent') is True

async def pair(params):
    code,pin=parse_invite(params['invitation'])
    ep=await bind(identity(code,'owner'),ALPN)
    try:
        async with asyncio.timeout(600):
            conn,ch,pub,check,diagnostics,durable=await dial(ep,code,pin)
            expires=int(time.time())+300
            publish('verify',check=check,expires=expires,pinned=bool(pin),diagnostics=diagnostics)
            while not approval.exists():
                if time.time()>=expires:raise TimeoutError()
                await asyncio.sleep(.2)
            if not secrets.compare_digest(approval.read_text().strip(),check):raise ValueError()
            approval.unlink()
            # Read the app key only after the owner approves this phone's public key.
            material=dict(url=params['url'],session=params['session'],token=Path(params['keyFile']).read_text().strip())
            directory=Path(params['directory']) if params.get('directory') else None
            if directory:
                material['link'],owner=keys()
                # Stage locally before the irreversible phone-side commit.
                save(directory/'pending.json',owner)
            await ch.send(json.dumps(seal(pub,material)).encode())
            if await asyncio.wait_for(ch.read(),15)!=b'stored':raise ValueError()
            if directory:
                os.replace(directory/'pending.json',directory/'owner.json')
        if not diagnostics or (directory and durable):
            publish('paired')
            await ch.send(b'ok')
            await asyncio.sleep(1)
            return
        async with asyncio.timeout(900):
            await ch.send(b'live')
            while True:
                msg=await asyncio.wait_for(ch.read(),12)
                if msg==b'end':break
                values=health(json.loads(msg))
                publish('live',**values,at=int(time.time()))
                await ch.send(b'ok')
    finally:
        await ep.close()

if __name__=='__main__':
    os.umask(0o077)
    out=Path(sys.argv[1])
    approval=out.with_suffix('.approve')
    approval.unlink(missing_ok=True)
    publish('starting')
    try:asyncio.run(pair(json.load(sys.stdin)))
    except Exception as error:
        prev=json.loads(out.read_text()).get('phase')
        if prev not in ['live','paired']:publish('expired',reason=type(error).__name__)
    finally:
        state=json.loads(out.read_text()).get('phase')
        if state not in ['paired','expired']:publish('ended' if state=='live' else 'expired')
        approval.unlink(missing_ok=True)
