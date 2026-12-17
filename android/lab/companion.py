"""Owner companion. One phone per private directory, no API key, no command channel."""
import asyncio, fcntl, json, os, random, secrets, sys, time
from pathlib import Path
import iroh
from wire import Channel, bind, public

ALPN=b'genie/presence/1'

def keys():
    # Neither endpoint ever authenticates a reconnect with the original invitation.
    phone,owner=os.urandom(32),os.urandom(32)
    return dict(secret=phone.hex(),owner=public(owner)),dict(secret=owner.hex(),phone=public(phone))

def save(path,record):
    path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    temp=path.with_name('.'+path.name+'.'+secrets.token_hex(8))
    with open(os.open(temp,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'w') as f:
        json.dump(record,f)
        f.flush()
        if 'secret' in record:os.fsync(f.fileno())
    os.replace(temp,path)

def health(data):
    if data.get('state') not in ['idle','connecting','listening','responding','error']:raise ValueError()
    fault=data.get('fault')
    if fault not in ['','mic','connection','service','pair','auth','model','configuration','unavailable','timeout']:raise ValueError()
    return dict(state=data['state'],assistant=data.get('assistant') is True,fault=fault)

async def connect(ep,phone):
    addr=iroh.EndpointAddr(iroh.EndpointId.from_string(phone),None,[])
    conn=await asyncio.wait_for(ep.connect(addr,ALPN),16)
    if not secrets.compare_digest(str(conn.remote_id()),phone):raise ValueError()
    return conn,Channel(await asyncio.wait_for(conn.open_bi(),6))

async def heartbeat(ch):
    await ch.send(b'ping')
    reply=await asyncio.wait_for(ch.read(),10)
    if reply==b'online':return {}
    if len(reply)>256:raise ValueError()
    return health(json.loads(reply))

async def follow(root,record):
    status=root/'presence.json'
    failures=0
    while True:
        ep=None
        try:
            ep=await asyncio.wait_for(bind(bytes.fromhex(record['secret']),ALPN),32)
            while True:
                try:
                    conn,ch=await connect(ep,record['phone'])
                    while True:
                        info=await heartbeat(ch)
                        failures=0
                        save(status,dict(phase='online',at=int(time.time()),**info))
                        await asyncio.sleep(3 if info else 18)
                except Exception:
                    failures+=1
                    save(status,dict(phase='reconnecting',at=int(time.time())))
                    if failures%4==0:break
                    await asyncio.sleep(min(25,2**min(5,failures-1))+random.random())
        except Exception:
            failures+=1
        finally:
            if ep:
                try:await asyncio.wait_for(ep.close(),4)
                except Exception:pass
        await asyncio.sleep(min(25,failures+1))

async def supervise(root):
    path=root/'owner.json'
    with (root/'monitor.lock').open('a') as lock:
        try:fcntl.flock(lock.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:return
        while path.is_file():
            record=json.loads(path.read_text())
            save(root/'presence.json',dict(phase='reconnecting',at=int(time.time())))
            task=asyncio.create_task(follow(root,record))
            try:
                while not task.done() and path.exists() and json.loads(path.read_text())==record:
                    await asyncio.sleep(2)
            finally:
                task.cancel()
                await asyncio.gather(task,return_exceptions=True)
        (root/'presence.json').unlink(missing_ok=True)

if __name__=='__main__':
    os.umask(0o077)
    asyncio.run(supervise(Path(sys.argv[1])))
