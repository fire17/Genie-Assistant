"""Publish one owner-authorized release restriction. No APK, UI or update.txt mutation."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
from ship import gh

TAG = 'genie-qa'
NAME = 'control-v1.bin'
RESERVE = 'control-v1-reserve.bin'
ROOT = Path(__file__).resolve().parent


def inspect():
    release = json.loads(gh('api', 'repos/fire17/Genie-Assistant/releases/tags/' + TAG))
    if not release['prerelease'] or release['draft']:
        raise ValueError('Expected public QA prerelease')
    assets = {}
    for item in release['assets']:
        if item['name'] in (NAME, RESERVE):
            if not 0 < item['size'] <= 8192 or not item.get('digest', '').startswith('sha256:'):
                raise ValueError('Invalid policy asset')
            assets[item['name']] = item['digest']
    return assets


def digest(path):
    if not 0 < path.stat().st_size <= 8192:
        raise ValueError('Unexpected policy size')
    return 'sha256:' + hashlib.sha256(path.read_bytes()).hexdigest()


def sign(root):
    engine = ROOT / 'app/ReleaseControl.java'
    subprocess.run(['javac', '-d', root, ROOT/'app/UpdateFeed.java',
                    engine if engine.exists() else ROOT/'ReleaseControl.java',
                    ROOT/'ReleaseControlTool.java'], check=True, cwd=root)
    subprocess.run(['java', '-cp', root, 'io.akeyo.genie.qa.ReleaseControlTool',
                    Path(os.environ['GENIE_SIGNER']).resolve()], check=True, cwd=root)


def publish(root):
    assets = inspect()
    # A reserve written first makes an interrupted --clobber recoverable on the next run.
    source = RESERVE if RESERVE in assets else NAME if NAME in assets else None
    if source:
        gh('release', 'download', TAG, '--pattern', source, '--dir', str(root))
        previous = root / source
        if digest(previous) != assets[source]:
            raise ValueError('Policy changed during download')
        previous.rename(root/'previous.bin')
    sign(root)
    signed = root / NAME
    checksum = digest(signed)
    if inspect() != assets:
        raise ValueError('Concurrent policy update')
    reserve = root / RESERVE
    reserve.write_bytes(signed.read_bytes())
    gh('release', 'upload', TAG, str(reserve), '--clobber')
    if inspect() != {**assets, RESERVE: checksum}:
        raise ValueError('Unexpected reserve revision')
    gh('release', 'upload', TAG, str(signed), '--clobber')
    if inspect() != {NAME: checksum, RESERVE: checksum}:
        raise ValueError('Could not confirm policy publication')
    print('Policy published. Device receipt and installation are unverified.')


def authorized_event(env):
    event = env.get('GITHUB_EVENT_NAME')
    return event == 'workflow_dispatch' or (
        event == 'schedule' and env.get('CONTROL_ACTION') == 'refresh'
    )


if __name__ == '__main__':
    if (os.environ.get('GITHUB_REPOSITORY') != 'fire17/Genie-Assistant' or
            os.environ.get('GITHUB_REF') != 'refs/heads/main' or
            not authorized_event(os.environ) or
            os.environ.get('GITHUB_ACTOR') != 'fire17'):
        raise SystemExit('Use the repository owner’s main release control workflow.')
    with tempfile.TemporaryDirectory() as directory:
        publish(Path(directory))
