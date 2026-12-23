"""Prepare version-locked read-only assets for a trusted HTTPS origin. No credentials."""
import argparse, hashlib, json, shutil, subprocess, tarfile, tempfile
from pathlib import Path

PACKAGE='0.3.0-261202-b033dc7'
CODEX='0.179.0'
BLOCK=4*1024*1024
PINS=Path(__file__).resolve().parents[1]/'docs/iphone/codex/pins.json'

def download(url,output,digest):
    subprocess.run(['curl','-fsSL','--retry','2','--proto','=https','--proto-redir','=https',url,'-o',str(output)],check=True)
    with output.open('rb') as f:
        h=hashlib.sha256()
        while chunk:=f.read(1024*1024):
            h.update(chunk)
    if h.hexdigest()!=digest:
        raise ValueError('Unexpected download '+output.name)

def prepare(out):
    with tempfile.TemporaryDirectory() as tmp:
        staging=Path(tmp)
        download('https://registry.npmjs.org/unkernel/-/unkernel-'+PACKAGE+'.tgz',staging/'sdk.tgz','8d080d9446794c444e5a86704781d23e7ce33638c795d2293338a728977a91c3')
        with tarfile.open(staging/'sdk.tgz','r:gz') as f:
            for name in ['dist/web.mjs','dist/_chunks/core.mjs','dist/unkernel.wasm','LICENSE-MIT','LICENSE','THIRD-PARTY.md']:
                with f.extractfile('package/'+name) as a, (out/Path(name).name).open('wb') as b:
                    shutil.copyfileobj(a,b)
        download('https://github.com/pithings/unkernel/releases/download/v'+PACKAGE+'/alpine.erofs',out/'alpine.erofs','2826402c876e22d1ac0fa07d9324eb66273234aaaf8e81b8b8521db517e3c395')
        download('https://github.com/openai/codex/releases/download/rust-v'+CODEX+'/codex-app-server-aarch64-unknown-linux-musl.zst',staging/'codex.zst','ad49ad609b5f58befd540febe695b8248689d9505a9702c661919a42dd532af0')
        h=hashlib.sha256()
        with subprocess.Popen(['zstd','-dc',staging/'codex.zst'],stdout=subprocess.PIPE) as proc:
            n=0
            while chunk:=proc.stdout.read(BLOCK):
                h.update(chunk)
                (out/f'codex-{n}').write_bytes(chunk)
                n+=1
            if proc.wait() or h.hexdigest()!='36ad23715f073b10e8f94a232cf2f87209ed561e8900e9107b2887026961ff12':
                raise ValueError('Unexpected app server')
    return {p.name:[p.stat().st_size,hashlib.sha256(p.read_bytes()).hexdigest()] for p in sorted(out.iterdir()) if p.name.startswith('codex-') or p.name in ['core.mjs','web.mjs','unkernel.wasm','alpine.erofs']}

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    parser.add_argument('--write-pins',action='store_true')
    args=parser.parse_args()
    if args.output.resolve().is_relative_to(PINS.parents[3]):
        parser.error('Keep runtime assets outside the source repository')
    args.output.mkdir(mode=0o700)
    pins=prepare(args.output)
    if args.write_pins:
        with PINS.open('x') as f:
            json.dump(pins,f,sort_keys=True,indent=1)
            f.write('\n')
    if pins!=json.loads(PINS.read_text()):
        raise ValueError('Pin mismatch')
    print('Verified',len(pins),'assets')
