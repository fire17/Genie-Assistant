"""Per-peer project view and separately granted project operations over Genie Link."""
import argparse, asyncio, gzip, hashlib, json, os, re, stat, time
from pathlib import Path

PROVIDER = Path.home() / 'Library/Application Support/Orbit/OrbitMobile'
HELLO = b'genie/project-orbit/1'
DESK = b'genie/project-orbit/2'
LIMIT = 122880

def grant(directory, phone):
    if not re.fullmatch('[a-f0-9]{64}', phone):
        raise ValueError('invalid peer')
    return directory / 'orbit.grant', hashlib.sha256(('orbit/1/' + phone).encode()).hexdigest()

def desk_grant(directory, phone):
    _, pin = grant(directory, phone)
    return directory / 'orbit.desk', hashlib.sha256(('orbit/desk/2/' + pin).encode()).hexdigest()

# This adapter never accepts paths, raw thread IDs, arbitrary RPC names or executable payloads.
PAGES = {'room','sessions','aspects','aspect','features','feature','requests','request',
         'stack','part','maps','map','source'}
OPS = {'read','send','stop','park','create','aspectSave','aspectRemove','assign',
       'featureSave','star','review','criteria','associate','link','ignore','mapSave','mapRemove','connect'}

def request(raw, expected):
    if len(raw)>65536: raise ValueError()
    msg=json.loads(raw)
    if not isinstance(msg,dict) or set(msg)!={'seq','request'} or type(msg['seq']) is not int or msg['seq']!=expected:
        raise ValueError()
    q=msg['request']
    if not isinstance(q,dict) or q.get('op') not in OPS: raise ValueError()
    for k,v in q.items():
        if k in ('key','target','turn','version','before'):
            if not isinstance(v,str) or not re.fullmatch('[a-f0-9]{20}|',v): raise ValueError()
        elif k=='view':
            if v not in PAGES: raise ValueError()
        elif k in ('op','title','text','terms','query','filter','mode','note','ticket'):
            cap={'text':24576,'note':2400,'terms':1024,'query':200,'title':150}.get(k,64)
            if type(v) is not str or len(v.encode())>cap or '\x00' in v: raise ValueError()
        elif k=='page':
            if type(v) is not int or not 0<=v<=2147483647: raise ValueError()
        else: raise ValueError()
    if q['op']=='read' and 'view' not in q: raise ValueError()
    return json.dumps(q,separators=(',',':'),ensure_ascii=False).encode()

def authorized(path, pin):
    try:
        info = path.lstat()
        return (stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid()
                and not info.st_mode & 0o077 and info.st_size == 64 and path.read_text() == pin)
    except OSError:
        return False

def projection(raw):
    # Only this product's bounded display contract can cross the link.
    if len(raw) > LIMIT:
        raise ValueError()
    doc = json.loads(raw)
    rows = doc['rows']
    if (doc.get('v') != 1 or doc.get('project') != 'Genie Chat'
            or type(doc.get('total')) is not int or not isinstance(rows, list)
            or not 1 <= len(rows) <= min(640, doc['total'])):
        raise ValueError()
    clean = []
    seen = set()
    def label(text):
        if not isinstance(text, str) or not (0 < len(text) <= 96) or any(ord(c)<32 or 127<=ord(c)<160 for c in text):
            raise ValueError()
        return text
    for row in rows:
        key = row['key']
        if key in seen or not re.fullmatch('[a-f0-9]{20}', key):
            raise ValueError()
        seen.add(key)
        if not re.fullmatch('(?:[a-f0-9]{20})?', row['parent']):
            raise ValueError()
        if row['kind'] not in ('Main session', 'Side chat', 'Agent'):
            raise ValueError()
        if row['state'] not in ('Approval','Input requested','Possible question','Plan only?','Blocked?',
                                'Working','Quiet','Failed','Stopped','Review','Reported done','No turn'):
            raise ValueError()
        if row['step'] not in ('Working','Writing','Responded','Running command','Ran command','File changes',
                               'Web search','Agent activity','Tool activity','Completed','Failed','Interrupted','No turns'):
            raise ValueError()
        if not isinstance(row['topics'],list) or len(row['topics']) > 12:
            raise ValueError()
        item = {k:row[k] for k in ('key','parent','kind','state','step')}
        for k in ('active','needs'):
            if type(row[k]) is not bool: raise ValueError()
            item[k] = row[k]
        for k in ('at','edits','checks','failed','queued'):
            if type(row[k]) is not int or not 0 <= row[k] < 2**40: raise ValueError()
            item[k] = row[k]
        clean.append(dict(item, name=label(row['name']), topics=[label(t) for t in row['topics']]))
    if clean[0]['kind'] != 'Main session' or sum(r['kind']=='Main session' for r in clean)!=1:
        raise ValueError()
    result = json.dumps(dict(v=1, project='Genie Chat', total=doc['total'], warming=doc.get('warming') is True, rows=clean),
                        ensure_ascii=False, separators=(',',':')).encode()
    if len(result) > LIMIT: raise ValueError()
    return result

