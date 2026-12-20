"""Prove a tap-authorized signed UI upgrade in a disposable Wi-Fi or cellular guest."""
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
from rotation import locate, tap

PKG = 'io.akeyo.genie.qa'
BASE = 'https://github.com/fire17/Genie-Assistant/releases/download/genie-qa/'
APK = Path('build/Genie.apk')


def command(*args):
    return subprocess.check_output(args, text=True, timeout=45).strip()


def upgrade_target(installed):
    # A mirror may still serve the preceding manifest immediately after a
    # release. Allow one normal foreground polling interval before booting.
    for attempt in range(2):
        if attempt:
            print('Waiting one update interval for the public manifest')
            time.sleep(60)
        with urllib.request.urlopen(BASE+'update.txt', timeout=20) as response:
            line = response.read(256).decode('ascii')
        match = re.fullmatch(r'qa1 (\d+)(?: \d+ [0-9a-f]{64}){2}\n', line)
        if not match:
            raise ValueError('Invalid QA update manifest')
        target = int(match[1])
        if target > installed:
            return target
    raise ValueError(f'Use a build older than the current channel (APK {installed}, channel {target})')


def check():
    sdk = Path(os.environ['ANDROID_HOME'])/'build-tools/35.0.0'
    package = command(sdk/'aapt', 'dump', 'badging', APK).splitlines()[0]
    installed = int(re.search(r"versionCode='([0-9]+)'", package)[1])
    verify(APK, installed, False)
    target = upgrade_target(installed)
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


def update_flags(*, installer=False):
    # Only the QA updater flags in the empty lab guest. Never modify them.
    name = 'qa-updates' if installer else 'qa-ui'
    data = shell('cat', f'/data/data/{PKG}/shared_prefs/{name}.xml', '2>/dev/null', '||', 'true')
    if not data:
        return {}
    return {e.attrib['name']: int(e.attrib['value']) for e in ET.fromstring(data) if e.tag == 'int'}


def state():
    return update_flags()


def transport(dump):
    # Android 14 also lists historical events and network requests. Only
    # correlate the system default with a live NetworkAgentInfo entry.
    defaults = re.findall(r'(?m)^[ \t]*Active default network: *(none|\d+)[ \t]*$', dump)
    sections = re.findall(r'(?ms)^[ \t]*Current Networks:[ \t]*\n(.*?)^[ \t]*(?:Status for known UIDs|Network Requests):', dump)
    if len(defaults) != 1 or len(sections) != 1:
        return 'unknown'
    current = sections[0].strip()
    if defaults[0] == 'none':
        return 'offline' if not current else 'transition'
    agents = re.findall(r'(?m)^[ \t]*NetworkAgentInfo\{.*$', current)
    if len(agents) != 1 or re.findall(r'\bnetwork\{(\d+)\}', agents[0]) != defaults:
        return 'ambiguous'
    caps = re.search(r'\bnc\{\[\s*Transports: (WIFI|CELLULAR) Capabilities: ([A-Z0-9_&]+)', agents[0])
    if not caps or 'INTERNET' not in caps[2].split('&'):
        return 'unknown'
    return caps[1].lower()


def network():
    # Never log a connectivity dump. Only emit the coarse transport verdict.
    return transport(shell('dumpsys', 'connectivity'))


def wait_network(expected):
    deadline = time.monotonic()+45
    last = 'unknown'
    while time.monotonic() < deadline:
        current = network()
        if last == current == expected:
            print('Confirmed Android network', expected)
            return
        last = current
        time.sleep(1)
    raise TimeoutError(f'Expected Android network {expected}, last observed {last}')


