"""Deliver a CI artifact locally. The phone pairing and signing keys never meet."""
import argparse
import hashlib
import json
import os
import subprocess
import time
from pathlib import Path

QA_CERT='ac08b799b607c33781b48b8945c58d5c6ec29ae02f0bf6853196e4f3ba041739'

def gh(*args):
    return subprocess.check_output(['gh',*args],text=True,timeout=240 if args[:2]==("run","download") else 40).strip()

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--run',help='Use a specific build. Otherwise dispatch a new build from main.')
    p.add_argument('--phone',action='store_true',help='Send to the already paired phone via apk2phone.')
    p.add_argument('--abi',choices=('arm64','universal'),help='Defaults to ARM64 for the paired phone and universal for other downloads.')
    p.add_argument('--proof',action='store_true',help='Also dispatch a disposable Android proof run.')
    p.add_argument('--dest',type=Path,default=Path('build/delivery'))
    args=p.parse_args()
    commit=gh('api','repos/{owner}/{repo}/commits/main','--jq','.sha')
    run=args.run
    if run is None:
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
    for _ in range(90):
        row=json.loads(gh('api','repos/{owner}/{repo}/actions/runs/'+run))
        if row['path']!='.github/workflows/android-build.yml' or row['head_branch']!='main' or row['event'] not in ('push','workflow_dispatch'):
            raise SystemExit('Unexpected workflow or ref')
        if row['status']=='completed':break
        time.sleep(3)
    if row['conclusion']!='success':raise SystemExit('Build failed or timed out')
    if args.proof:gh('workflow','run','android-lab.yml','--ref','main','-f','build='+run)
    directory=args.dest.resolve()/run
    directory.mkdir(parents=True,exist_ok=True)
    abi=args.abi or ('arm64' if args.phone else 'universal')
    suffix='-arm64' if abi=='arm64' else ''
    apk=directory/('Genie'+suffix+'.apk')
    if not apk.exists():
        gh('run','download',run,'--name','Genie-APK'+suffix,'--dir',str(directory))
    sdk=Path(os.environ['ANDROID_HOME'])/'build-tools'/'35.0.0'
    cert=subprocess.check_output([sdk/'apksigner','verify','--print-certs',apk],text=True)
    if 'Signer #1 certificate SHA-256 digest: '+QA_CERT not in cert:raise SystemExit('QA signing certificate mismatch')
    info=subprocess.check_output([sdk/'aapt','dump','badging',apk],text=True)
    if not info.startswith("package: name='io.akeyo.genie.qa'"):raise SystemExit('Unexpected Android application ID')
    if abi=='arm64' and "native-code: 'arm64-v8a'" not in info.splitlines():
        raise SystemExit('Expected only ARM64 native libraries')
    digest=hashlib.sha256(apk.read_bytes()).hexdigest()
    print(f'Build {run}   {digest}   {apk}',flush=True)
    if args.phone:subprocess.run(['apk2phone',apk,'--timeout','180'],check=True)
if __name__=='__main__':main()
