"""Run before accepting a peer. Only synthetic evidence can be published."""
import hashlib, json, math, re, socket, struct, subprocess, time
from pathlib import Path
from proof_capture import capture_png
from PIL import Image,ImageChops,ImageStat
from launcher import LAUNCH, launch_args
from dock import inbox_ready, search_dock
from magic_line import luminous, wave_at
from jump import reveal_jump, history_delta

def adb(*args):
    return subprocess.check_output(['adb','shell',*args], text=True).strip()

pkg='io.akeyo.genie.qa'
img=Image.open('proof/home.png').convert('RGB')
w,h=img.size
def line_near(image,center):
    # Look closest to the measured center first, allowing for the glow and
    # subpixel rounding between WebView coordinates and screen pixels.
    y=round(center)
    rows=range(max(0,y-6),min(image.height,y+7))
    return next((i for i in sorted(rows,key=lambda i:abs(i-center)) if luminous(i,image)),None)

role=adb('settings','get','secure','assistant')
service=adb('settings','get','secure','voice_interaction_service')
home=adb('cmd','package','resolve-activity','--brief','-a','android.intent.action.MAIN','-c','android.intent.category.HOME')
report=dict(api=adb('getprop','ro.build.version.sdk'),package=pkg,
    apkSha256=hashlib.sha256(Path('build/Genie.apk').read_bytes()).hexdigest(),
    installed=adb('pm','path',pkg).startswith('package:'),assistant=role,
    voiceService=service,assistantSelected=role.startswith(pkg+'/') and service.startswith(pkg+'/'),homePreserved=bool(home) and home==Path('proof/original-home').read_text() and pkg+'/' not in home)
report.update(json.loads(LAUNCH.read_text()))
unified=report['unifiedLauncher']
if unified:
    report['chatFirst']=Path('proof/assistant-settings.png').exists()
else:
    report['magicLineY']=next((y for y in range(int(.74*h),int(.88*h)) if luminous(y,img)),None)
def receive(sock):
    def take(length):
        body=bytearray()
        while len(body)<length:
            part=sock.recv(length-len(body))
            if not part:raise EOFError(f'port closed after {len(body)}/{length} bytes')
            body.extend(part)
        return bytes(body)
    n=struct.unpack('>I',take(4))[0]
    assert 0<n<=196608
    return take(n)

def send(sock,body):
    sock.sendall(struct.pack('>I',len(body))+body)

def start_test_timer(sock,action_id):
    # Dismissing a timer card leaves its countdown running. Keep it beyond the
    # 30-minute job timeout so it cannot ring over later inbox or dock checks.
    args=dict(kind='timer',seconds=45*60,text='Start a 45 minute timer')
    send(sock,b'J'+json.dumps(dict(type='phone_action',id=action_id,args=args)).encode())

def wait_for(sock,tag):
    for _ in range(12):
        reply=receive(sock)
        if reply[:1]==tag:return reply[1:]
    raise ValueError('Missing response')

def viewport(s):
    send(s,b'Q')
    for _ in range(12):
        event=json.loads(wait_for(s,b'T'))
        if event.get('type')=='health':
            return dict(event['viewport'],hasPanels=isinstance(event.get('panels'),dict),panels=event.get('panels',{}),drawn=event.get('drawn',0),active=event.get('open'))
    raise ValueError('Missing viewport')

def settled(s,kind,keyboard=None,ready=lambda state:True):
    def rendered(view):
        return inbox_ready(view) if kind == 'contacts' else view['panels'].get(kind)
    deadline=time.monotonic()+10
    while time.monotonic()<deadline:
        state=viewport(s)
        if (rendered(state) and ready(state) and (keyboard is None or keyboard==state['typing'])
                and (kind!='history' or abs(state['history'][0])<=1)):
            time.sleep(.35)
            other=viewport(s)
            if all(state.get(k)==other.get(k) for k in ('avatar','history','input','line','typing')) and rendered(other) and ready(other):
                return other
        time.sleep(.18)
    return state

