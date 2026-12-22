"""Verify a signed Codex companion and optionally stage it for an ARM64 host."""
import argparse
from contextlib import ExitStack
import hashlib
from pathlib import Path
import re
import shutil
import subprocess
import zipfile

APP = Path(__file__).resolve().parents[1] / 'app'
SERVER = 'lib/arm64-v8a/libcodex_app_server.so'
DOCS = ('LICENSE', 'NOTICE', 'runtime.sha256')


def require(ok, reason):
    if not ok:
        raise SystemExit(reason)


def metadata(apk):
    cert = re.search(r'\bSIGNER="([0-9a-f]{64})"', (APP / 'UpdateFeed.java').read_text())
    output = subprocess.check_output(['apksigner', 'verify', '--print-certs', apk], text=True)
    signers = re.findall(r'^Signer #\d+ certificate SHA-256 digest: (\w+)$', output, re.M)
    require(cert and signers == [cert[1]], 'Unexpected companion signing identity')
    manifest = subprocess.check_output(['aapt2', 'dump', 'badging', apk], text=True)
    match = re.match(r"package: name='io\.akeyo\.genie\.codex' versionCode='(\d+)' versionName='(\d{1,4}\.\d{1,3}\.\d{1,3})'", manifest)
    require(match, 'Unexpected companion package or version')
    code, version = match.groups()
    major, minor, patch = map(int, version.split('.'))
    require(major < 2100 and int(code) > 0 and code == str(major * 1000000 + minor * 1000 + patch),
            'Inconsistent release version')
    require("minSdkVersion:'29'" in manifest.splitlines() and
            re.findall('^native-code: (.*)$', manifest, re.M) == ["'arm64-v8a'"], 'Unexpected SDK or ABI')
    return code, version


def stage(apk, out):
    before = apk.stat()
    require(0 < before.st_size <= 160 * 1024**2, 'Invalid APK size')
    code, version = metadata(apk)
    with zipfile.ZipFile(apk) as package, ExitStack() as cleanup:
        names = package.namelist()
        require(len(names) == len(set(names)) and [n for n in names if n.endswith(('.so', '.dex'))] == [SERVER],
                'Expected one ARM64 server and no bytecode')
        require(0 < package.getinfo(SERVER).file_size <= 512 * 1024**2, 'Invalid server size')
        docs = {}
        for name in DOCS:
            path = 'assets/' + name
            require(0 < package.getinfo(path).file_size <= 1024**2, 'Invalid companion notice or digest')
            docs[name] = package.read(path)
        target = None
        if out is not None:
            out.mkdir(mode=0o700)  # Refuse any existing file or directory.
            cleanup.callback(shutil.rmtree, out)
            (out / SERVER).parent.mkdir(parents=True)
            (out / 'assets/codex').mkdir(parents=True)
        h = hashlib.sha256()
        with package.open(SERVER) as source, ExitStack() as files:
            if out is not None:
                target = files.enter_context((out / SERVER).open('xb'))
            first = True
            for chunk in iter(lambda: source.read(1024**2), b''):
                if first:
                    require(chunk.startswith(b'\x7fELF\x02\x01') and chunk[18:20] == b'\xb7\0', 'Expected AArch64 ELF')
                    first = False
                h.update(chunk)
                if target:
                    target.write(chunk)
        require(h.hexdigest().encode() == docs['runtime.sha256'].strip(), 'Companion digest mismatch')
        after = apk.stat()
        require(before.st_ino == after.st_ino and before.st_dev == after.st_dev and
                before.st_ctime_ns == after.st_ctime_ns and before.st_size == after.st_size, 'Companion changed during verification')
        if out is not None:
            (out / SERVER).chmod(0o755)
            for name, data in docs.items():
                (out / 'assets/codex' / name).write_bytes(data)
            (out / 'assets/codex/version.txt').write_text(code, encoding='ascii')
        cleanup.pop_all()
    print(f'Verified Codex {version} (ARM64), SHA-256 {h.hexdigest()}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('apk', type=Path)
    parser.add_argument('--out', type=Path, help='New directory for an optional embedded runtime. Omit to verify only.')
    args = parser.parse_args()
    stage(args.apk.resolve(strict=True), args.out)
