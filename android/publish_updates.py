"""Advance the single public QA prerelease using standard build artifacts only."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

from ship import QA_CERT, gh

TAG = 'genie-qa'
FEED = 'update.txt'
APK = re.compile(r'Genie-([1-9][0-9]*)(?:-arm64)?[.]apk')
MAX_BYTES = 256 * 1024 * 1024


def verify(path, version, arm64):
    if path.is_symlink() or not 0 < path.stat().st_size <= MAX_BYTES:
        raise ValueError('Invalid update size or path')
    sdk = Path(os.environ['ANDROID_HOME']) / 'build-tools' / '35.0.0'
    cert = subprocess.check_output([sdk/'apksigner', 'verify', '--print-certs', path], text=True)
    signers = re.findall(r'^Signer #\d+ certificate SHA-256 digest: (.+)$', cert, re.M)
    if signers != [QA_CERT]:
        raise ValueError('Wrong QA signer')
    info = subprocess.check_output([sdk/'aapt', 'dump', 'badging', path], text=True).splitlines()
    if not info[0].startswith(f"package: name='io.akeyo.genie.qa' versionCode='{version}' "):
        raise ValueError('Wrong package or version')
    expected = {'arm64-v8a'} if arm64 else {'arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64'}
    native = next(line for line in info if line.startswith('native-code:'))
    if set(re.findall("'([^']+)'", native)) != expected:
        raise ValueError('Wrong ABI set')
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def release():
    row = json.loads(gh('api', 'repos/{owner}/{repo}/releases/tags/'+TAG))
    if not row['prerelease'] or row['draft']:
        raise ValueError('Expected the public QA prerelease')
    return {item['name']: item for item in row['assets']}


def publish(root, version):
    if not 0 < version <= 2147483647:
        raise ValueError('Invalid version')
    packages = []
    fields = ['qa1', str(version)]
    for folder, suffix in (('arm64', '-arm64'), ('universal', '')):
        original = root/folder/f'Genie{suffix}.apk'
        sha = verify(original, version, bool(suffix))
        target = root/f'Genie-{version}{suffix}.apk'
        original.rename(target)
        fields.extend((str(target.stat().st_size), sha))
        packages.append((target, 'sha256:'+sha))

    try:
        assets = release()
    except subprocess.CalledProcessError:
        gh('release', 'create', TAG, '--prerelease', '--target', 'main', '--title', 'Android QA updates',
           '--notes', 'Signed Genie Chat QA builds. The current build number and SHA-256 checksums are in update.txt.')
        assets = release()
    versions = {int(match[1]) for name in assets if (match := APK.fullmatch(name))}
    if any(number > version for number in versions):
        print('A newer build is already staged')
        return
    for apk, digest in packages:
        if apk.name in assets:
            if assets[apk.name]['digest'] != digest:
                raise ValueError('Cannot replace an existing build with different bytes')
        else:
            gh('release', 'upload', TAG, str(apk))
    uploaded = release()
    for apk, digest in packages:
        if uploaded[apk.name]['digest'] != digest:
            raise ValueError('Published APK checksum mismatch')

    # Never advertise partial uploads. gh removes the old asset before --clobber.
    feed = root/FEED
    feed.write_text(' '.join(fields)+'\n', encoding='ascii')
    with tempfile.TemporaryDirectory() as backup:
        if FEED in uploaded:
            gh('release', 'download', TAG, '--pattern', FEED, '--dir', backup)
        try:
            gh('release', 'upload', TAG, str(feed), '--clobber')
        except subprocess.CalledProcessError:
            if (Path(backup)/FEED).exists() and FEED not in release():
                gh('release', 'upload', TAG, str(Path(backup)/FEED))
            raise
    if release()[FEED]['digest'] != 'sha256:'+hashlib.sha256(feed.read_bytes()).hexdigest():
        raise ValueError('Published feed checksum mismatch')
    # Leave the previous pair available to devices finishing an older download.
    keep = sorted(versions | {version})[-2:]
    for name in assets:
        match = APK.fullmatch(name)
        if match and int(match[1]) not in keep:
            gh('release', 'delete-asset', TAG, name, '--yes')


if __name__ == '__main__':
    if os.environ.get('GITHUB_REPOSITORY') != 'fire17/Genie-Assistant':
        raise SystemExit('Unexpected repository')
    publish(Path(sys.argv[1]), int(sys.argv[2]))
