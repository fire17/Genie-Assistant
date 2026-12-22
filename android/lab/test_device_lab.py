"""Offline projection and lease checks for the one-symbol Lab operation."""
import asyncio
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import device_dev as dev

ID='0123456789abcdef'
OP=f'emoji.{ID}.1f680'


class LabProjection(unittest.TestCase):
    def test_one_symbol(self):
        for code in ('2764','2705','2600','1f600','1f680','1f9ff','1f354'):
            self.assertTrue(dev.lab_reply(f'emoji.{ID}.{code}'))
        for code in ('2764fe0f','26','02764','1F680','1f680\n','2605','2764.1f680','dfff','0000','1f650','1f700','1fb00'):
            self.assertFalse(dev.lab_reply(f'emoji.{ID}.{code}'))
        for op in (OP+'.','emoji.01.2764',OP.upper(),OP+' inspect','lab.poll','jerry.open'):
            self.assertFalse(dev.lab_reply(op))

    def test_inspect_only_fixed_live_and_fault_labels(self):
        raw=dict(screen='inbox',phase='idle',devText='untrusted')
        baseline=dev.project('inspect',raw)
        self.assertFalse(set(baseline)&{'devLive','devFault','devText'})
        for field,labels in [('devLive','idle connecting listening speaking local pending returned failed ended'),
                             ('devFault','live-model mic busy account live-start live-sdp live-event limit blocked unknown none')]:
            for label in labels.split():
                data=dict(raw,**{field:label})
                self.assertEqual(dev.project('inspect',data),dict(baseline,**{field:label}))
                self.assertNotIn(field,dev.project('frame',data))
            for invalid in (None,False,{},[],3,'','speaking ','LIVE','untrusted','x'*5000):
                self.assertEqual(dev.project('inspect',dict(raw,**{field:invalid})),baseline)
        self.assertEqual(dev.project('inspect',dict(raw,devLive='failed',devFault='mic')),
                         dict(baseline,devLive='failed',devFault='mic'))
        self.assertEqual(dev.project('inspect',dict(raw,devLive='failed',devFault='untrusted')),
                         dict(baseline,devLive='failed'))

    def test_no_message_in_diagnostics(self):
        raw=dict(ok=True,screen='inbox',phase='idle',lab=True,id=ID,emoji='1f680',text='untrusted',actions=[OP])
        for op in ('inspect','frame'):
            result=dev.project(op,raw)
            self.assertFalse(set(result)&{'id','emoji','text'})
            self.assertEqual(result['actions'],[])
            self.assertEqual(result.get('lab'),True if op=='inspect' else None)
        self.assertEqual(dev.project('lab.poll',raw),dict(ok=True,id=ID,emoji='1f680'))
        self.assertEqual(dev.project(OP,raw),dict(ok=True))
        self.assertEqual(dev.project('lab.poll',dict(ok=True)),dict(ok=True))
        for item in (dict(id=ID),dict(emoji='1f600'),dict(id=ID,emoji=123),dict(id='wrong',emoji='1f680')):
            with self.assertRaises(ValueError):
                dev.project('lab.poll',dict(ok=True,**item))


class LocalChannel:
    def __init__(self):
        self.replies=asyncio.Queue()
        self.replies.put_nowait(b'genie/device-dev/1')
        self.calls=[]
        self.capable=False
        self.offer=dict(ok=True,id=ID,emoji='1f680')
        self.writer=SimpleNamespace(finish=lambda:asyncio.sleep(0))

    async def send(self,raw):
        if raw==b'ready':return
        seq,op=raw.decode().split(' ',1)
        self.calls.append(op)
        if op=='inspect':reply=dict(screen='inbox',phase='idle',lab=self.capable)
        elif op=='lab.poll':reply=self.offer
        elif op==OP:reply=dict(ok=True)
        else:raise AssertionError('unexpected operation')
        self.replies.put_nowait(f'{seq} {json.dumps(reply)}'.encode())

    async def read(self):
        return await self.replies.get()


class LocalScope(unittest.IsolatedAsyncioTestCase):
    async def test_new_operation_requires_advertisement_active_scope_and_exact_pending_request(self):
        link=LocalChannel()
        with tempfile.TemporaryDirectory() as temp,patch.dict(sys.modules,wire=SimpleNamespace(Channel=lambda stream:link)):
            root=Path(temp)
            owns=True
            conn=SimpleNamespace(accept_bi=lambda:asyncio.sleep(0))
            server=asyncio.create_task(dev.watch_connection(conn,root,lambda:owns))
            try:
                async with asyncio.timeout(2):
                    while not (status:=await dev.request(root,'status')).get('session'):
                        await asyncio.sleep(.01)
                self.assertTrue(status['labRelay'])
                scope=status['session']
                async def call(op):
                    return await dev.request(root,op,scope=scope)
                self.assertIn('error',await dev.request(root,'lab.poll'))
                self.assertIn('error',await dev.request(root,'lab.poll',scope='f'*16 if scope!='f'*16 else '0'*16))
                await call('inspect')
                self.assertEqual(await call('lab.poll'),dict(error='unsupported'))
                self.assertEqual(link.calls,['inspect'])
                link.capable=True
                await call('inspect')
                self.assertIn('error',await call(OP))
                self.assertEqual(await call('lab.poll'),link.offer)
                self.assertIn('error',await call(OP.replace('1f680','1f600')))
                self.assertIn('error',await call(OP.replace(ID,'a'*16)))
                self.assertIn('error',await dev.request(root,OP))
                self.assertEqual(await call(OP),dict(ok=True))
                self.assertIn('error',await call(OP))
                await call('lab.poll')
                link.offer=dict(ok=True)
                await call('lab.poll')
                self.assertIn('error',await call(OP))
                owns=False
                self.assertIn('error',await call('lab.poll'))
                self.assertEqual(link.calls.count(OP),1)
            finally:
                server.cancel()
                await asyncio.gather(server,return_exceptions=True)
