#!/usr/bin/env python3
"""Post-release film desk. No credentials, uploads or edits in the app checkout."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time

BRANCH = 'refs/heads/genie-release-media'
SOURCES = {'android': ('src/chat/releases.json', 250), 'web': ('src/iphone/releases.json', 6)}
LIMIT = 8 * 1024 * 1024
KEY = re.compile(r'(android|web)/([1-9][0-9]{0,8})/(beta|public)')
ROOT = Path(__file__).resolve().parents[2]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def pack(obj):
    return (json.dumps(obj, sort_keys=True, separators=(',', ':')) + '\n').encode()


def reconcile(jobs, releases):
    for target, notes in releases.items():
        for note in notes:
            version = note['version']
            if type(version) is not int or version < SOURCES[target][1]:
                continue
            source = digest(pack([note['title'], note['changes']]))
            for lane in ('beta', 'public'):
                key = f'{target}/{version}/{lane}'
                old = jobs.get(key, {})
                if old.get('source') != source:
                    jobs[key] = dict(source=source, revision=old.get('revision', 0) + 1, state='queued')


def inspect_clip(path, lane):
    with open(path, 'rb') as stream:
        data = stream.read(LIMIT + 1)
    if not data or len(data) > LIMIT or data[4:8] != b'ftyp' or not 0 < data.find(b'moov') < data.find(b'mdat'):
        raise ValueError('Expected a fast-start MP4 of at most 8 MiB')
    result = json.loads(subprocess.check_output([
        'ffprobe', '-v', 'error', '-protocol_whitelist', 'pipe', '-show_format', '-show_streams',
        '-of', 'json', '-i', 'pipe:0'], input=data, timeout=15))
    stream, = result['streams']
    duration = float(result['format']['duration'])
    w, h = stream['width'], stream['height']
    if (stream['codec_name'] != 'h264' or stream['pix_fmt'] != 'yuv420p' or w * 9 != h * 16 or
            not (1280 if lane == 'public' else 640) <= w <= 1920 or not 1 <= duration <= 60 or
            not math.isfinite(duration)):
        raise ValueError('Expected one silent H.264 yuv420p 16:9 stream, 1–60 s, up to 1080p')
    return data


def current(jobs, key, revision):
    if not KEY.fullmatch(key) or key not in jobs or jobs[key]['revision'] != revision:
        raise ValueError('Unknown or stale film revision. Check jobs first.')
    return jobs[key]


def deliver(jobs, clips, language):
    for (key, rev), data in clips.items():
        job = current(jobs, key, rev)
        if job['state'] != 'queued':
            raise ValueError('This cut is no longer queued')
        job.update(state='review' if key.endswith('/public') else 'ready',
                   clip=dict(id=digest(data), bytes=len(data), lang=language, revision=rev))


def decide(jobs, report):
    # The private comment never goes into an index, Git object, log or shell argument.
    header, key, revision, asset, decision, *comment = report.splitlines()
    if header != 'Genie release film v1' or not re.fullmatch(r'revision [1-9]\d*', revision):
        raise ValueError('Unknown feedback format')
    job = current(jobs, key, int(revision.split()[1]))
    if asset != 'asset ' + job.get('clip', {}).get('id', 'notes'):
        raise ValueError('This decision belongs to another cut')
    if decision == 'decision approve' and job['state'] in ('review', 'ready'):
        job.update(state='approved')
    elif decision == 'decision revise' and ''.join(comment).strip():
        jobs[key] = dict(source=job['source'], revision=job['revision'] + 1, state='queued')
    elif decision == 'decision omit' and key.endswith('/public'):
        job['state'] = 'omitted'
        job.pop('clip', None)
    else:
        raise ValueError('Expected a reviewable film, reason for revision or public omission')


def catalog(jobs, target, lane):
    # Review is a non-promoted, public-safe staging index. Never stage private drafts.
    audience = 'public' if lane == 'review' else lane
    clips, revisions, omitted = {}, {}, []
    for key, job in jobs.items():
        os_name, v, kind = key.split('/')
        if (os_name, kind) != (target, audience):
            continue
        revisions[v] = job['revision']
        state = job['state']
        if state in ('approved', 'ready') or state == 'review' and lane == 'review':
            clips[v] = dict(job['clip'], staged=True) if state == 'review' else job['clip']
        if state == 'omitted':
            omitted.append(int(v))
    result = pack(dict(format=1, target=target, audience=lane, clips=clips, revisions=revisions, omitted=omitted))
    if len(result) > 262144:
        raise ValueError('Shard index before publishing')
    return result


def git(*args, data=None, env=None):
    return subprocess.check_output(['git', *args], input=data, cwd=ROOT, env=env, timeout=120)


def remote(branch):
    ref = git('ls-remote', '--heads', 'origin', branch).split()
    if not ref:
        return None
    oid = ref[0].decode('ascii')
    if subprocess.call(['git','cat-file','-e',oid], cwd=ROOT, stderr=subprocess.DEVNULL):
        git('fetch', '-q', '--no-tags', '--no-write-fetch-head', 'origin', oid)
    return oid


def publish(parent, jobs, assets):
    # Use a separate index. No checkout, working tree, stash, HEAD or branch switch.
    with tempfile.TemporaryDirectory() as temp:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(temp) / 'index'))
        git('read-tree', parent or '--empty', env=env)
        def put(path, data):
            oid = git('hash-object', '-w', '--stdin', data=data).decode().strip()
            git('update-index', '--add', '--cacheinfo', '100644', oid, path, env=env)
        put('queue.json', pack(jobs))
        for target in SOURCES:
            for audience in ('beta', 'public', 'review'):
                put(f'v1/{target}/{audience}.json', catalog(jobs, target, audience))
        for data in assets:
            put(f'v1/{digest(data)}.mp4', data)
        tree = git('write-tree', env=env).decode().strip()
        if parent and tree == git('rev-parse', parent + '^{tree}').decode().strip():
            return True
        commit = git('-c', 'user.name=Genie Films', '-c', 'user.email=genie-films@users.noreply.github.com',
                     'commit-tree', tree, *(['-p', parent] if parent else []),
                     '-m', 'Refresh release film desk [skip ci]', env=env).decode().strip()
        try:
            git('push', '-q', 'origin', commit + ':' + BRANCH)
            return True
        except subprocess.CalledProcessError:
            if remote(BRANCH) == parent:
                raise
            return False


def main():
    import sys
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='action', required=True)
    commands.add_parser('sync', help='Backfill releases from origin/main')
    listing = commands.add_parser('jobs')
    listing.add_argument('--state', choices=['queued','ready','review','approved','omitted','all'], default='queued')
    upload = commands.add_parser('deliver')
    upload.add_argument('cuts', nargs='+', metavar='target/version/lane@revision=path')
    upload.add_argument('--lang', required=True, choices=['he', 'en', 'both'])
    upload.add_argument('--checked-public-safe', action='store_true', required=True)
    review = commands.add_parser('decide', help='Read a verified owner review on stdin')
    review.add_argument('--verified-owner', action='store_true', required=True)
    args = parser.parse_args()
    report = sys.stdin.read(4096) if args.action == 'decide' else None
    assets = {}
    for cut in getattr(args, 'cuts', []):
        spec, path = cut.split('=', 1)
        key, revision = spec.split('@')
        if not KEY.fullmatch(key):
            parser.error('Invalid film key')
        assets[key, int(revision)] = inspect_clip(path, key.split('/')[-1])
    for attempt in range(4):
        parent = remote(BRANCH)
        jobs = json.loads(git('show', parent + ':queue.json')) if parent else {}
        if args.action == 'jobs':
            for key, job in sorted(jobs.items(), key=lambda kv: -int(kv[0].split('/')[1])):
                if args.state in (job['state'], 'all'):
                    print(key + '@' + str(job['revision']), job['state'], job.get('clip', {}).get('id', 'notes'))
            return
        if args.action == 'sync':
            head = remote('refs/heads/main')
            reconcile(jobs, {t: json.loads(git('show', head + ':' + source)) for t, (source, _) in SOURCES.items()})
        elif args.action == 'deliver':
            deliver(jobs, assets, args.lang)
        else:
            decide(jobs, report)
        if publish(parent, jobs, assets.values()):
            print('Film desk synchronized.', len(jobs), 'jobs.')
            return
        time.sleep(attempt + 1)
    raise SystemExit('Concurrent publications. Retry after checking the current job revisions.')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.SubprocessError):
        raise SystemExit('Film request rejected. Check the release, revision, media, permissions and network.')
