"""Owner companion. One phone per private directory, optional leased development stream."""
import argparse, asyncio, fcntl, json, os, random, secrets, time
from pathlib import Path
import iroh
from wire import Channel, bind, public
from device_dev import watch_connection
from project_orbit import watch as watch_project
from story import History, arm_debug, observation, save

ALPN=b'genie/presence/1'

def keys():
    # Neither endpoint ever authenticates a reconnect with the original invitation.
    phone,owner=os.urandom(32),os.urandom(32)
    return dict(secret=phone.hex(),owner=public(owner)),dict(secret=owner.hex(),phone=public(phone))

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

async def heartbeat(ch, debug=False, wake=False):
    await ch.send(b'wake' if wake else b'time' if debug else b'ping')
    reply=await asyncio.wait_for(ch.read(),10)
    if reply==b'online':return {}
    if len(reply)>16384:raise ValueError()
    data=json.loads(reply)
    if not isinstance(data,dict):raise ValueError()
    if 'build' not in data:
        if len(reply)>256:raise ValueError()
        return health(data)
    info=observation(data)
    if 'chatUi' in info and type(data.get('development')) is bool:
        info['development']=data['development']
    if 'state' in data:info.update(health(data))
    if data.get('updateWake') is True:info['updateWake']=True
    if data.get('projectOrbit') is True:info['projectOrbit']=2 if data.get('orbitDesk') is True else True
    if wake:info['updateCheck']=data.get('updateCheck')
    return info

class UpdateWake:
    """One local hint per authenticated connection at a time. Never replay on reconnect."""
    def __init__(self,owns):
        self.owns=owns
        self.signal=asyncio.Event()
        self.pending=None
        self.capable=False
        self.info={}
        self.development=None
        self.seen=self.next=0

    async def request(self,op):
        now=time.monotonic()
        if not self.seen or now-self.seen>15:return dict(error='stale')
        if op=='update.status':
            status=dict(ok=True,status='online',**self.info)
            if type(self.development) is bool:status['development']=self.development
            return status
        if not self.capable:return dict(error='unsupported')
        if self.pending:return dict(ok=False,status='busy',**self.info)
        if now<self.next:return dict(ok=False,status='limited',**self.info)
        self.next=now+5
        self.pending=asyncio.get_running_loop().create_future()
        self.signal.set()
        try:return await asyncio.wait_for(self.pending,10)
        except TimeoutError:return dict(error='timeout')
        finally:
            self.pending=None
            self.signal.clear()

    def observe(self,info,capable,ack,sent):
        self.seen=time.monotonic()
        self.capable=capable
        # Already consent-filtered by story.observation, never a staged version.
        self.info={k:info[k] for k in ('build','chatUi') if k in info}
        self.development=info.get('development') if 'chatUi' in self.info and 'build' in self.info else None
        if sent is self.pending and sent is not None and not sent.done():
            if ack not in ('checking','busy','limited','disabled'):ack='unconfirmed'
            sent.set_result(dict(ok=ack=='checking',status=ack,**self.info))

async def monitor(ch,history,publish,wake=None,project_ready=None):
    # Negotiate on each authenticated connection. Never probe older phones.
    eligible=requested=False
    while True:
        sent=None
        if wake and wake.signal.is_set():
            wake.signal.clear()
            if not wake.owns():return
            if wake.capable and wake.pending and not wake.pending.done():sent=wake.pending
        request=sent is None and eligible and history.armed()
        info=await heartbeat(ch,request,sent is not None)
        orbit = info.pop('projectOrbit',False)
        if orbit and project_ready is not None:
            project_ready.desk = orbit == 2
            project_ready.set()
        capable=info.pop('updateWake',False)
        ack=info.pop('updateCheck',None)
        requested |= request
        # The switch belongs only to this connection's private status socket.
        if publish('online',{k:v for k,v in info.items() if k!='development'}) is False:return
        if wake:wake.observe(info,capable,ack,sent)
        eligible=not requested and info.get('story')=='eligible'
        if eligible and history.armed():delay=1
        elif info.get('timeline',{}).get('current') or 'state' in info:delay=3
        else:delay=8 if 'build' in info else 18
        if not wake:await asyncio.sleep(delay)
        else:
            try:await asyncio.wait_for(wake.signal.wait(),delay)
            except TimeoutError:pass

async def follow(record,history,publish):
    failures=0
    def observed(phase,info):
        nonlocal failures
        failures=0
        return publish(phase,info)
    while True:
        ep=None
        try:
            ep=await asyncio.wait_for(bind(bytes.fromhex(record['secret']),ALPN),32)
            while True:
                try:
                    conn,ch=await connect(ep,record['phone'])
                    directory=history.path.parent
                    def owns():
                        try:return json.loads((directory/'owner.json').read_text())==record
                        except Exception:return False
                    greeted=asyncio.Event()
                    wake=UpdateWake(owns)
                    dev=asyncio.create_task(watch_connection(conn,directory,owns,wake.request))
                    project=asyncio.create_task(watch_project(conn,directory,record["phone"],owns,greeted))
                    try:
                        await monitor(ch,history,observed,wake,greeted)
                    finally:
                        dev.cancel()
                        project.cancel()
                        await asyncio.gather(dev,project,return_exceptions=True)
                    return
                except Exception:
                    failures+=1
                    publish('reconnecting')
                    if failures%4==0:break
                    await asyncio.sleep(min(25,2**min(5,failures-1))+random.random())
        except Exception:
            failures+=1
            publish('reconnecting')
        finally:
            if ep:
                try:await asyncio.wait_for(ep.close(),4)
                except Exception:pass
        await asyncio.sleep(min(25,failures+1))

async def supervise(root):
    path=root/'owner.json'
    status=root/'presence.json'
    with (root/'monitor.lock').open('a') as lock:
        try:fcntl.flock(lock.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:return
        while path.is_file():
            record=json.loads(path.read_text())
            history=History(root,record['phone'])
            def publish(phase,info=None):
                # A heartbeat may finish after unlink or replacement.
                if not path.exists() or json.loads(path.read_text())!=record:return False
                save(status,dict(phase=phase,at=int(time.time()),**history.report(info)))
            publish('reconnecting')
            task=asyncio.create_task(follow(record,history,publish))
            try:
                while not task.done() and path.exists() and json.loads(path.read_text())==record:
                    await asyncio.sleep(2)
                    if status.exists() and status.stat().st_mtime<time.time()-25:
                        publish('reconnecting')
            finally:
                task.cancel()
                await asyncio.gather(task,return_exceptions=True)
        for name in ('presence.json','story-history.json','debug-owner.json'):
            (root/name).unlink(missing_ok=True)

if __name__=='__main__':
    os.umask(0o077)
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory',type=Path)
    parser.add_argument('--arm-debug',action='store_true',
        help='Opt the existing QA pairing into screen timing on its next eligible update')
    args=parser.parse_args()
    if args.arm_debug:arm_debug(args.directory)
    else:asyncio.run(supervise(args.directory))
