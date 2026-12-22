"""Advance the single public QA prerelease using standard build artifacts only."""
import hashlib
import json
import os
from pathlib import Path
import re
import ssl
import struct
import subprocess
import sys
import tempfile
import time
import zipfile
import zlib

import check_channel
from promotion_checks import API, REPO, recheck
from ship import QA_CERT, gh

TAG = 'genie-qa'
FEED = 'update.txt'
ASSET = re.compile(r'Genie-([1-9][0-9]*)(?:(?:-arm64)?[.]apk|[.]ui)')
MAX_BYTES = 256 * 1024 * 1024
MAX_UI = 16 * 1024 * 1024
MAX_HTML = 32 * 1024 * 1024
HEADER = struct.Struct('>8sI32s32s')
PACKAGES = ('Genie-arm64.apk', 'Genie.apk', 'Genie.ui')


def write_manifest(root, sha, run, attempt, version):
    """Record the exact signed outputs before the build uploads them."""
    files = {}
    for name in PACKAGES:
        path = root/name
        with path.open('rb') as stream:
            files[name] = dict(size=path.stat().st_size, sha256=hashlib.file_digest(stream, 'sha256').hexdigest())
    data = dict(sha=sha, run=run, attempt=attempt, version=version, files=files)
    (root/'packages.json').write_text(json.dumps(data, sort_keys=True)+'\n', encoding='ascii')


def read_manifest(path, sha, run, attempt, version):
    if path.is_symlink() or not path.is_file() or not 0 < path.stat().st_size <= 4096:
        raise ValueError('Missing or invalid build manifest')
    data = json.loads(path.read_bytes())
    identity = dict(sha=sha, run=run, attempt=attempt, version=version)
    if (not isinstance(data, dict) or set(data) != set(identity) | {'files'}
            or not re.fullmatch('[0-9a-f]{40}', sha)
            or any(type(i) is not int or i < 1 for i in (run, attempt, version))
            or any(type(data[k]) is not type(v) or data[k] != v for k, v in identity.items())):
        raise ValueError('Manifest does not match the pinned build attempt')
    files = data['files']
    if not isinstance(files, dict) or set(files) != set(PACKAGES):
        raise ValueError('Expected both APKs and the signed UI in the manifest')
    for name, item in files.items():
        limit = MAX_UI if name == 'Genie.ui' else MAX_BYTES
        if (not isinstance(item, dict) or set(item) != {'size', 'sha256'}
                or type(item['size']) is not int or not 0 < item['size'] <= limit
                or not isinstance(item['sha256'], str) or not re.fullmatch('[0-9a-f]{64}', item['sha256'])):
            raise ValueError('Invalid package manifest entry')
    return files


def check_package(files, path, digest):
    if files.get(path.name) != dict(size=path.stat().st_size, sha256=digest):
        raise ValueError('Signed package differs from build manifest')


def check_build(sha, run, attempt, version):
    # An Actions rerun can replace artifacts under an existing build ID.
    row = json.loads(gh('api', f'{API}/runs/{run}'))
    if (row['id'] != run or row['run_attempt'] != attempt or row['run_number'] != version
            or row['head_sha'] != sha or row['head_branch'] != 'main' or row['event'] != 'push'
            or row['path'] != '.github/workflows/android-build.yml'
            or row['status'] != 'completed' or row['conclusion'] != 'success'
            or row['repository']['full_name'] != REPO or row['head_repository']['full_name'] != REPO
            or row['actor']['login'] != REPO.split('/')[0] or row['triggering_actor']['login'] != REPO.split('/')[0]):
        raise ValueError('Expected the original successful owner build attempt')


def verify(path, version, arm64):
    if path.is_symlink() or not 0 < path.stat().st_size <= MAX_BYTES:
        raise ValueError('Invalid update size or path')
    sdk = Path(os.environ['ANDROID_HOME']) / 'build-tools' / '35.0.0'
    cert = subprocess.check_output([sdk/'apksigner', 'verify', '--print-certs-pem', path], text=True)
    signers = re.findall(r'^Signer #\d+ certificate SHA-256 digest: (.+)$', cert, re.M)
    chain = re.findall(r'-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----', cert, re.S)
    if signers != [QA_CERT] or len(chain) != 1 or hashlib.sha256(ssl.PEM_cert_to_DER_cert(chain[0])).hexdigest() != QA_CERT:
        raise ValueError('Wrong QA signer')
    info = subprocess.check_output([sdk/'aapt', 'dump', 'badging', path], text=True).splitlines()
    if not info[0].startswith(f"package: name='io.akeyo.genie.qa' versionCode='{version}' "):
        raise ValueError('Wrong package or version')
    expected = {'arm64-v8a'} if arm64 else {'arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64'}
    native = next(line for line in info if line.startswith('native-code:'))
    if set(re.findall("'([^']+)'", native)) != expected:
        raise ValueError('Wrong ABI set')
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest(), chain[0]


