"""Verify the phone's short-lived invite, Sharesheet return, Iroh and Keystore with no API key."""
import asyncio, json, re, subprocess, time
from pathlib import Path
from hierarchy import hierarchy
from launcher import is_unified, launch_args
from phone import ALPN, dial, identity, parse_invite
from wire import bind

def shell(*args):
    return subprocess.check_output(['adb','shell',*map(str,args)],text=True)
def view():
    return hierarchy(shell,'/sdcard/invite.xml')
def tap(x,y):
    shell('input','tap',x,y)
    time.sleep(1)
def labels(node):
    return [' '.join(re.sub(r'[\u200e\u200f\u202a-\u202e\u2066-\u2069]','',node.get(key,'')).split())
            for key in ('text','content-desc')]
def match(node,label):
    cards=('Genie Link','Magic line','Genie Assistant','Quick actions','Set as assistant','Digital assistant')
    # Some WebView builds concatenate the title and detail with no whitespace.
    return any(v==label or (label in cards and v.startswith(label)) for v in labels(node))
def present(nodes,label):
    return any(match(n,label) and n.get('enabled')=='true' for n in nodes)
def choose(nodes,label):
    # Some WebViews expose both a heading and a control with the same name.
    for node in sorted(nodes,key=lambda n:n.get('clickable')!='true'):
        if match(node,label) and node.get('enabled')=='true':
            x,y,r,b=map(int,re.findall(r'\d+',node.get('bounds')))
            if x>=r or y>=b:continue
            if label in ('Settings','הגדרות ג׳יני','אפשרויות','More options','Genie Assistant','Magic line','Set as assistant','Quick actions','Digital assistant','Explore demo'):
                print('Tap',label,(x+r)//2,(y+b)//2,flush=True)
            tap((x+r)//2,(y+b)//2)
            return
    raise RuntimeError('Button unavailable: '+label+' in '+nodes[0].get('package','unknown'))
def assistant_page(nodes):
    # Reach the very same page via onboarding, the inbox menu, or an
    # already-open Settings screen. Do not open a second Android activity.
    targets=('Genie Assistant','הגדרות ג׳יני','Settings','אפשרויות','More options')
    landmarks=targets+('Magic line','Genie Link','Quick actions','Set as assistant','Digital assistant','Back','Continue with WhatsApp','Explore demo','Done')
    last=menu_box=None
    menu_taps=0
    for _ in range(12):
        shown={k for k in landmarks if present(nodes,k)}
        print('Setup landmarks',len(nodes),sorted(shown),flush=True)
        if 'Magic line' in shown and shown.intersection(('Genie Link','Quick actions','Set as assistant','Digital assistant')):
            return nodes
        # Headings share accessible names with controls. Never tap the page title
        # on a partially populated accessibility tree while a navigation settles.
        controls={k:[n for n in nodes if match(n,k) and n.get('enabled')=='true' and n.get('clickable')!='false']
                  for k in targets if k in shown}
        label=next((k for k in targets if controls.get(k)),None)
        # The first menu tree can still contain moving inbox controls. Wait
        # for two matching samples. If one tap was lost, retry only this
        # navigation row, never a toggle, heading or permission control.
        more=('אפשרויות','More options')
        settings=('הגדרות ג׳יני','Settings')
        if label in more and (menu_taps or shown.intersection(settings)):
            label=None
        menu=label in settings and bool(shown.intersection(more))
        box=(label,tuple(n.get('bounds') for n in controls[label])) if menu else None
        if menu and menu_taps<2 and box==menu_box:
            choose(nodes,label)
            menu_taps+=1
            last=label
            box=None
        elif not menu and label and label!=last:
            choose(nodes,label)
            last=label
        else:
            time.sleep(.12 if menu else .45)
        menu_box=box
        nodes=view()
    raise RuntimeError('Assistant controls missing from Chat settings')
def back_to(label):
    for _ in range(5):
        nodes=view()
        if present(nodes,label):return nodes
        shell('input','keyevent','KEYCODE_BACK')
        time.sleep(.7)
    raise RuntimeError('Back did not restore '+label)
def ensure_demo_inbox(nodes):
    # The demo is intentionally temporary. Android can recreate Chat or activate
    # a staged UI after the preceding proof. Establish the correct origin before
    # asserting that Back through Genie Link restores the inbox.
    if present(nodes,'Explore demo') and not present(nodes,'אפשרויות'):
        choose(nodes,'Explore demo')
        for _ in range(6):
            nodes=view()
            if present(nodes,'אפשרויות'):break
            time.sleep(.3)
    if not present(nodes,'אפשרויות'):
        raise RuntimeError('Expected demo inbox before the Genie Link return check')
    return nodes

def settings(*,from_demo=False):
    # Reopen independently of the previous overlay, keyboard, or Home transition.
    shell('input','keyevent','KEYCODE_HOME')
    time.sleep(1)
    unified=is_unified()
    shell(*launch_args(unified))
    time.sleep(1.5)
    nodes=view()
    if unified:return assistant_page(ensure_demo_inbox(nodes) if from_demo else nodes)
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
                found=re.search(r'(?<![A-Z0-9])(?:[2-9A-HJ-NP-Z]{4} ?){4}[2-9A-HJ-NP-Z]{4}(?![A-Z0-9])',label)
                if found:return parse_invite(found.group())[0],nodes
        time.sleep(1)
    # Never log labels, XML, invitation screenshots or clipboard contents.
    for tag in ('New code','Copy code','Preparing','Opening a private link','Connection closed','Share','Genie Link','Settings'):
        print('Pairing UI',tag,any(tag in label for n in nodes for label in labels(n)))
    raise RuntimeError('Phone did not expose its invitation to the setup test')
async def run():
    version=re.search(r'\bversionCode=(\d+)\b',shell('dumpsys','package','io.akeyo.genie.qa'))
    if not version:raise RuntimeError('Cannot identify the installed QA build')
    automatic=int(version[1])>=115
    choose(settings(from_demo=True),'Genie Link')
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
        # The checkbox controls a short voice-status window after pairing.
        # Test both generations of the APK without ever provisioning a key.
        assert share is automatic, 'Unexpected voice status default for this QA build'
        assert durable, 'Persistent pairing not offered'
        print('Share returned to the same phone invite. Verified Keystore proof over pinned Iroh.')
        path=Path('proof/checks.json')
        path.write_text(json.dumps(dict(json.loads(path.read_text()),phoneKeyProof=True,phoneIssued=True,
                                         sharesheetReturn=True,persistentOffered=True,voiceStatusDefault=share),indent=2))
        time.sleep(.6)
        # Record evidence only after the live code is removed from the UI.
        if any('Phone fingerprint' in n.get('text','') for n in view()):
            Path('proof/link.png').write_bytes(subprocess.check_output(['adb','exec-out','screencap','-p']))
    finally:
        await ep.close()
    if is_unified():
        back_to('אפשרויות')
    else:
        for _ in range(2):tap(61,96)
if __name__=='__main__':asyncio.run(run())
