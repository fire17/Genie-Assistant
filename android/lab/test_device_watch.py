import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, Mock
import device_watch
from device_dev import project



class SessionReturn(unittest.IsolatedAsyncioTestCase):
    async def test_reconnect_drops_audio_and_pending_action_and_pins_owner(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            record = root / 'owner.json'
            record.touch()
            ui = Mock(closed=False)
            calls = []
            async def observe(current, window, pin):
                calls.append(pin)
                if len(calls) == 1:
                    raise ConnectionError()
                self.assertEqual(window.clear.call_count, 1)
                # Replacement pairing ends observation even with a new stream.
                other = current / 'fresh'
                other.touch()
                other.replace(record)
                return True
            with patch.object(device_watch, 'observe', observe):
                await asyncio.wait_for(device_watch.watch(root, ui), 3)
            self.assertEqual(len(calls), 2)
            self.assertEqual(ui.clear.call_count, 2)

    async def test_clear_forgets_input_and_frames(self):
        ui = Mock(buttons={})
        device_watch.Window.clear(ui)
        self.assertIsNone(ui.photo)
        self.assertIsNone(ui.pending)
        ui.speaker.stop.assert_called_once()
        ui.canvas.delete.assert_called_once_with('all')
        ui.update_actions.assert_called_once_with()


class Observations(unittest.TestCase):
    def test_closed_labels_on_frames_and_inspect(self):
        fact=dict(kind='delay',target='calls',seq=1)
        for op in ('frame','inspect'):
            sample=dict(screen='other',phase='idle')
            self.assertNotIn('observation',project(op,sample))
            sample.update(observation=dict(**fact,content='not for the wire'))
            self.assertEqual(project(op,sample)['observation'],fact)
            for change in (dict(target='private'),dict(kind='error'),dict(kind='input'),
                           dict(seq=True),dict(seq=0),dict(seq=-7),dict(target=['calls'])):
                sample.update(observation={**fact,**change})
                self.assertNotIn('observation',project(op,sample))
