"""Discover the installed launcher and sample cold startup on the clean QA guest."""
import io
import json
import re
import subprocess
import time
from pathlib import Path

from PIL import Image

PACKAGE = 'io.akeyo.genie.qa'
MAIN = ('-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER')
LAUNCH = Path('proof/launch.json')


def is_unified():
    return json.loads(LAUNCH.read_text())['unifiedLauncher']


def launch_args(chat):
    name = 'GenieChat' if chat else 'Genie'
    return ('am', 'start', '-n', PACKAGE + '/.' + name, *MAIN, '-f', '0x10200000')


def launcher_components(output):
    pattern = re.escape(PACKAGE) + r'/(?:' + re.escape(PACKAGE) + r')?\.([\w.$]+)'
    return sorted(set(re.findall(pattern, output)))


def white_band(frame):
    # A bar spans the display. Short, bright text and status icons do not.
    w, h = frame.size
    band = frame.crop((0, 0, w, h // 5)).convert('L')
    profile = band.resize((1, band.height), Image.Resampling.BOX)
    bright = 0
    for value in profile.tobytes():
        bright = bright + 1 if value >= 232 else 0
        if bright >= 3:
            return True
    return False


def cold_launch():
    def shell(*args):
        return subprocess.check_output(['adb', 'shell', *args], text=True)
    names = launcher_components(shell('cmd', 'package', 'query-activities', '--components',
                                      *MAIN, '-p', PACKAGE))
    version = re.search(r'\bversionCode=(\d+)\b', shell('dumpsys', 'package', PACKAGE))
    if not version or not names:
        raise RuntimeError('Cannot determine the installed Genie launcher')
    # Do not silently fall back to the old assertions if a second icon returns.
    unified = names == ['GenieChat']
    if not unified and (int(version[1]) > 116 or 'Genie' not in names):
        raise RuntimeError('Expected Genie Chat as the sole launcher')
    result = dict(unifiedLauncher=unified, launcherActivities=names)
    start = time.monotonic()
    shell(*launch_args(unified))
    if unified:
        # Sample the surface immediately instead of waiting for am start -W,
        # which may skip the first app frame. Keep only the first failure.
        count = 0
        flash = False
        while count < 3 or time.monotonic() - start < 5:
            png = subprocess.check_output(['adb', 'exec-out', 'screencap', '-p'], timeout=10)
            with Image.open(io.BytesIO(png)) as frame:
                if not flash and white_band(frame):
                    Path('proof/launch-flash.png').write_bytes(png)
                    flash = True
            count += 1
            time.sleep(.045)
        result.update(launchSamples=count, noWhiteBand=not flash)
    LAUNCH.write_text(json.dumps(result))
    print('Cold launch', result, flush=True)


if __name__ == '__main__':
    cold_launch()