async def stop(worker):
    if worker is None: return
    if worker.returncode is None:
        worker.stdin.close()
        try: await asyncio.wait_for(worker.wait(), 1)
        except TimeoutError:
            if worker.returncode is None: worker.kill()
    await worker.wait()

async def serve(ch, allowed, provider=PROVIDER, *, desk=False):
    seq = 0
    worker = pending = previous = None
    last = 0
    try:
        if not allowed(): return
        await ch.send(DESK if desk else HELLO)
        if await asyncio.wait_for(ch.read(), 12) != b'ready': return
        while allowed():
            if pending is None: pending = asyncio.create_task(ch.read())
            if not (await asyncio.wait([pending], timeout=2))[0]:
                if worker and time.monotonic()-last > 6:
                    await stop(worker)
                    worker = previous = None
                continue
            command = pending.result()
            pending = None
            action = command not in (b'view',b'fresh')
            if not allowed() or (action and not desk): return
            if action:
                seq+=1
                line=request(command, seq)
            else:
                line=b'snapshot'
                await asyncio.sleep(max(0,last + 0.75 - time.monotonic()))
            if not allowed(): return
            if worker is None:
                worker = await asyncio.create_subprocess_exec(
                    str(provider), *(['--desk'] if desk else []), stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL, limit=LIMIT+1)
            if not allowed(): return
            worker.stdin.write(line+b'\n')
            await worker.stdin.drain()
            raw = await asyncio.wait_for(worker.stdout.readline(), 14)
            if action:
                if not allowed() or not raw or len(raw)>LIMIT:return
                payload=json.loads(raw)
                if not isinstance(payload,dict):return
                data=json.dumps(dict(seq=seq,data=payload),ensure_ascii=False,separators=(',',':')).encode()
                if len(data)>LIMIT:return
                await ch.send(gzip.compress(data,compresslevel=2))
                last=time.monotonic()-0.75
                continue
            data = await asyncio.to_thread(projection, raw)
            if not allowed(): return
            await ch.send(b'same' if command == b'view' and data == previous else gzip.compress(data, compresslevel=2))
            previous = data
            last = time.monotonic()
    finally:
        if pending:
            pending.cancel()
            await asyncio.gather(pending, return_exceptions=True)
        await stop(worker)
        try: await asyncio.wait_for(ch.writer.finish(), 1)
        except Exception: pass

async def watch(conn, directory, phone, owns, greeted):
    from wire import Channel
    await greeted.wait()  # Presence must have accepted the first stream.
    path, pin = grant(directory,phone)
    grant2 = desk_grant(directory,phone)
    def enabled(): return getattr(greeted,'desk',False) and authorized(*grant2)
    def allowed():
        return authorized(path,pin) and owns() and PROVIDER.is_file()
    while owns():
        if allowed():
            try:
                stream = await asyncio.wait_for(conn.open_bi(), 5)
                desk=enabled()
                await serve(Channel(stream),lambda:allowed() and enabled()==desk,desk=desk)
            except Exception:
                pass  # An unavailable optional reader must never cycle presence.
        await asyncio.sleep(5)

if __name__ == '__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('directory',type=Path)
    cli.add_argument('action',choices=['allow','revoke','enable-desk','disable-desk'])
    args=cli.parse_args()
    if args.action in ('revoke','disable-desk'):
        (args.directory/'orbit.desk').unlink(missing_ok=True)
        if args.action=='revoke': (args.directory/'orbit.grant').unlink(missing_ok=True)
    else:
        if not PROVIDER.is_file(): cli.error('install the local Orbit reader first')
        path,pin=grant(args.directory,json.loads((args.directory/'owner.json').read_text())['phone'])
        if args.action=='enable-desk':
            if not authorized(path,pin):cli.error('grant the project view first')
            path,pin=desk_grant(args.directory,json.loads((args.directory/'owner.json').read_text())['phone'])
        with os.fdopen(os.open(path,os.O_WRONLY|os.O_EXCL|os.O_CREAT,0o600),'w') as out:
            out.write(pin)
