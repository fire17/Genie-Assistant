"""Verify Iroh and Android Keystore on the disposable guest, without any service key."""
import asyncio, json, secrets, subprocess, time
from pathlib import Path
from phone import ALPN, ALPHABET, identity, key_info, prove_device
from wire import Channel, bind, public

def tap(x,y):
    subprocess.run(['adb','shell','input','tap',str(x),str(y)],check=True)
    time.sleep(1)
async def run():
    code=''.join(secrets.choice(ALPHABET) for _ in range(20))
    ep=await bind(identity(code,'owner'),ALPN)
    try:
        tap(479,98)
        tap(220,457)
        Path('proof/link.png').write_bytes(subprocess.check_output(['adb','exec-out','screencap','-p']))
        tap(258,406)
        subprocess.run(['adb','shell','input','text',code],check=True)
        time.sleep(.8)
        # Submit via the entry field to avoid tapping Cancel after the IME resizes.
        subprocess.run(['adb','shell','input','keyevent','66'],check=True)
        time.sleep(2)
        subprocess.run(['adb','shell','uiautomator','dump','/sdcard/state.xml'],stdout=subprocess.DEVNULL)
        view=subprocess.check_output(['adb','shell','cat','/sdcard/state.xml'],text=True)
        print('pairing view', [v for v in ['Connecting','Check','Match','Cancel pairing','Pair this phone','Settings','What’s on your mind'] if v in view])
        if 'Pair this phone' in view and 'Cancel pairing' not in view:
            from xml.etree import ElementTree
            import re
            for node in ElementTree.fromstring(view).iter('node'):
                if node.get('text')=='Pair this phone':
                    assert node.get('enabled')=='true'
                    x,y,r,b=map(int,re.findall(r'\d+',node.get('bounds')))
                    tap((x+r)//2,(y+b)//2)
                    break
        async with asyncio.timeout(50):
            inc=await ep.accept_next()
            conn=await (await inc.accept()).connect()
            assert str(conn.remote_id())==public(identity(code,'phone'))
            ch=Channel(await conn.accept_bi())
            pub,_=key_info(json.loads(await ch.read())['key'])
            await prove_device(ch,pub)
        print('Verified the Android key and pinned Iroh connection, no provisioning.')
        check=Path('proof/checks.json')
        check.write_text(json.dumps(dict(json.loads(check.read_text()),phoneKeyProof=True),indent=2))
        await asyncio.sleep(.5)
    finally:
        await ep.close()
    # Return to the assistant after the unprovisioned challenge.
    for _ in range(2):tap(61,96)
if __name__=='__main__':asyncio.run(run())
