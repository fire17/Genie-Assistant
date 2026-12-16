"""Owner side of Genie Link. Only a fixed local voice session can be opened."""
import argparse, asyncio, json, os, secrets, subprocess, sys, time
from pathlib import Path
import iroh
import websockets
from wire import Channel, bind, identity, public, ALPN, until_one

def gh(*args):
    return subprocess.check_output(['gh',*args],text=True,timeout=25).strip()

def run_for(build,ticket):
    rows=json.loads(gh('run','list','-w','android-lab.yml','--limit','20','--json','displayTitle,databaseId,status,conclusion'))
    return next((r for r in rows if r['displayTitle'].endswith(f'{build} · {ticket}')),None)

def recommendation(state):
    if not state['guest']:return 'Guest disconnected. Reopen Genie or restart the disposable device.'
    if not state['screen']:return 'Waiting for a viewer.'
    if state['fps']<3:return 'Slow frames. Check runner CPU and the Iroh relay path.'
    return 'Device ready.'

async def voice(ch):
    sock=None
    pump=None
    ready=asyncio.Event()
    backlog=[]
    async def downstream(ws):
        try:
            async for msg in ws:
                if isinstance(msg,str):
                    event=json.loads(msg)
                    if event.get('type')=='ready':
                        # Preserve the start of speech. The local server treats pre-ready PCM as a protocol error.
                        while backlog:await ws.send(backlog.pop(0))
                        ready.set()
                    if event.get('type')=='error':print('Voice interrupted. Check the local Realtime service and quota.')
                    await ch.send(b'J'+msg.encode())
                else:
                    for i in range(0,len(msg),9600):
                        await ch.send(b'A'+msg[i:i+9600])
        finally:
            if sock is ws:await ch.send(b'E')
    async def close():
        nonlocal sock,pump
        ws,sock=sock,None
        ready.clear()
        backlog.clear()
        if pump:
            pump.cancel()
            await asyncio.gather(pump,return_exceptions=True)
            pump=None
        if ws:await ws.close()
    last=''
    errors=0
    previous=None
    quiet=0
    try:
        while True:
            msg=await asyncio.wait_for(ch.read(),14)
            if msg==b'B':
                await close()
                try:
                    sock=await websockets.connect('ws://127.0.0.1:43721/session',origin='http://127.0.0.1:43721',open_timeout=4,compression=None)
                    pump=asyncio.create_task(downstream(sock))
                except Exception:
                    print('Voice unavailable. Start the local Genie service on port 43721.')
                    await ch.send(b'J{"type":"error","code":"connection"}')
            elif msg==b'E':await close()
            elif msg[:1]==b'Z':
                state=json.loads(msg[1:])
                issue=recommendation(state)
                if state['errors']!=errors:
                    errors=state['errors']
                    print('Transport event',state.get('fault','guest'),errors,'Check the guest port, screen capture and relay.',flush=True)
                if state['active'] and previous and state['mic']==previous['mic']:
                    quiet+=1
                    if quiet>=2:issue='No mic samples. Check viewer permission and capture, then tap the line again.'
                else:quiet=0
                previous=state
                if issue!=last:print(issue,flush=True);last=issue
                await ch.send(b'I')
                if state['seconds']<=1:return
            elif sock and msg[:1]==b'U' and 1<len(msg)<=8193 and len(msg)%2:
                if ready.is_set():await sock.send(msg[1:])
                elif len(backlog)<400:backlog.append(msg[1:])
                else:
                    await close()
                    await ch.send(b'J{"type":"error","code":"timeout"}')
            elif sock and ready.is_set() and msg[:1]==b'T' and len(msg)<65536:
                body=json.loads(msg[1:])
                if body.get('type') in {'screen','phone_result','edit','finish_writing','read_draft','cancel_read'}:
                    await sock.send(msg[1:].decode())
    finally:await close()

def save(path,record):
    path.parent.mkdir(parents=True,exist_ok=True)
    temp=path.with_suffix('.tmp')
    temp.write_text(json.dumps(record))
    temp.replace(path)

async def main(args):
    os.umask(0o077)
    seed=args.seed.read_text().strip()
    viewer,owner=secrets.token_bytes(32),secrets.token_bytes(32)
    ticket=secrets.token_hex(32)
    build=args.build or gh('run','list','-w','android-build.yml','-b','main','--status','success','--limit','1','--json','databaseId','--jq','.[0].databaseId')
    if not build.isdecimal():raise SystemExit('No successful build.')
    gh('workflow','run','android-lab.yml','--ref','main','-f',f'build={build}','-f',f'ticket={ticket}',
       '-f','viewer='+public(viewer),'-f','owner='+public(owner))
    for _ in range(18):
        await asyncio.sleep(2)
        row=run_for(build,ticket)
        if row:break
    else:raise SystemExit('Check the workflow dispatch in GitHub Actions.')
    run=str(row['databaseId'])
    peer=public(identity(seed,ticket,run))
    print('Genie Link · Android QA',run,flush=True)
    invite=dict(run=run,build=build,peer=peer,secret=viewer.hex(),expires=int(time.time()+1800),phase='booting')
    save(args.invite,invite)
    ep=await bind(owner)
    connected=False
    try:
        while time.time()<invite['expires']:
            conn=None
            try:
                if not connected:
                    row=run_for(build,ticket)
                    if not row or row['status']=='completed':
                        raise SystemExit('Device test ended. Inspect guest proof and role diagnostics.')
                    step=gh('run','view',run,'--json','jobs','--jq','.jobs[0].steps[]|select(.name=="Interactive QA")|.status')
                    if step!='in_progress':
                        await asyncio.sleep(7);continue
                addr=iroh.EndpointAddr(iroh.EndpointId.from_string(peer),None,[])
                conn=await asyncio.wait_for(ep.connect(addr,ALPN),16)
                if str(conn.remote_id())!=peer:raise ValueError('peer')
                ch=Channel(await conn.open_bi())
                await ch.send(b'G1')
                if not connected:
                    invite.update(phase='ready',expires=min(int(time.time()+1200),invite['expires']))
                    save(args.invite,invite)
                connected=True
                print('Pinned guest connected. Voice will open on request only.',flush=True)
                await voice(ch)
                return
            except Exception as exc:
                print('Retrying Android link.',type(exc).__name__,flush=True)
                if connected:
                    row=run_for(build,ticket)
                    if not row or row['status']=='completed':return
                await asyncio.sleep(3)
            finally:
                if conn:conn.close(0,b'finished')
    finally:
        if args.invite.exists() and json.loads(args.invite.read_text()).get('run')==run:args.invite.unlink()
        await ep.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--build')
    parser.add_argument('--seed',type=Path,required=True)
    parser.add_argument('--invite',type=Path,required=True)
    asyncio.run(main(parser.parse_args()))
