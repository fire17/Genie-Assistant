"""Exercise the real Settings screens. Never grant roles or write defaults via ADB."""
import json, re, subprocess, time
from pathlib import Path
from proof_capture import capture_png
from hierarchy import hierarchy
from launcher import LAUNCH, PACKAGE, is_unified
from linkcheck import assistant_page, choose as tap_label, present
from setup_return import check_recreation, select_assistant, return_to_demo, setup_diagnostics

def shell(*args):
    return subprocess.check_output(['adb','shell',*map(str,args)],text=True).strip()
def capture(name):
    time.sleep(1)
    capture_png(Path('proof/'+name+'.png'))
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
def report_failure():
    try:
        print('Setup failure categories', setup_diagnostics(shell, picker_pid), flush=True)
    except (RuntimeError, OSError, subprocess.SubprocessError):
        print('Setup diagnostics unavailable', flush=True)


original=home()
picker_pid=shell('pidof',PACKAGE)
Path('proof/original-home').write_text(original)
unified=is_unified()
capture('welcome')
if unified:
    nodes=visible()
    if not all(present(nodes,label) for label in ('Continue with WhatsApp','Explore demo','Settings')):
        raise RuntimeError('Cold start did not open Chat onboarding')
    try:
        panel=assistant_page(nodes)
        version=re.search(r'\bversionCode=(\d+)\b',shell('dumpsys','package',PACKAGE))
        if not version:
            raise RuntimeError('Unknown APK during initial setup')
        if int(version[1])>=179:
            panel=check_recreation(shell,visible,picker_pid)
            print('Assistant settings survived two display recreations before role selection',flush=True)
    except RuntimeError:
        report_failure()
        # This fixture is still on first launch and has no accounts or phone invite.
        capture('assistant-settings')
        raise
    capture('assistant-settings')
    tap_label(panel,'Set as assistant' if present(panel,'Set as assistant') else 'Digital assistant')
else:
    tap(270,1010)
pkg=PACKAGE
try:
    select_assistant(shell,visible,home,original,picker_pid,capture,choose)
except (RuntimeError, subprocess.SubprocessError):
    report_failure()
    raise
print('Assistant role and voice service verified',flush=True)
if unified:
    route=return_to_demo(shell,visible,home,original)
    print('Assistant setup return',route,flush=True)
    launch=json.loads(LAUNCH.read_text())
    launch.update(assistantSetupReturn=route,assistantSetupLauncherReentry=route=='launcher-reentry')
    LAUNCH.write_text(json.dumps(launch))
else:
    for _ in range(5):
        if visible()[0].get('package')==pkg:break
        shell('input','keyevent','4')
        time.sleep(1)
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
