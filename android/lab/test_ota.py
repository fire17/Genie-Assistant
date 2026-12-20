"""Synthetic Android network snapshots and launcher ordering. No ADB or network access."""
from io import BytesIO
from itertools import count, repeat
import unittest
from unittest.mock import patch
import ota


def agent(net, kind, caps='INTERNET&NOT_RESTRICTED&VALIDATED'):
    return (f'  NetworkAgentInfo{{network{{{net}}} handle{{1}} ni{{CONNECTED}} '
            f'nc{{[ Transports: {kind} Capabilities: {caps} ]}}}}\n')


def snapshot(default='none', agents=''):
    # Nearby requests and stale logs must never count as current networks.
    return (f'Active default network: {default}\n\nCurrent Networks:\n{agents}\n'
            'Status for known UIDs:\n\nNetwork Requests:\n  WIFI INTERNET\n'
            'Network history:\n'+agent(123, 'CELLULAR'))


class UpgradeTarget(unittest.TestCase):
    def setUp(self):
        self.fetch = self.enterContext(patch.object(ota.urllib.request, 'urlopen'))
        self.sleep = self.enterContext(patch.object(ota.time, 'sleep'))
        self.enterContext(patch.object(ota, 'print', create=True))

    @staticmethod
    def manifest(version):
        return BytesIO(f"qa1 {version} 123 {'a'*64} 234 {'b'*64}\n".encode('ascii'))

    def test_newer_is_immediate(self):
        self.fetch.return_value = self.manifest(12)
        self.assertEqual(ota.upgrade_target(11), 12)
        self.sleep.assert_not_called()

    def test_previous_manifest_then_publication(self):
        self.fetch.side_effect = [self.manifest(11), self.manifest(12)]
        self.assertEqual(ota.upgrade_target(11), 12)
        self.sleep.assert_called_once_with(60)
        self.assertEqual(self.fetch.call_count, 2)

    def test_never_accept_equal_or_older(self):
        self.fetch.side_effect = [self.manifest(10), self.manifest(11)]
        with self.assertRaisesRegex(ValueError, 'APK 11, channel 11'):
            ota.upgrade_target(11)
        self.sleep.assert_called_once_with(60)

    def test_malformed_fails_immediately(self):
        self.fetch.return_value = BytesIO(b'qa1 12\n')
        with self.assertRaisesRegex(ValueError, 'Invalid QA'):
            ota.upgrade_target(11)
        self.sleep.assert_not_called()


class Transport(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(ota, 'print', create=True))

    def test_exact_default(self):
        for kind in ('WIFI', 'CELLULAR'):
            dump = snapshot(104, agent(104, kind))
            self.assertEqual(ota.transport(dump), kind.lower())
        self.assertEqual(ota.transport(snapshot()), 'offline')

    def test_ambiguous_and_missing_evidence(self):
        wifi = agent(103, 'WIFI')
        for dump in ('', 'Permission Denial', 'Active default network: none\nCurrent Networks:\n',
                     snapshot()+snapshot(), snapshot(103), snapshot('none', wifi),
                     snapshot(105, wifi), snapshot(103, wifi+agent(105, 'CELLULAR')),
                     snapshot(103, agent(103, 'CELLULAR|VPN')), snapshot(103, agent(103, 'ETHERNET')),
                     snapshot(103, agent(103, 'WIFI', 'NOT_RESTRICTED'))):
            with self.subTest(dump=dump):
                self.assertNotIn(ota.transport(dump), ('wifi', 'cellular', 'offline'))

    def test_settling(self):
        with patch.object(ota.time, 'sleep'), patch.object(ota, 'network',
                side_effect=['offline', 'wifi', 'offline', 'offline']) as read:
            ota.wait_network('offline')
            self.assertEqual(read.call_count, 4)

    def test_timeout(self):
        with patch.object(ota.time, 'sleep'), patch.object(ota.time, 'monotonic', side_effect=[0, 1, 46]), \
                patch.object(ota, 'network', return_value='wifi'):
            with self.assertRaises(TimeoutError):
                ota.wait_network('offline')


