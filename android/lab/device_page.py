"""Send one reviewed, signed UI preview to the opted-in foreground phone.

Set GENIE_SIGNER to the private keystore path and GENIE_DEV_PASSWORD_FILE to
a private password file outside the checkout (or use GENIE_QA_PASS). Neither
the signing key nor the password is sent to the phone. Requires Java 17+.
"""
import argparse
import asyncio
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import time

import device_dev

ROOT = Path(__file__).resolve().parents[2]
ENV = {k: os.environ[k] for k in ('PATH', 'JAVA_HOME', 'LANG', 'HOME', 'TMPDIR') if k in os.environ}


class Failure(Exception):
    pass


def external_file(name):
    path = Path(os.environ.get(name, '')).expanduser().resolve()
    if not path.is_file() or ROOT in path.parents:
        raise Failure('missing-private-signing-input')
    return path


async def run(stage, *command, env=ENV):
    child = await asyncio.create_subprocess_exec(
        *command, cwd=ROOT, env=env, stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
    try:
        out, _ = await asyncio.wait_for(child.communicate(), 30)
        if child.returncode:
            raise Failure(stage)
        return out
    finally:
        if child.returncode is None:
            child.kill()
            await child.wait()


async def request(directory, op, body=None):
    reply = await device_dev.request(directory, op, body)
    if reply.get('ok') is not True:
        raise Failure(reply.get('error', 'denied'))
    return reply


async def deliver(directory):
    # Only a user-approved lease issues a signing challenge. No persistent artifact.
    initial = await request(directory, 'page.status')
    if initial['status'] not in ('base', 'preview'):
        raise Failure('busy')
    revision = initial['revision']
    key = external_file('GENIE_SIGNER')
    with tempfile.TemporaryDirectory(prefix='genie-preview-') as tmp:
        assets = Path(tmp)
        host, _ = await asyncio.gather(
            run('host-check-failed', sys.executable, '-B', 'android/ui-host.py'),
            run('pack-failed', 'node', 'android/pack.cjs', assets/'index.html',
                assets/'art/sun.png', '--apk-font', '--apk-art', '--preview-build'))
        if host != initial['host'].encode('ascii'):
            raise Failure('native-update-required')
        current = await request(directory, 'page.status')
        if current != initial:
            raise Failure('stale')
        target = hashlib.sha256(b'genie-device-preview-v1' + host + initial['challenge'].encode('ascii'))
        (assets/'ui-host.txt').write_text(target.hexdigest(), encoding='ascii')
        # A disposable alias keeps the real keystore path out of process arguments.
        alias = assets/'signer'
        alias.symlink_to(key)
        password = os.environ.get('GENIE_QA_PASS')
        if not password:
            password = external_file('GENIE_DEV_PASSWORD_FILE').read_text().rstrip('\r\n')
        bundle = assets/'preview.ui'
        await run('sign-failed', 'java', 'android/SignUI.java', alias, assets,
                  str(revision), bundle, env={**ENV, 'GENIE_QA_PASS': password})
        del password
        if not 0 < bundle.stat().st_size <= device_dev.LIMIT:
            raise Failure('oversize')
        body = bundle.read_bytes()
    digest = hashlib.sha256(body).hexdigest()
    result = await request(directory, f'page.begin {revision} {len(body)} {digest}', body)
    deadline = time.monotonic() + 12
    while result['status'] == 'loading' and time.monotonic() < deadline:
        await asyncio.sleep(.12)
        result = await request(directory, 'page.status')
    if result['status'] == 'loading':
        raise Failure('timeout')
    if (result['status'] != 'preview' or result.get('host') != initial['host']
            or result.get('revision') != revision or result.get('digest') != digest):
        raise Failure('preview-not-active')
    return dict(ok=True, status='preview', revision=revision, bytes=len(body), digest=digest)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--sign-and-send', action='store_true', required=True,
                        help='Authorize signing the current Android UI for this one temporary preview')
    options = parser.parse_args()
    started = time.monotonic()
    try:
        result = asyncio.run(deliver(options.directory.expanduser().resolve()))
    except Failure as failure:
        result = dict(ok=False, error=str(failure))
    except (Exception, KeyboardInterrupt):
        result = dict(ok=False, error='unavailable')
    result['elapsed_ms'] = round((time.monotonic()-started)*1000)
    print(json.dumps(result, separators=(',', ':')))
    sys.exit(0 if result['ok'] else 1)