def dismissed_panels(s, timeout=5):
    # The guest may still present a closing frame. Sample until two consecutive
    # frames agree, without a second tap or assuming a missing report is success.
    start=time.monotonic()
    clear=False
    while time.monotonic()-start<timeout:
        view=viewport(s)
        panels=view.get('panels') or {}
        if view['hasPanels'] and not panels.get('card') and not panels.get('widget') and not panels.get('wheels'):
            if clear:
                return True
            clear=True
        else:
            clear=False
        time.sleep(.18)
    return False

def tap_box(view,key):
    x,y,width,height=view[key]
    tap(round(w*(x+width/2)/view['width']), round(h*(y+height/2)/view['height']))

def capture(name):
    return capture_png(Path('proof/'+name+'.png'))

def capture_thread(name,view):
    # The software emulator may present the previous WebView frame even after
    # layout has settled. Require visible wave pixels just above the composer.
    y=round((view['line'][1]+view['line'][3]/2)*h/view['height'])
    for _ in range(12):
        time.sleep(.4)
        image=capture(name)
        if wave_at(image,y):
            return True
    return False

def painter(s,reference):
    send(s,b'R' if reference else b'N')
    deadline=time.monotonic()+8
    while time.monotonic()<deadline:
        if viewport(s)['panels'].get('referenceFrame')==(1 if reference else -1):
            time.sleep(.4)
            return
        time.sleep(.15)
    raise TimeoutError('Missing renderer frame')

def capture_dock(name,requested):
    # opalShine reverses every 8 s (src/chat/widget.css). The two painters
    # are captured sequentially. Straddle its ease-in-out turnaround rather
    # than comparing a moving highlight with a later, different position.
    # Use one fixed sampling time, no retries or changes to comparison bounds.
    time.sleep(max(0,requested+7.6-time.monotonic()))
    report.setdefault('dockSampleMs',{})[name]=round(1000*(time.monotonic()-requested))
    return capture(name)

def compare(s,name,bounds):
    # Both captures use the same APK, data, orientation, font, layout, IME and
    # device. Limit the comparison to the panel, excluding the moving line.
    first=Image.open('proof/'+name+'.png').convert('RGB').crop(bounds)
    try:
        painter(s,True)
        ref=capture(name+'-reference').crop(bounds)
    finally:
        painter(s,False)
    compare_pixels(name,first,ref,bounds)
    if name in ('chat','typing'):
        state=report[name]
        y=state['record'][1]
        end=y+state['record'][3]
        crop=(0,round(y*h/state['height']),w,round(end*h/state['height']))
        # Use the existing synthetic captures. Verify the tray separately
        # without including the animated strip or any real user input.
        with Image.open('proof/'+name+'.png') as real,Image.open('proof/'+name+'-reference.png') as source:
            compare_pixels(name+'Tray',real.crop(crop).convert('RGB'),source.crop(crop).convert('RGB'),crop)

def compare_pixels(name,first,ref,bounds):
    diff=ImageChops.difference(first,ref)
    hist=diff.convert('L').histogram()
    mean=sum(ImageStat.Stat(diff).mean)/3
    changed=sum(hist[33:])/sum(hist)
    pixels=report.setdefault('visual',{})
    pixels[name]=dict(mean=round(mean,4),fractionOver32=round(changed,5),
                      exact=not bool(diff.getbbox()),bounds=bounds)
    print('Panel comparison',name,pixels[name],flush=True)

def same_home(before,after):
    # Unchanged launcher icons above the line. Ignore status and navigation bars.
    delta=ImageChops.difference(before,after).crop((10,int(h*.14),w-10,int(h*.60)))
    return max(ImageStat.Stat(delta).mean)<9

def navigation_delta(home,screen):
    strip=(0,h-int(h*.03),w,h)
    return round(max(ImageStat.Stat(ImageChops.difference(home,screen).crop(strip)).mean),2)

def frame(title):
    # Compare actual WMS frames so a bright animated wave peak cannot skew the measurement.
    windows=adb('dumpsys','window','windows')
    for block in re.split(r'(?m)^\s*Window #\d+ ',windows):
        if title not in block.split('\n',1)[0]:continue
        match=re.search(r'\b(?:mFrame|frame)=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]',block)
        if match:return list(map(int,match.groups()))
    return None

