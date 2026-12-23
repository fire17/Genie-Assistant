"""Follow foreground Genie shares from one paired phone. --follow reads metrics only."""
import argparse, asyncio, base64, io, json, sys, time
from contextlib import suppress
from pathlib import Path
from threading import Lock
from device_dev import ACTIONS, action, request

SOURCES = ('voice', 'mic', 'media')
clock = time.monotonic


class Flags:
    """Watch for unanswered playout, without treating idle listening as a stall."""
    phase = pending = None
    rx = playback = 0

    def read(self, s):
        now = clock()
        phase = s['screen'], s['phase']
        rx, playback = s.get('rx',0), s.get('playback',0)
        if phase != self.phase:
            ended = self.pending is not None and playback == self.playback
            self.phase, self.since, self.pending = phase, now, None
            self.rx, self.playback = rx, playback
            if not playback and rx and phase == ('jerry','active'): self.pending = now
            if ended: return 'ended-without-observed-signal'
        if phase == ('jerry','waiting') and now - self.since > 10:
            return 'connection-stalled'
        if phase != ('jerry','active'): return None
        if rx > self.rx:
            self.rx = rx
            if playback == self.playback and not 0 <= s.get('age',-1) < 900:
                self.pending = self.pending or now
            else:
                self.playback, self.pending = playback, None
        if self.pending is not None:
            if playback > self.playback:
                self.playback, self.pending = playback, None
            elif now - self.pending > 1.2:
                return 'reply-without-signal'


class Speaker:
    """A single selected, phone-granted output. Never opens a local input."""
    source = stream = None

    def stop(self):
        self.source = None
        if self.stream:
            with suppress(Exception): self.stream.abort()
            with suppress(Exception): self.stream.close()
            self.stream = None
        self.buf = None

    def toggle(self, source):
        was = self.source
        self.stop()
        if source == was:
            return
        import sounddevice as sd
        buf, lock = bytearray(), Lock()

        def play(out, frames, info, status):
            with lock:
                out[:] = bytes(buf[:len(out)]).ljust(len(out), b'\0')
                del buf[:len(out)]
        self.seq, self.buf, self.lock = -1, buf, lock
        self.stream = sd.RawOutputStream(samplerate=16000, channels=1, dtype='int16',
                                         blocksize=320, latency='low', callback=play)
        self.stream.start()
        self.source = source

    def push(self, packet):
        if packet['data'] and packet['seq'] > self.seq:
            self.seq = packet['seq']
            data = base64.b64decode(packet['data'], validate=True)
            with self.lock:
                self.buf.extend(data)
                del self.buf[:-16000]


