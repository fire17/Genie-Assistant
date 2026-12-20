import asyncio
import base64
import json
import os
import struct
from unittest import TestCase, IsolatedAsyncioTestCase
from hierarchy import hierarchy
from wire import identity, public, frame, packet, MAX
from peer import gesture, Lab
from link import recommendation, voice
from report import suggestions
from launcher import PACKAGE, launcher_components, launch_args, white_band
from linkcheck import assistant_page, ensure_demo_inbox
from unittest.mock import Mock, patch

class ChatLauncher(TestCase):
    def test_legacy_and_unified_components(self):
        current=f'{PACKAGE}/.GenieChat'
        old=f'{PACKAGE}/{PACKAGE}.Genie'
        self.assertEqual(launcher_components(current), ['GenieChat'])
        self.assertEqual(launcher_components(old+'\n'+current), ['Genie','GenieChat'])
        self.assertIn(current,launch_args(True))
        self.assertIn(PACKAGE+'/.Genie',launch_args(False))

    def test_top_band_ignores_status_icons_and_lower_content(self):
        from PIL import Image
        im=Image.new('RGB',(540,1170),'#101521')
        im.paste('white',(0,450,540,500))
        im.paste('white',(420,8,511,34))
        self.assertFalse(white_band(im))
        im.paste('#fafafa',(0,2,540,7))
        self.assertTrue(white_band(im))

    def test_both_settings_paths(self):
        def page(*labels):
            return [{'content-desc':v,'enabled':'true'} for v in labels]
        details=page('Magic line','Genie Link','Set as assistant')
        for route in (['Settings'], ['אפשרויות','הגדרות ג׳יני']):
            screens=[page(v) for v in route]+[page('Genie Assistant','Genie Link'),details]
            with patch('linkcheck.choose') as tap,patch('linkcheck.view',side_effect=screens[1:]):
                self.assertEqual(assistant_page(screens[0]),details)
                self.assertEqual([c.args[1] for c in tap.call_args_list],route+['Genie Assistant'])

    def test_link_return_starts_from_demo_after_a_cold_launch(self):
        def screen(label):
            return [{'text':label,'enabled':'true','clickable':'true','bounds':'[10,10][40,40]'}]
        welcome,inbox=screen('Explore demo'),screen('אפשרויות')
        with patch('linkcheck.choose') as tap,patch('linkcheck.time.sleep'),patch('linkcheck.view',side_effect=[[],inbox]):
            self.assertEqual(ensure_demo_inbox(inbox),inbox)
            tap.assert_not_called()
            self.assertEqual(ensure_demo_inbox(welcome),inbox)
            tap.assert_called_once_with(welcome,'Explore demo')
        with patch('linkcheck.choose'),patch('linkcheck.time.sleep'),patch('linkcheck.view',return_value=welcome):
            with self.assertRaisesRegex(RuntimeError,'Expected demo inbox'):
                ensure_demo_inbox(welcome)

    def test_waits_for_controls_in_animated_settings(self):
        def row(text,clickable='true'):
            return {'text':text,'enabled':'true','clickable':clickable,'bounds':'[20,40][100,120]'}
        title=row('Settings','false')
        hub=[title,row('Genie AssistantSet up voice and the Magic line')]
        details=[row('Genie Assistant','false'),row('Magic lineHome only'),row('Genie LinkConnect')]
        with patch('linkcheck.tap') as tap,patch('linkcheck.time.sleep'),\
                patch('linkcheck.view',side_effect=[[title],hub,[details[0]],details]):
            self.assertEqual(assistant_page([row('Settings')]),details)
            self.assertEqual(tap.call_count,2)

    def test_inbox_menu_waits_for_stable_bounds_and_retries_only_settings(self):
        def row(label,y,clickable='true'):
            return {'text':label,'enabled':'true','clickable':clickable,'bounds':f'[20,{y}][100,{y+40}]'}
        for more,settings in [('אפשרויות','הגדרות ג׳יני'),('More options','Settings')]:
            inbox=[row(more,40)]
            moving=inbox+[row(settings,180)]
            menu=inbox+[row(settings,360)]
            hub=[row('Settings',40,'false'),row('Genie Assistant',240)]
            details=[row('Magic line',200),row('Quick actions',400)]
            # A stale tree, then a settled menu. The first navigation tap is
            # swallowed and the same menu remains visible on two more reads.
            with patch('linkcheck.tap') as tap,patch('linkcheck.time.sleep'),\
                    patch('linkcheck.view',side_effect=[moving,menu,menu,menu,menu,hub,details]):
                self.assertEqual(assistant_page(inbox),details)
                self.assertEqual([c.args for c in tap.call_args_list],
                                 [(60,60),(60,380),(60,380),(60,260)])

    def test_emulator_crash_does_not_blame_unreached_screens(self):
        partial=dict(installed=True,unifiedLauncher=True,proofStage='directOverlay',proofError='TimeoutError')
        self.assertIn('onboarding',' '.join(suggestions(partial)))
        note=' '.join(suggestions(partial,emulator_crash=True))
        self.assertIn('SIGSEGV',note)
        self.assertNotIn('onboarding',note)

    def test_stuck_settings_menu_is_still_a_failed_proof(self):
        menu=[{'text':label,'enabled':'true','clickable':'true','bounds':box}
              for label,box in [('אפשרויות','[10,10][40,40]'),('הגדרות ג׳יני','[10,130][110,170]')]]
        with patch('linkcheck.tap') as tap,patch('linkcheck.time.sleep'),patch('linkcheck.view',return_value=menu):
            with self.assertRaisesRegex(RuntimeError,'Assistant controls missing'):
                assistant_page(menu)
            self.assertEqual([c.args for c in tap.call_args_list],[(60,150),(60,150)])

    def test_chat_navigation_failure_is_not_diagnosed_as_audio_or_pairing(self):
        note=' '.join(suggestions(dict(installed=True,unifiedLauncher=True,assistantSelected=True,
            homePreserved=True,magicLineY=976,guestAudioLoop=True,assistActivated=True,duplexFrames=15,
            activeLine=True,proofStage='chatSettings',proofError='RuntimeError')))
        self.assertIn('inbox menu',note)
        self.assertNotIn('PCM',note)
        self.assertNotIn('Iroh',note)

    @patch.dict(os.environ,{'GENIE_GUEST_TEST':'1'})
    @patch('hierarchy.time.sleep')
    def test_guest_returns_to_moving_app_during_settings_dump(self,delay):
        app=[{'text':'Settings','package':PACKAGE},{'text':'Genie Assistant','package':PACKAGE}]
        payload=base64.b64encode(json.dumps(app).encode()).decode()
        shell=Mock(side_effect=['INSTRUMENTATION_CODE: 0','','ERROR: could not get idle state.','','',
                                'INSTRUMENTATION_RESULT: layout='+payload])
        self.assertEqual(hierarchy(shell,'picker.xml'),app)
        self.assertEqual([c.args[0] for c in shell.call_args_list],['am','rm','uiautomator','cat','rm','am'])
        delay.assert_called_once_with(1)

    @patch.dict(os.environ,{'GENIE_GUEST_TEST':'0'})
    @patch('hierarchy.time.sleep')
    def test_empty_windows_still_fail_without_guest_controls(self,delay):
        shell=Mock(return_value='')
        with self.assertRaisesRegex(RuntimeError,'hierarchy unavailable'):
            hierarchy(shell,'picker.xml')
        self.assertFalse(any(c.args[0]=='am' for c in shell.call_args_list))
        self.assertEqual(delay.call_count,3)

    @patch.dict(os.environ,{'GENIE_GUEST_TEST':'1'})
    def test_guest_reads_live_app_then_android_picker(self):
        app=[{'text':'Settings','package':PACKAGE},{'text':'Genie Assistant','package':PACKAGE}]
        payload=base64.b64encode(json.dumps(app).encode()).decode()
        shell=Mock(return_value='INSTRUMENTATION_RESULT: layout='+payload+'\nINSTRUMENTATION_CODE: 0')
        self.assertEqual(hierarchy(shell,'picker.xml'),app)
        shell.assert_called_once_with('am','instrument','-w','-r','io.akeyo.genie.lab/.Layout')
        shell.side_effect=['INSTRUMENTATION_CODE: 0','','',
                           '<hierarchy><node package="com.android.settings" text="Genie Chat"/></hierarchy>','']
        self.assertEqual(hierarchy(shell,'picker.xml')[0].get('package'),'com.android.settings')