def anchor_y(view):
    return round((view['line'][1]+view['line'][3]/2)*h/view['height'],2)

def check_return(label,center):
    # Inspect both ends, where the waves meet the horizontal baseline.
    # Use actual composited pixels as well as Android window positions.
    samples=[]
    start=time.monotonic()
    while len(samples)<5 or time.monotonic()-start<1.1:
        screen=capture('returned')
        lit=any(sum(screen.getpixel((4,y)))>400 and sum(screen.getpixel((w-5,y)))>400
                for y in range(center-3,center+4))
        samples.append([round(1000*(time.monotonic()-start)),lit])
        time.sleep(.03)
    report[label+'Samples']=samples
    return all(v for _,v in samples) and frame('Genie magic line')==report['restFrame']

def press_home(sock,label,center,before):
    # Exercise the real OS Home key, even when the launcher is already
    # foreground underneath the overlay. No command goes to the UI bridge.
    start=time.monotonic()
    adb('input','keyevent','KEYCODE_HOME')
    wait_for(sock,b'E')
    report[label+'StoppedMs']=round(1000*(time.monotonic()-start))
    time.sleep(.65)
    windows=adb('dumpsys','window','windows')
    clear=all(title not in windows for title in ('Genie assistant voice','Genie direct voice','Genie panels'))
    screen=capture(label)
    report[label]=bool(clear and same_home(before,screen)
        and 'mInputShown=true' not in adb('dumpsys','input_method')
        and check_return(label,center))
    print('Home return',label,report[label],flush=True)

def tap(x,y):
    adb('input','tap',str(x),str(y))

