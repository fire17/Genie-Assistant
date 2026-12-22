"""In-memory PCM fixtures over a temporary local relay. No pairing or playback."""
import asyncio, hashlib, io, json, sys, tempfile, unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch, AsyncMock
import device_dev as dev

ID='1'*16
SAMPLE=b'\x01\x00'*2400
PLAY='talk.play.'+ID


def header(data):
    return f'talk.begin {ID} {len(data)} {hashlib.sha256(data).hexdigest()}'


class Wire:
    def __init__(self):
        self.replies=asyncio.Queue()
        self.replies.put_nowait(b'genie/device-dev/1')
        self.writer=SimpleNamespace(write_all=self.write,finish=lambda:asyncio.sleep(0))
        self.view=dict(screen='inbox',phase='idle',labTalk=True,devTalk='idle')
        self.ops=[]
        self.blocks=[]
        self.denied=False
        self.play=dict(ok=True,unused='discard')

    async def read(self):
        return await self.replies.get()

    async def send(self,data):
        if data==b'ready':return
        self.seq,op=data.decode().split(' ',1)
        self.ops.append(op)
        if op=='inspect':self.respond(self.view)
        elif op.startswith('talk.begin '):
            if self.denied:return self.respond(dict(error='denied'))
            _,uid,size,self.digest=op.split()
            self.remaining=int(size)
            self.content=hashlib.sha256()
            self.replies.put_nowait((self.seq+' ready').encode())
        elif op=='talk.stop':self.respond(dict(ok=True))
        elif op.startswith('talk.play.'):self.respond(self.play)
        else:raise AssertionError(op)

    def respond(self,data):
        self.replies.put_nowait((self.seq+' '+json.dumps(data)).encode())

    async def write(self,block):
        self.blocks.append(len(block))
        self.content.update(block)
        self.remaining-=len(block)
        if not self.remaining:self.respond(dict(ok=self.content.hexdigest()==self.digest))


