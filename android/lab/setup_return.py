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


def assistant_selected(shell):
    role = shell('settings', 'get', 'secure', 'assistant')
    voice = shell('settings', 'get', 'secure', 'voice_interaction_service')
    return role.startswith(PACKAGE + '/') and voice.startswith(PACKAGE + '/')


def dependency_kind(hints):
    # ActivityManager reports a flattened provider component. Identify
    # only a fixed platform family, never the raw component or description.
    provider = re.search(r'depends on provider ([a-zA-Z0-9_.]+)/', hints)
    if provider:
        kind = {
            'com.android.providers.media': 'media',
            'com.android.providers.media.module': 'media',
            'com.google.android.providers.media.module': 'media',
            'com.android.providers.downloads': 'downloads',
            'com.android.providers.contacts': 'contacts',
            'com.android.providers.telephony': 'telephony',
            'com.android.providers.settings': 'settings',
            'com.android.settings': 'settings',
            'com.android.permissioncontroller': 'permissions',
            'com.google.android.permissioncontroller': 'permissions',
            'com.google.android.gms': 'play-services',
            'com.google.android.gsf': 'services-framework',
            'com.google.android.webview': 'webview',
            'com.android.webview': 'webview',
            'com.google.android.googlequicksearchbox': 'assistant',
            'com.google.android.tts': 'speech',
        }.get(provider[1])
        if kind:
            return 'provider-' + kind
    if 'depends on provider ' in hints:
        return 'content-provider'
    if re.search(r'dep: (?:com\.google\.android\.webview|com\.android\.webview|com\.android\.chrome)\b', hints):
        return 'webview'
    if 'sdk sandbox died' in hints:
        return 'sdk-sandbox'
    return 'package' if 'dep: ' in hints else 'unknown'


def check_recreation(shell, view, pid):
    """Recreate the unpaired Assistant screen on the disposable API 34 guest."""
    # Only change the display of this job's deliberately sized emulator.
    if (not pid.isdigit() or shell('getprop', 'ro.kernel.qemu') != '1'
            or not re.search(r'(?m)^Override density: 220$', shell('wm', 'density'))):
        raise RuntimeError('Expected the disposable setup guest')
    role = shell('settings', 'get', 'secure', 'assistant')

    def loads():
        # Never include log contents in published evidence.
        return shell('logcat', '-d', '--pid=' + pid, '-s', 'Genie:I').count('Loaded, hardware=')

    def resize(density):
        count = loads()
        if not count:
            raise RuntimeError('No initial Chat page observed')
        shell('wm', 'density', density)
        deadline = time.monotonic() + 28
        while time.monotonic() < deadline:
            if shell('pidof', PACKAGE, '||', 'true') != pid:
                raise RuntimeError('Chat process exited during screen recreation')
            if loads() > count:
                nodes = view()
                if (nodes and nodes[0].get('package') == PACKAGE
                        and present(nodes, 'Genie Link') and present(nodes, 'Quick actions')
                        and (present(nodes, 'Set as assistant') or present(nodes, 'Digital assistant'))):
                    if shell('settings', 'get', 'secure', 'assistant') != role:
                        raise RuntimeError('Recreation changed assistant selection')
                    return nodes
            time.sleep(.4)
        raise RuntimeError('Assistant settings did not survive display recreation')

    try:
        resize('240')
    except Exception:
        shell('wm', 'density', '220')
        raise
    return resize('220')


def setup_diagnostics(shell, pid):
    # Only classify synthetic guest events. Full process, window and log
    # records may contain arbitrary strings and must never enter Actions logs.
    current = shell('pidof', PACKAGE, '||', 'true').strip()
    state = 'absent' if not current else 'same' if current == pid else 'changed'
    active = resumed(shell)
    top = ('unknown' if not active else 'app' if active[0] == PACKAGE
           else 'system' if active[0] in SYSTEM_PAGES else 'other')
    exits = shell('dumpsys', 'activity', 'exit-info', PACKAGE)
    reasons = re.findall(r'\b(?:sub)?reason=(\d{1,4})\b', exits, re.I)
    events = shell('logcat', '-b', 'events', '-d', '-s', 'am_crash:I', 'am_anr:I',
                   'am_proc_died:I', 'am_kill:I', 'wm_finish_activity:I', 'wm_task_moved:I')
    kinds = sorted({key for line in events.splitlines() if PACKAGE in line for key in
                    ('am_crash', 'am_anr', 'am_proc_died', 'am_kill', 'wm_finish_activity') if key in line})
    # Android 14 reports a dependency death for several different causes.
    # Recognize only system categories, never log a description or package.
    hints = exits + '\n' + '\n'.join(line for line in events.splitlines() if PACKAGE in line)
    dependency = dependency_kind(hints)
    return dict(process=state, foreground=top, exitCodes=reasons[:6], events=kinds, dependency=dependency)


