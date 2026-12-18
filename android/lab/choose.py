"""Exercise the real Settings screens. Never grant roles or write defaults via ADB."""
import re, subprocess, time
from pathlib import Path
from hierarchy import hierarchy
from launcher import PACKAGE, is_unified
from linkcheck import assistant_page, back_to, choose as tap_label, present

def shell(*args):
    return subprocess.check_output(['adb','shell',*map(str,args)],text=True).strip()
def capture(name):
    time.sleep(1)
    Path('proof/'+name+'.png').write_bytes(subprocess.check_output(['adb','exec-out','screencap','-p']))
def tap(x,y):
    shell('input','tap',x,y)
    time.sleep(1)
def visible():
    nodes=hierarchy(shell,'/sdcard/chooser.xml')
    print('Setup UI',nodes[0].get('package'),flush=True)
    return nodes
def choose(nodes,*labels):
    for node in nodes:
        if node.get('text','').strip().lower() in labels and node.get('enabled')=='true':
            x,y,r,b=map(int,re.findall(r'\d+',node.get('bounds')))
            tap((x+r)//2,(y+b)//2)
            return True
    return False

def home():
    return shell('cmd','package','resolve-activity','--brief','-a','android.intent.action.MAIN','-c','android.intent.category.HOME')
Path('proof/original-home').write_text(home())
unified=is_unified()
capture('welcome')
if unified:
    nodes=visible()
    if not all(present(nodes,label) for label in ('Continue with WhatsApp','Explore demo','Settings')):
        raise RuntimeError('Cold start did not open Chat onboarding')
    try:
        panel=assistant_page(nodes)
    except RuntimeError:
        # This fixture is still on first launch and has no accounts or phone invite.
        capture('assistant-settings')
        raise
    capture('assistant-settings')
    tap_label(panel,'Set as assistant' if present(panel,'Set as assistant') else 'Digital assistant')
else:
    tap(270,1010)
pkg=PACKAGE
for step in range(7):
    nodes=visible()
    if nodes[0].get('package')==pkg:
        if choose(nodes,'open android defaults'):continue
        raise RuntimeError('System settings did not open')
    if any(n.get('text') in ('Genie','Genie Chat') for n in nodes):capture('picker')
    else:capture('selection')
    if not (choose(nodes,'set as default','allow','ok','use app','yes','switch')
           or choose(nodes,'genie','genie chat')
           or choose(nodes,'default digital assistant app','digital assistant app','default assistant app','assist app','assistant app','assist & voice input','device assistance app')):
        raise RuntimeError('Assistant option missing from the system UI')
    role=shell('settings','get','secure','assistant')
    service=shell('settings','get','secure','voice_interaction_service')
    print('Assistant',role,'voice',service,flush=True)
    if role.startswith(pkg+'/') and service.startswith(pkg+'/'):break
else:raise RuntimeError('Android did not confirm the assistant')
for _ in range(5):
    if visible()[0].get('package')==pkg:break
    shell('input','keyevent','4')
    time.sleep(1)
if unified:
    # Exercise Back through the real stack. Continue with a synthetic inbox,
    # never with a live phone number, pairing code, contact or conversation.
    tap_label(back_to('Explore demo'),'Explore demo')
    if not present(visible(),'אפשרויות'):raise RuntimeError('Demo inbox did not open')
else:
    capture('optional')
    if not choose(visible(),'skip for now'):raise RuntimeError('Optional link screen did not appear')
    # Only older builds offered a separate shortcut.
    time.sleep(1)
    prompt=visible()
    if any('genie chat' in (n.get('text','')+n.get('content-desc','')).lower() for n in prompt):
        capture('pin')
        if choose(prompt,'add to home screen','add automatically','add','add to home'):
            time.sleep(1)
            shell('am','start','-W','-n',pkg+'/.Genie','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER')
            time.sleep(1)
capture('home')
