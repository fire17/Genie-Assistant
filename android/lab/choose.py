"""Exercise the same system dialog a phone owner uses. No role assignments via shell."""
import re, subprocess, time
from pathlib import Path
from xml.etree import ElementTree

def shell(*args):
    return subprocess.check_output(['adb','shell',*map(str,args)],text=True).strip()
def capture(name):
    time.sleep(1)
    Path('proof/'+name+'.png').write_bytes(subprocess.check_output(['adb','exec-out','screencap','-p']))
def tap(x,y):
    shell('input','tap',x,y)
    time.sleep(1)
def choose(*labels):
    nodes=[]
    for _ in range(3):
        shell('uiautomator','dump','/sdcard/chooser.xml')
        xml=shell('cat','/sdcard/chooser.xml')
        if not xml.startswith('<?xml'):continue
        nodes=list(ElementTree.fromstring(xml).iter('node'))
        for node in nodes:
            if node.get('text','').strip().lower() in labels and node.get('enabled')=='true':
                x,y,r,b=map(int,re.findall(r'\d+',node.get('bounds')))
                tap((x+r)//2,(y+b)//2)
                return
        time.sleep(.5)
    print([node.get('text','')[:45] for node in nodes if node.get('text')][:14])
    raise RuntimeError('System choice unavailable: '+str(labels))
capture('welcome')
tap(270,1008)
capture('picker')
choose('genie')
capture('selection')
choose('set as default','allow','ok','use app','yes')
capture('optional')
tap(270,1090)
capture('home')
