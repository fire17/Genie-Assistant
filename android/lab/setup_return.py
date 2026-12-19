"""Return from the real Android assistant picker on the disposable guest."""
import re
import time

from launcher import PACKAGE, launch_args
from linkcheck import choose, present

SYSTEM_PAGES = {'com.android.settings', 'com.android.permissioncontroller',
                'com.google.android.permissioncontroller'}
COMPONENT = r'([\w.]+)/([\w.$]+)'


def component(match):
    package, name = match.groups()
    return package, package + name if name.startswith('.') else name


def resumed(shell):
    # A Settings hierarchy can be several seconds old by the time the dump
    # finishes. Never send Back to a newly resumed window based on that dump.
    activities = shell('dumpsys', 'activity', 'activities')
    for field in ('topResumedActivity', 'mResumedActivity'):
        matches = re.finditer(r'\b' + field + r'\s*[:=]\s*ActivityRecord\{[^}\n]*? ' + COMPONENT, activities)
        active = {component(match) for match in matches}
        if active:
            # Android may list several resumed task records. Only act on a
            # unique top activity or an unambiguous older-format fallback.
            return active.pop() if len(active) == 1 else None
    return None


def verify(shell, home, original):
    if home() != original:
        raise RuntimeError('Default Home changed during assistant setup')
    for key in ('assistant', 'voice_interaction_service'):
        if not shell('settings', 'get', 'secure', key).startswith(PACKAGE + '/'):
            raise RuntimeError('Assistant selection was lost')
    # Only categorical failures leave the pre-session guest. Never print a
    # crash report, activity dump or event payload into public QA evidence.
    events = shell('logcat', '-b', 'events', '-d', '-s', 'am_crash:I', 'am_anr:I')
    exits = shell('dumpsys', 'activity', 'exit-info', PACKAGE)
    if PACKAGE in events or re.search(r'\breason=(?:4|5|6|7)\b', exits):
        raise RuntimeError('Genie crashed or stopped responding during setup')


def return_to_demo(shell, view, home, original):
    resolved = re.search(r'(?m)^\s*' + COMPONENT + r'\s*\Z', original)
    if not resolved or resolved[1] == PACKAGE:
        raise RuntimeError('Cannot verify original Home')
    launcher = component(resolved)
    waited = in_chat = False
    route = 'automatic'
    previous = None
    for _ in range(12):
        nodes = view()
        package = nodes[0].get('package')
        active = resumed(shell)
        if not active or active[0] != package:
            waited = False
            time.sleep(.5)
            continue
        if package == PACKAGE:
            in_chat = True
            if all(present(nodes, key) for key in ('Continue with WhatsApp', 'Explore demo', 'Settings')):
                choose(nodes, 'Explore demo')
                inbox = view()
                if inbox[0].get('package') != PACKAGE or not present(inbox, 'אפשרויות'):
                    raise RuntimeError('Demo inbox did not open')
                verify(shell, home, original)
                return route
            # Allow a recreated WebView to load. Only navigate back through
            # the two pages actually visited on the way into the picker.
            page = next((key for key in ('Magic line', 'Genie Assistant') if present(nodes, key)), None)
            if not page or not present(nodes, 'Back'):
                time.sleep(.5)
                continue
        elif active == launcher:
            if route == 'launcher-reentry' or in_chat:
                raise RuntimeError('Unexpected return to Home during assistant setup')
            if not waited:
                waited = True
                time.sleep(6)
                continue
            verify(shell, home, original)
            if resumed(shell) != launcher:
                waited = False
                continue
            print('Assistant setup remained on original Home, reopening via Chat launcher', flush=True)
            shell(*launch_args(True))
            route = 'launcher-reentry'
            time.sleep(1.5)
            continue
        elif package in SYSTEM_PAGES and route != 'launcher-reentry' and not in_chat:
            waited = False
            route = 'system-back'
            page = active
        else:
            raise RuntimeError('Unexpected window during assistant setup')
        if page != previous:
            shell('input', 'keyevent', 'KEYCODE_BACK')
            previous = page
        time.sleep(1)
    raise RuntimeError('Assistant setup did not restore Chat onboarding')
