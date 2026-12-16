import asyncio
import json
import struct
from unittest import TestCase, IsolatedAsyncioTestCase
from wire import identity, public, frame, packet, MAX
from peer import gesture, Lab
from link import recommendation

class Protocol(TestCase):
    def test_each_run_has_a_different_server(self):
        a=identity('00'*32,'x','100')
        self.assertNotEqual(public(a),public(identity('00'*32,'x','101')))
        self.assertNotEqual(public(a),public(identity('00'*32,'y','100')))
    def test_coordinates_are_normalized_and_bounded(self):
        self.assertEqual(gesture(b'X'+struct.pack('>5H',2,3,4,5,6)),['swipe','2','3','4','5','6'])
        for body in [b'shell',b'X',b'H\n',b'X'+struct.pack('>5H',540,0,0,0,1),b'X'+struct.pack('>5H',1,0,0,0,2000)]:
            with self.assertRaises(ValueError):gesture(body)
    def test_report(self):
        self.assertIn('Reopen',recommendation(dict(guest=False)))
        self.assertIn('Slow',recommendation(dict(guest=True,screen=True,fps=1)))

class Packets(IsolatedAsyncioTestCase):
    async def test_frame_bounds_and_pcm(self):
        r=asyncio.StreamReader()
        data=b'M'+bytes(range(256))*3
        r.feed_data(frame(data)+struct.pack('>I',MAX+1))
        self.assertEqual(await packet(r.readexactly),data)
        with self.assertRaises(ValueError):await packet(r.readexactly)
        with self.assertRaises(ValueError):frame(b'')
    async def test_viewer_cannot_inject_voice_service_responses(self):
        class Viewer:
            async def read(self):return b'J{"type":"phone_action"}'
        with self.assertRaises(ValueError):await Lab({}).route('viewer',Viewer())
    async def test_audio_never_enters_idle_guest(self):
        class Viewer:
            items=iter([b'M\0\0',b'X'])
            async def read(self):return next(self.items)
        lab=Lab({})
        async def reject(_):raise AssertionError('idle mic')
        lab.device=reject
        with self.assertRaises(ValueError):await lab.route('viewer',Viewer())
