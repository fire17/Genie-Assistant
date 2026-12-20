"""Offline picker transitions. No emulator, real preferences or phone data."""
from unittest import TestCase
from unittest.mock import Mock, patch

from launcher import PACKAGE, launch_args
from setup_return import check_recreation, setup_diagnostics, picker_page, resumed, return_to_demo, select_assistant

HOME = 'com.example.home'
DEFAULT = 'priority=0 preferredOrder=0\n' + HOME + '/.Launcher'
PICKER = 'com.google.android.permissioncontroller'
SETTINGS = 'com.android.settings'
BACK = ('input', 'keyevent', 'KEYCODE_BACK')


def screen(*labels):
    return [{'text': label, 'package': PACKAGE, 'enabled': 'true'} for label in labels]


WELCOME = screen('Continue with WhatsApp', 'Explore demo', 'Settings')
INBOX = screen('אפשרויות')


class SetupRecreation(TestCase):
    def setUp(self):
        self.loads = 1
        self.pid = '17'
        self.densities = []
        self.guest = '1'
        self.assistant = 'initial'

    def shell(self, *args):
        if args == ('getprop', 'ro.kernel.qemu'):
            return self.guest
        if args == ('wm', 'density'):
            return 'Physical density: 420\nOverride density: 220'
        if args[:2] == ('wm', 'density'):
            self.densities.append(args[2])
            self.loads += 1
            return ''
        if args == ('settings', 'get', 'secure', 'assistant'):
            return self.assistant
        if args[0] == 'pidof':
            return self.pid
        if args[0] == 'logcat':
            return 'Loaded, hardware=unpublished\n' * self.loads
        self.fail('Unexpected shell action')

    def test_two_new_pages_without_taps(self):
        panel = screen('Genie Link', 'Quick actions', 'Set as assistant')
        view = Mock(side_effect=[WELCOME, panel, panel])
        with patch('setup_return.time.sleep'):
            self.assertIs(check_recreation(self.shell, view, '17'), panel)
        self.assertEqual(self.densities, ['240', '220'])

    def test_does_not_resize_physical_device(self):
        self.guest = '0'
        with self.assertRaisesRegex(RuntimeError, 'disposable'):
            check_recreation(self.shell, Mock(), '17')
        self.assertFalse(self.densities)

    def test_no_relaunch_after_process_loss(self):
        self.pid = '18'
        with self.assertRaisesRegex(RuntimeError, 'process exited'):
            check_recreation(self.shell, Mock(), '17')
        self.assertEqual(self.densities, ['240', '220'])

    def test_role_change_fails_and_restores_size(self):
        def view():
            self.assistant = 'changed'
            return screen('Genie Link', 'Quick actions', 'Set as assistant')
        with self.assertRaisesRegex(RuntimeError, 'changed assistant'):
            check_recreation(self.shell, view, '17')
        self.assertEqual(self.densities, ['240', '220'])

    def test_cannot_pass_by_finding_settings_on_welcome(self):
        with patch('setup_return.time.monotonic', side_effect=[0, 1, 29]), patch('setup_return.time.sleep'):
            with self.assertRaisesRegex(RuntimeError, 'did not survive'):
                check_recreation(self.shell, lambda: WELCOME, '17')
        self.assertEqual(self.densities, ['240', '220'])