def verify_ui(path, version, cert, apks):
    """Require the same signed header, native host and exact HTML as the verified APKs."""
    if path.is_symlink() or not HEADER.size+4 < path.stat().st_size <= MAX_UI:
        raise ValueError('Invalid UI size or path')
    data = path.read_bytes()
    magic, code, host, digest = HEADER.unpack_from(data)
    size, = struct.unpack_from('>I', data, HEADER.size)
    offset = HEADER.size+4
    if magic != b'GENIEUI1' or code != version or not 128 <= size <= 1024 or offset+size >= len(data):
        raise ValueError('Invalid UI header')
    with tempfile.TemporaryDirectory() as directory:
        key, sig = Path(directory)/'public.pem', Path(directory)/'signature'
        key.write_bytes(subprocess.check_output(['openssl', 'x509', '-pubkey', '-noout'], input=cert.encode()))
        sig.write_bytes(data[offset:offset+size])
        check = subprocess.run(['openssl', 'dgst', '-sha256', '-verify', key, '-signature', sig],
                               input=data[:HEADER.size], capture_output=True)
        if check.returncode:
            raise ValueError('Invalid UI signature')
    gzip = zlib.decompressobj(16+zlib.MAX_WBITS)
    html = gzip.decompress(data[offset+size:], MAX_HTML+1)
    if (not gzip.eof or gzip.unused_data or not 0 < len(html) <= MAX_HTML or
            hashlib.sha256(html).digest() != digest):
        raise ValueError('Invalid UI payload')
    for apk in apks:
        with zipfile.ZipFile(apk) as archive:
            for name, expected in [('assets/ui-host.txt', host.hex().encode()), ('assets/index.html', html)]:
                if archive.namelist().count(name) != 1 or archive.getinfo(name).file_size != len(expected) or archive.read(name) != expected:
                    raise ValueError('UI differs from packaged assets')
    return hashlib.sha256(data).hexdigest()


def release():
    row = json.loads(gh('api', 'repos/{owner}/{repo}/releases/tags/'+TAG))
    if not row['prerelease'] or row['draft']:
        raise ValueError('Expected the public QA prerelease')
    return {item['name']: item for item in row['assets']}


def prune(assets, keep, feed_digest):
    # Publication already succeeded. A transient GitHub error while deleting
    # obsolete files must not make an advertised update look like a failure.
    for name, original in assets.items():
        match = ASSET.fullmatch(name)
        if not match or int(match[1]) in keep:
            continue
        for delay in (0, 2, 6):
            try:
                if delay:
                    time.sleep(delay)
                    current = release()
                    if current.get(FEED, {}).get('digest') != feed_digest:
                        print('::warning::Channel changed during cleanup. Retaining older downloads.')
                        return
                    if name not in current:
                        break  # GitHub applied the deletion before the error.
                    if current[name].get('digest') != original.get('digest'):
                        print('::warning::Asset changed during cleanup. Retaining older downloads.')
                        return
                gh('release', 'delete-asset', TAG, name, '--yes')
                break
            except (subprocess.SubprocessError, OSError):
                continue
        else:
            print(f'::warning::Cleanup of {name} deferred to the next release.')
            return


