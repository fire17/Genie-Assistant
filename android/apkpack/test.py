"""Compare serial and sharded packages from small fixed fixtures. No emulator or signing."""
from pathlib import Path
import os
import random
import shutil
import subprocess
import tempfile
import time
import zipfile

PACK = Path(__file__).resolve().parent
SDK = Path(os.environ['ANDROID_HOME'])
BIN = SDK/'build-tools/35.0.0'


def run(*args, **kw):
    return subprocess.check_output(args, **kw)


def populate(root, size):
    manifest = root/'AndroidManifest.xml'
    manifest.write_text('<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="io.genie.fixtures"><uses-sdk android:minSdkVersion="29"/><application/></manifest>')
    (root/'assets').mkdir()
    (root/'assets/media.jpg').write_bytes(b'example media'*74)
    (root/'assets/index.html').write_bytes(b'packaging test'*31)
    run(BIN/'aapt2','link','-I',SDK/'platforms/android-35/android.jar','--manifest',manifest,'-A',root/'assets','-0','jpg','-o',root/'base.apk')
    for name in ('classes.dex','classes2.dex'):
        (root/name).write_bytes(name.encode()*2048)
    fixture = random.Random(155)
    for abi in ('arm64-v8a','armeabi-v7a','x86_64','x86'):
        folder = root/'jni'/abi
        folder.mkdir(parents=True)
        module = folder/'libone.so'
        # Stress repetitive prefixes (as in tables of little-endian addresses).
        words = [fixture.randbytes(4)+b'\x00'*4 for _ in range(4096)]
        module.write_bytes(b''.join(words)*size)
        module.chmod(0o755)
        (folder/'libtwo.so').write_bytes(abi.encode()*4096)


def pack(root, parallel, fail=False):
    script = r"""
set -euo pipefail
source "$1"
if [[ "$2" == 1 ]]; then
  zip() {
    if [[ "$*" == *shards/x86.apk* ]]; then return 17; fi
    command zip "$@"
  }
fi
prepare_apk_join "$PWD"
if [[ -n "$apk_join_pid" ]]; then while kill -0 "$apk_join_pid" 2>/dev/null; do sleep 0.03; done; fi
printf 'ready\n'
package_apk "$PWD"
"""
    t0 = time.monotonic()
    with subprocess.Popen(['bash','-c',script,'test',PACK/'compress.sh',str(int(fail))],cwd=root,stdout=subprocess.PIPE,
                          env=dict(os.environ,GENIE_PARALLEL_APK=str(int(parallel)))) as p:
        if p.stdout.readline().strip()!=b'ready':
            raise ValueError('packaging helper unavailable')
        started = time.monotonic()
        log=p.stdout.read()
        assert p.wait()==0
    elapsed = time.monotonic()-started
    print(log.decode().strip(), 'prepare', round(started-t0,3), 'compression',round(elapsed,3),flush=True)
    assert ('parallel' if parallel and not fail else 'serial').encode() in log,log
    shutil.copy(root/'base.apk',root/'arm64.apk')
    run('zip','-qd','arm64.apk','lib/armeabi-v7a/*','lib/x86/*','lib/x86_64/*',cwd=root)
    for target in ('base','arm64'):
        run(BIN/'zipalign','-f','4',target+'.apk',target+'.aligned.apk',cwd=root)
        run(BIN/'zipalign','-c','4',target+'.aligned.apk',cwd=root)
        assert b'io.genie.fixtures' in run(BIN/'aapt','dump','badging',target+'.aligned.apk',cwd=root)


def compare(left, right):
    with zipfile.ZipFile(left) as a,zipfile.ZipFile(right) as b:
        assert a.namelist()==b.namelist(),(a.namelist(),b.namelist())
        for x,y in zip(a.infolist(),b.infolist()):
            for key in ('compress_type','file_size','compress_size','CRC','flag_bits','date_time','external_attr','create_system','extra'):
                assert getattr(x,key)==getattr(y,key),(x.filename,key,getattr(x,key),getattr(y,key))
            assert a.read(x)==b.read(y)
    print(left.name,left.stat().st_size,right.stat().st_size,flush=True)


with tempfile.TemporaryDirectory() as folder:
    left,right=Path(folder)/'serial',Path(folder)/'parallel'
    left.mkdir()
    populate(left,8)
    shutil.copytree(left,right)
    fallback=Path(folder)/'fallback'
    shutil.copytree(left,fallback)
    pack(left,False)
    pack(right,True)
    pack(fallback,True,fail=True)
    raw=[]
    for target in ('base.apk','arm64.apk','base.aligned.apk','arm64.aligned.apk'):
        compare(left/target,right/target)
        compare(left/target,fallback/target)
        raw.extend([left/target,right/target,left/target,fallback/target])
    run('go','run',PACK/'test/raw.go',*raw,env=dict(os.environ,GOTOOLCHAIN='local',GOPROXY='off',GO111MODULE='off'))