class TestTalk(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.phone=Wire()
        self.root=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict(sys.modules,wire=SimpleNamespace(Channel=lambda stream:self.phone)))
        conn=SimpleNamespace(accept_bi=lambda:asyncio.sleep(0))
        task=asyncio.create_task(dev.watch_connection(conn,self.root,lambda:True))
        async def stop():
            task.cancel()
            await asyncio.gather(task,return_exceptions=True)
        self.addAsyncCleanup(stop)
        async with asyncio.timeout(2):
            while not (state:=await dev.request(self.root,'status')).get('session'):
                await asyncio.sleep(.01)
        self.assertTrue(state.get('talkRelay'))
        self.scope=state['session']

    async def call(self,op,body=None):
        return await dev.request(self.root,op,body,scope=self.scope)

    async def test_stream_and_submit_once_no_content_or_audibility_claim(self):
        body=SAMPLE*120
        with patch.object(dev.secrets,'token_hex',return_value=ID):
            self.assertEqual(await dev.talk(self.root,body),dict(ok=True,submitted=True))
        self.assertEqual(self.phone.ops,['inspect',header(body),PLAY])
        self.assertEqual(sum(self.phone.blocks),576000)
        self.assertLessEqual(max(self.phone.blocks),131072)
        self.assertIn('error',await self.call(PLAY))
        self.assertEqual(self.phone.ops.count(PLAY),1)
        self.assertEqual(await dev.talk(self.root),dict(ok=True))
        self.assertEqual(self.phone.ops[-1],'talk.stop')

    async def test_exact_scoped_stage_and_revocation(self):
        op=header(SAMPLE)
        self.assertIn('error',await self.call(op,SAMPLE))
        await self.call('inspect')
        self.assertIn('error',await dev.request(self.root,op,SAMPLE))
        self.assertIn('error',await self.call(op,SAMPLE[::-1]))
        self.assertIn('error',await self.call(PLAY))
        self.assertEqual(self.phone.ops,['inspect'])
        self.assertTrue((await self.call(op,SAMPLE))['ok'])
        self.assertIn('error',await self.call(PLAY.replace(ID,'2'*16)))
        self.assertIn('error',await dev.request(self.root,PLAY))
        self.assertIn('error',await dev.request(self.root,PLAY,scope='3'*16 if self.scope!='3'*16 else '4'*16))
        self.phone.view['labTalk']=False
        await self.call('inspect')
        self.phone.view['labTalk']=True
        await self.call('inspect')
        self.assertIn('error',await self.call(PLAY))
        self.assertNotIn(PLAY,self.phone.ops)

    async def test_clip_review_cannot_follow_a_replaced_lease(self):
        other='a'*16 if self.scope!='a'*16 else 'b'*16
        for body in (None,SAMPLE):
            self.assertEqual(await dev.talk(self.root,body,expected_scope=other),dict(ok=False,error='stale'))
        self.assertEqual(self.phone.ops,[])
        self.assertEqual(await dev.talk(self.root,SAMPLE,expected_scope=self.scope),dict(ok=True,submitted=True))

    async def test_stop_forgets_stage(self):
        await self.call('inspect')
        self.assertTrue((await self.call(header(SAMPLE),SAMPLE))['ok'])
        self.assertTrue((await self.call('talk.stop'))['ok'])
        self.assertIn('error',await self.call(PLAY))
        self.assertNotIn(PLAY,self.phone.ops)

    async def test_disabled_legacy_and_bounds(self):
        for content in (b'',b'a'*4798,b'a'*4801,b'a'*576002):
            self.assertFalse((await dev.talk(self.root,content))['ok'])
            self.assertFalse(dev.scoped(header(content)))
        self.assertEqual(self.phone.ops,[])
        for flag in (False,1,None):
            self.phone.view['labTalk']=flag
            self.assertFalse((await dev.talk(self.root,SAMPLE))['ok'])
        self.phone.view.update(labTalk=True,devTalk='disabled')
        self.assertFalse((await dev.talk(self.root,SAMPLE))['ok'])
        self.assertEqual(self.phone.ops,['inspect']*4)
        with patch.object(dev,'request',AsyncMock(return_value=dict(session=ID))) as old:
            self.assertFalse((await dev.talk(self.root,SAMPLE))['ok'])
            old.assert_awaited_once_with(self.root,'status')

    async def test_no_replay_on_refusal_or_uncertain_play(self):
        self.phone.denied=True
        self.assertEqual(await dev.talk(self.root,SAMPLE),dict(ok=False,error='denied'))
        self.assertEqual(len(self.phone.ops),2)
        self.phone.denied=False
        self.phone.play=dict(error='timeout')
        with patch.object(dev.secrets,'token_hex',return_value=ID):
            self.assertEqual(await dev.talk(self.root,SAMPLE),dict(ok=False,error='timeout'))
        self.assertIn('error',await self.call(PLAY))
        self.assertEqual(self.phone.ops.count(PLAY),1)

    async def test_cli_stdin_only_and_redacted(self):
        for extra,status,want in [(['private'],1,dict(ok=False,error='invalid')),
                                  ([],0,dict(ok=True,submitted=True))]:
            with patch.object(sys,'argv',['dev',str(self.root),'talk',*extra]), \
                 patch.object(sys,'stdout',io.StringIO()) as out, \
                 patch.object(sys,'stdin',SimpleNamespace(buffer=io.BytesIO(SAMPLE))):
                self.assertEqual(await dev.main(),status)
                self.assertEqual(json.loads(out.getvalue()),want)
        self.assertEqual(len(self.phone.ops),3)

    def test_inspect_projection(self):
        raw=dict(self.phone.view,pcm='hidden')
        for name in ('idle','playing','played','stopped','failed','disabled'):
            data=dict(raw,devTalk=name)
            self.assertEqual(dev.project('inspect',data),dict(screen='inbox',phase='idle',actions=[],nodes=[],labTalk=True,devTalk=name))
            self.assertFalse({'labTalk','devTalk','pcm'} & dev.project('frame',data).keys())
        self.assertNotIn('devTalk',dev.project('inspect',dict(raw,devTalk='other')))
