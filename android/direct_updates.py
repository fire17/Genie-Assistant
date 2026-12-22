"""Offer a public-safe signed QA APK to opted-in installations. Recipient codes only on stdin."""
import argparse
import getpass
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.request
from urllib.parse import urlsplit
import warnings

import promotion_checks as checks
from publish_updates import verify, verify_ui
from ship import gh

REPO = checks.REPO
TAG = 'genie-direct'
FEED = 'offers.txt'
BASE = f'https://github.com/{REPO}/releases/download/{TAG}/'
CODE = re.compile(r'GDU1-[0-9a-f]{64}')


def recipients():
    """No file argument, environment, argv, printed value or persistent local list."""
    codes = set()
    if sys.stdin.isatty():
        print('Enter one recipient code at a time. Finish with an empty line.', file=sys.stderr)
    while True:
        if sys.stdin.isatty():
            with warnings.catch_warnings():
                warnings.simplefilter('error', getpass.GetPassWarning)
                value = getpass.getpass('Code: ')
        else:
            value = sys.stdin.readline(80).rstrip('\r\n')
        if not value:
            break
        if not CODE.fullmatch(value) or value in codes or len(codes) >= 64:
            raise ValueError('Expected 1–64 distinct private recipient codes')
        codes.add(value)
    if not codes:
        raise ValueError('No recipients')
    return codes


def manifest(apk_line, codes, minutes):
    if not 1 <= len(codes) <= 64 or not all(CODE.fullmatch(code) for code in codes):
        raise ValueError('Invalid recipients')
    if not 1 <= minutes <= 1440:
        raise ValueError('Offer duration must be 1–1440 minutes')
    now = int(time.time())
    body = f'gd1 {now} {now+60*minutes} {secrets.token_hex(16)}\n{apk_line}\n'.encode('ascii')
    tags = sorted(hmac.digest(code.encode('ascii'), body, 'sha256').hex() for code in codes)
    return body + ('\n'.join(tags)+'\n').encode('ascii')


def run_info(run_id, workflow):
    if not re.fullmatch('[1-9][0-9]{0,19}', run_id):
        raise ValueError('Invalid run ID')
    row = json.loads(gh('api', f'{checks.API}/runs/{run_id}'))
    if (row['id'] != int(run_id) or row['path'] != f'.github/workflows/android-{workflow}.yml'
            or row['event'] != 'workflow_dispatch' or row['head_branch'] != 'main'
            or row['status'] != 'completed' or row['conclusion'] != 'success'
            or row['repository']['full_name'] != REPO or row['head_repository']['full_name'] != REPO
            or row['actor']['login'] != REPO.split('/')[0] or not re.fullmatch('[0-9a-f]{40}', row['head_sha'])):
        raise ValueError('Expected a successful owner-dispatched run on main')
    return row['head_sha'], row['run_attempt'], row['run_number'], row['display_title']


def provenance(build, lab):
    identity = run_info(build, 'build'), run_info(lab, 'lab')
    if identity[0][0] != identity[1][0] or identity[1][3] != f'Android QA · {build} · proof':
        raise ValueError('Run the full manual device lab for this build at the same commit')
    return identity


def packages(root, build, lab, version):
    if not 0 < version <= 2147483647:
        raise ValueError('Invalid APK version')
    def download(run, artifact, folder):
        gh('run', 'download', run, '--name', artifact, '--dir', str(folder), '--repo', REPO)
    download(lab, 'Genie-proof', root/'proof')
    report = json.loads((root/'proof'/'checks.json').read_bytes())
    if report['package'] != 'io.akeyo.genie.qa' or report['installed'] is not True:
        raise ValueError('Expected a complete emulator proof')
    files = {}
    fields = ['qa1', str(version)]
    for suffix in ('-arm64', ''):
        folder = root/('arm64' if suffix else 'universal')
        download(build, 'Genie-APK'+suffix, folder)
        apk = folder/f'Genie{suffix}.apk'
        sha, cert = verify(apk, version, bool(suffix))
        if not suffix and sha != report['apkSha256']:
            raise ValueError('The device lab exercised a different APK')
        target = apk.rename(root/f'Genie-{version}{suffix}.apk')
        files[target] = 'sha256:'+sha
        fields.extend([str(target.stat().st_size), sha])
    download(build, 'Genie-UI', root/'ui')
    verify_ui(root/'ui'/'Genie.ui', version, cert, files)
    return ' '.join(fields), files


