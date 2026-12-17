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
def labels(node):
    return [' '.join(node.get(key,'').split()) for key in ('text','content-desc')]
def match(node,label):
    return any(v==label or (label in ('Genie Link','Magic line') and v.startswith(label+' ')) for v in labels(node))
def choose(nodes,label):
    for node in nodes:
        if match(node,label) and node.get('enabled')=='true':
            x,y,r,b=map(int,re.findall(r'\d+',node.get('bounds')))
            tap((x+r)//2,(y+b)//2)
            return
    raise RuntimeError('Button unavailable: '+label+' in '+nodes[0].get('package','unknown'))
def settings():
    # Reopen independently of the previous overlay, keyboard, or Home transition.
    shell('input','keyevent','KEYCODE_HOME')
    time.sleep(1)
    shell('am','start','-W','-n','io.akeyo.genie.qa/.Genie','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER')
    time.sleep(1.5)
    nodes=view()
    if any(match(n,'Magic line') for n in nodes):return nodes
    if any(match(n,'Settings') and n.get('clickable')=='true' for n in nodes):
        choose(nodes,'Settings')
    else:tap(479,98)
    return view()
def current():
    for _ in range(6):
        nodes=view()
        for n in nodes:
            for label in labels(n):
                label=re.sub(r'[\u200e\u200f\u202a-\u202e\u2066-\u2069]','',label)
                found=re.search(r'(?<![A-Z0-9])(?:[2-9A-HJ-NP-Z]{4} ?){4}[2-9A-HJ-NP-Z]{4}(?![A-Z0-9])',label)
                if found:return parse_invite(found.group())[0],nodes
        time.sleep(1)
    # Never log labels, XML, invitation screenshots or clipboard contents.
    for tag in ('New code','Copy code','Preparing','Opening a private link','Connection closed','Share','Genie Link','Settings'):
        print('Pairing UI',tag,any(tag in label for n in nodes for label in labels(n)))
    raise RuntimeError('Phone did not expose its invitation to the setup test')
async def run():
    choose(settings(),'Genie Link')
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
