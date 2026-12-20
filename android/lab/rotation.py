"""Synthetic rotation proof for the standalone, freshly booted CI guest only."""
import base64
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import time

PACKAGE = 'io.akeyo.genie.qa'


def adb(*args):
    return subprocess.check_output(['adb', *map(str, args)], timeout=25)


def shell(*args):
    return adb('shell', *args).decode().strip()


def controls():
    # The lab reader handles a continuously animated WebView without waiting
    # for Android's entire display to become idle. Never log an input value.
    raw = shell('am', 'instrument', '-w', '-r', 'io.akeyo.genie.lab/.Layout')
    marker = 'INSTRUMENTATION_RESULT: layout='
    for line in raw.splitlines():
        if line.startswith(marker):
            return json.loads(base64.b64decode(line[len(marker):]))
    return []


def locate(name, predicate, timeout=25):
    until = time.monotonic() + timeout
    while time.monotonic() < until:
        for row in controls():
            if row.get('package') != PACKAGE or row['enabled'] != 'true':
                continue
            text = re.sub(r'[\u200e\u200f\u202a-\u202e\u2066-\u2069]', '',
                          ' '.join((row['text'], row['content-desc']))).strip()
            if predicate(text):
                x, y, r, b = map(int, re.findall(r'-?\d+', row['bounds']))
                if x >= 0 and y >= 0 and r > x and b > y:
                    return x, y, r, b
        time.sleep(.35)
    raise AssertionError(f'Missing visible {name}')


def tap(box):
    x, y, right, bottom = box
    shell('input', 'tap', (x+right)//2, (y+bottom)//2)
    time.sleep(.8)


def ime():
    return 'mInputShown=true' in shell('dumpsys', 'input_method')


def await_ime(expected):
    by = time.monotonic() + 12
    while ime() != expected:
        if time.monotonic() >= by:
            raise AssertionError(f'IME did not settle to {expected}')
        time.sleep(.3)
    time.sleep(.65)


def capture(name, wide):
    size = (1170, 540) if wide else (540, 1170)
    until = time.monotonic() + 14
    while time.monotonic() < until:
        png = adb('exec-out', 'screencap', '-p')
        if png.startswith(b'\x89PNG\r\n\x1a\n') and struct.unpack('>II', png[16:24]) == size:
            Path(f'proof/rotation-{name}.png').write_bytes(png)
            return size
        time.sleep(.5)
    raise AssertionError(f'Missing {size} display for {name}')


def check(name, wide, draft):
    await_ime(True)
    size = capture(name, wide)
    x, y, r, b = locate('draft after ' + name, lambda text: draft in text)
    if not (r <= size[0] and b <= size[1] and r-x >= 50 and 22 <= b-y <= 90 and ime()):
        raise AssertionError(f'Editor or keyboard clipped in {name}')
    print(name, size, 'visible draft bounds', (x, y, r, b), 'IME shown')


def main():
    if not (os.environ.get('GITHUB_ACTIONS') == 'true' and
            os.environ.get('GENIE_ROTATION_PROOF') == '1' and
            adb('get-serialno').startswith(b'emulator-') and
            shell('getprop', 'ro.kernel.qemu') == '1'):
        raise RuntimeError('Requires the disposable Android CI emulator')
    Path('proof').mkdir(exist_ok=True)
    shell('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', 1)
    shell('wm', 'user-rotation', 'lock', 0)
    shell('am', 'start', '-W', '-n', PACKAGE+'/.GenieChat',
          '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER')
    tap(locate('Explore demo', lambda label: 'Explore demo' in label, 45))
    tap(locate('demo conversation', lambda label: 'מאיה לוי' in label))
    tap(locate('composer', lambda label: bool(label) and set(label.split()) <= {'הודעה', 'Message'}))
    await_ime(True)
    shell('input', 'text', '731')
    check('portrait', False, '731')
    # No editor tap, extra focus request or keyboard command between turns.
    for turn, name, before, digit in [(1, 'landscape', '731', '5'), (0, 'restored', '7315', '9')]:
        shell('wm', 'user-rotation', 'lock', turn)
        time.sleep(1.4)
        check(name, bool(turn), before)
        shell('input', 'text', digit)
        locate('continued typing in ' + name, lambda text: before+digit in text)
    shell('input', 'keyevent', 'KEYCODE_BACK')
    await_ime(False)
    shell('wm', 'user-rotation', 'lock', 3)
    time.sleep(1.4)
    capture('reverse', True)
    locate('draft with keyboard hidden', lambda text: '73159' in text)
    print('PASS Android rotated with the same draft and active keyboard, continued typing both ways, '
          'and retained the draft in reverse landscape.')


if __name__ == '__main__':
    main()
