// A short, outbound-only inspection. Its ephemeral endpoint has no chat
// identity, control protocol, command handler or persistent grant.
const iphoneDevView=(()=>{
 const l=inboxLabel,protocol='genie/iphone/view/2',encoder=new TextEncoder();
 const tabs=by('appDock').querySelector('.dockTabs');
 const hex=bytes=>Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
 const make=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e};
 const key=(text,run)=>{const b=make('button',text);b.type='button';b.onclick=run;return b};
 const code=/^GD2:([0-9a-f]{64})$/;
 let current;
 function stopMedia(stream){stream?.getTracks().forEach(t=>t.stop())}
 function close(resource){try{resource?.close()}catch{}}
 function endMic(s){
  stopMedia(s.mic);s.mic=null;
  if(s.processor){s.processor.port.onmessage=null;s.processor.disconnect();s.processor=null}
  s.audio?.close().catch(()=>{});s.audio=null;s.samples=[]
 }
 async function joinMic(s){
  const audio=s.audio;
  if(!audio?.audioWorklet||audio.sampleRate<16000)throw Error();
  const mic=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
  if(current!==s||document.hidden){stopMedia(mic);throw Error()}
  s.mic=mic;
  const track=mic.getAudioTracks()[0];
  track.onended=()=>stop(s);
  await audio.audioWorklet.addModule('./view-mic.js');
  if(current!==s||track.readyState!=='live')throw Error();
  const processor=s.processor=new AudioWorkletNode(audio,'genie-view-mic');
  s.samples=[];
  processor.port.onmessage=({data})=>{
   if(current!==s||document.hidden||s.mic!==mic||!s.live)return;
   if(s.samples.length===10)s.samples.shift();
   s.samples.push(new Uint8Array(data.buffer))
  };
  audio.createMediaStreamSource(mic).connect(processor);
  const silent=audio.createGain();silent.gain.value=0;
  processor.connect(silent).connect(audio.destination);
  await audio.resume()
 }
 function stop(s,message){
  if(!s||s!==current)return;
  current=null;
  clearTimeout(s.expiry);clearTimeout(s.timer);clearTimeout(s.scan);
  cancelAnimationFrame(s.raf);s.events.abort();s.watch?.disconnect();
  stopMedia(s.camera);stopMedia(s.stream);endMic(s);
  s.video.srcObject=null;s.video.remove();
  if(s.canvas)s.canvas.width=s.canvas.height=1;
  close(s.io);close(s.ep);s.badge.remove();s.dialog.remove();
  if(message&&!document.hidden)notice(message)
 }
 const lost=()=>l('השיתוף נעצר. אפשר להתחבר מחדש בתפריט הפיתוח.','Sharing stopped. Reconnect in Dev Mode.');
 function arm(s,delay){
  clearTimeout(s.expiry);
  s.expiry=setTimeout(()=>stop(s,lost()),delay)
 }
 function show(){
  if(current)return stop(current);
  const dialog=make('dialog'),video=make('video'),badge=make('button');
  dialog.id='iosView';dialog.dir=stage.dir;badge.id='iosViewStop';badge.type='button';
  video.playsInline=true;video.muted=true;
  const s=current={dialog,video,badge,events:new AbortController(),serial:0};
  arm(s,180000);
  dialog.oncancel=()=>stop(s);badge.onclick=()=>stop(s);
  const status=make('p'),buttons=make('div');
  status.setAttribute('role','status');
  const support=typeof navigator.mediaDevices?.getDisplayMedia==='function';
  const obs=iphoneAppearance.inspect();
  const line=make('small','Web '+releaseNotes[0].version+' · '+obs.look+' · '+obs.optics);
  line.dir='ltr';
  const heading=make('h2',l('מצב פיתוח','Dev Mode'));
  const message=make('p',l('סרקו את הקוד שבמחשב שלכם ואמתו את הסיומת. החיבור זמני.','Scan the code on your computer and check the matching suffix. This connection is temporary.'));
  const area=make('div'),input=make('input');
  input.placeholder=l('או הדביקו קוד תצוגה','Or paste a viewer code');
  input.setAttribute('aria-label',input.placeholder);input.autocomplete='off';
  input.autocapitalize='off';input.spellcheck=false;input.dir='ltr';input.maxLength=68;
  const cancel=key(l('ביטול','Cancel'),()=>stop(s));
  const scan=key(l('סריקת קוד','Scan code'),async()=>{
   const serial=++s.serial;
   const live=()=>current===s&&serial===s.serial;
   scan.disabled=true;status.textContent='';
   try{
    const camera=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    if(!live()){stopMedia(camera);return}
    s.camera=camera;video.srcObject=camera;area.prepend(video);await video.play();
    const detector=await window.genieWebDirectory.localDetector();
    async function check(){
     if(!live())return;
     try{
      const hits=await detector.detect(video);
      if(!live())return;
      const hit=hits.find(h=>code.test(h.rawValue));
      if(hit)return confirmCode(hit.rawValue);
      if(hits.length)status.textContent=l('נדרש קוד של מצב פיתוח.','Use a Dev Mode code.');
      s.scan=setTimeout(check,220)
     }catch{failed()}
    }
    check()
   }catch{failed()}
   function failed(){
    if(!live())return;
    stopMedia(s.camera);video.remove();scan.disabled=false;
    status.textContent=l('לא ניתן לסרוק. נסו להדביק קוד.','Could not scan. Try pasting a code.')
   }
  });
  scan.hidden=!window.genieWebDirectory?.localDetector||!navigator.mediaDevices?.getUserMedia;
  input.oninput=()=>{if(code.test(input.value))confirmCode(input.value)};
  area.append(scan,input);buttons.append(cancel);
  dialog.append(line,heading,message,area,status,buttons);
  document.body.append(dialog);dialog.showModal();
  function confirmCode(value){
   const match=code.exec(value);
   if(!match||current!==s)return;
   s.serial++;clearTimeout(s.scan);stopMedia(s.camera);s.camera=null;
   video.srcObject=null;video.remove();input.value='';
   const address=match[1],digits=make('strong',address.slice(-8));
   digits.dir='ltr';heading.textContent=l('אימות המקלט','Check viewer');
   message.textContent=l('עד 10 דקות עם נתוני גלילה ומעברים. התמונה עלולה לכלול הודעות פרטיות. המיקרופון כולל את מי שלידכם. יציאה לרקע עוצרת הכול.','Up to 10 minutes with scroll and tab diagnostics. Screen images may show private messages. The microphone includes people nearby. Leaving the app stops sharing.');
   area.replaceChildren(digits);status.textContent='';
   const option=(label,available)=>{
    const field=make('label'),choice=make('input');choice.type='checkbox';
    if(available){field.append(choice,document.createTextNode(label));area.append(field)}
    return choice
   };
   const full=option(l('מסך מלא במקום השליש התחתון','Full screen instead of bottom third'),support);
   const mic=option(l('שיתוף המיקרופון','Share microphone'),!!navigator.mediaDevices?.getUserMedia&&!!window.AudioWorkletNode);
   if(support)area.append(key(l('שיתוף מסך ונתונים','Share screen & diagnostics'),()=>begin(true)));
   else status.textContent=l('שיתוף מסך לא זמין כאן. אפשר לשתף נתונים בלבד.','Screen sharing is unavailable here. Diagnostics only.');
   const dataOnly=key(l('נתונים בלבד','Diagnostics only'),()=>begin(false));
   mic.onchange=()=>dataOnly.textContent=mic.checked?l('מיקרופון ונתונים בלבד','Mic & diagnostics only'):l('נתונים בלבד','Diagnostics only');
   area.append(dataOnly);
   async function begin(screen){
    if(current!==s||s.pending)return;
    s.pending=true;
    const controls=area.querySelectorAll('button,input');controls.forEach(el=>el.disabled=true);
    s.full=screen&&full.checked;
    if(screen||mic.checked){
     try{
      if(mic.checked){
       s.audio=new AudioContext();s.audio.resume().catch(()=>{})
      }
      if(screen){
      const stream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:15,max:24}},audio:false});
      if(current!==s||document.hidden){stopMedia(stream);stop(s);return}
      s.stream=stream;
      const track=stream.getVideoTracks()[0];
      if(!track||track.readyState!=='live')throw Error();
      track.onended=()=>stop(s);
      video.srcObject=stream;video.className='iosViewSource';document.body.append(video);
      await video.play();
      }
      if(mic.checked&&current===s)await joinMic(s);
      if(current!==s)return
     }catch{
      if(current!==s)return;
      stopMedia(s.stream);s.stream=null;video.srcObject=null;video.remove();endMic(s);
      s.pending=false;controls.forEach(el=>el.disabled=false);
      status.textContent=l('השיתוף לא התחיל. בדקו הרשאות או נסו בלי מיקרופון או מסך.','Sharing did not start. Check permissions or try without microphone or screen.');return
     }
    }
    try{
     status.textContent=l('מתחבר…','Connecting…');arm(s,30000);
     const mod=await loadChatTransport();await mod.default();
     if(current!==s)return;
     const ep=await mod.IrohLink.bind(hex(crypto.getRandomValues(new Uint8Array(32))),JSON.stringify({publish:false}));
     if(current!==s){close(ep);return}
     s.ep=ep;
     const io=await ep.connect(address,protocol);
     if(current!==s){close(io);return}
     s.io=io;
     if(io.remoteId()!==address||io.alpn()!==protocol||document.hidden)throw Error();
     await streamView(s)
    }catch{stop(s,lost())}
   }
  }
 }
 async function streamView(s){
  const {video,io,badge}=s,signal=s.events.signal;
  const canvas=s.canvas=make('canvas'),ctx=canvas.getContext('2d',{alpha:false});
  const started=performance.now();
  let seq=0,x=-1,y=-1,lag=0,prev=0,pending=[],flight=0,acked=0,lastAck=started,lastFrame=0;
  const sent=[];
  function sample(event){
   const el=by('dockPage').hidden?box:by('dockPage').querySelector('.pageList');
   const view=glass.dataset.page||'chat';
   return {event,ms:Math.round(performance.now()-started),source:s.full?'full':s.stream?'screen':'metrics',mic:+!!s.mic,
    version:releaseNotes[0].version,view:['chat','wishes','projects','calls'].includes(view)?view:'other',
    width:innerWidth,height:innerHeight,ratio:Math.round(devicePixelRatio*100),
    display:+!!navigator.mediaDevices?.getDisplayMedia,standalone:+!!(navigator.standalone||matchMedia('(display-mode: standalone)').matches),
    scroll:Math.round(el?.scrollTop||0),dock:Math.round(tabs.getBoundingClientRect().top),
    x,y,lag,...iphoneAppearance.inspect()}
  }
  function active(){return current===s&&!document.hidden&&(!s.stream||s.stream.getVideoTracks()[0]?.readyState==='live')}
  async function packet(data,image){
   const samples=s.samples?.splice(0)||[],pcm=samples.length*6400;
   const header=encoder.encode(JSON.stringify({...data,pcm,seq:seq++})+'\n');
   const bytes=new Uint8Array(4+header.length+pcm+(image?.length||0));
   new DataView(bytes.buffer).setUint32(0,bytes.length-4);
   bytes.set(header,4);let offset=4+header.length;
   for(const chunk of samples){bytes.set(chunk,offset);offset+=chunk.length}
   if(image)bytes.set(image,offset);
   if(!active())throw Error();
   sent.push(!!image);
   await io.write(bytes)
  }
  async function ack(){
   const r=await io.readExact(1);
   if(!active()||r[0]!==1)throw Error();
   lastAck=performance.now();acked++
   if(sent.shift())lastFrame=lastAck
  }
  await packet(sample('start'));await ack();
  s.live=true;s.dialog.remove();arm(s,600000);
  const label=s.full?l('מלא','Full'):s.stream?l('מסך','Screen'):l('נתונים','Metrics');
  function meter(){
   const waiting=s.stream&&(!lastFrame||performance.now()-lastFrame>2000);
   badge.textContent='● '+(waiting?l('אין תמונה','No frame'):label)+(s.mic?' + '+l('מיקרופון','Mic'):'')+' · '+acked+'   '+l('עצירה','Stop')
  }
  meter();document.body.append(badge);
  function event(type){
   if(!active())return;
   const prev=pending.at(-1);
   if(prev?.event===type&&['scroll','drag'].includes(type))pending.pop();
   if(pending.length>=12)pending.shift();
   pending.push(sample(type))
  }
  for(const [name,type] of [['pointerdown','down'],['pointermove','drag'],['pointercancel','cancel'],['pointerup','up']]){
   tabs.addEventListener(name,e=>{
    if(!e.isPrimary||type==='drag'&&!e.buttons)return;
    x=Math.round(e.clientX);y=Math.round(e.clientY);event(type);
    if(type==='cancel'||type==='up')x=y=-1
   },{signal,passive:true})
  }
  box.addEventListener('scroll',()=>event('scroll'),{signal,passive:true});
  by('dockPage').addEventListener('scroll',()=>event('scroll'),{signal,capture:true,passive:true});
  window.addEventListener('error',()=>event('error'),{signal});
  window.addEventListener('unhandledrejection',()=>event('error'),{signal});
  stage.addEventListener('deviceviewport',()=>event('resize'),{signal});
  s.watch=new MutationObserver(()=>event('switch'));s.watch.observe(glass,{attributes:true,attributeFilter:['data-page']});
  let lastMeter=0,lastImage=0,lastSent=0,writing=false;
  async function send(now){
   writing=true;
   try{
    let image;
    const data=pending.shift()||sample('idle');
    if(s.stream&&video.readyState>=2&&video.videoWidth&&now-lastImage>=65){
     lastImage=now;
     const w=video.videoWidth,h=s.full?video.videoHeight:Math.floor(video.videoHeight/3);
     const scale=Math.min(1,(s.full?480:640)/w,(s.full?1080:480)/h);
     if(canvas.width!==Math.round(w*scale)||canvas.height!==Math.round(h*scale)){
      canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
     }
     ctx.drawImage(video,0,video.videoHeight-h,w,h,0,0,canvas.width,canvas.height);
     const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.63));
     if(blob&&blob.size<128000)image=new Uint8Array(await blob.arrayBuffer())
    }
    await packet(data,image);lastSent=now;
    if(!flight++)drain()
   }catch{stop(s,lost())}finally{writing=false}
  }
  async function drain(){
   try{while(flight&&active()){await ack();flight--}}
   catch{stop(s,lost())}
  }
  function frame(now){
   if(!active()||now-lastAck>8000){stop(s,lost());return}
   lag=prev?Math.round(now-prev):0;prev=now;
   if(!writing&&flight<5&&(pending.length||s.samples?.length||now-lastSent>=(s.stream?75:900)))send(now);
   if(now-lastMeter>500){lastMeter=now;meter()}
   s.raf=requestAnimationFrame(frame)
  }
  frame(performance.now())
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop(current)});
 window.addEventListener('pagehide',()=>stop(current));
 return {show,active:()=>!!current}
})();
