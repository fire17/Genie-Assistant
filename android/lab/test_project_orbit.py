import asyncio, gzip, json, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import project_orbit as orbit


def sample():
    return dict(v=1,project='Genie Chat',total=1,rows=[dict(
        key='a'*20,parent='',kind='Main session',state='Working',name='Test project',
        step='Writing',active=True,needs=False,at=500,edits=1,checks=2,failed=0,
        queued=0,topics=['Audio','זמן אמת'],transcript='private content')])


class Feed:
    def __init__(self,*commands):
        self.commands=iter(commands)
        self.sent=[]
        self.writer=self
    async def read(self):
        return next(self.commands,b'stop')
    async def finish(self): pass
    async def send(self,b):
        self.sent.append(b)


class ProjectOrbit(unittest.IsolatedAsyncioTestCase):
    def test_peer_and_mode(self):
        with tempfile.TemporaryDirectory() as tmp:
            path, pin=orbit.grant(Path(tmp),'a'*64)
            self.assertFalse(orbit.authorized(path,pin))
            path.write_text(pin)
            path.chmod(0o600)
            self.assertTrue(orbit.authorized(path,pin))
            self.assertFalse(orbit.authorized(*orbit.grant(Path(tmp),'b'*64)))
            path.chmod(0o644)
            self.assertFalse(orbit.authorized(path,pin))
            path.unlink()
            self.assertFalse(orbit.authorized(path,pin))

    def test_only_display_metadata(self):
        doc=sample()
        doc['chat']='hidden'
        safe=orbit.projection(json.dumps(doc))
        self.assertNotIn(b'private content',safe)
        self.assertNotIn(b'hidden',safe)
        for field,bad in [('state','unrelated'),('topics',['a']*14),('name','x'*256),('key','/path'),('queued',True)]:
            doc=sample()
            doc['rows'][0][field]=bad
            with self.assertRaises(ValueError): orbit.projection(json.dumps(doc))
        with self.assertRaises(ValueError): orbit.projection(' '*(orbit.LIMIT+1))

    async def test_reject_without_running_a_reader(self):
        with patch.object(asyncio,'create_subprocess_exec') as run:
            denied=Feed(b'ready',b'view')
            await orbit.serve(denied,lambda:False)
            self.assertEqual(denied.sent,[])
            bad=Feed(b'ready',b'view other-project')
            await orbit.serve(bad,lambda:True)
            self.assertEqual(bad.sent,[orbit.HELLO])
            run.assert_not_awaited()

    async def test_delivery_unchanged_and_new_view(self):
        events=Feed(b'ready',b'fresh',b'view',b'fresh')
        with tempfile.TemporaryDirectory() as tmp:
            fake=Path(tmp)/'provider'
            fake.write_text('#!/usr/bin/env python3\nimport sys\nfor s in sys.stdin:\n assert s=="snapshot\\n"\n print('+repr(json.dumps(sample()))+',flush=True)\n')
            fake.chmod(0o700)
            await orbit.serve(events,lambda:True,fake)
        self.assertEqual(events.sent[0],orbit.HELLO)
        self.assertEqual(events.sent[2],b'same')
        self.assertEqual(gzip.decompress(events.sent[1]),gzip.decompress(events.sent[3]))
        self.assertNotIn(b'private content',gzip.decompress(events.sent[1]))

    async def test_revoke_while_reading(self):
        granted=True
        def revoke(raw):
            nonlocal granted
            granted=False
            return b'withheld'
        events=Feed(b'ready',b'view')
        with patch.object(orbit,'projection',revoke):
            await orbit.serve(events,lambda:granted,'/bin/cat')
        self.assertEqual(events.sent,[orbit.HELLO])