def assets():
    release = json.loads(gh('api', f'repos/{REPO}/releases/tags/{TAG}'))
    if release['tag_name'] != TAG or release['draft'] or not release['prerelease']:
        raise ValueError('Expected a dedicated public genie-direct prerelease')
    return {a['name']: a['digest'] for a in release['assets']}


class PublicOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        u = urlsplit(newurl)
        if u.scheme != 'https' or u.netloc not in {'github.com', 'release-assets.githubusercontent.com',
                                                    'objects.githubusercontent.com'}:
            raise ValueError('Unexpected release redirect')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def anonymous(path, digest):
    # Stream the public object with no GitHub credentials before advertising it.
    remaining = path.stat().st_size
    sha = hashlib.sha256()
    with urllib.request.build_opener(PublicOnly()).open(BASE+path.name, timeout=30) as response:
        if response.status != 200:
            raise ValueError('Download unavailable')
        for block in iter(lambda: response.read(1 << 18), b''):
            remaining -= len(block)
            if remaining < 0:
                raise ValueError('Oversized download')
            sha.update(block)
    if remaining or 'sha256:'+sha.hexdigest() != digest:
        raise ValueError('Anonymous download mismatch')


def publish(root, version, line, files, codes, minutes, recheck):
    before = assets()
    for name in before:
        match = re.fullmatch(r'Genie-([1-9][0-9]*)(?:-arm64)?[.]apk', name)
        if match and int(match[1]) > version:
            raise ValueError('A newer direct build already exists')
    for apk, digest in files.items():
        if apk.name in before and before[apk.name] != digest:
            raise ValueError('Refusing to replace an APK with different bytes')
    recheck()
    for apk in files:
        if apk.name not in before:
            gh('release', 'upload', TAG, str(apk), '--repo', REPO)
    for apk, digest in files.items():
        anonymous(apk, digest)
    recheck()
    expected = dict(before, **{p.name: digest for p, digest in files.items()})
    if assets() != expected:
        raise ValueError('Direct channel changed, stopped before publishing')
    feed = root/FEED
    feed.write_bytes(manifest(line, codes, minutes))
    expected_digest = 'sha256:'+hashlib.sha256(feed.read_bytes()).hexdigest()
    # Only a complete offer is visible. A failed replacement can temporarily
    # leave no offer, in which case clients continue on the normal QA channel.
    gh('release', 'upload', TAG, str(feed), '--clobber', '--repo', REPO)
    if assets().get(FEED) != expected_digest:
        raise ValueError('Feed digest mismatch after upload')
    anonymous(feed, expected_digest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run', required=True, help='Manual Android build run ID')
    parser.add_argument('--lab', required=True, help='Successful full manual proof run ID')
    parser.add_argument('--ttl-minutes', type=int, default=60)
    parser.add_argument('--publish', action='store_true', help='Replace the active direct offer for all recipients')
    args = parser.parse_args()
    if os.environ.get('CI') or not 1 <= args.ttl_minutes <= 1440:
        raise ValueError('Use a private operator terminal and a duration of 1–1440 minutes')
    codes = recipients()
    pin = provenance(args.run, args.lab)
    sha, _, version, _ = pin[0]
    approval = checks.approval(sha)
    def recheck():
        if provenance(args.run, args.lab) != pin:
            raise ValueError('Build or proof changed')
        checks.recheck(sha, approval)
    with tempfile.TemporaryDirectory(prefix='genie-direct-') as temporary:
        root = Path(temporary)
        line, files = packages(root, args.run, args.lab, version)
        if args.publish:
            publish(root, version, line, files, codes, args.ttl_minutes, recheck)
            print(f'Published public-safe APK {version} for {len(codes)} recipients for {args.ttl_minutes} minutes.')
        else:
            recheck()
            print(f'Validated APK {version} for {len(codes)} recipients. Nothing published.')


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.SubprocessError, getpass.GetPassWarning, EOFError):
        raise SystemExit('Direct offer could not be verified. Check the build, full lab, release assets and access.')
