"""Verify the phone's short-lived invite, Sharesheet return, Iroh and Keystore with no API key."""
import asyncio, json, re, subprocess, time
from pathlib import Path
from xml.etree import ElementTree
from phone import ALPN, dial, identity, parse_invite
from wire import bind

def shell(*args):
    return subprocess.check_output(['adb','shell',*map(str,args)],text=True)
def view():
    for _ in range(4):
        shell('uiautomator','dump','/sdcard/invite.xml')
        xml=shell('cat','/sdcard/invite.xml')
        shell('rm','-f','/sdcard/invite.xml')
        if xml.startswith('<?xml'):
            nodes=list(ElementTree.fromstring(xml).iter('node'))
            if any(n.get('text') for n in nodes):return nodes
        time.sleep(1)
    raise RuntimeError('View unavailable')
def tap(x,y):
    shell('input','tap',x,y)
    time.sleep(1)
def choose(nodes,label):
    for node in nodes:
        if node.get('text')==label and node.get('enabled')=='true':
            x,y,r,b=map(int,re.findall(r'\d+',node.get('bounds')))
            tap((x+r)//2,(y+b)//2)
            return
    raise RuntimeError('Button unavailable: '+label)
def current():
    for _ in range(4):
        nodes=view()
        for n in nodes:
            try:code,_=parse_invite(n.get('text',''))
            except ValueError:continue
            if n.get('text','').count(' ')==4:return code,nodes
        time.sleep(1)
    raise RuntimeError('Phone did not issue code')
async def run():
    tap(479,98)
    choose(view(),'Genie Link')
    original,nodes=current()
    choose(nodes,'New code')
    code,nodes=current()
    assert original!=code
    choose(nodes,'Copy code')
    time.sleep(3)
    choose(view(),'Share')
    assert view()[0].get('package')!='io.akeyo.genie.qa'
    shell('input','keyevent','4')
    time.sleep(1)
    assert current()[0]==code
    ep=await bind(identity(code,'owner'),ALPN)
    try:
        conn,ch,pub,check,share,durable=await dial(ep,code,'')
        assert not share
        print('Share returned to the same phone invite. Verified Keystore proof over pinned Iroh.')
        path=Path('proof/checks.json')
        path.write_text(json.dumps(dict(json.loads(path.read_text()),phoneKeyProof=True,phoneIssued=True,sharesheetReturn=True),indent=2))
        time.sleep(.6)
        # Record evidence only after the live code is removed from the UI.
        if any('Phone fingerprint' in n.get('text','') for n in view()):
            Path('proof/link.png').write_bytes(subprocess.check_output(['adb','exec-out','screencap','-p']))
    finally:
        await ep.close()
    for _ in range(2):tap(61,96)
if __name__=='__main__':asyncio.run(run())