class Window:
    pending = photo = None
    closed = False

    def __init__(self):
        import tkinter as tk
        from tkinter import ttk
        w = self.root = tk.Tk()
        w.title('Genie  ·  Live device')
        w.protocol('WM_DELETE_WINDOW', lambda:setattr(self,'closed',True))
        w.configure(bg='#111b2f')
        self.speaker = Speaker()

        def line(size, color):
            item = tk.Label(w, font=('Helvetica',size), bg='#111b2f', fg=color)
            item.pack(pady=3)
            return item

        self.heading = line(16,'#f1f6ff')
        self.metric = line(12,'#adbed8')
        self.canvas = tk.Canvas(w,width=410,height=420,bg='#10172a',highlightthickness=0)
        self.canvas.pack(padx=8,fill='both',expand=True)
        self.alert = line(13,'#ffb996')
        self.notice = line(12,'#9df9de')
        self.toolbar = ttk.Frame(w)
        self.toolbar.pack(pady=3)
        self.commands = {k:ttk.Button(self.toolbar,text=title,command=lambda key=k:self.choose(key))
                         for k,title in ACTIONS.items()}
        self.offers = None
        self.buttons = {}
        bar = ttk.Frame(w)
        bar.pack(pady=4)
        for key,title in dict(voice='Hear Jerry',mic='Hear mic',media='Hear media',mix='Hear mix').items():
            b = ttk.Button(bar,text=title,command=lambda k=key:self.choose(k),state='disabled')
            b.pack(side='left')
            self.buttons[key] = b
        line(11,'#a1b5d6').configure(text='Signal is measured in the app. Speaker volume is unknown.')
        self.clear()

    def clear(self):
        self.speaker.stop()
        self.pending = self.photo = None
        self.update_actions()
        self.canvas.delete('all')
        self.heading.configure(text='Waiting for sharing')
        self.metric.configure(text='')
        self.notice.configure(text='Listening off')
        for b in self.buttons.values(): b.configure(state='disabled')

    def update_actions(self,s=None):
        offers = None
        if s and not self.pending:
            offers = ((s['screen'],s['phase']),tuple(k for k in ACTIONS if k in s['actions']))
        if self.offers == offers: return
        self.offers = offers
        for b in self.commands.values(): b.grid_remove()
        if not offers: return
        row = 0
        for group in (('jerry','menu','releases'),('list',),('filter',)):
            keys = [k for k in offers[1] if k.split('.')[0] in group]
            for i,key in enumerate(keys):
                b = self.commands[key]
                if key=='jerry.close':
                    b.configure(text='End Jerry call' if s['phase'] in ('waiting','active') else 'Close Jerry')
                b.grid(row=row+i//4,column=i%4,sticky='ew')
            row += (len(keys)+3)//4

    def choose(self,key):
        if key in ACTIONS:
            if self.offers and key in self.offers[1] and not self.pending:
                self.pending = key, clock(), self.offers[0]
                self.update_actions()
            return
        try:
            self.speaker.toggle(key)
            self.notice.configure(text='Listening to '+key+' · Tap again to stop' if self.speaker.source else 'Listening off')
        except Exception:
            self.speaker.stop()
            self.notice.configure(text='Audio output unavailable')

    def render(self,s,flag):
        self.heading.configure(text=f"{s['screen'].title()}  ·  {s['phase']}    {s.get('build','–')} / {s.get('ui','–')}")
        if s['screen']=='inbox' and 'filter' in s:
            text = f"{s['filter'].title()}    Scroll {s.get('scrollY','–')} / {s.get('scrollMax','–')}"
        else:
            text = f"{s.get('seconds',0)}s    Replies {s.get('rx',0)}    Playout {s.get('playback',0)}    Level {s.get('level',0)}"
        self.metric.configure(text=text)
        fact=s.get('observation')
        self.alert.configure(text=flag or (f"{fact['target']} · {fact['kind']}" if fact else ''))
        self.update_actions(s)
        allowed = {k for k in SOURCES if s.get(k)}
        if allowed.intersection(SOURCES): allowed.add('mix')
        for key,b in self.buttons.items():
            b.configure(state='normal' if key in allowed else 'disabled')
        if self.speaker.source and self.speaker.source not in allowed:
            self.speaker.stop()
            self.notice.configure(text='Sharing stopped for this source')
        c = self.canvas
        c.delete('all')
        self.photo = None
        width,height = s.get('width',0),s.get('height',0)
        if min(width,height)<1: return
        cw,ch = c.winfo_width(),c.winfo_height()
        scale = min(cw/width,ch/height)
        left,top = (cw-width*scale)/2,(ch-height*scale)/2
        def point(x,y): return left+x*scale,top+y*scale
        c.create_rectangle(*point(0,0),*point(width,height),fill='#1b2840',outline='#475674')
        for role,x,y,w,h in s['nodes']:
            color = '#85e6ce' if role in ('button','input') else '#8296c6'
            c.create_rectangle(*point(x,y),*point(x+w,y+h),outline=color)
            if h*scale > 16 and w*scale > 50:
                c.create_text(*point(x+w/2,y+h/2),text=role,fill=color)
        if s.get('rect') and s.get('image'):
            try:
                from PIL import Image, ImageTk
                x,y,w,h = s['rect']
                if x<0 or y<0 or w<=0 or h<=0 or x+w>width or y+h>height: return
                with Image.open(io.BytesIO(base64.b64decode(s['image'])),formats=['JPEG']) as im:
                    if im.width*im.height>4000000: return
                    self.photo=ImageTk.PhotoImage(im.resize((max(1,int(w*scale)),max(1,int(h*scale)))))
                c.create_image(*point(x,y),anchor='nw',image=self.photo)
            except Exception:
                self.notice.configure(text='Scene unavailable')


def pairing(root):
    record = Path(root) / 'owner.json'
    if record.is_symlink() or not record.is_file():
        return None
    info = record.stat()
    return info.st_dev, info.st_ino, info.st_mtime_ns


async def watch(root, ui):
    # No queued input, image, sound or session token survives a disconnect.
    # Reattach to a new phone-approved stream only for the original pairing.
    owner = pairing(root)
    while owner and pairing(root) == owner:
        try:
            if not await observe(root, ui, owner):
                return
        except (ConnectionError, TimeoutError):
            pass
        finally:
            if ui and not ui.closed:
                ui.clear()
        await asyncio.sleep(.4)


async def observe(root, ui, owner):
    flags = Flags()
    session = None

    def report(event, **fields):
        if ui: ui.alert.configure(text=event)
        if not ui or event!='waiting-for-sharing': print(json.dumps(dict(event=event, **fields), separators=(',',':')), flush=True)

    async def probe():
        nonlocal session
        if pairing(root) != owner:
            return False
        status = await asyncio.wait_for(request(root,'status'), .65)
        if session and status.get('session') != session:
            report('link-lost' if status['state']=='offline' else 'sharing-ended')
            return False
        if status['state']=='active' and not status.get('session'):
            report('companion-upgrade-required')
            return False
        session = status.get('session')
        return True

    async def get(op):
        data = await asyncio.wait_for(request(root,op,scope=session), 3)
        if not await probe(): raise ConnectionError
        if data.get('error') in ('inactive','interrupted','expired','closed','unavailable'):
            report('stream-interrupted')
            raise ConnectionError
        return data

    report('waiting-for-sharing')
    while await probe():
        if session: break
        await asyncio.sleep(.4)
    else: return
    async def collect():
        previous = None
        pulse = due = audio = 0
        frame = False
        fresh = clock()
        faults = observed = 0
        while True:
            if ui and ui.pending:
                op,stamp,expected = ui.pending
                answer = await action(root,op,scope=session,expected=expected) if clock()-stamp < .6 else {}
                ui.pending = None
                if not await probe(): return
                ui.notice.configure(text='Refreshing…' if answer.get('ok') else 'Action unavailable')
                frame = False
                due = 0
            if clock() >= due:
                data = await get('frame' if frame else 'inspect')
                now = clock()
                if 'error' in data:
                    if ui: ui.update_actions()
                    if now-fresh > 1.8 and previous!='stalled':
                        if ui: ui.clear()
                        report('feed-stalled')
                        previous = 'stalled'
                        frame = False
                    await asyncio.sleep(.15)
                    continue
                fresh = now
                fact=data.get('observation')
                if fact and fact['seq']>observed:
                    observed=fact['seq']
                    # Console errors are already emitted by the existing interface-error path.
                    if fact['kind']!='error':
                        report('observation',**fact)
                if data.get('errors',0)>faults:
                    faults=data['errors']
                    report('interface-error',count=faults,line=data.get('errorLine',0),kind=data.get('fault','unknown'))
                frame = bool(ui and data.get('rect'))
                flag = flags.read(data)
                if ui:
                    if ui.notice.cget('text')=='Refreshing…':
                        ui.notice.configure(text='Listening to '+ui.speaker.source if ui.speaker.source else 'Listening off')
                    ui.render(data,flag)
                    if flag and previous!=flag: report(flag)
                    previous = flag or 'sample'
                    data.pop('image',None)
                else:
                    key = data['screen'],data['phase'],flag,data.get('rx'),0<=data.get('age',-1)<1000,data.get('filter'),data.get('scrollY')
                    if key!=previous or now>=pulse:
                        report(flag or 'sample', **{k:data[k] for k in
                            ('build','ui','screen','phase','seconds','rx','playback','level','age','filter','scrollY','scrollMax') if k in data})
                        pulse = now + 5
                    previous = key
                due = now + (.16 if frame else .2 if data['screen']=='jerry' else .38)
            if ui and ui.speaker.source and clock() >= audio:
                speaker = ui.speaker
                source, stream = speaker.source, speaker.stream
                packet = await get('audio' if source=='mix' else 'audio.'+source)
                if speaker.stream is stream and 'data' in packet:
                    speaker.push(packet)
                elif speaker.stream is stream and packet.get('error')!='busy':
                    speaker.stop()
                    ui.notice.configure(text='Audio unavailable')
                audio = clock() + .065
            await asyncio.sleep(.025 if ui else .06)

    runner = asyncio.create_task(collect())
    try:
        while not runner.done():
            if not await probe(): return True
            await asyncio.wait([runner],timeout=.17)
        await runner
        return True
    finally:
        runner.cancel()
        await asyncio.gather(runner,return_exceptions=True)


async def main(args):
    ui = None if args.follow else Window()
    task = asyncio.create_task(watch(args.directory,ui))
    end = clock() + args.seconds
    try:
        while not task.done() and clock()<end:
            if ui:
                ui.root.update()
                if ui.closed: break
            await asyncio.sleep(.032 if ui else .1)
        if task.done(): await task
    except ConnectionError: pass
    except TimeoutError:
        print('{"event":"feed-timeout"}',flush=True)
    finally:
        if ui:
            ui.clear()
            if not ui.closed and task.done():
                ui.heading.configure(text='Sharing ended')
                ui.root.update()
                await asyncio.sleep(.6)
            ui.root.destroy()
        task.cancel()
        await asyncio.gather(task,return_exceptions=True)


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory',type=Path)
    parser.add_argument('--follow',action='store_true',help='Show change events only. No audio, frames or actions.')
    parser.add_argument('--seconds',type=int,default=900,help='Watch up to 900 seconds')
    options = parser.parse_args()
    if not 1<=options.seconds<=900: parser.error('Choose between 1 and 900 seconds')
    try: asyncio.run(main(options))
    except KeyboardInterrupt: pass
    except Exception:
        print('Live view unavailable. Use --follow for metrics.',file=sys.stderr)
        sys.exit(1)