def wait_for(flag, revision, seconds, expected):
    deadline = time.monotonic()+seconds
    while time.monotonic() < deadline:
        prefs = state()
        if prefs.get('failed') == revision:
            raise RuntimeError('UI trial rolled back')
        current = network()
        if current != expected:
            raise RuntimeError(f'Expected {expected} while awaiting {flag}, observed {current}')
        if prefs.get(flag) == revision and prefs.get('version') == revision:
            print('Observed', flag, revision, 'on', expected)
            return
        time.sleep(2)
    # Keep the original deadline and report only whether this exact build
    # entered backoff. A recorded deferral is not a successful download.
    deferred = update_flags(installer=True).get('deferred') == revision
    focus = shell('dumpsys', 'window', '|', 'grep', 'mCurrentFocus', '||', 'true')
    chat_focused = PKG+'/' in focus and 'GenieChat' in focus
    raise TimeoutError(f'Missing {flag} on {expected}, target deferral recorded={deferred}, '
                       f'chat focused={chat_focused}')


def open_demo():
    # Do not connect to LabPort. That would enable synthetic mode, which
    # intentionally suppresses the updater. Use the ordinary demo entry.
    tap(locate('Explore demo', lambda label: 'Explore demo' in label, 45))


def install_from_banner(installed, target, mode):
    label = re.compile(rf'(?:Install Genie|התקנת ג׳יני) {target}\b')
    # Leave the banner alone for another foreground check. A subsequent
    # poll, cache hit or retry must never act as permission to install.
    for check in range(2):
        if check:
            time.sleep(65)
        button = locate('update banner', label.search, 25 if check else 135)
        if network() != mode:
            raise RuntimeError('Transport changed before tapping the banner')
        if state() or {'installId', 'returnVersion'}.intersection(update_flags(installer=True)):
            raise RuntimeError('Discovery staged an update before the tap')
        check_apk(installed)
    tap(button)


def show_changes(target):
    # A new Activity loses the session-only demo flag. A page reload may
    # retain it. In both cases require the automatic post-update sheet.
    def title(text):
        return 'What’s new in Genie' in text or 'מה חדש בג׳יני' in text

    welcome = False

    def first_screen(text):
        nonlocal welcome
        welcome = 'Explore demo' in text
        return welcome or title(text)

    first = locate('release notes or welcome', first_screen, 45)
    if welcome:
        tap(first)
        locate('release notes', title)
    locate('installed release', re.compile(rf'Genie {target}\b').search)


def check_apk(installed):
    if not re.search(rf'\bversionCode={installed}\b', shell('dumpsys','package',PKG)):
        raise RuntimeError('APK changed during UI update')


def observe():
    if (os.environ.get('GITHUB_ACTIONS') != 'true' or os.environ.get('GENIE_OTA_PROOF') != '1'
            or not command('adb','get-serialno').startswith('emulator-') or shell('getprop','ro.kernel.qemu') != '1'):
        raise RuntimeError('Disposable Actions emulator required')
    mode = os.environ.get('GENIE_OTA_TRANSPORT', 'wifi')
    if mode not in ('wifi', 'cellular'):
        raise ValueError('Expected wifi or cellular')
    installed, target = map(int, Path('build/revisions').read_text().split())
    command('adb','root')
    command('adb','wait-for-device')
    if state():
        raise RuntimeError('Expected a fresh guest without OTA state')
    selected, other = ('wifi', 'data') if mode == 'wifi' else ('data', 'wifi')
    shell('svc', other, 'disable')
    shell('svc', selected, 'enable')
    wait_network(mode)
    launch()
    open_demo()
    install_from_banner(installed, target, mode)
    wait_for('healthy', target, 140, mode)
    show_changes(target)
    shell('am','force-stop',PKG)
    shell('svc','data','disable')
    shell('svc','wifi','disable')
    wait_network('offline')
    launch()
    # A healthy marker alone can be stale. Require an actual render after
    # cold start before checking the persisted version and rollback state.
    open_demo()
    locate('offline inbox', lambda label: 'New chat' in label or 'שיחה חדשה' in label)
    wait_for('healthy', target, 40, 'offline')
    check_apk(installed)
    print(f'PASS APK {installed} waited for a tap, activated UI {target} on {mode}, '
          'showed release notes and reopened offline')


if __name__ == '__main__':
    {'verify': check, 'observe': observe}[sys.argv[1]]()
