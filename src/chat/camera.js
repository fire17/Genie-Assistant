// A camera gesture owns a single contact, route and set of media tracks.
// The upload layer still verifies both the route and the final host approval.
window.genieCamera=(()=>{
 const key=by('camera'),shade=by('waUpload');
 const label=(en,he)=>stage.dir==='rtl'?he:en;
 let session,press;
 const stop=stream=>stream?.getTracks().forEach(track=>track.stop());
 const current=s=>session===s&&active===s.contact;
 function release(s){
  clearInterval(s.tick);cancelAnimationFrame(s.frame);
  stop(s.source);stop(s.stream);s.live.srcObject=null
 }
 function back(){
  clearTimeout(press?.timer);press=null;
  const s=session;if(!s)return false;
  session=null;
  if(s.rec?.state==='recording')s.rec.stop();
  release(s);s.preview.pause();if(s.url)URL.revokeObjectURL(s.url);
  shade.hidden=true;shade.classList.remove('cameraOpen');shade.replaceChildren();
  by('room').inert=false;return true
 }
 function fail(s,msg){
  if(session!==s)return;
  back();notice(msg||label('Check camera and microphone permissions.','בדקו את הרשאות המצלמה והמיקרופון.'))
 }
 function deliver(s,file){
  if(!current(s)||!file)return;
  const kind=s.mode==='note'?'ptv':'';
  back();
  if(window.waUpload.matches(s.contact,s.route))window.waUpload.cameraFile(s.contact,file,s.route,kind)
 }
 function paint(s){
  s.el.dataset.mode=s.mode;
  const ready=!!s.file,recording=!!s.rec;
  s.el.classList.toggle('recording',recording&&!ready);
  s.preview.hidden=!ready;s.live.hidden=ready;s.flip.hidden=ready;
  s.gallery.hidden=recording;s.modes.hidden=recording;
  s.send.hidden=s.trash.hidden=!recording;
  s.shutter.hidden=ready;s.shutter.disabled=s.flip.disabled=s.busy;
  s.shutter.setAttribute('aria-label',recording?label('Stop','עצירה'):label('Capture','צילום'));
  for(const b of s.modes.children)b.setAttribute('aria-pressed',String(b.dataset.mode===s.mode));
  s.play.hidden=!ready||!s.preview.paused
 }
 async function lens(s){
  s.busy=true;paint(s);
  stop(s.source);
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:s.facing},width:{ideal:1280},height:{ideal:720}},audio:false});
  if(!current(s)||s.file||s.stopping){stop(stream);return}
  s.source=stream;s.live.srcObject=stream;
  s.live.classList.toggle('mirror',s.facing==='user');
  stream.getVideoTracks()[0].onended=()=>fail(s);
  await s.live.play();
  s.busy=false;paint(s)
 }
 // Keep one encoder and audio track running during a lens change. Crop
 // actual pixels to a square for PTV, the circle is a display mask only.
 function render(s){
  if(!current(s)||s.stopping)return;
  const v=s.live,w=v.videoWidth,h=v.videoHeight,c=s.canvas;
  if(v.readyState>=2&&w&&h){
   const scale=Math.min(w/c.width,h/c.height),a=c.width*scale,b=c.height*scale;
   c.getContext('2d',{alpha:false}).drawImage(v,(w-a)/2,(h-b)/2,a,b,0,0,c.width,c.height)
  }
  s.frame=requestAnimationFrame(()=>render(s))
 }
 function finish(s,send=false){
  if(!current(s)||s.stopping||!s.rec)return;
  s.stopping=true;s.sendNow=send;s.busy=true;paint(s);
  s.rec.stop();release(s)
 }
 async function record(s,gesture){
  if(s.busy||!current(s))return;
  s.busy=true;paint(s);
  const mimeType=['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4',...(s.route==='whatsapp'?[]:['video/webm'])].find(t=>window.MediaRecorder?.isTypeSupported(t));
  if(!mimeType||!HTMLCanvasElement.prototype.captureStream)return fail(s,label('Video recording is unavailable here.','הקלטת וידאו אינה זמינה כאן.'));
  const mic=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
  if(!current(s)){stop(mic);return}
  if(gesture&&gesture!==press&&!gesture.locked){
   stop(mic);s.busy=false;paint(s);return
  }
  const c=s.canvas=node('canvas');
  c.width=s.mode==='note'?480:s.live.videoWidth;c.height=s.mode==='note'?480:s.live.videoHeight;
  s.stream=mic;
  const track=c.captureStream(24).getVideoTracks()[0];mic.addTrack(track);
  mic.getAudioTracks()[0].onended=()=>fail(s);
  render(s);
  const r=s.rec=new MediaRecorder(mic,{mimeType,videoBitsPerSecond:s.mode==='note'?1000000:3500000});
  const chunks=[];
  r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
  r.onerror=()=>fail(s);
  r.onstop=()=>{
   if(!current(s))return;
   release(s);
   if(!chunks.length)return fail(s,label('Recording interrupted.','ההקלטה נקטעה.'));
   const type=mimeType.split(';')[0];
   s.file=new File(chunks,'Genie-video.'+type.split('/')[1],{type});
   s.file.genieDuration=(performance.now()-s.start)/1000;
   if(s.sendNow)return deliver(s,s.file);
   s.preview.src=s.url=URL.createObjectURL(s.file);
   paint(s)
  };
  r.start(1000);s.start=performance.now();s.busy=false;
  s.tick=setInterval(()=>{
   const elapsed=(performance.now()-s.start)/1000;
   s.timer.textContent=noteClock(elapsed);s.el.style.setProperty('--sweep',(elapsed*6%360)+'deg')
  },200);
  paint(s)
 }
 function shutter(s){
  if(s.rec)return finish(s);
  if(s.mode!=='photo')return record(s).catch(()=>fail(s));
  const c=node('canvas');c.width=s.live.videoWidth;c.height=s.live.videoHeight;
  c.getContext('2d').drawImage(s.live,0,0);
  s.busy=true;paint(s);
  c.toBlob(b=>b?deliver(s,new File([b],'photo.jpg',{type:'image/jpeg'})):fail(s),'image/jpeg',.95)
 }
 function open(hold){
  if(window.GenieHost&&!window.GenieHost.cameraCapture?.())return false;
  if(session||!active?.wa||!window.waChat?.live||!shade.hidden||voiceNote||!navigator.mediaDevices?.getUserMedia)return false;
  const route=window.waUpload.route(active);
  if(!route)return false;
  draft.blur();hideEmojis();stopNotePlayback();
  const el=node('div','genieCam'),view=node('div','camView'),bar=node('div','camBar');
  const s=session={el,route,contact:active,mode:hold?'note':'photo',facing:hold?'user':'environment',live:node('video'),preview:node('video'),modes:node('div','camModes'),timer:node('span','camTime','0:00')};
  function button(name,icon,fn){
   const b=btn(null,'camKey',fn);b.setAttribute('aria-label',name);
   b.append(icon?iconEl(icon):node('span'));return b
  }
  s.live.muted=true;s.live.playsInline=s.preview.playsInline=true;
  s.preview.onpause=s.preview.onplay=()=>paint(s);
  s.preview.onclick=()=>s.preview.paused?s.preview.play().catch(()=>fail(s)):s.preview.pause();
  s.play=button(label('Play','הפעלה'),'notePlay',()=>s.preview.click());
  s.play.classList.add('camPlay');
  view.append(s.live,s.preview,s.play);
  const close=button(label('Close','סגירה'),'x',back);close.classList.add('camClose');
  s.gallery=button(label('Gallery','גלריה'),'photo',()=>{back();window.waUpload.gallery()});
  s.flip=button(label('Flip camera','החלפת מצלמה'),null,()=>{
   s.facing=s.facing==='user'?'environment':'user';lens(s).catch(()=>fail(s))
  });
  s.flip.firstChild.textContent='⟳';s.flip.classList.add('camFlip');
  s.shutter=button('',null,()=>shutter(s));s.shutter.classList.add('camShutter');
  s.trash=button(label('Discard','מחיקה'),'trash',back);
  s.send=button(label('Send','שליחה'),'dispatch',()=>s.file?deliver(s,s.file):finish(s,true));
  s.send.classList.add('camSend');
  for(const [mode,title] of [['video',label('Video','וידאו')],['photo',label('Photo','תמונה')],['note',label('Video note','הודעת וידאו')]]){
   const b=btn(title,'',()=>{if(!s.rec&&!s.busy){s.mode=mode;paint(s)}});b.dataset.mode=mode;s.modes.append(b)
  }
  bar.append(s.gallery,s.trash,s.shutter,s.flip,s.send);
  s.hint=node('div','camHint',label('↑ Slide up to lock','↑ החליקו למעלה לנעילה'));
  s.hint.hidden=!hold;
  el.append(view,close,s.timer,bar,s.modes,s.hint);shade.replaceChildren(el);shade.classList.add('cameraOpen');shade.hidden=false;
  by('room').inert=true;
  lens(s).then(()=>hold&&current(s)&&(hold===press||hold.locked)&&record(s,hold)).catch(()=>fail(s));
  return true
 }
 key.oncontextmenu=e=>e.preventDefault();
 key.style.touchAction='none';
 key.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0||!active?.wa)return;
  const p=press={id:e.pointerId,y:e.clientY,contact:active};
  p.timer=setTimeout(()=>{if(press===p&&active===p.contact&&open(p))p.opened=true},320)
 });
 document.addEventListener('pointermove',e=>{
  if(press?.id===e.pointerId&&press.opened&&press.y-e.clientY>50*stage.getBoundingClientRect().width/390&&!press.locked){
   press.locked=true;
   session.hint.textContent=label('Locked','נעול');
   const hint=session.hint;setTimeout(()=>hint.hidden=true,750)
  }
 },true);
 function end(e){
  const p=press;if(!p||p.id!==e.pointerId)return;
  clearTimeout(p.timer);press=null;
  if(p.opened&&!p.locked&&session){
   session.hint.hidden=true;
   if(session.rec)finish(session)
  }
 }
 document.addEventListener('pointerup',end,true);
 document.addEventListener('pointercancel',end,true);
 document.addEventListener('click',e=>{
  if(key.contains(e.target)&&(session||open(false))){e.preventDefault();e.stopImmediatePropagation()}
 },true);
 window.addEventListener('keydown',e=>{if(session&&e.key==='Escape'){e.stopImmediatePropagation();back()}},true);
 window.addEventListener('pagehide',back);
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&session?.source)back()});
 return {back,open:()=>open(false)}
})();
