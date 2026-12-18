"""Prove an actual signed UI upgrade in a fresh, disposable hosted Android guest."""
from pathlib import Path
import os
import re
import subprocess
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from publish_updates import verify

PKG = 'io.akeyo.genie.qa'
BASE = 'https://github.com/fire17/Genie-Assistant/releases/download/genie-qa/'
APK = Path('build/Genie.apk')


def command(*args):
    return subprocess.check_output(args, text=True, timeout=45).strip()


def check():
    sdk = Path(os.environ['ANDROID_HOME'])/'build-tools/35.0.0'
    package = command(sdk/'aapt', 'dump', 'badging', APK).splitlines()[0]
    installed = int(re.search(r"versionCode='([0-9]+)'", package)[1])
    verify(APK, installed, False)
    with urllib.request.urlopen(BASE+'update.txt', timeout=20) as response:
        line = response.read(256).decode('ascii')
    target = int(re.fullmatch(r'qa1 (\d+)(?: \d+ [0-9a-f]{64}){2}\n', line)[1])
    if installed >= target:
        raise ValueError('Use a build older than the current channel')
    with zipfile.ZipFile(APK) as apk, urllib.request.urlopen(BASE+f'Genie-{target}.ui', timeout=30) as response:
        if response.read(44) != b'GENIEUI1'+target.to_bytes(4, 'big')+bytes.fromhex(apk.read('assets/ui-host.txt').decode()):
            raise ValueError('Choose a previous APK with the same native host')
    Path('build/revisions').write_text(f'{installed} {target}')
    print(f'Verified QA APK {installed}, compatible UI {target}')


def shell(*args):
    return command('adb', 'shell', *args)


def launch():
    shell('am', 'start', '-W', '-n', PKG+'/.GenieChat', '-a', 'android.intent.action.MAIN',
          '-c', 'android.intent.category.LAUNCHER')


def state():
    # Read only the QA updater flags of this empty synthetic guest. Never modify them.
    data = shell('cat', f'/data/data/{PKG}/shared_prefs/qa-ui.xml', '2>/dev/null', '||', 'true')
    if not data:
        return {}
    return {e.attrib['name']: int(e.attrib['value']) for e in ET.fromstring(data) if e.tag == 'int'}


def wait_for(flag, revision, seconds):
    deadline = time.monotonic()+seconds
    while time.monotonic() < deadline:
        prefs = state()
        if prefs.get(flag) == revision:
            print('Observed', flag, revision)
            return
        if prefs.get('failed') == revision:
            raise RuntimeError('UI trial rolled back')
        time.sleep(2)
    print('Updater flags', state())
    print(shell('dumpsys', 'window', '|', 'grep', 'mCurrentFocus', '||', 'true'))
    raise TimeoutError('Missing '+flag)


def observe():
    if (os.environ.get('GITHUB_ACTIONS') != 'true' or os.environ.get('GENIE_OTA_PROOF') != '1'
            or not command('adb','get-serialno').startswith('emulator-') or shell('getprop','ro.kernel.qemu') != '1'):
        raise RuntimeError('Disposable Actions emulator required')
    installed, target = map(int, Path('build/revisions').read_text().split())
    command('adb','root')
    command('adb','wait-for-device')
    shell('svc','wifi','enable')
    launch()
    wait_for('version', target, 140)
    shell('am','force-stop',PKG)
    shell('svc','data','disable')
    shell('svc','wifi','disable')
    launch()
    wait_for('healthy', target, 40)
    if not re.search(rf'\bversionCode={installed}\b', shell('dumpsys','package',PKG)):
        raise RuntimeError('APK changed during UI update')
    print(f'PASS Android kept APK {installed} and activated UI {target} after offline restart')


if __name__ == '__main__':
    {'verify': check, 'observe': observe}[sys.argv[1]]()