class Proof(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(ota, 'print', create=True))
        self.env = self.enterContext(patch.dict(ota.os.environ, {
            'GITHUB_ACTIONS': 'true', 'GENIE_OTA_PROOF': '1'}, clear=True))
        self.enterContext(patch.object(ota.Path, 'read_text', return_value='174 175'))
        self.sleep = self.enterContext(patch.object(ota.time, 'sleep'))
        self.enterContext(patch.object(ota, 'command', return_value='emulator-1234'))
        self.enterContext(patch.object(ota, 'shell', side_effect=self.shell))
        self.enterContext(patch.object(ota, 'locate', side_effect=self.locate))
        self.enterContext(patch.object(ota, 'tap', side_effect=lambda name: self.events.append('tap '+name)))
        self.labels = {'Explore demo': 'Explore demo', 'update banner': 'Install Genie 175',
                       'release notes or welcome': 'Explore demo', 'release notes': 'What’s new in Genie',
                       'installed release': 'Genie 175', 'offline inbox': 'New chat'}
        self.staged = {'version': 175}
        self.healthy = dict(self.staged, healthy=175)
        self.states = self.enterContext(patch.object(ota, 'state',
            side_effect=[{}, {}, {}, self.healthy, self.healthy]))
        self.events = []
        self.networks = iter(['wifi']*5+['offline']*3)
        self.installer = '<map/>'

    def locate(self, name, predicate, timeout=25):
        self.events.append(name)
        if not predicate(self.labels[name]):
            raise AssertionError('Missing visible '+name)
        return name

    def shell(self, *args):
        if args == ('getprop', 'ro.kernel.qemu'):
            return '1'
        if args == ('dumpsys', 'package', ota.PKG):
            return 'versionCode=174'
        if args[0] == 'cat' and args[1].endswith('/qa-updates.xml'):
            return self.installer
        if args == ('dumpsys', 'connectivity'):
            mode = next(self.networks)
            self.events.append(mode)
            return snapshot() if mode == 'offline' else snapshot(101, agent(101, mode.upper()))
        self.events.append(' '.join(args[:3]))

    def success(self, mode, selected, other):
        self.networks = iter([mode]*5+['offline']*3)
        ota.observe()
        self.sleep.assert_any_call(65)
        self.assertEqual(self.events, [f'svc {other} disable', f'svc {selected} enable', mode, mode,
            'am start -W', 'Explore demo', 'tap Explore demo', 'update banner', mode, 'update banner', mode,
            'tap update banner', mode, 'release notes or welcome', 'tap release notes or welcome',
            'release notes', 'installed release', 'am force-stop '+ota.PKG, 'svc data disable', 'svc wifi disable',
            'offline', 'offline', 'am start -W', 'Explore demo', 'tap Explore demo', 'offline inbox', 'offline'])

    def test_default_wifi(self):
        self.success('wifi', 'wifi', 'data')

    def test_cellular_only(self):
        self.env['GENIE_OTA_TRANSPORT'] = 'cellular'
        self.labels.update({'update banner': 'התקנת ג׳יני 175', 'release notes': 'מה חדש בג׳יני',
                            'offline inbox': 'שיחה חדשה'})
        self.success('cellular', 'data', 'wifi')

    def test_session_maintained_through_ui_reload(self):
        self.labels['release notes or welcome'] = 'What’s new in Genie'
        ota.observe()
        self.assertNotIn('tap release notes or welcome', self.events)
        self.assertIn('installed release', self.events)

    def test_discovery_and_later_poll_cannot_stage(self):
        for before in ([{}, self.staged], [{}, {}, self.healthy]):
            with self.subTest(before=before):
                self.networks = repeat('wifi')
                self.states.side_effect = before
                with self.assertRaisesRegex(RuntimeError, 'before the tap'):
                    ota.observe()
                self.assertNotIn('tap update banner', self.events)

    def test_discovery_cannot_submit_apk(self):
        self.installer = '<map><int name="installId" value="999"/></map>'
        with self.assertRaisesRegex(RuntimeError, 'before the tap'):
            ota.observe()
        self.assertNotIn('tap update banner', self.events)

    def test_wrong_version_not_tapped(self):
        self.labels['update banner'] = 'Install Genie 1750'
        with self.assertRaisesRegex(AssertionError, 'Missing visible update banner'):
            ota.observe()
        self.assertNotIn('tap update banner', self.events)

    def test_notes_must_show_target_version(self):
        self.labels['installed release'] = 'Genie 174'
        with self.assertRaisesRegex(AssertionError, 'Missing visible installed release'):
            ota.observe()

    def test_missing_offline_evidence_prevents_relaunch(self):
        self.networks = repeat('wifi')
        with patch.object(ota.time, 'monotonic', side_effect=count(step=5)):
            with self.assertRaises(TimeoutError):
                ota.observe()
        self.assertEqual(self.events.count('am start -W'), 1)

    def test_unexpected_transport_during_transfer(self):
        self.networks = iter(['wifi']*4 + ['cellular'])
        with self.assertRaisesRegex(RuntimeError, 'awaiting healthy'):
            ota.observe()

    def test_unexpected_transport_after_restart(self):
        self.networks = iter(['wifi']*5+['offline']*2+['wifi'])
        with self.assertRaisesRegex(RuntimeError, 'awaiting healthy'):
            ota.observe()

    def test_prerequisites(self):
        self.env['GENIE_OTA_TRANSPORT'] = 'unsupported'
        with self.assertRaises(ValueError):
            ota.observe()
        self.env['GENIE_OTA_TRANSPORT'] = 'cellular'
        self.env['GITHUB_ACTIONS'] = 'false'
        with self.assertRaisesRegex(RuntimeError, 'Disposable'):
            ota.observe()
        self.assertFalse(self.events)

    def test_no_cellular_proof_over_wifi(self):
        self.env['GENIE_OTA_TRANSPORT'] = 'cellular'
        self.networks = repeat('wifi')
        with patch.object(ota.time, 'monotonic', side_effect=count(step=5)):
            with self.assertRaises(TimeoutError):
                ota.observe()
        self.assertNotIn('am start -W', self.events)

    def test_healthy_flag_is_not_offline_render_proof(self):
        self.labels['offline inbox'] = ''
        with self.assertRaisesRegex(AssertionError, 'Missing visible offline inbox'):
            ota.observe()
        self.assertEqual(self.events.count('am start -W'), 2)

    def test_rollback_overrides_stale_success(self):
        self.states.side_effect = [{}, {}, {}, self.healthy, dict(self.healthy, failed=175)]
        with self.assertRaisesRegex(RuntimeError, 'rolled back'):
            ota.observe()

    def test_timeout_reports_only_target_deferral_and_focus(self):
        for revision in (174, 175):
            xml = f'<map><int name="deferred" value="{revision}"/><string name="extra">hidden</string></map>'
            focus = f'mCurrentFocus=Window{{123 u0 {ota.PKG}/.GenieChat}}'
            with self.subTest(revision=revision), patch.object(ota, 'shell', side_effect=[xml, focus]), \
                    self.assertRaises(TimeoutError) as caught:
                ota.wait_for('version', 175, 0, 'wifi')
            self.assertEqual(str(caught.exception), 'Missing version on wifi, target deferral '
                             f'recorded={revision == 175}, chat focused=True')


if __name__ == '__main__':
    unittest.main()