def publish(root, version, files, *, checks, build):
    if not 0 < version <= 2147483647:
        raise ValueError('Invalid version')

    def gate():
        check_build(*build)
        recheck(*checks)

    packages = []
    fields = ['qa1', str(version)]
    for folder, suffix in (('arm64', '-arm64'), ('universal', '')):
        original = root/folder/f'Genie{suffix}.apk'
        sha, cert = verify(original, version, bool(suffix))
        check_package(files, original, sha)
        target = root/f'Genie-{version}{suffix}.apk'
        original.rename(target)
        fields.extend((str(target.stat().st_size), sha))
        packages.append((target, 'sha256:'+sha))
    ui = root/'ui'/'Genie.ui'
    ui_digest = verify_ui(ui, version, cert, [item[0] for item in packages])
    check_package(files, ui, ui_digest)
    ui_target = root/f'Genie-{version}.ui'
    ui.rename(ui_target)
    packages.append((ui_target, 'sha256:'+ui_digest))

    gate()
    try:
        assets = release()
    except subprocess.CalledProcessError:
        gh('release', 'create', TAG, '--prerelease', '--target', 'main', '--title', 'Android QA updates',
           '--notes', 'Signed Genie Chat QA builds. The current build number and SHA-256 checksums are in update.txt.')
        assets = release()
    versions = {int(match[1]) for name in assets if (match := ASSET.fullmatch(name))}
    if any(number > version for number in versions):
        print('A newer build is already staged')
        return
    for package, digest in packages:
        if package.name in assets and assets[package.name]['digest'] != digest:
            raise ValueError('Cannot replace an existing build with different bytes')
    for package, digest in packages:
        if package.name not in assets:
            gh('release', 'upload', TAG, str(package))
    uploaded = release()
    for package, digest in packages:
        if uploaded.get(package.name, {}).get('digest') != digest:
            raise ValueError('Published update checksum mismatch')

    # Never advertise partial uploads. gh removes the old asset before --clobber.
    feed = root/FEED
    feed.write_text(' '.join(fields)+'\n', encoding='ascii')
    # The upload API can see assets a phone cannot. Fetch the exact signed
    # bytes over the Android client's public URLs before switching the feed.
    check_channel.check_assets(feed, ui_target, ui_digest)
    feed_digest = 'sha256:'+hashlib.sha256(feed.read_bytes()).hexdigest()
    if uploaded.get(FEED, {}).get('digest') == feed_digest:
        # Retrying after a propagation timeout must not take the feed offline.
        gate()
        check_channel.check_feed(feed)
        return
    previous = None
    with tempfile.TemporaryDirectory() as backup:
        if FEED in uploaded:
            gh('release', 'download', TAG, '--pattern', FEED, '--dir', backup)
            old = re.match(rb'qa1 ([1-9][0-9]{0,9}) ', (Path(backup)/FEED).read_bytes())
            if old:
                previous = int(old[1])
                if previous >= version:
                    raise ValueError('Cannot replace an equal or newer advertised version')
        gate()
        try:
            gh('release', 'upload', TAG, str(feed), '--clobber')
        except subprocess.CalledProcessError:
            if (Path(backup)/FEED).exists() and FEED not in release():
                gh('release', 'upload', TAG, str(Path(backup)/FEED))
            raise
    if release()[FEED]['digest'] != feed_digest:
        raise ValueError('Published feed checksum mismatch')
    check_channel.check_feed(feed)
    # A staged candidate may never have been advertised. Keep the previous
    # public version available to clients finishing a download during rollout.
    keep = {version, previous} if previous else sorted(versions | {version})[-2:]
    prune(assets, keep, feed_digest)


if __name__ == '__main__':
    if os.environ.get('GITHUB_REPOSITORY') != REPO:
        raise SystemExit('Unexpected repository')
    if sys.argv[1:] == ['--manifest']:
        write_manifest(Path('build'), os.environ['GITHUB_SHA'], int(os.environ['GITHUB_RUN_ID']),
                       int(os.environ['GITHUB_RUN_ATTEMPT']), int(os.environ['GITHUB_RUN_NUMBER']))
    else:
        if os.environ.get('GITHUB_ACTIONS') != 'true' or os.environ.get('GITHUB_EVENT_NAME') != 'workflow_run':
            raise SystemExit('Expected the automatic publication workflow')
        checks = (os.environ['BUILD_SHA'], os.environ['CHECKS_APPROVAL'])
        version = int(os.environ['VERSION'])
        build = (checks[0], int(os.environ['BUILD_ID']), int(os.environ['BUILD_ATTEMPT']), version)
        root = Path(sys.argv[1])
        files = read_manifest(root/'packages.json', *build)
        publish(root, version, files, checks=checks, build=build)
