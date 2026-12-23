"""Offline projection and lease checks for Lab operations and developer notices."""
import asyncio
import io
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch

import device_dev as dev

ID='0123456789abcdef'
OP=f'emoji.{ID}.1f680'


class LabProjection(unittest.TestCase):
    def test_magic_is_not_a_lab_message(self):
        offer=dict(ok=True,session=ID,version=0,preview=False,id=ID,role='assistant',done=True,input='Synthetic')
        self.assertEqual(dev.project('magic.poll',dict(offer,extra='ignored')),offer)
        self.assertEqual(dev.project('magic.poll',dict(offer,input='one\ntwo\ufe0f'))['input'],'one two ')
        self.assertEqual(dev.project('magic.poll',dict(offer,input='\u2067'))['input'],'[...]')
        self.assertRaises(ValueError,dev.project,'magic.poll',dict(offer,role='system'))
        self.assertTrue(dev.scoped('magic.ack.'+ID+'.'+ID))
        self.assertTrue(dev.scoped('magic.tune.'+ID+'.2.48.1'))
        for op in ('magic.tune.'+ID+'.2.49.1','magic.tune.'+ID+'.2.48.eval','magic.eval','magic.poll.more'):
            self.assertFalse(dev.scoped(op))

    def test_captions_only_on_explicit_poll(self):
        cap=dict(ok=True,id=ID,seq=1,done=False,input='😀'*1600)
        raw=dict(cap,screen='inbox',phase='idle',captions=True,other='untrusted')
        self.assertEqual(dev.project('caption.poll',raw),cap)
        self.assertEqual(dev.project('caption.poll',dict(ok=True)),dict(ok=True))
        self.assertEqual(dev.project('caption.ack.'+ID,raw),dict(ok=True))
        self.assertNotIn('caption.poll',dev.OPS)
        self.assertTrue(dev.project('inspect',raw)['captions'])
        self.assertNotIn('captions',dev.project('inspect',dict(raw,captions=1)))
        for op in ('inspect','frame'):
            self.assertFalse(dev.project(op,raw).keys() & cap.keys())
        self.assertNotIn('captions',dev.project('frame',raw))
        for field,bad in [('id',ID.upper()),('done',1),('seq',True),('seq',0),('seq',2147483648),
                          ('input','x'*1601),('input','a\nb'),('input','x\u200d')]:
            with self.assertRaises(ValueError):dev.project('caption.poll',dict(cap,**{field:bad}))
        for field in cap:
            with self.assertRaises(ValueError):dev.project('caption.poll',{k:v for k,v in cap.items() if k!=field})

    def test_separate_live_channel(self):
        result=dict(ok=True,id=ID,seq=2,input='Test response',done=True,role='live')
        self.assertEqual(dev.project('caption.live',result),result)
        self.assertRaises(ValueError,dev.project,'caption.poll',result)
        self.assertRaises(ValueError,dev.project,'caption.live',dict(result,role='user'))
        self.assertRaises(ValueError,dev.project,'caption.live',{k:v for k,v in result.items() if k!='role'})
        self.assertEqual(dev.project('caption.live.ack.'+ID,result),dict(ok=True))
        a=dev.ArrivalTimes()
        a.observe('caption.live',result)
        self.assertFalse(a.at)
        self.assertEqual(dev.project('inspect',dict(result,screen='inbox',phase='active',liveCaptions=True)),
                         dict(screen='inbox',phase='active',liveCaptions=True,actions=[],nodes=[]))
    def test_relative_arrivals(self):
        a=dev.ArrivalTimes()
        a.observe('inspect',{'devAttempt':1})
        a.observe('caption.poll',dict(id=ID,done=False,input='test'))
        first=a.at['firstPreviewMs']
        a.observe('caption.poll',dict(id=ID,done=False,input='next'))
        a.observe('caption.poll',dict(id=ID,done=True))
        a.observe('handoff.poll',dict(id=ID))
        a.observe('lab.poll',dict(id=ID))
        self.assertEqual(first,a.at['firstPreviewMs'])
        self.assertLessEqual(first,a.at['lastFinalMs'])
        self.assertLessEqual(a.at['lastFinalMs'],a.at['lastTaskMs'])
        self.assertNotIn('test',str(vars(a)))
        a.observe('caption.poll',dict(id='second',done=True))
        self.assertNotIn('firstPreviewMs',a.at)
        a.observe('inspect',{'devAttempt':2})
        self.assertEqual({},a.at)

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
        for field,labels in [('devRoute','muted headset speaker earpiece unknown focus-denied interrupted'),
                             ('devHandoff','idle pending accepted returned expired failed'),
                             ('devLive','idle attempt requested connecting listening speaking local pending returned failed blocked ended'),
                             ('devFault','live-model mic busy account live-start live-sdp live-event limit blocked timeout unknown none')]:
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

    def test_bulletin_and_step_fields_are_bounded_and_inspect_only(self):
        raw=dict(screen='inbox',phase='idle',bulletinText='untrusted')
        baseline=dev.project('inspect',raw)
        for flag in (False,True):
            fields=dict(devStep=0,devAttempt=2147483647,bulletin=flag)
            self.assertEqual(dev.project('inspect',dict(raw,**fields)),dict(baseline,**fields))
            self.assertFalse(set(dev.project('frame',dict(raw,**fields)))&fields.keys())
        for invalid in (-1,2147483648,1.0,None,'x',{},[]):
            self.assertEqual(dev.project('inspect',dict(raw,devStep=invalid,devAttempt=invalid,bulletin=invalid)),baseline)
        self.assertEqual(dev.project('inspect',dict(raw,devStep=True,devAttempt=False,bulletin=1)),baseline)

    def test_bulletin_canonical_printable_only(self):
        for text in ('בדיקה 🚀','ok','😀'*160):
            op=dev.bulletin_op(text.encode())
            self.assertEqual(op,'bulletin.'+text.encode().hex())
            self.assertTrue(dev.is_bulletin(op))
            self.assertEqual(dev.project(op,dict(ok=True,text='untrusted')),dict(ok=True))
            self.assertEqual(dev.project(op,dict(ok=True,error='untrusted')),dict(ok=False))
        for text in ('','   ','\u0301','a'*161,'😀'*161,'x\n','x\0','x\u200d','x\u202e','x\u2066','x\ufe0f','x\u034f','x\u2800'):
            self.assertIsNone(dev.bulletin_op(text.encode()))
            self.assertFalse(dev.is_bulletin('bulletin.'+text.encode().hex()))
        for suffix in ('FF','ff','4A','4','41\n','20','4142.stop','edb080'):
            self.assertFalse(dev.is_bulletin('bulletin.'+suffix))

    def test_extended_handoff_requires_the_negotiated_read(self):
        raw=dict(ok=True,id=ID,input='בדיקה 😀 '*199+'complete',screen='inbox',phase='idle',longHandoff=True)
        self.assertEqual(len(raw['input']),1600)
        self.assertTrue(dev.scoped('handoff.extended'))
        self.assertNotIn('longHandoff',dev.project('inspect',raw))
        raw['handoff']=True
        self.assertTrue(dev.project('inspect',raw)['longHandoff'])
        self.assertNotIn('input',dev.project('inspect',raw))
        with self.assertRaises(ValueError):dev.project('handoff.poll',raw)
        self.assertEqual(dev.project('handoff.extended',raw),dict(ok=True,id=ID,input=raw['input']))
        for bad in (raw['input']+'a','x\u200d','x\u202e','x\n',None):
            with self.assertRaises(ValueError):dev.project('handoff.extended',dict(raw,input=bad))
        a=dev.ArrivalTimes()
        a.observe('handoff.extended',raw)
        self.assertIn('lastTaskMs',a.at)
        self.assertNotIn(raw['input'],str(vars(a)))

    def test_only_handoff_poll_sees_explicit_bounded_request(self):
        raw=dict(ok=True,id=ID,input='😀'*400,screen='inbox',phase='idle',handoff=True,other='secret')
        self.assertEqual(dev.project('handoff.poll',raw),dict(ok=True,id=ID,input=raw['input']))
        self.assertNotIn('input',dev.project('inspect',raw))
        self.assertTrue(dev.project('inspect',raw)['handoff'])
        self.assertNotIn('handoff',dev.project('frame',raw))
        self.assertNotIn('handoff',dev.project('inspect',dict(raw,handoff=1)))
        for bad in ('',' ','a'*401,'x\n','x\u200d','x\u202e',1,[],None):
            with self.assertRaises(ValueError):dev.project('handoff.poll',dict(raw,input=bad))
        for bad in ('','41FF','41.','c0ff','41'*161,'0a'):
            self.assertFalse(dev.handoff_reply('respond.'+ID+'.'+bad))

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
        self.caption=dict(ok=True,id=ID,seq=1,done=False,input='preview')
        self.writer=SimpleNamespace(finish=lambda:asyncio.sleep(0))

    async def send(self,raw):
        if raw==b'ready':return
        seq,op=raw.decode().split(' ',1)
        self.calls.append(op)
        if op=='inspect':reply=dict(screen='inbox',phase='idle',lab=self.capable,bulletin=self.capable,handoff=self.capable,captions=self.capable,longHandoff=self.capable)
        elif op=='caption.poll':reply=self.caption
        elif op=='caption.ack.'+ID:reply=dict(ok=True)
        elif dev.is_bulletin(op):reply=dict(ok=True,text='untrusted')
        elif op=='handoff.poll':reply=dict(ok=True,id=ID,input='request')
        elif op=='handoff.extended':reply=dict(ok=True,id=ID,input='א'*600)
        elif dev.handoff_reply(op):reply=dict(ok=True,text='private')
        elif op=='lab.poll':reply=self.offer
        elif op==OP:reply=dict(ok=True)
        else:raise AssertionError('unexpected operation')
        self.replies.put_nowait(f'{seq} {json.dumps(reply)}'.encode())

    async def read(self):
        return await self.replies.get()


