"""Deliver a CI artifact locally. The phone pairing and signing keys never meet."""
import argparse
import hashlib
import json
import os
import subprocess
import time
import tempfile
from contextlib import contextmanager
from pathlib import Path

QA_CERT='ac08b799b607c33781b48b8945c58d5c6ec29ae02f0bf6853196e4f3ba041739'

def gh(*args):
    # Large universal APKs can need more than a metadata request's deadline.
    transfer=args[:2] in (("release","upload"),("release","download"))
    if args[:2]==('run','download'):
        return subprocess.check_output(['gh',*args],text=True,timeout=240,stderr=subprocess.PIPE).strip()
    return subprocess.check_output(['gh',*args],text=True,timeout=240 if transfer else 40).strip()

def download_apk(run,artifact,directory):
    # The Actions list can lead availability of its archive by a few seconds.
    # Retry only the read of the identical named artifact. Never replay a send.
    for delay in (1,2,4,8,None):
        try:
            return gh('run','download',run,'--name',artifact,'--dir',str(directory))
        except subprocess.CalledProcessError as error:
            if delay is None or 'HTTP 404:' not in (error.stderr or ''):raise
            time.sleep(delay)

def wait_for_build(run,artifact=None):
    """Deliver the phone artifact while the universal upload is still running."""
    path='repos/{owner}/{repo}/actions/runs/'+run
    deadline=time.monotonic()+1200
    while time.monotonic()<deadline:
        row=json.loads(gh('api',path))
        if row['path']!='.github/workflows/android-build.yml' or row['head_branch']!='main' or row['event'] not in ('push','workflow_dispatch'):
            raise SystemExit('Unexpected workflow or ref')
        if row['status']=='completed':
            if row['conclusion']!='success':raise SystemExit('Build failed')
            return row
        # A rerun may still list the previous attempt's artifacts.
        if artifact and row['status']=='in_progress' and row['run_attempt']==1:
            files=json.loads(gh('api',path+'/artifacts'))['artifacts']
            if any(f['name']==artifact and not f['expired'] for f in files):return row
        time.sleep(3)
    raise SystemExit('Build timed out')

def send_to_phone(apk):
    # The paired-device relay has one pending offer slot. Parallel builds
    # can download and verify independently, but must wait for its verdict.
    with (apk.parent.parent/'.phone-transfer.lock').open('a+b') as handle:
        if os.name == 'nt':
            import errno, msvcrt
            deadline=time.monotonic()+1200
            while True:
                try:
                    msvcrt.locking(handle.fileno(),msvcrt.LK_NBLCK,1)
                    break
                except OSError as exc:
                    if exc.errno not in (errno.EACCES,errno.EAGAIN) or time.monotonic()>=deadline:
                        raise
                    time.sleep(.5)
        else:
            import fcntl
            fcntl.flock(handle,fcntl.LOCK_EX)
        subprocess.run(['apk2phone',apk,'--timeout','180'],check=True)

@contextmanager
def staging(root,run,*,temporary):
    root.mkdir(parents=True,exist_ok=True)
    if temporary:
        # Never reuse, remove or overwrite a previous manual download.
        # A unique sibling per transfer shares the existing phone lock.
        with tempfile.TemporaryDirectory(prefix=f'phone-{run}-',dir=root) as name:
            yield Path(name)
    else:
        target=root/run
        target.mkdir(exist_ok=True)
        yield target

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--run',help='Use a specific build. Otherwise dispatch a new build from main.')
    p.add_argument('--phone',action='store_true',help='Send to the already paired phone via apk2phone.')
    p.add_argument('--abi',choices=('arm64','universal'),help='Defaults to ARM64 for the paired phone and universal for other downloads.')
    p.add_argument('--keep-apk',action='store_true',help='Keep the verified APK locally after a phone transfer.')
    p.add_argument('--proof',action='store_true',help='Also dispatch a disposable Android proof run.')
    p.add_argument('--dest',type=Path,default=Path('build/delivery'))
    args=p.parse_args()
    run=args.run
    if run is None:
        commit=gh('api','repos/{owner}/{repo}/commits/main','--jq','.sha')
        before=gh('run','list','-w','android-build.yml','--limit','1','--json','databaseId','--jq','.[0].databaseId')
        gh('workflow','run','android-build.yml','--ref','main')
        for _ in range(20):
            time.sleep(2)
            recent=gh('run','list','-w','android-build.yml','--branch','main','--commit',commit,'--event','workflow_dispatch',
                      '--limit','1','--json','databaseId','--jq','.[0].databaseId')
            if recent.isdecimal() and int(recent)>int(before or 0):
                run=recent
                break
    if not run or not run.isdecimal():raise SystemExit('No build found')
    abi=args.abi or ('arm64' if args.phone else 'universal')
    suffix='-arm64' if abi=='arm64' else ''
    artifact='Genie-APK'+suffix
    row=wait_for_build(run,artifact if args.phone else None)
    with staging(args.dest.resolve(),run,temporary=args.phone and not args.keep_apk) as directory:
        apk=directory/('Genie'+suffix+'.apk')
        if not apk.exists():
            download_apk(run,artifact,directory)
        sdk=Path(os.environ['ANDROID_HOME'])/'build-tools'/'35.0.0'
        cert=subprocess.check_output([sdk/'apksigner','verify','--print-certs',apk],text=True)
        if 'Signer #1 certificate SHA-256 digest: '+QA_CERT not in cert:raise SystemExit('QA signing certificate mismatch')
        info=subprocess.check_output([sdk/'aapt','dump','badging',apk],text=True)
        if not info.startswith("package: name='io.akeyo.genie.qa'"):raise SystemExit('Unexpected Android application ID')
        if "versionCode='%d'" % row['run_number'] not in info.splitlines()[0]:
            raise SystemExit('APK version does not match the requested run')
        if abi=='arm64' and "native-code: 'arm64-v8a'" not in info.splitlines():
            raise SystemExit('Expected only ARM64 native libraries')
        digest=hashlib.sha256()
        with apk.open('rb') as stream:
            for chunk in iter(lambda:stream.read(1<<20),b''):
                digest.update(chunk)
        digest=digest.hexdigest()
        print(f'Build {run}   {digest}   {apk}',flush=True)
        if args.phone:send_to_phone(apk)
    if args.proof:
        if row['status']!='completed':wait_for_build(run)
        gh('workflow','run','android-lab.yml','--ref','main','-f','build='+run)
if __name__=='__main__':main()
