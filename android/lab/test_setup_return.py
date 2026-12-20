"""Offline picker transitions. No emulator, real preferences or phone data."""
from unittest import TestCase
from unittest.mock import Mock, patch

from launcher import PACKAGE, launch_args
from setup_return import picker_page, resumed, return_to_demo

HOME = 'com.example.home'
DEFAULT = 'priority=0 preferredOrder=0\n' + HOME + '/.Launcher'
PICKER = 'com.google.android.permissioncontroller'
SETTINGS = 'com.android.settings'
BACK = ('input', 'keyevent', 'KEYCODE_BACK')


def screen(*labels):
    return [{'text': label, 'package': PACKAGE, 'enabled': 'true'} for label in labels]


WELCOME = screen('Continue with WhatsApp', 'Explore demo', 'Settings')
INBOX = screen('אפשרויות')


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
            if args == ('pidof', PACKAGE):
                return self.pid
            self.assertEqual(args, ('dumpsys', 'activity', 'activities'))
            activity = '.Launcher' if self.page == HOME else '.Main'
            return f'topResumedActivity=ActivityRecord{{fb9 u0 {self.page}/{activity} t12}}'

        frames = iter(pages)
        return picker_page(shell, view, self.home, DEFAULT, '121', self.capture)

    def test_launcher_icon_never_counts_as_role_option(self):
        self.assertEqual(self.read(HOME, PICKER)[0]['package'], PICKER)
        self.capture.assert_called_once_with('picker')
        self.capture.reset_mock()
        with self.assertRaisesRegex(RuntimeError, 'did not open'):
            self.read(HOME, HOME, HOME)
        self.capture.assert_not_called()

    def test_recheck_window_after_screenshot(self):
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
