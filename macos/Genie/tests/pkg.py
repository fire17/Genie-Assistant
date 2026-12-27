"""Exercise the distributed engine against a clean disposable profile only."""
import json, os, pathlib, secrets, subprocess, sys, tempfile, base64

engine = pathlib.Path(sys.argv[1]).absolute()

def run(args, commands):
    result = subprocess.run([engine, *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            input=b''.join(json.dumps(item).encode()+b'\n' for item in commands),
                            timeout=12, env={'HOME':tmp, 'TMPDIR':tmp, 'PATH':'/usr/bin:/bin'})
    assert result.returncode == 0
    return [json.loads(line) for line in result.stdout.splitlines()]

with tempfile.TemporaryDirectory() as tmp:
    s = run([], [{'op':'state'}])[0]
    assert s['phase']=='idle' and not s['linked']
    key = base64.b64encode(secrets.token_bytes(32)).decode()
    unlock = {'op':'phone.unlock','bytes':key}
    create = {'op':'phone.create','bytes':base64.b64encode('בדיקת חשבון'.encode()).decode()}
    start = run(['--phone'], [unlock,create,{'op':'phone.status'}])
    user = start[1]['genieProfile']
    assert user['revision']==1 and not start[2]['sharing'] and not start[2]['paired']
    edit = {'id':user['id'],'base':1,'set':{'main.telegram':'1','dot.telegram':'1'}}
    change = {'op':'phone.edit','bytes':base64.b64encode(json.dumps(edit).encode()).decode()}
    saved = run(['--phone'], [unlock,change,change])
    assert saved[-1]['genieProfile']['revision']==2
    assert run(['--phone'],[{'op':'phone.status'}])[0]['genieProfile'] is None
    assert run(['--phone'],[unlock])[0]['genieProfile']==saved[-1]['genieProfile']
    print('Clean native profile, independent boot, encrypted restart and duplicate edit passed')