stage='guestAudio'
try:
    with socket.create_connection(('127.0.0.1',37111),timeout=8) as s:
        send(s,b'L')
        send(s,b'Q')
        report['idle']=json.loads(wait_for(s,b'T'))['open'] is False
        pcm=b''.join(struct.pack('<h',round(7000*math.sin(2*math.pi*650*i/24000))) for i in range(480))
        t=time.monotonic()
        send(s,b'P'+pcm)
        report['guestAudioLoop']=wait_for(s,b'S')==pcm
        report['guestLoopMs']=round(1000*(time.monotonic()-t))
        s.settimeout(16)
        send(s,b'V')
        native=report['nativeAudio']=json.loads(wait_for(s,b'T'))
        report['nativeRender']=native.get('render') is True
        report['nativeDuplex']=native.get('type')=='native_audio' and all(
            native.get(key) for key in ('capture','playback','cut'))
        stage='launcher'
        # Invoke from the ordinary launcher, with the Genie activity in the background.
        adb('input','keyevent','KEYCODE_HOME')
        time.sleep(2)
        # The launcher can initially land on the new shortcut's page. Home
        # from a live overlay intentionally returns to the primary page.
        # Save placement evidence, then use that primary page as the baseline.
        capture('pinned')
        adb('input','keyevent','KEYCODE_HOME')
        time.sleep(1.6)
        before=capture('launcher')
        y=next((i for i in range(int(h*.72),int(h*.9)) if luminous(i,before)),None)
        report['launcherLineY']=y
        report['restFrame']=frame('Genie magic line')
        center=report['restCenter']=round((report['restFrame'][1]+report['restFrame'][3])/2)
        if y:tap(w//2,y)
        else:adb('input','keyevent','KEYCODE_ASSIST')
        s.settimeout(15)
        wait_for(s,b'B')
        report['assistActivated']=True
        stage='duplex'
        send(s,b'J{"type":"ready"}')
        for _ in range(15):
            send(s,b'M'+pcm)
            assert wait_for(s,b'U')==pcm
            send(s,b'A'+pcm)
            assert wait_for(s,b'S')==pcm
            time.sleep(.015)
        report['duplexFrames']=15
        send(s,b'Q')
        health=json.loads(wait_for(s,b'T'))
        report['activeLine']=health['open']
        report['assistantAnchor']=anchor_y(health['viewport'])
        report['mountedDuringCall']=frame('Genie magic line')==report['restFrame']
        report['levels']=[health['user'],health['ai']]
        listening=capture('listening')
        report['launcherVisible']=same_home(before,listening)
        report['assistantFrame']=frame('Genie assistant voice')
        report['assistantNavDelta']=navigation_delta(before,listening)
        report['assistantOverlay']='Genie assistant voice' in adb('dumpsys','window','windows')
        stage='timer'
        timer_requested=time.monotonic()
        start_test_timer(s,'fixture')
        time.sleep(1.4)
        ready=settled(s,'card')
        report['slideFrames']=ready['drawn']-health.get('drawn',0)
        report['independentLine']=report['slideFrames']>1
        widget=capture_dock('timer',timer_requested)
        report['nativeCard']=viewport(s)['panels']
        compare(s,'timer',(30,int(h*.855),w-30,int(h*.948)))
        report['widgetFrame']=frame('Genie panels')
        report['widgetOverHome']=same_home(before,widget) and max(ImageStat.Stat(
            ImageChops.difference(listening,widget).crop((40,int(h*.87),w-40,int(h*.95)))).mean)>15
        # Drag from the active native time button, not the empty grip.
        adb('input','swipe',str(w//2),str(round(h*.91)),str(w//2),str(round(h*.44)),'505')
        wide=settled(s,'widget')['panels']
        report['nativeExpanded']=wide
        if wide.get('widget'):
            capture('expanded')
            compare(s,'expanded',(16,int(h*.22),w-16,int(h*.75)))
            adb('input','keyevent','4')
            time.sleep(.7)
        compact=settled(s,'card')['panels']
        report['nativeDrag']=bool(wide.get('widget') and wide.get('buttons') and compact.get('card'))
        tap(w//2,h//3)
        time.sleep(.7)
        # A nested tap on the actual digits opens the editor. Check that a
        # neighboring digit on the native wheel updates the visible selection.
        deadline=time.monotonic()+5
        while viewport(s)['panels'].get('card') and time.monotonic()<deadline:
            time.sleep(.18)
        stage='alarm'
        alarm_requested=time.monotonic()
        send(s,b'J{"type":"phone_action","id":"dial","args":{"kind":"alarm","time":"07:30","text":"Set an alarm for 7:30"}}')
        report['nativeWheel']=False
        def visible(box):
            return box and min(box[2:])>0
        alarm=settled(s,'card',ready=lambda state:visible(state.get('clockFace')))
        capture_dock('alarm-compact',alarm_requested)
        compare(s,'alarm-compact',(30,int(h*.865),w-30,int(h*.955)))
        print('Alarm digit target',alarm.get('clockFace'),alarm['panels'],flush=True)
        if visible(alarm.get('clockFace')):
            tap_box(alarm,'clockFace')
            editor=settled(s,'widget',ready=lambda state:state['panels'].get('wheels')==2 and visible(state.get('wheel')))
            print('Alarm editor',editor.get('wheel'),editor['panels'],flush=True)
            capture('alarm-open')
            if editor['panels'].get('wheels')==2 and visible(editor.get('wheel')):
                dial_x,dial_y,dx,dy=editor['wheel']
                scale=w/editor['width']
                before_dial=capture('alarm')
                compare(s,'alarm',(16,int(h*.18),w-16,int(h*.82)))
                tap(round((dial_x+.5*dx)*scale),round((dial_y+.83*dy)*scale))
                time.sleep(.75)
                changed=settled(s,'widget')
                region=tuple(round(n*scale) for n in (dial_x,dial_y+.3*dy,dial_x+dx,dial_y+.7*dy))
                difference=ImageChops.difference(before_dial,capture('alarm-step')).crop(region)
                report['dialChange']=round(sum(ImageStat.Stat(difference).mean)/3,3)
                report['nativeWheel']=changed['panels'].get('wheels')==2 and report['dialChange']>1
            tap(w//2,int(h*.09))
            since_tap=time.monotonic()
            report['outsideDismissed']=dismissed_panels(s)
            report['alarmDismissMs']=round(1000*(time.monotonic()-since_tap))
            if not report['outsideDismissed']:raise AssertionError('Expanded alarm survived outside tap')
        time.sleep(.7)
        # Synthetic account, before accepting a peer. Check the actual IME and
        # window frame separately from the CSS geometry inside the renderer.
        stage='chatKeyboard'
        adb('settings','put','secure','show_ime_with_hard_keyboard','1')
        send(s,b'J{"type":"open_messages"}')
        time.sleep(1.2)
        settled(s,'contacts')
        capture('inbox')
        report['chatFrame']=frame('Genie panels')
        report['edgeToEdge']=report['chatFrame']==report['widgetFrame']==[0,0,w,h]
        compare(s,'inbox',(0,65,w,int(h*.77)))
        inbox=viewport(s)
        report['nativeInbox']=inbox['panels']
        report['dragList']=inbox.get('dragList')
        inbox_targets=inbox_ready(inbox) and (bool(report['dragList']) or inbox['panels'].get('scrolls',0)>0)
        stage='inboxKeyboard'
        tap_box(inbox,'search')
        report['dockTransition']={'open':{},'close':{}}
        searching=search_dock(lambda:viewport(s),True,report['dockTransition']['open'])
        line=searching['line']
        report['inboxLineGap']=round(line[1]+line[3]/2-sum(searching['inbox'][1::2]),1)
        scale=searching['inbox'][2]/390
        # Older APKs reported the list edge but not the keyboard's top.
        edge=searching.get('keyboardEdge')
        if edge is not None:
            report['waveClearance']=round(edge-line[1]-line[3]/2,1)
        clear=(abs(report['inboxLineGap'])<=2 if edge is None else
               abs(report['inboxLineGap']-21*scale)<=2 and abs(report['waveClearance']-32*scale)<=2)
        report['searchState']={'typing':searching['typing'],'dock':searching['dock'],
            'nativeDock':searching['panels'].get('dock'),'inbox':searching['inbox'],
            'line':line,'viewportWidth':searching['width'],'clear':clear,
            'systemIme':'mInputShown=true' in adb('dumpsys','input_method')}
        report['inboxKeyboard']=bool(searching['typing'] and not searching['dock'][2]
            and not searching['panels'].get('dock') and clear and report['searchState']['systemIme'])
        if not report['inboxKeyboard']:raise AssertionError('Search keyboard did not replace the dock at the Magic Line')
        capture('inbox-search')
        adb('input','keyevent','KEYCODE_BACK')
        inbox=search_dock(lambda:viewport(s),False,report['dockTransition']['close'])
        ime_still_open='mInputShown=true' in adb('dumpsys','input_method')
        report['dockAfterSearch']=bool(not ime_still_open and not inbox['typing'] and inbox['dock'][2] and inbox['panels'].get('dock'))
        if not report['dockAfterSearch']:
            report['searchDismissal']={'systemIme':ime_still_open,
                'typing':inbox['typing'],'dock':inbox['dock'],'line':inbox['line']}
            raise AssertionError('Dock did not return after search')
        stage='chatKeyboard'
        tap_box(inbox,'row')
        time.sleep(.85)
        normal=report['chat']=settled(s,'history',False)
        if unified:
            # On the unified launcher home.png is the initial demo inbox.
            # Test its actual pixels at the empty chat anchor, independently
            # of the launcher overlay and of the search keyboard.
            report['inboxAnchor']=anchor_y(inbox)
            report['chatAnchor']=anchor_y(normal)
            report['magicLineY']=line_near(img,report['chatAnchor'])
            report['dockLineDrift']=round(abs(report['inboxAnchor']-report['chatAnchor']),2)
            if report['dockLineDrift']>2:
                raise AssertionError('Magic Line moved between the dock and empty chat')
        report['chatPainted']=capture_thread('chat',normal)
        compare(s,'chat',(0,65,w,round((normal['line'][1]-12)*h/normal['height'])))
        tap_box(normal,'input')
        time.sleep(1.6)
        typing=report['typing']=settled(s,'history',True)
        report['typingPainted']=capture_thread('typing',typing)
        # Android can disable animation altogether. Report actual direct
        # updates separately from correctness of the settled positions.
        report['imeMotion']={'directUpdates':typing['panels'].get('imeMoves',0)-normal['panels'].get('imeMoves',0),
                             'peakMoveUs':typing['panels'].get('imePeakUs',0)}
        report['nativePanels']=bool(report['nativeCard'].get('card') and report['nativeCard'].get('buttons',0)>0
            and inbox_targets
            and normal['panels'].get('history') and typing['panels'].get('draft') and typing['panels'].get('inputs',0)>0)
        compare(s,'typing',(0,65,w,round((typing['line'][1]-12)*h/typing['height'])))
        report['visualParity']=all(x['mean']<=8 and x['fractionOver32']<=.08 for x in report['visual'].values())
        report['imeShown']='mInputShown=true' in adb('dumpsys','input_method')
        report['stableControls']=(typing['typing'] and typing['avatar']==normal['avatar']
            and typing['record'][2:]==normal['record'][2:] and typing['record'][2]==typing['record'][3]
            and normal['record'][1]-typing['record'][1]>70
            and abs((normal['history'][3]-typing['history'][3])-(normal['record'][1]-typing['record'][1]))<=2
            and abs((normal['line'][1]-typing['line'][1])-(normal['record'][1]-typing['record'][1]))<=2)
        # Earlier builds did not have a native jump layer. Preserve the lab's
        # ability to replay those packages when comparing old UI releases.
        version=re.search(r'versionCode=(\d+)',adb('dumpsys','package',pkg))
        if not version:raise AssertionError('Cannot identify the package under test')
        if int(version[1])>=145:
            stage='jumpToLatest'
            top=round(typing['history'][1]*h/typing['height'])
            bottom=round(sum(typing['history'][1::2])*h/typing['height'])
            latest_image=Image.open('proof/typing.png').convert('RGB')
            if typing['panels'].get('returnJump'):raise AssertionError('Jump visible at bottom')
            result=report['jumpToLatest']={}
            reveal_jump(latest_image,top,bottom,adb,lambda:settled(s,'returnJump',True),capture,result)
            tap(*result['center'])
            latest=settled(s,'history',True,lambda v:not v['panels'].get('returnJump'))
            result['returned']=history_delta(latest_image,capture('jump-return'),top,bottom)
            result['keptKeyboard']=latest['typing'] and 'mInputShown=true' in adb('dumpsys','input_method')
            if (not result['keptKeyboard'] or not latest['panels'].get('history') or
                latest['panels'].get('returnJump') or result['scrolled']<=8 or result['returned']>8):
                raise AssertionError(f'Jump did not restore the latest messages and keyboard {result}')
        # Pre-pair demo thread only. The record and send controls occupy
        # the same slot. Type again without tapping or selecting the editor.
        stage='typingAfterSend'
        adb('input','text','x')
        ready=settled(s,'send',True)
        if not ready['panels'].get('send'):raise AssertionError('Demo Send did not appear')
        tap_box(typing,'record')
        empty=settled(s,'draft',True,lambda v:v['record'][2]>0 and not v['panels'].get('send'))
        if not empty['typing'] or not empty['record'][2]:raise AssertionError('Send did not clear the draft with the keyboard open')
        # A wrapped draft needs to shrink back to one line without losing
        # the live input connection or leaving the next caret scrolled offscreen.
        adb('input','text','y'*48)
        second=settled(s,'send',True,lambda v:v['input'][3]>empty['input'][3])
        if not second['panels'].get('send') or second['input'][3]<=empty['input'][3]:
            raise AssertionError('Could not type a wrapped draft after Send')
        tap_box(typing,'record')
        reset=settled(s,'draft',True,lambda v:v['record'][2]>0 and not v['panels'].get('send'))
        if not reset['typing'] or not reset['record'][2] or reset['input']!=empty['input']:
            raise AssertionError('Wrapped draft did not return to the empty composer bounds')
        adb('input','text','z')
        third=settled(s,'send',True)
        report['typingAfterSend']=bool(third['typing'] and third['panels'].get('send') and
            'mInputShown=true' in adb('dumpsys','input_method'))
        if not report['typingAfterSend']:raise AssertionError('Typing after Send required refocusing the editor')
        adb('input','keyevent','KEYCODE_DEL')
        cleared=settled(s,'draft',True,lambda v:v['record'][2]>0)
        if not cleared['record'][2]:raise AssertionError('A previous draft resurfaced after Send')
        stage='chatKeyboard'
        if report['imeShown'] or typing['typing']:adb('input','keyevent','KEYCODE_BACK')
        time.sleep(.9)
        report['restored']=settled(s,'history',False)['record']==normal['record']
        tap_box(normal,'input')
        report['homeFromKeyboard']=settled(s,'history',True)['typing']
        press_home(s,'homeChat',center,before)
        # Confirm the normal Back path after Home by opening a fresh
        # conversation. Do not tap until WindowManager has resized the
        # immersive panel back to its original band on the guest.
        tap(w//2,center)
        wait_for(s,b'B')
        send(s,b'J{"type":"ready"}')
        send(s,b'J{"type":"open_messages"}')
        inbox=settled(s,'contacts')
        tap_box(inbox,'row')
        settled(s,'history',False)
        adb('input','keyevent','KEYCODE_BACK')
        deadline=time.monotonic()+8
        while frame('Genie assistant voice')!=report['assistantFrame']:
            if time.monotonic()>=deadline:raise TimeoutError('Back did not restore the call band')
            time.sleep(.15)
        time.sleep(.45)
        tap(w//2,center)
        wait_for(s,b'E')
        report['assistantReturn']=check_return('assistant',center)
        # Choose the direct route through the same controls as the owner.
        stage='directOverlay'
        from linkcheck import settings,choose,view,assistant_page,back_to
        choose(settings(),'Magic line')
        choose(view(),'Direct overlay')
        choose(view(),'Done')
        adb('input','keyevent','KEYCODE_HOME')
        time.sleep(2)
        tap(w//2,center)
        wait_for(s,b'B')
        send(s,b'J{"type":"ready"}')
        for _ in range(12):
            send(s,b'M'+pcm)
            assert wait_for(s,b'U')==pcm
            time.sleep(.045)
        time.sleep(.35)
        direct=capture('direct')
        report['directAnchor']=anchor_y(viewport(s))
        report['steadyAnchor']=max(abs(report[k]-center) for k in ('assistantAnchor','directAnchor'))<=2
        report['directFrame']=frame('Genie direct voice')
        report['directNavDelta']=navigation_delta(before,direct)
        report['bottomStable']=max(report['assistantNavDelta'],report['directNavDelta'])<1
        report['sameViewport']=report['assistantFrame'] is not None and report['assistantFrame']==report['directFrame']
        report['directOverHome']=same_home(before,direct) and 'Genie direct voice' in adb('dumpsys','window','windows')
        tap(w//2,center)
        wait_for(s,b'E')
        report['directReturn']=check_return('direct',center)
        report['directClosed']='Genie direct voice' not in adb('dumpsys','window','windows')
        tap(w//2,center)
        wait_for(s,b'B')
        send(s,b'J{"type":"ready"}')
        start_test_timer(s,'home')
        settled(s,'card')
        adb('input','swipe',str(w//2),str(round(h*.91)),str(w//2),str(round(h*.44)),'505')
        report['homeFromExpanded']=settled(s,'widget')['panels'].get('widget',False)
        press_home(s,'homeWidget',center,before)
        adb('input','keyevent','KEYCODE_ASSIST')
        wait_for(s,b'B')
        report['gestureInDirectMode']='Genie assistant voice' in adb('dumpsys','window','windows')
        send(s,b'J{"type":"ready"}')
        time.sleep(.6)
        press_home(s,'homeVoice',center,before)
        send(s,b'D')
        stage='chatLauncher'
        choose(settings(),'Magic line')
        choose(view(),'Android assistant')
        choose(view(),'Done')
        # New builds have one launcher and one task. Keep testing archived
        # builds against their original two-task contract.
        def launcher(name):
            adb(*launch_args(name=='GenieChat'))
            time.sleep(1)
        if unified:
            back_to('אפשרויות')
        else:
            launcher('GenieChat')
            choose(view(),'Explore demo')
        send(s,b'L')
        chat=settled(s,'contacts',ready=lambda v:bool(v.get('row')))
        report['chatLauncher' if unified else 'chatShortcut']=bool(inbox_ready(chat) and not chat['active'])
        capture('chat-launcher')
        shortcuts=adb('dumpsys','shortcut')
        report['homeShortcut']='genie-chat' in shortcuts and 'GenieChat' in shortcuts
        if unified:
            report['noDuplicateShortcut']=not report['homeShortcut']
        elif not report['homeShortcut']:
            print('::warning::The launcher did not confirm the chat shortcut')
        # A Dialog title belongs to its decor. Compare actual window tokens
        # and types instead of assuming the OEM exposes that title to WMS.
        def tool_windows():
            windows=adb('dumpsys','window','windows')
            blocks=re.split(r'(?m)^\s*Window #\d+ ',windows)
            return {block.split('Window{',1)[1].split()[0] for block in blocks
                    if 'Window{' in block.split('\n',1)[0] and pkg in block
                    and re.search(r'\bty=(?:APPLICATION_OVERLAY|2038)\b',block)}
        stage='chatSettings'
        original_windows=tool_windows()
        if unified:
            # Use the same live menu selector as the two route changes above.
            choose(assistant_page(view()),'Quick actions')
        else:
            tap_box(chat,'menu')
            time.sleep(.6)
            choose(view(),'הגדרות ג׳יני')
        stage='toolWindow'
        time.sleep(1.4)
        target=viewport(s)
        attached=tool_windows()-original_windows
        report['toolWindow']=len(attached)==1 and not target['panels'].get('contacts') and not target.get('dragList') and not target['active']
        report['attachedToolCount']=len(attached)
        print('Chat tool in separate window',report['toolWindow'],flush=True)
        capture('chat-tool')
        stage='chatReturn'
        def tasks():
            return {key:int(n) for key,n in re.findall(re.escape(pkg)+r'/\.(GenieChat|Genie) t(\d+)',adb('dumpsys','activity','activities'))}
        first=tasks()
        if unified:
            adb('input','keyevent','KEYCODE_HOME')
            time.sleep(1)
        else:
            launcher('Genie')
        launcher('GenieChat')
        second=tasks()
        resumed=settled(s,'contacts',ready=lambda v:bool(v.get('row')))
        report['chatOnly']=bool(inbox_ready(resumed) and not resumed['panels'].get('card') and not resumed['panels'].get('widget') and attached.isdisjoint(tool_windows()))
        if unified:
            report['unifiedTask']=set(first)=={'GenieChat'} and first==second
        else:
            report['separateTasks']=('GenieChat' in first and first==second and len(set(second.values()))==2)
        print('Launcher tasks',first,second,'slide frames',report['slideFrames'],flush=True)
        send(s,b'D')
        if not unified:launcher('Genie')
except Exception as err:
    import traceback
    traceback.print_exc()
    report['proofStage']=stage
    report['proofError']=type(err).__name__
print(json.dumps(report,indent=2))
Path('proof/checks.json').write_text(json.dumps(report,indent=2))
launcher_checks=('chatFirst','chatLauncher','unifiedTask','noDuplicateShortcut','noWhiteBand') if unified else ('separateTasks','chatShortcut')
assert 'proofError' not in report and all(report.get(k) for k in ('installed','assistantSelected','homePreserved','magicLineY','idle','guestAudioLoop','assistActivated','duplexFrames','activeLine','launcherLineY','launcherVisible','widgetOverHome','directOverHome','directClosed','gestureInDirectMode','bottomStable','assistantOverlay','sameViewport','edgeToEdge','imeShown','stableControls','restored','chatPainted','typingPainted',
    *launcher_checks,'toolWindow','chatOnly','independentLine','homeVoice','homeChat','homeWidget','homeFromKeyboard','homeFromExpanded','visualParity','nativeWheel','nativeDrag','nativePanels','nativeRender','nativeDuplex','steadyAnchor','mountedDuringCall','assistantReturn','directReturn')), 'Genie guest proof failed'
