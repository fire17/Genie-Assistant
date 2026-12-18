"""Smoke-test a fresh isolated Codex server and stub Responses API. Python 3.11+, websockets 13.1."""
import asyncio,importlib.util,sys,tempfile,json,time,os,signal,socket,uuid,contextlib,shutil
from pathlib import Path
import websockets
sys.dont_write_bytecode=True
source=Path(__file__).resolve().parents[2]/'docs/genie-peer.py'
binary=Path(shutil.which("codex")).resolve()
if binary.suffix=='.js':
    binary=next(binary.parents[2].glob('codex-*/vendor/*/bin/codex'))
sent=[]
release=asyncio.Event()
async def model(r,w):
    try:
        header=(await r.readuntil(b'\r\n\r\n')).decode('ascii')
        headers={k.strip().lower():v.strip() for k,v in (line.split(':',1) for line in header.split('\r\n')[1:] if ':' in line)}
        data=await r.readexactly(int(headers.get('content-length','0')))
        if not header.startswith("POST /v1/responses "):
            w.write(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            await w.drain();return
        sent.append(data)
        n=len(sent)
        w.write(b'HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n')
        def emit(kind,**args):
            w.write(('event: response.'+kind+'\ndata: '+json.dumps(dict(type='response.'+kind,**args))+'\n\n').encode())
        meta=dict(id='resp_smoke_'+str(n),object='response',created_at=int(time.time()),model='gpt-5.4')
        emit('created',response=dict(**meta,status='in_progress',output=[]));await w.drain()
        await release.wait()
        item=dict(type='message',role='assistant',id='msg_smoke_'+str(n),content=[dict(type='output_text',text='STUB_OK',annotations=[])],status='completed')
        emit('output_item.added',output_index=0,item={**item,'status':'in_progress','content':[]})
        emit('output_text.delta',output_index=0,content_index=0,item_id=item['id'],delta='STUB_OK')
        emit('output_item.done',output_index=0,item=item)
        emit('completed',response=dict(**meta,status='completed',output=[item],usage=dict(input_tokens=7,output_tokens=3,total_tokens=10)))
        await w.drain()
    except (ConnectionError,asyncio.IncompleteReadError):pass
    finally:w.close()
async def run(root):
    stub=await asyncio.start_server(model,'127.0.0.1',0)
    sport=stub.sockets[0].getsockname()[1]
    home=root/'home';ch=home/'.codex';ch.mkdir(parents=True);cwd=root/'project';cwd.mkdir();(root/'tmp').mkdir()
    proxy='http://127.0.0.1:1'
    env=dict(HOME=str(home),CODEX_HOME=str(ch),GENIE_CHAT_HOME=str(root/'fixtures'),TMPDIR=str(root/"tmp"),PATH='/usr/bin:/bin',LANG='en_US.UTF-8',HTTP_PROXY=proxy,HTTPS_PROXY=proxy,ALL_PROXY=proxy,NO_PROXY='localhost,127.0.0.1')
    os.environ.clear();os.environ.update(env)
    (ch/'config.toml').write_text(f'''
model_provider = "stub"
model = "gpt-5.4"
approval_policy = "never"
sandbox_mode = "read-only"
cli_auth_credentials_store = "file"
check_for_update_on_startup = false
web_search = "disabled"
[analytics]
enabled = false
[feedback]
enabled = false
[model_providers.stub]
name = "Local stub"
base_url = "http://127.0.0.1:{sport}/v1"
wire_api = "responses"
requires_openai_auth = false
request_max_retries = 0
stream_max_retries = 0
''')
    with socket.socket() as s:
        s.bind(('127.0.0.1',0));url='ws://127.0.0.1:'+str(s.getsockname()[1])
    spec=importlib.util.spec_from_file_location('peer',source);mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    process=await asyncio.create_subprocess_exec(binary,'app-server','--listen',url,env=env,cwd=cwd,stdin=asyncio.subprocess.DEVNULL,stdout=asyncio.subprocess.DEVNULL,stderr=asyncio.subprocess.PIPE,start_new_session=True)
    errtask=asyncio.create_task(process.stderr.read())
    try:
        for i in range(60):
            if process.returncode!=None:raise RuntimeError('app-server exited')
            try:ws=await websockets.connect(url,open_timeout=1,close_timeout=1);break
            except ConnectionRefusedError:await asyncio.sleep(.1)
        else:raise RuntimeError("No sandbox listener")
        async def rpc(method,**params):
            await ws.send(json.dumps(dict(id=999,method=method,params=params)))
            while True:
                v=json.loads(await ws.recv())
                if v.get('id')!=999:continue
                if 'error' in v:raise RuntimeError((method,v['error']))
                return v['result']
        await rpc('initialize',clientInfo=dict(name='smoke',version='1'),capabilities=dict(experimentalApi=True))
        await ws.send('{"method":"initialized"}')
        async def new():
            t=await rpc('thread/start',cwd=str(cwd),modelProvider='stub',model="gpt-5.4",sandbox='read-only',approvalPolicy='never',ephemeral=False)
            assert t['modelProvider']=='stub' and t['approvalPolicy']=='never' and t['sandbox']['type']=='readOnly',list(t)
            return t['thread']['id']
        target=await new();other=await new()
        ref='0123456789ab';folder=mod.folder(ref);folder.mkdir(parents=True)
        mod.store(folder/'peer.json',dict(via='codex',target=target,server=url,scope='agent'))
        p=mod.Peer(ref)
        route=mod.CodexRoute(p)
        async with route.connect():
            async def state():return (await route.call('thread/read',includeTurns=False))['thread']['status']['type']
            def msg(text):return dict(kind='text',id=uuid.uuid4().hex,text=text)
            a,b=msg('SMOKE_IDLE'),msg('SMOKE_BUSY')
            await p.incoming(a);await route.flush()
            for i in range(40):
                if sent:break
                await asyncio.sleep(.05)
            assert sent,'Model did not reach isolated stub'
            turns=await route.turns()
            assert route.observed(turns,a)
            await p.incoming(b);await route.flush()
            await asyncio.sleep(.3);turns=await route.turns()
            assert route.observed(turns,b)
            await route.flush()
            active_stage=await p.incoming(b)
            c,d=msg('SMOKE_QUEUE_PRIOR'),msg('SMOKE_QUEUE_NEXT')
            await p.incoming(c)
            prior=await route.call('thread/queue/add',clientUserMessageId=str(uuid.UUID(hex=c['id'])),input=[dict(type='text',text=mod.codex_input(ref,c),text_elements=[])])
            await p.incoming(d)
            await route.flush()
            assert [await p.incoming(c),await p.incoming(d)]==['queued','queued']
            release.set()
            for i in range(50):
                if await state()=='idle':break
                await asyncio.sleep(.1)
            for _ in range(10):
                await route.flush()
                await asyncio.sleep(.13)
                if not p.db.execute('SELECT 1 FROM routes').fetchone():break
            turns=await route.turns()
            full=await route.call('thread/turns/list',limit=12,itemsView='full',deferImages=True)
            turns=full['data']
            assert [i['clientId'] for t in reversed(turns) for i in t['items'] if i['type']=='userMessage']==[str(uuid.UUID(hex=e['id'])) for e in (a,b,c,d)]
            for e in a,b,c,d:
                assert await p.incoming(e)=='delivered'
                assert route.observed(turns,e)
            await route.flush()
            shown=[item for turn in turns for item in turn['items'] if item['type']=='userMessage']
            assert len(shown)==4
            for e in (a,b,c,d):
                item=next(i for i in shown if i.get('clientId')==str(uuid.UUID(hex=e['id'])))
                assert item['content'][0]['text']==mod.codex_input(ref,e)
            try:assert not (await rpc('thread/turns/list',threadId=other,itemsView='summary',limit=10))['data']
            except RuntimeError as error:assert "not materialized yet" in str(error)
            assert active_stage=='delivered'
            assert not p.db.execute('SELECT 1 FROM routes').fetchone()
            print('PASS idle + active + queue. Double delivery avoided, adjacent isolated thread unaffected')
        p.db.close();await ws.close()
    finally:
        release.set()
        if process.returncode is None:
            os.killpg(process.pid,signal.SIGTERM)
            try:await asyncio.wait_for(process.wait(),3)
            except asyncio.TimeoutError:os.killpg(process.pid,signal.SIGKILL);await process.wait()
        err=(await errtask).decode(errors='replace')
        if sys.exc_info()[0]:print('server err',err[-1800:])
        stub.close();await stub.wait_closed()
async def main():
    with tempfile.TemporaryDirectory(prefix='codex-smoke-') as d:await asyncio.wait_for(run(Path(d)),35)
if __name__=='__main__':asyncio.run(main())
