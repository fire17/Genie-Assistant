"""Join this Android workflow's own four successful native builds before signing."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
import zipfile

# ELF class and machine. Both libraries for an ABI must be present exactly once.
ABIS = {'arm64-v8a': (2, 183), 'armeabi-v7a': (1, 40), 'x86_64': (2, 62), 'x86': (1, 3)}
LIBS = {'libgeniewa.so', 'libgeniemeta.so'}
MAX = 192 * 1024 * 1024


def api(path, output=None):
    url = f'repos/{os.environ["GITHUB_REPOSITORY"]}/actions/{path}'
    result = subprocess.run(['gh', 'api', url], check=True, timeout=65 if output else 12,
                            stdout=output or subprocess.PIPE, stderr=subprocess.DEVNULL)
    if output is None:
        return json.loads(result.stdout)


def select(run, attempt, sha, repo, fetch):
    # The UI can rerun just failed jobs. Keep successful, unchanged siblings
    # only from this exact run. Never substitute an older artifact for a
    # pending or failed job. Cap the history and fail closed on partial pages.
    missing = set(ABIS)
    wanted = {}
    for number in range(attempt, max(0, attempt - 10), -1):
        page = fetch(f'runs/{run}/attempts/{number}/jobs?per_page=100')
        if page['total_count'] != len(page['jobs']):
            raise ValueError('Incomplete job listing')
        jobs = {job['name']: job for job in page['jobs']}
        for abi in sorted(missing):
            job = jobs.get(f'whatsapp ({abi})')
            if job is None:
                continue
            if job['run_id'] != run or job['head_sha'] != sha:
                raise ValueError('Wrong build job')
            if job['status'] != 'completed':
                return None
            if job['conclusion'] != 'success':
                raise ValueError('Native client build failed for ' + abi)
            wanted[f'wa-{abi}-{number}'] = abi
            missing.remove(abi)
        if not missing:
            break
    if missing:
        return None
    page = fetch(f'runs/{run}/artifacts?per_page=100')
    if page['total_count'] != len(page['artifacts']):
        raise ValueError('Incomplete artifact listing')
    found = {}
    for item in page['artifacts']:
        abi = wanted.get(item['name'])
        if not abi:
            continue
        source = item['workflow_run']
        if (abi in found or item['expired'] is not False or type(item['id']) is not int or item['id'] <= 0
                or not 0 < item['size_in_bytes'] <= MAX or not re.fullmatch('sha256:[a-f0-9]{64}', item['digest'])
                or source['id'] != run or source['head_sha'] != sha or source['head_branch'] != 'main'
                or source['repository_id'] != repo or source['head_repository_id'] != repo):
            raise ValueError('Invalid native artifact metadata')
        found[abi] = item
    if len(found) != len(ABIS):
        return None
    if len({item['id'] for item in found.values()}) != len(ABIS):
        raise ValueError('Duplicate artifact ID')
    return found


def wait_for_clients(identity, fetch=api, seconds=540):
    deadline = time.monotonic() + seconds
    pause = 2
    while time.monotonic() < deadline:
        try:
            items = select(*identity, fetch)
            if items is not None:
                return items
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            pass
        time.sleep(min(pause, max(0, deadline - time.monotonic())))
        pause = min(12, pause + 2)
    raise TimeoutError('Native client jobs or artifacts not ready. Rerun all jobs.')


def install(root, abi, item, download=api):
    # No publisher secret here. Check GitHub's digest before reading the ZIP,
    # and copy only two fixed filenames, never archive-supplied paths.
    with tempfile.TemporaryFile(dir=root) as raw:
        for retry in range(2):
            try:
                download(f'artifacts/{item["id"]}/zip', raw)
                break
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
                if retry:
                    raise
                raw.seek(0)
                raw.truncate()
        raw.seek(0)
        if (os.fstat(raw.fileno()).st_size > MAX or
                'sha256:' + hashlib.file_digest(raw, 'sha256').hexdigest() != item['digest']):
            raise ValueError('Native artifact checksum mismatch')
        with zipfile.ZipFile(raw) as archive:
            if len(archive.infolist()) != 2 or set(archive.namelist()) != LIBS:
                raise ValueError('Unexpected native artifact contents')
            target = root / abi
            target.mkdir()
            bits, machine = ABIS[abi]
            for name in LIBS:
                if not 20 <= archive.getinfo(name).file_size <= MAX:
                    raise ValueError('Invalid client library size')
                with archive.open(name) as src, (target / name).open('xb') as dst:
                    header = src.read(20)
                    if header[:6] != b'\x7fELF' + bytes([bits, 1]) or header[16:20] != bytes([3, 0, machine, 0]):
                        raise ValueError('Client ABI mismatch')
                    dst.write(header)
                    shutil.copyfileobj(src, dst, 1024 * 1024)


def main():
    env = os.environ
    identity = (int(env['GITHUB_RUN_ID']), int(env['GITHUB_RUN_ATTEMPT']),
                env['GITHUB_SHA'], int(env['GITHUB_REPOSITORY_ID']))
    items = wait_for_clients(identity)
    root = Path(env['RUNNER_TEMP']) / 'genie-abi'
    root.mkdir(mode=0o700)
    with ThreadPoolExecutor(max_workers=len(ABIS)) as pool:
        tasks = [pool.submit(install, root, abi, item) for abi, item in items.items()]
        for job in tasks:
            job.result()


if __name__ == '__main__':
    main()