class Protocol(TestCase):
    def test_each_run_has_a_different_server(self):
        a=identity('00'*32,'x','100')
        self.assertNotEqual(public(a),public(identity('00'*32,'x','101')))
        self.assertNotEqual(public(a),public(identity('00'*32,'y','100')))
    def test_coordinates_are_normalized_and_bounded(self):
        self.assertEqual(gesture(b'X'+struct.pack('>5H',2,3,4,5,6)),['swipe','2','3','4','5','6'])
        for body in [b'shell',b'X',b'H\n',b'X'+struct.pack('>5H',540,0,0,0,1),b'X'+struct.pack('>5H',1,0,0,0,2000)]:
            with self.assertRaises(ValueError):gesture(body)
    def test_panel_proposals(self):
        warnings=str(suggestions(dict(installed=True,nativePanels=False,nativeDrag=False,visualParity=False,
            visual=dict(chat=dict(mean=12,fractionOver32=.09),timer=dict(mean=1,fractionOver32=.01)))))
        self.assertIn('chat-reference.png',warnings)
        self.assertNotIn('timer-reference.png',warnings)
        self.assertIn('swipe',warnings)
        self.assertIn('binding',warnings)
    def test_automatic_proposals(self):
        self.assertIn('KVM',suggestions({})[0])
        self.assertIn('WebView',str(suggestions(dict(installed=True))))
        self.assertIn('PCM',str(suggestions(dict(installed=True))))
    def test_overlay_regression_hints(self):
        note=' '.join(suggestions(dict(installed=True,assistantOverlay=False,bottomStable=False,sameViewport=False)))
        for text in ('windowless','navigation area','display insets'):
            self.assertIn(text,note)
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

    async def test_early_speech_waits_for_ready_and_reply_audio_survives(self):
        incoming=asyncio.Queue()
        service=asyncio.Queue()
        written=[]
        delivered=[]
        class Server:
            def __aiter__(self):return self
            async def __anext__(self):return await service.get()
            async def send(self,data):written.append(data)
            async def close(self):pass
        class Owner:
            async def read(self):return await incoming.get()
            async def send(self,data):delivered.append(data)
        async def connect(*args,**kwargs):return Server()
        with patch('link.websockets.connect',connect):
            task=asyncio.create_task(voice(Owner()))
            try:
                await incoming.put(b'B')
                await incoming.put(b'U\x01\x00')
                await asyncio.sleep(.04)
                self.assertFalse(written)
                await service.put('{"type":"ready"}')
                await service.put(b'\x20\x10')
                await asyncio.sleep(.04)
                self.assertEqual(written,[b'\x01\x00'])
                self.assertEqual(delivered,[b'J{"type":"ready"}',b'A\x20\x10'])
            finally:
                task.cancel()
                await asyncio.gather(task,return_exceptions=True)

class Screen(TestCase):
    def test_delta_first_idle_and_strip(self):
        from peer import delta
        from PIL import Image
        import io
        screen=Image.new('RGB',(432,936))
        self.assertEqual(delta(screen,None)[:5],b'D\0\0\0\0')
        self.assertIsNone(delta(screen,screen))
        active=screen.copy()
        active.paste((0,244,155),(0,760,432,785))
        result=delta(active,screen)
        self.assertEqual(struct.unpack('>HH',result[1:5]),(0,760))
        self.assertEqual(Image.open(io.BytesIO(result[5:])).size,(432,32))
