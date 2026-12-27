"""Synthetic updates and journey traces only. No network, real devices or credentials."""
import asyncio
import json
import re
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch

import companion
import device_dev
from story import DAY, History, arm_debug, observation, save, SCREENS, EVENTS


PHONE = '01'*32
NOW = int(time.time()*1000)


def screen(seq, at=NOW):
    return [seq, at, 'exit', 'wa_request', '', 720]


def packet(start=1, count=1, session=1, build=44, story='on', installed=NOW):
    info = dict(build=build, installed=installed, story=story)
    if story == 'on':
        info['timeline'] = dict(session=f'{session:016x}', current='wa_qr', elapsed=110,
                                rows=[screen(i) for i in range(start, start+count)])
    return info


class Peer:
    def __init__(self, *frames):
        self.frames = iter(frames)
        self.sent = []

    async def send(self, frame):
        self.sent.append(frame)

    async def read(self):
        data = next(self.frames)
        if data is None:
            raise ConnectionAbortedError()
        return data if isinstance(data, bytes) else json.dumps(data).encode()


class StoryTests(IsolatedAsyncioTestCase):
    def setUp(self):
        private = TemporaryDirectory()
        self.addCleanup(private.cleanup)
        self.root = Path(private.name)
        save(self.root/'owner.json', dict(phone=PHONE))
        self.history = History(self.root, PHONE)

    def test_android_parity(self):
        clock = Path(__file__).resolve().parents[1]/'app'/'StoryClock.java'
        for key, names in [('SCREENS', SCREENS), ('EVENTS', EVENTS)]:
            match = re.search(key+r'\s*=\s*names\("([^"]+)"\)', clock.read_text())
            self.assertIsNotNone(match)
            self.assertEqual(set(match[1].split()), names)

    async def test_chat_ui_is_live_only(self):
        for version in (44, 45):
            report = await companion.heartbeat(Peer(dict(packet(), chatUi=version)))
            self.assertEqual(self.history.report(report)['chatUi'], version)
            self.assertNotIn('chatUi', self.history.report())
            self.assertNotIn('chatUi', self.history.path.read_text())
        self.assertEqual(len(self.history.versions), 1)
        background = packet()
        background['timeline']['current'] = ''
        for value in (packet(story='off'), packet(story='eligible'), background):
            self.assertNotIn('chatUi', observation(dict(value, chatUi=45)))
        for invalid in ('45', 43, True, 2_100_000_001):
            with self.assertRaises(ValueError):
                observation(dict(packet(), chatUi=invalid))
        self.assertNotIn('chatUi', observation(packet()))

    async def test_development_requires_same_live_verified_page(self):
        wake = companion.UpdateWake(lambda: True)
        self.assertEqual(await wake.request('update.status'), dict(error='stale'))
        page = dict(packet(), chatUi=45)
        background = dict(packet(), chatUi=45, development=False)
        background['timeline']['current'] = ''
        for unknown in (page, background, dict(packet(), development=False), b'online',
                        dict(packet(story='off'), chatUi=45, development=False),
                        *(dict(page, development=v) for v in ('false', 0, 1, None))):
            for frame, expected in ((dict(page, development=True), True),
                                    (dict(page, development=False), False), (unknown, None)):
                info = await companion.heartbeat(Peer(frame))
                wake.observe(info, False, None, None)
                result = await wake.request('update.status')
                if expected is None:
                    self.assertNotIn('development', result)
                else:
                    self.assertIs(result['development'], expected)
                    self.assertEqual((result['build'], result['chatUi']), (44, 45))
        wake.observe(dict(page, development=False), True, None, None)
        wake.seen -= 16
        self.assertEqual(await wake.request('update.status'), dict(error='stale'))

    async def test_development_private_status_without_sharing(self):
        # The authenticated connection has no temporary sharing stream.
        connected = asyncio.Event()
        class Idle:
            async def accept_bi(self):
                connected.set()
                await asyncio.Future()
        wake = companion.UpdateWake(lambda: True)
        server = asyncio.create_task(device_dev.watch_connection(Idle(), self.root, wake.owns, wake.request))
        try:
            await asyncio.wait_for(connected.wait(), 2)
            self.assertEqual(await device_dev.request(self.root, 'status'), dict(state='waiting'))
            self.assertEqual(await device_dev.request(self.root, 'update.status'), dict(error='stale'))
            peer = Peer(dict(packet(), chatUi=45, development=False), None)
            def publish(phase, info):
                self.assertNotIn('development', info)
                self.history.report(info)
            async def read_while_connected():
                self.assertEqual(await device_dev.request(self.root, 'update.status'),
                                 dict(ok=True, status='online', build=44, chatUi=45, development=False))
                self.assertFalse(wake.signal.is_set())
            with patch.object(wake.signal, 'wait', read_while_connected):
                with self.assertRaises(ConnectionAbortedError):
                    await companion.monitor(peer, self.history, publish, wake)
            self.assertNotIn('development', self.history.path.read_text())
        finally:
            server.cancel()
            await asyncio.gather(server, return_exceptions=True)
        self.assertEqual(await device_dev.request(self.root, 'update.status'), dict(error='unavailable'))

    def test_development_projection_is_read_only(self):
        status = dict(ok=True, status='online', build=44, chatUi=45, development=True)
        self.assertNotIn('development', device_dev.project('update.check', status))
        for change in (dict(ok=False), dict(status='checking'), dict(development=1)):
            self.assertNotIn('development', device_dev.project('update.status', dict(status, **change)))
        del status['chatUi']
        self.assertNotIn('development', device_dev.project('update.status', status))

    def test_assistant_voice_extension(self):
        info = packet()
        info['timeline']['voiceRows'] = [[2, NOW, 'event', 'assistant', 'line_codex', 0],
                                         [4, NOW, 'event', 'assistant', 'voice_region', 0]]
        info['timeline']['pairingRows'] = [[3, NOW, 'event', 'app_start', 'wa_finish', 0]]
        self.assertEqual([r[4] for r in observation(info)['timeline']['rows'][-3:]],
                         ['line_codex', 'wa_finish', 'voice_region'])
        for bad in ('service', 'raw response', 'line_token'):
            info['timeline']['voiceRows'][0][4] = bad
            with self.assertRaises(ValueError): observation(info)
        info['story'] = 'off'
        self.assertNotIn('timeline', observation(info))

    def test_pairing_extension(self):
        info = packet()
        info['timeline']['pairingRows'] = [[2, NOW, 'event', 'app_start', 'wa_finish', 0]]
        self.assertEqual(observation(info)['timeline']['rows'][-1][4], 'wa_finish')
        info['timeline']['pairingRows'][0][0] = 1
        with self.assertRaises(ValueError): observation(info)
        info['timeline']['pairingRows'][0] = [2, NOW, 'event', 'wa_qr', 'wa_open', 0]
        with self.assertRaises(ValueError): observation(info)
        info['story'] = 'off'
        self.assertNotIn('timeline', observation(info))

    async def monitor(self, *frames):
        peer = Peer(*frames, None)
        def publish(phase, info):
            self.assertEqual(phase, 'online')
            self.history.report(info)
        with patch('companion.asyncio.sleep', new_callable=AsyncMock):
            with self.assertRaises(ConnectionAbortedError):
                await companion.monitor(peer, self.history, publish)
        return peer.sent

    async def test_pair_scoped_consent(self):
        eligible = packet(story='eligible')
        self.assertEqual(await self.monitor(eligible), [b'ping', b'ping'])
        arm_debug(self.root)
        marker = self.root/'debug-owner.json'
        self.assertNotIn(PHONE, marker.read_text())
        self.assertEqual(marker.stat().st_mode & 0o777, 0o600)
        legacy = dict(state='idle', assistant=False, fault='')
        self.assertEqual(await self.monitor(b'online', legacy), [b'ping']*3)
        self.assertTrue(marker.exists())
        self.assertEqual(await self.monitor(eligible), [b'ping', b'time'])
        self.assertTrue(marker.exists())  # no acknowledgement
        self.assertEqual(await self.monitor(eligible, eligible), [b'ping', b'time', b'ping'])
        self.assertEqual(await self.monitor(eligible, packet()), [b'ping', b'time', b'ping'])
        self.assertFalse(marker.exists())
        arm_debug(self.root)
        self.assertEqual(await self.monitor(packet(story='off'), eligible), [b'ping']*3)
        self.assertFalse(marker.exists())

    async def test_supervisor_repair_and_forget(self):
        status = self.root/'presence.json'
        owner = self.root/'owner.json'
        phases = []
        async def fake_follow(record, history, publish):
            start = json.loads(status.read_text())
            phases.append(start['phase'])
            if record['phone'] == PHONE:
                publish('online', packet())
                first = json.loads(status.read_text())
                phases.append(first['phase'])
                self.assertEqual(first['timeline']['rows'], [screen(1)])
                publish('reconnecting')
                self.assertEqual(json.loads(status.read_text())['timeline'], first['timeline'])
                save(owner, dict(phone='02'*32))
                self.assertIs(publish('online', packet()), False)
            else:
                self.assertNotIn('sessions', start)
                self.assertNotIn('versions', start)
                owner.unlink()
        # Yield to the mock connection without delaying for the file watcher.
        sleep = asyncio.sleep
        with patch('companion.follow', fake_follow), patch('companion.asyncio.sleep', lambda _n: sleep(0)):
            await asyncio.wait_for(companion.supervise(self.root), 2)
        self.assertEqual(phases, ['reconnecting', 'online', 'reconnecting'])
        self.assertFalse(status.exists())
        self.assertFalse(self.history.path.exists())

    async def test_no_content(self):
        msg = packet(count=96)
        msg.update(text='private', state='idle', assistant=True, fault='')
        msg['timeline']['body'] = 'private'
        msg['timeline']['rows'][-1] = [96,NOW,'event','inbox','wa_linked',0]
        info = await companion.heartbeat(Peer(msg))
        self.assertEqual(len(info['timeline']['rows']), 96)
        now = self.history.report(info)
        self.assertTrue(now['assistant'])
        self.assertNotIn('private', json.dumps(now))
        self.assertNotIn('private', self.history.path.read_text())
        self.assertEqual(self.history.path.stat().st_mode & 0o777, 0o600)
        held = self.history.report()
        self.assertNotIn('state', held)
        self.assertEqual(held['timeline'], now['timeline'])
        self.assertEqual(held['build'], now['build'])
        msg['story'] = 'off'
        result = self.history.report(await companion.heartbeat(Peer(msg)))
        self.assertNotIn('timeline', result)
        self.assertNotIn('wa_linked', self.history.path.read_text())

    async def test_invalid_inputs(self):
        for data in (packet(build=True), packet(build=43), packet(installed=99), packet(count=97),
                     packet(story='invalid'), b' '*16385, [], b'{'):
            with self.assertRaises(ValueError):
                await companion.heartbeat(Peer(data))
        for change in (dict(session='abc'),dict(current='private'),dict(elapsed=DAY+1),
                       dict(rows=[screen(1),screen(1)]),dict(rows='hidden')):
            info = packet()
            info['timeline'].update(change)
            with self.assertRaises(ValueError):
                observation(info)
        for idx, bad in enumerate((False, 'timestamp', 'fake', 'private', 'wa_linked', -1)):
            info = packet()
            info['timeline']['rows'][0][idx] = bad
            with self.assertRaises(ValueError):
                observation(info)

    def test_overlap_updates_restart_and_repair(self):
        for first in range(1, 610, 40):
            now = self.history.report(packet(first, 96))
        self.assertEqual(len(now['versions']), 1)
        rows = now['timeline']['rows']
        self.assertEqual(len(rows), 500)
        self.assertEqual(rows, [screen(i) for i in range(first+96-500, first+96)])
        restored = History(self.root, PHONE)
        now = restored.report(packet(first, 96))
        self.assertEqual(now['timeline']['rows'], rows)
        now = restored.report(packet(session=2, build=45, installed=NOW+100))
        self.assertEqual([v['build'] for v in now['versions']], [44,45])
        self.assertEqual(now['sessions'][0]['rows'], rows[1:])
        self.assertEqual(len(now['timeline']['rows']), 1)
        arm_debug(self.root)
        new = History(self.root, '02'*32)
        self.assertFalse(new.armed())
        self.assertEqual(new.report(), {})
        self.assertFalse(new.path.exists())

    def test_time_and_session_limits(self):
        for i in range(40):
            now = self.history.report(packet(session=i, build=44+i))
        self.assertEqual(len(now['sessions']),12)
        self.assertEqual(len(now['versions']),32)
        self.assertNotIn(now['timeline']['session'], [s['session'] for s in now['sessions']])
        with patch('story.time.time', return_value=(NOW+8*DAY)/1000):
            expired = History(self.root, PHONE)
            self.assertEqual(expired.report(), {})
            self.assertNotIn('wa_request', expired.path.read_text())