class LocalScope(unittest.IsolatedAsyncioTestCase):
    async def test_readout_needs_fresh_lease_and_own_advertisement(self):
        active=dict(session=ID,readoutRelay=True)
        offered=dict(readout=True)
        for replies,ok in (([dict(session=ID)],False),([active,dict(bulletin=True)],False),
                           ([active,offered,dict(error='busy')],False),
                           ([active,offered,dict(ok=True),dict(session='a'*16)],False),
                           ([active,offered,dict(ok=True),active],True)):
            with patch.object(dev,'request',AsyncMock(side_effect=replies)) as call:
                self.assertEqual(await dev.bulletin(Path('dir'),b'hi',readout=True),dict(ok=ok))
                self.assertEqual(len(replies),call.await_count)
                if len(replies)>2:
                    self.assertEqual(call.await_args_list[2].args[1],'readout.6869')
                    self.assertEqual(call.await_args_list[2].kwargs,dict(scope=ID))

    async def test_cli_bulletin_no_replay_or_echo(self):
        for answers,count in (([{}],1),([dict(session=ID),{}],2),
                              ([dict(session=ID),dict(bulletin=True),dict(error='busy')],3),
                              ([dict(session=ID),dict(bulletin=True),dict(ok=True),dict(session='a'*16)],4)):
            with patch.object(sys,'argv',['dev','dir','bulletin']),patch.object(sys,'stdin',SimpleNamespace(buffer=io.BytesIO(b'untrusted'))),\
                 patch.object(sys,'stdout',io.StringIO()) as output,patch.object(dev,'request',AsyncMock(side_effect=answers)) as call:
                self.assertEqual(await dev.main(),1)
                self.assertEqual(output.getvalue(),'{"ok":false}\n')
                self.assertEqual(call.await_count,count)
                if count>=3:self.assertEqual(call.await_args_list[2].kwargs,dict(scope=ID))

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
                self.assertTrue(status['captionRelay'])
                scope=status['session']
                async def call(op):
                    return await dev.request(root,op,scope=scope)
                self.assertIn('error',await dev.request(root,'lab.poll'))
                self.assertIn('error',await dev.request(root,'lab.poll',scope='f'*16 if scope!='f'*16 else '0'*16))
                await call('inspect')
                self.assertEqual(await call('lab.poll'),dict(error='unsupported'))
                notice='😀'.encode()*160
                op=dev.bulletin_op(notice)
                self.assertEqual(await call(op),dict(ok=False))
                self.assertEqual(await call('handoff.poll'),dict(error='unsupported'))
                self.assertTrue(status['longHandoffRelay'])
                self.assertEqual(await call('handoff.extended'),dict(error='unsupported'))
                self.assertEqual(await call('caption.poll'),dict(error='unsupported'))
                self.assertEqual(link.calls,['inspect'])
                link.capable=True
                self.assertEqual(await dev.bulletin(root,notice),dict(ok=True))
                self.assertEqual(await call(op),dict(ok=False))
                self.assertIn('error',await dev.request(root,op))
                self.assertEqual(link.calls.count(op),1)
                ack='caption.ack.'+ID
                self.assertIn('error',await dev.request(root,'caption.poll'))
                self.assertIn('error',await call(ack))
                self.assertEqual(await call('caption.poll'),link.caption)
                self.assertIn('error',await call(ack))
                link.caption.update(seq=2,done=True,input='final')
                self.assertEqual(await call('caption.poll'),link.caption)
                self.assertIn('error',await dev.request(root,ack))
                self.assertIn('error',await call('caption.ack.'+'f'*16))
                self.assertIn('error',await call('respond.'+ID+'.41'))
                self.assertEqual(await call(ack),dict(ok=True))
                self.assertIn('error',await call(ack))
                self.assertEqual(await call('caption.poll'),dict(ok=True))
                self.assertEqual(link.calls.count(ack),1)
                answer='respond.'+ID+'.'+notice.hex()
                self.assertIn('error',await dev.request(root,'handoff.poll'))
                self.assertIn('error',await call(answer))
                self.assertEqual(await call('handoff.poll'),dict(ok=True,id=ID,input='request'))
                self.assertIn('error',await dev.request(root,'handoff.extended'))
                self.assertEqual(await call('handoff.extended'),dict(ok=True,id=ID,input='א'*600))
                self.assertIn('error',await call(answer.replace(ID,'b'*16)))
                self.assertIn('error',await dev.request(root,answer))
                self.assertEqual(await call(answer),dict(ok=True))
                self.assertIn('error',await call(answer))
                self.assertEqual(await call('handoff.poll'),dict(ok=True))
                self.assertEqual(await call('handoff.extended'),dict(ok=True))
                self.assertEqual(link.calls.count(answer),1)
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
