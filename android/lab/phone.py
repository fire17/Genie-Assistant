"""One owner-initiated, five-minute pairing. No shell, file access or media channel."""
import asyncio, base64, hashlib, json, os, secrets, sys, time
from pathlib import Path
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from wire import Channel, bind, public

ALPN=b'genie/phone/1'
ALPHABET='23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
def identity(code,side):
    return hashlib.sha256(('genie/phone/1/'+side+'/'+code).encode()).digest()
def key_info(key):
    raw=base64.b64decode(key,validate=True)
    pub=serialization.load_der_public_key(raw)
    if not isinstance(pub,rsa.RSAPublicKey) or pub.key_size!=2048:raise ValueError()
    return pub,hashlib.sha256(raw).hexdigest()[:8].upper()
def seal(pub,payload):
    secret,iv=os.urandom(32),os.urandom(12)
    key=pub.encrypt(secret,padding.OAEP(mgf=padding.MGF1(hashes.SHA1()),algorithm=hashes.SHA256(),label=None))
    body=AESGCM(secret).encrypt(iv,json.dumps(payload).encode(),ALPN)
    return {k:base64.b64encode(v).decode() for k,v in dict(key=key,iv=iv,body=body).items()}
async def prove_device(ch,pub):
    challenge=secrets.token_hex(32)
    await ch.send(json.dumps(seal(pub,dict(challenge=challenge))).encode())
    if not secrets.compare_digest(await asyncio.wait_for(ch.read(),12),challenge.encode()):raise ValueError()

def health(data):
    if data.get('state') not in ['idle','connecting','listening','responding','error']:raise ValueError()
    fault=data.get('fault')
    if fault not in ['','mic','connection','service','pair','auth','model','configuration','unavailable','timeout']:raise ValueError()
    return dict(state=data['state'],assistant=data.get('assistant') is True,fault=fault)
def publish(phase,**values):
    tmp=out.with_suffix('.tmp')
    tmp.write_text(json.dumps(dict(phase=phase,**values)))
    tmp.replace(out)
async def pair(params):
    code=''.join(secrets.choice(ALPHABET) for _ in range(20))
    expected=public(identity(code,'phone'))
    ep=await bind(identity(code,'owner'),ALPN)
    try:
        async with asyncio.timeout(300):
            expires=int(time.time())+300
            publish('code',code=code,expires=expires)
            while True:
                inc=await ep.accept_next()
                try:
                    async with asyncio.timeout(8):
                        conn=await (await inc.accept()).connect()
                        if str(conn.remote_id())!=expected:
                            conn.close(1,b'unknown')
                            continue
                        ch=Channel(await conn.accept_bi())
                        data=json.loads(await ch.read())
                        pub,check=key_info(data['key'])
                        break
                except Exception:continue
            await prove_device(ch,pub)
            publish('verify',check=check,expires=expires)
            while not approval.exists():await asyncio.sleep(.2)
            if not secrets.compare_digest(approval.read_text().strip(),check):raise ValueError()
            approval.unlink()
            # Read the app key only after the owner approves this phone's public key.
            material=dict(url=params['url'],session=params['session'],token=Path(params['keyFile']).read_text().strip())
            await ch.send(json.dumps(seal(pub,material)).encode())
            if await asyncio.wait_for(ch.read(),15)!=b'stored':raise ValueError()
        if data.get('diagnostics') is not True:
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