class SetupDiagnostics(TestCase):
    def test_no_log_or_arbitrary_process_text(self):
        values = ['', 'topResumedActivity=ActivityRecord{ab u0 example.private/.Private t10}',
                  'reason=4 (CRASH) subreason=0 details=private',
                  'am_anr: other\nam_proc_died: '+PACKAGE+',private']
        self.assertEqual(setup_diagnostics(Mock(side_effect=values), '17'),
                         dict(process='absent', foreground='other', exitCodes=['4','0'], events=['am_proc_died'], dependency='unknown'))

    def test_only_allowlisted_dependency_classes(self):
        for message, expected in [('dep: com.google.android.webview','webview'),
                                  ('dep: example.private','package'),
                                  ('depends on provider private','content-provider'),
                                  ('depends on provider com.google.android.gms/.private in dying proc private','provider-play-services'),
                                  ('depends on provider com.android.providers.media.module/.private','provider-media'),
                                  ('depends on provider com.google.android.gms.private/.data','content-provider'),
                                  ('dep: comXandroidXwebview','package'),
                                  ('arbitrary','unknown')]:
            values = ['', '', 'reason=12', 'am_kill: '+PACKAGE+','+message]
            result = setup_diagnostics(Mock(side_effect=values), '17')
            self.assertEqual(result['dependency'], expected)
            self.assertNotIn('private', repr(result))

    def test_alive_without_exit(self):
        values = ['17', 'mResumedActivity=ActivityRecord{ab u0 '+PACKAGE+'/.GenieChat t1}', '', '']
        self.assertEqual(setup_diagnostics(Mock(side_effect=values), '17'),
                         dict(process='same', foreground='app', exitCodes=[], events=[], dependency='unknown'))


class PickerHandoff(TestCase):
    def setUp(self):
        self.enterContext(patch('setup_return.time.sleep'))
        self.capture = Mock()
        self.home = Mock(return_value=DEFAULT)
        self.pid = '121'
        self.page = PICKER

    def read(self, *pages):
        def view():
            self.page = next(frames)
            return [{'package': self.page, 'text': 'Genie Chat', 'enabled': 'true'}]

        def shell(*args):
            if args == ('pidof', PACKAGE, '||', 'true'):
                return self.pid
            self.assertEqual(args, ('dumpsys', 'activity', 'activities'))
            activity = '.Launcher' if self.page == HOME else '.Main'
            return f'topResumedActivity=ActivityRecord{{fb9 u0 {self.page}/{activity} t12}}'

        frames = iter(pages)
        return picker_page(shell, view, self.home, DEFAULT, '121', self.capture)

    def test_launcher_icon_never_counts_as_role_option(self):
        self.assertEqual(self.read(HOME, PICKER, PICKER)[0]['package'], PICKER)
        self.capture.assert_called_once_with('picker')
        self.capture.reset_mock()
        with self.assertRaisesRegex(RuntimeError, 'did not open'):
            self.read(HOME, HOME, HOME)
        self.capture.assert_not_called()

    def test_recheck_window_after_screenshot(self):
        with self.assertRaisesRegex(RuntimeError, 'did not open'):
            self.read(PICKER, HOME, HOME, HOME)
        self.capture.side_effect = lambda name:setattr(self, 'page', HOME)
        with self.assertRaisesRegex(RuntimeError, 'did not open'):
            self.read(SETTINGS, HOME, HOME)

    def test_changed_home_process_or_unrelated_picker_fail_closed(self):
        with self.assertRaisesRegex(RuntimeError, 'Unexpected window'):
            self.read('com.example.unrelated')
        self.home.return_value = 'com.other.home/.Main'
        with self.assertRaisesRegex(RuntimeError, 'Default Home changed'):
            self.read(PICKER)
        self.home.return_value = DEFAULT
        self.pid = '122'
        with self.assertRaisesRegex(RuntimeError, 'process changed'):
            self.read(PICKER)
        self.capture.assert_not_called()


