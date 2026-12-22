"""Read-only project status for one explicitly granted Genie Link peer."""
import argparse, asyncio, gzip, hashlib, json, os, re, stat, time
from pathlib import Path

PROVIDER = Path.home() / 'Library/Application Support/Orbit/OrbitMobile'
HELLO = b'genie/project-orbit/1'
LIMIT = 122880

def grant(directory, phone):
    if not re.fullmatch('[a-f0-9]{64}', phone):
        raise ValueError('invalid peer')
    return directory / 'orbit.grant', hashlib.sha256(('orbit/1/' + phone).encode()).hexdigest()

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

async def serve(ch, allowed, provider=PROVIDER):
    worker = pending = previous = None
    last = 0
    try:
        if not allowed(): return
        await ch.send(HELLO)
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
            if command not in (b'view',b'fresh') or not allowed(): return
            await asyncio.sleep(max(0,last + 0.75 - time.monotonic()))
            if not allowed(): return
            if worker is None:
                worker = await asyncio.create_subprocess_exec(
                    str(provider), stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL, limit=LIMIT+1)
            worker.stdin.write(b'snapshot\n')
            await worker.stdin.drain()
            raw = await asyncio.wait_for(worker.stdout.readline(), 14)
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
    def allowed():
        return authorized(path,pin) and owns() and PROVIDER.is_file()
    while owns():
        if allowed():
            try:
                stream = await asyncio.wait_for(conn.open_bi(), 5)
                await serve(Channel(stream),allowed)
            except Exception:
                pass  # An unavailable optional reader must never cycle presence.
        await asyncio.sleep(5)

if __name__ == '__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('directory',type=Path)
    cli.add_argument('action',choices=['allow','revoke'])
    args=cli.parse_args()
    if args.action=='revoke':
        (args.directory/'orbit.grant').unlink(missing_ok=True)
    else:
        if not PROVIDER.is_file(): cli.error('install the local Orbit reader first')
        path,pin=grant(args.directory,json.loads((args.directory/'owner.json').read_text())['phone'])
        with os.fdopen(os.open(path,os.O_WRONLY|os.O_EXCL|os.O_CREAT,0o600),'w') as out:
            out.write(pin)
