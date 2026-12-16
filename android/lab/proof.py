"""Run before accepting a peer. Only synthetic evidence can be published."""
import hashlib, json, math, socket, struct, subprocess, time
from pathlib import Path
from PIL import Image

def adb(*args):
    return subprocess.check_output(['adb','shell',*args], text=True).strip()

pkg='io.akeyo.genie.qa'
img=Image.open('proof/home.png').convert('RGB')
w,h=img.size
def luminous(y):
    left,right=img.getpixel((w//6,y)),img.getpixel((w*5//6,y))
    return left[1]>160 and left[2]>155 and right[0]>170 and right[2]>145 and sum(
        max(img.getpixel((x,y)))>175 for x in range(4,w-4,4))>w*.21

line=next((y for y in range(int(.74*h),int(.88*h)) if luminous(y)),None)
role=adb('settings','get','secure','assistant')
home=adb('cmd','package','resolve-activity','--brief','-a','android.intent.action.MAIN','-c','android.intent.category.HOME')
report=dict(api=adb('getprop','ro.build.version.sdk'),package=pkg,
    apkSha256=hashlib.sha256(Path('build/Genie.apk').read_bytes()).hexdigest(),
    installed=adb('pm','path',pkg).startswith('package:'),assistant=role,
    assistantSelected=role.startswith(pkg+'/'),homeSelected=pkg+'/' in home,magicLineY=line)
try:
    # An actual PCM packet crosses the guest port, reaches Web Audio and comes back.
    pcm=b''.join(struct.pack('<h',round(7000*math.sin(2*math.pi*659*i/24000))) for i in range(12000))
    with socket.create_connection(('127.0.0.1',37111),timeout=6) as s:
        def exchange(body):
            s.sendall(struct.pack('>I',len(body))+body)
            n=struct.unpack('>I',s.recv(4,socket.MSG_WAITALL))[0]
            assert n<=196608
            return s.recv(n,socket.MSG_WAITALL)
        state=json.loads(exchange(b'Q')[1:])
        report['idle']=state['open'] is False
        t=time.monotonic()
        report['guestAudioLoop']=exchange(b'P'+pcm)==b'S'+pcm
        report['guestLoopMs']=round(1000*(time.monotonic()-t))
except Exception as err:
    report['audioError']=type(err).__name__
print(json.dumps(report,indent=2))
Path('proof/checks.json').write_text(json.dumps(report,indent=2))
assert all(report.get(k) for k in ('installed','assistantSelected','homeSelected','magicLineY','idle','guestAudioLoop')), 'Genie guest proof failed'