class RoleCommit(TestCase):
    def setUp(self):
        self.enterContext(patch('setup_return.time.sleep'))
        self.capture = Mock()
        self.taps = []
        self.commit = [(True, True)]
        self.current = (False, False)
        self.confirmed = False

    def select(self, *frames):
        labels = iter(enumerate(frames, 1))

        def view():
            position, label = next(labels)
            return [{'package': PICKER, 'enabled': 'true', 'text': label, 'bounds': position}]

        def tap(nodes, *choices):
            label = nodes[0]['text']
            if label.lower() not in choices:
                return False
            self.taps.append((label, nodes[0]['bounds']))
            self.confirmed = label == 'OK'
            return True

        def shell(*args):
            if args == ('pidof', PACKAGE, '||', 'true'):
                return '123'
            if args == ('dumpsys', 'activity', 'activities'):
                return f'topResumedActivity=ActivityRecord{{abc u0 {PICKER}/.Picker t9}}'
            self.assertEqual(args[:3], ('settings', 'get', 'secure'))
            key = ('assistant', 'voice_interaction_service').index(args[3])
            if self.confirmed and not key and self.commit:
                self.current = self.commit.pop(0)
            return PACKAGE + '/.Assistant' if self.current[key] else 'null'

        select_assistant(shell, view, lambda:DEFAULT, DEFAULT, '123', self.capture, tap)

    def test_wait_for_both_settings_without_tapping_again(self):
        self.commit = [(False, False), (True, False), (True, True)]
        self.select('Genie Chat', 'Genie Chat', 'OK', 'OK')
        self.assertFalse(self.commit)
        self.assertEqual(self.taps, [('Genie Chat', 2), ('OK', 4)])

    def test_role_committed_during_capture_needs_no_more_input(self):
        def finish(name):
            if self.taps:
                self.current = (True, True)
        self.capture.side_effect = finish
        self.select('Genie Chat', 'Genie Chat', 'OK', 'Genie Chat')
        self.assertEqual(self.taps, [('Genie Chat', 2)])

    def test_same_activity_can_swap_controls_during_capture(self):
        self.select('Genie Chat', 'Genie Chat', 'Genie Chat', 'OK')
        self.assertEqual(self.taps, [('Genie Chat', 2), ('OK', 4)])

    def test_partial_commit_and_stale_picker_fail_without_repeating_a_choice(self):
        self.commit = [(True, False)]
        with self.assertRaisesRegex(RuntimeError, 'did not confirm'):
            self.select('Genie Chat', 'Genie Chat', 'OK', 'OK')
        self.assertEqual(self.taps, [('Genie Chat', 2), ('OK', 4)])
        self.taps.clear()
        self.confirmed = False
        with self.assertRaisesRegex(RuntimeError, 'did not confirm'):
            self.select(*['Genie Chat'] * 4)
        self.assertEqual(self.taps, [('Genie Chat', 2)])


