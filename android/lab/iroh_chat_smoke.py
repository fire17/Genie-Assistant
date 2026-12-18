"""Opt-in real Iroh test. Uses ephemeral test identities and public discovery, no phone or model."""
import asyncio,os,iroh,json,time,sys,tempfile,runpy,secrets
from pathlib import Path
async def test(tmp):
    os.environ['GENIE_CHAT_HOME']=str(tmp)
    os.environ.pop("GENIE_CHAT_LOGIN",None)
    peer=Path(__file__).resolve().parents[2]/'docs/genie-peer.py'
    ns=runpy.run_path(str(peer))
    iroh.iroh_ffi.uniffi_set_event_loop(asyncio.get_running_loop())
    ep=await iroh.Endpoint.bind(iroh.EndpointOptions(secret_key=secrets.token_bytes(32),preset=iroh.preset_n0(),alpns=[b"genie/chat/1"]))
    await asyncio.wait_for(ep.online(),15)
    c="0123456789ab"
    root=ns['folder'](c);root.mkdir(parents=True)
    ns['store'](root/'peer.json',dict(name='test',harness="Codex",secret=secrets.token_hex(32),peer=str(ep.id()),scope="agent",greeting="test",helloId=ns['tag'](),via="codex",target="no-real-session",server="ws://127.0.0.1:1"))
    async def start(cmd,*args):
        return await asyncio.create_subprocess_exec(sys.executable,"-B",str(peer),cmd,c,*args,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL)
    async def call(cmd,*args):
        task=await start(cmd,*args)
        out,err=await asyncio.wait_for(task.communicate(),4)
        assert not task.returncode,cmd
        return json.loads(out)
    async def connect():
        offer=await asyncio.wait_for(ep.accept_next(),35)
        conn=await (await offer.accept()).connect()
        stream=await conn.accept_bi()
        async def send(**m):await stream.send().write_all(ns['frame'](m))
        async def read():
            while True:
                m=await asyncio.wait_for(ns['receive'](stream.recv().read_exact),6)
                if m['kind']!='ping':return m
                await send(kind="pong")
        hello=await read()
        assert hello['receipts'] and hello['kind']=='hello'
        await send(kind='welcome',v=1,receipts=True)
        return conn,send,read
    jobs=[]
    try:
        daemon=await start('_run');jobs.append(daemon)
        conn,send,read=await connect()
        print('Real Iroh connection OK')
        mid=ns['tag']()
        monitor=await start('watch','--once','--relay','--since','0');jobs.append(monitor)
        for i in range(20):
            if (await call('status'))['watching']:break
            await asyncio.sleep(.05)
        assert (await call('status'))['watching']
        began=time.monotonic()
        await send(kind="text",id=mid,text="isolated test")
        assert (await read())['status']=='stored'
        event=json.loads((await asyncio.wait_for(monitor.communicate(),3))[0])
        assert event['id']==mid and event['seq']==1
        print('Committed and reached live command in',round((time.monotonic()-began)*1000),'ms')
        assert (await call('ack','--id',mid,'--status','delivered'))['status']=='delivered'
        ack=await read()
        assert ack['status']=='delivered'
        conn.close(0,b'')
        conn,send,read=await connect()
        assert await read()==ack
        await send(kind='received',id=ack['token'])
        await send(kind="text",id=mid,text="isolated test")
        assert (await read())['status']=='delivered'
        print('Reconnected, same receipt token + same event, no replay')
        await send(kind='unlink')
        await asyncio.wait_for(daemon.wait(),6)
        assert ns['load'](root/'peer.json')['revoked']
        print('Unlink stopped worker and persisted revocation')
    finally:
        for job in jobs:
            if job.returncode is None:job.terminate();await job.wait()
        await ep.close()
if __name__=='__main__':
    with tempfile.TemporaryDirectory() as d:asyncio.run(asyncio.wait_for(test(Path(d).resolve()),100))