def verify(shell, home, original):
    if home() != original:
        raise RuntimeError('Default Home changed during assistant setup')
    if not assistant_selected(shell):
        raise RuntimeError('Assistant selection was lost')
    # Only categorical failures leave the pre-session guest. Never print a
    # crash report, activity dump or event payload into public QA evidence.
    events = shell('logcat', '-b', 'events', '-d', '-s', 'am_crash:I', 'am_anr:I')
    exits = shell('dumpsys', 'activity', 'exit-info', PACKAGE)
    if PACKAGE in events or re.search(r'\breason=(?:4|5|6|7)\b', exits):
        raise RuntimeError('Genie crashed or stopped responding during setup')


def original_launcher(original):
    resolved = re.search(r'(?m)^\s*' + COMPONENT + r'\s*\Z', original)
    if not resolved or resolved[1] == PACKAGE:
        raise RuntimeError('Cannot verify original Home')
    return component(resolved)


def picker_page(shell, view, home, original, pid, capture, pending=False):
    # A launcher shortcut may have exactly the same text as the role choice.
    # Wait for the actual system handoff without tapping or relaunching Genie.
    launcher = original_launcher(original)
    deadline = time.monotonic() + 8

    def check_owner():
        if home() != original:
            raise RuntimeError('Default Home changed during assistant setup')
        if not pid.isdigit() or shell('pidof', PACKAGE, '||', 'true').strip() != pid:
            raise RuntimeError('Genie process changed before assistant selection')

    for _ in range(3):
        if time.monotonic() >= deadline:
            break
        nodes = view()
        package = nodes[0].get('package')
        active = resumed(shell)
        check_owner()
        if pending and assistant_selected(shell):
            return None
        if active and active[0] == package:
            if package in SYSTEM_PAGES:
                capture('picker' if any(n.get('text') in ('Genie', 'Genie Chat') for n in nodes) else 'selection')
                check_owner()
                if resumed(shell) == active and time.monotonic() < deadline:
                    # A dialog can replace a radio list inside the *same*
                    # resumed activity during capture. Discard its old bounds.
                    fresh = view()
                    check_owner()
                    if fresh[0].get('package') == package and resumed(shell) == active:
                        return fresh
            elif package == PACKAGE:
                if any(n.get('text', '').strip().lower() == 'open android defaults' for n in nodes):
                    return nodes
            elif active != launcher:
                raise RuntimeError('Unexpected window before assistant selection')
        time.sleep(.25)
    raise RuntimeError('System assistant picker did not open')


def select_assistant(shell, view, home, original, pid, capture, tap):
    requested = False
    for _ in range(7):
        nodes = picker_page(shell, view, home, original, pid, capture, pending=requested)
        # Android can commit the role while collecting the hierarchy or
        # screenshot. Never tap an already selected radio row a second time.
        if nodes is None or assistant_selected(shell):
            return
        if nodes[0].get('package') == PACKAGE:
            if tap(nodes, 'open android defaults'):
                continue
            raise RuntimeError('System settings did not open')
        if tap(nodes, 'set as default', 'allow', 'ok', 'use app', 'yes', 'switch'):
            print('Assistant confirmation tapped', flush=True)
            break
        if requested:
            break
        if tap(nodes, 'genie', 'genie chat'):
            requested = True
        elif not tap(nodes, 'default digital assistant app', 'digital assistant app', 'default assistant app',
                     'assist app', 'assistant app', 'assist & voice input', 'device assistance app'):
            raise RuntimeError('Assistant option missing from the system UI')
        if assistant_selected(shell):
            return
    # The two secure settings can settle on different ticks. After the
    # confirmation, poll only those settings. No retries of a tap or Back.
    for attempt in range(12):
        if attempt:
            time.sleep(.5)
        if assistant_selected(shell):
            return
    raise RuntimeError('Android did not confirm the assistant')


def return_to_demo(shell, view, home, original):
    launcher = original_launcher(original)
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