class SetupReturn(TestCase):
    def setUp(self):
        self.delay = self.enterContext(patch('setup_return.time.sleep'))
        self.tap = self.enterContext(patch('setup_return.choose'))
        self.home = Mock(return_value=DEFAULT)
        self.actions = []
        self.events = self.exits = ''
        self.roles = dict.fromkeys(('assistant', 'voice_interaction_service'), PACKAGE + '/.Assistant')

    def run_flow(self, *frames):
        frames = iter(frames)

        def view():
            item = next(frames)
            nodes, top = item if isinstance(item, tuple) else (item, None)
            if isinstance(nodes, str):
                nodes = [{'package': nodes}]
            self.resumed = top or nodes[0]['package']
            if '/' not in self.resumed:
                self.resumed += '/' + HOME + '.Launcher' if self.resumed == HOME else '/.Main'
            return nodes

        def shell(*args):
            if args == ('dumpsys', 'activity', 'activities'):
                return '  topResumedActivity=ActivityRecord{fb9 u0 ' + self.resumed + ' t12}'
            if args[:3] == ('settings', 'get', 'secure'):
                return self.roles[args[3]]
            if args == ('dumpsys', 'activity', 'exit-info', PACKAGE):
                return self.exits
            if args[0] == 'logcat':
                return self.events
            self.actions.append(args)
            self.assertIn(args, (BACK, launch_args(True)))
            return ''

        return return_to_demo(shell, view, self.home, DEFAULT)

    def test_real_back_only_on_recognized_screens(self):
        route = self.run_flow(PICKER, PICKER, SETTINGS, screen('Back', 'Magic line'),
                              screen('Back', 'Genie Assistant'), WELCOME, INBOX)
        self.assertEqual(route, 'system-back')
        self.assertEqual(self.actions, [BACK] * 4)
        self.tap.assert_called_once_with(WELCOME, 'Explore demo')

    def test_stale_settings_and_transient_launcher_send_no_keys(self):
        self.assertEqual(self.run_flow((SETTINGS, HOME), HOME, WELCOME, INBOX), 'automatic')
        self.delay.assert_any_call(6)
        self.assertFalse(self.actions)

    def test_distinct_settings_activities_each_receive_one_back(self):
        picker = (SETTINGS, SETTINGS + '/.Settings$ManageAssistActivity')
        defaults = (SETTINGS, SETTINGS + '/.Settings$ManageDefaultAppsActivity')
        self.assertEqual(self.run_flow(picker, picker, defaults, defaults, WELCOME, INBOX), 'system-back')
        self.assertEqual(self.actions, [BACK, BACK])

    def test_only_a_unique_top_activity_can_override_multiple_resumed_tasks(self):
        tasks = ('mResumedActivity: ActivityRecord{abc u0 com.android.settings/.Settings t1}\n'
                 'mResumedActivity: ActivityRecord{def u0 com.example.home/.Launcher t2}\n')
        self.assertIsNone(resumed(Mock(return_value=tasks)))
        top = 'topResumedActivity=ActivityRecord{def u0 com.example.home/.Launcher t2}\n'
        self.assertEqual(resumed(Mock(return_value=tasks + top)), (HOME, HOME + '.Launcher'))
        self.assertIsNone(resumed(Mock(return_value=tasks + top + top.replace('.Launcher', '.Other'))))

    def test_persistent_original_home_requires_launcher_and_real_demo(self):
        route = self.run_flow(PICKER, SETTINGS, HOME, HOME, WELCOME, INBOX)
        self.assertEqual(route, 'launcher-reentry')
        self.delay.assert_any_call(6)
        self.assertEqual(self.actions, [BACK, BACK, launch_args(True)])
        self.tap.assert_called_once_with(WELCOME, 'Explore demo')

    def test_reentry_never_loops_or_skips_the_welcome_and_demo_checks(self):
        with self.assertRaisesRegex(RuntimeError, 'return to Home'):
            self.run_flow(HOME, HOME, HOME)
        self.assertEqual(self.actions, [launch_args(True)])
        with self.assertRaisesRegex(RuntimeError, 'Chat onboarding'):
            self.run_flow(HOME, HOME, *[screen('Explore demo')] * 10)
        self.tap.assert_not_called()
        with self.assertRaisesRegex(RuntimeError, 'Demo inbox'):
            self.run_flow(HOME, HOME, WELCOME, WELCOME)

    def test_unknown_or_changed_home_and_role_loss_block_reentry(self):
        with self.assertRaisesRegex(RuntimeError, 'Unexpected window'):
            self.run_flow('com.example.different')
        with self.assertRaisesRegex(RuntimeError, 'Unexpected window'):
            self.run_flow((HOME, HOME + '/.LauncherSettings'))
        self.home.return_value = HOME + '/.Other'
        with self.assertRaisesRegex(RuntimeError, 'Home changed'):
            self.run_flow(HOME, HOME)
        self.home.return_value = DEFAULT
        for key in self.roles:
            with patch.dict(self.roles, {key: 'null'}), self.assertRaisesRegex(RuntimeError, 'lost'):
                self.run_flow(HOME, HOME)
        self.assertFalse(self.actions)

    def test_crash_or_anr_cannot_be_reclassified_as_a_home_transition(self):
        self.events = 'I am_crash: [0,10,' + PACKAGE + ',123]'
        with self.assertRaisesRegex(RuntimeError, 'crashed'):
            self.run_flow(HOME, HOME)
        self.events = ''
        for reason in (4, 5, 6, 7):
            self.exits = f'ApplicationExitInfo #0: reason={reason} (guest)'
            with self.assertRaisesRegex(RuntimeError, 'crashed'):
                self.run_flow(HOME, HOME)
        self.assertFalse(self.actions)
