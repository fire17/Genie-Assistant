// A camera gesture owns one chat, one route and one set of capture tracks.
// Only the existing upload path can hand off a completed file.
window.genieCamera=(()=>{
 const key=by('camera'),shade=by('waUpload');
 const label=(en,he)=>stage.dir==='rtl'?he:en;
 const modes=['video','photo','note'];
 const stop=stream=>stream?.getTracks().forEach(track=>track.stop());
 let session,press,suppressTap=false;
 const current=s=>session===s&&active===s.contact;
 Object.assign(lineArt,{
  camRotate:'M4 9a9 9 0 0 1 15-3l2 3m-5 0h5V4M20 15a9 9 0 0 1-15 3l-2-3m5 0H3v5M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  camTorch:'M8 3h10l-5 7h5L8 22l3-9H6z',camTorchOff:'M2 2l20 20M9 3h8l-4 6h5l-2 3m-3 3-5 7 3-9H6l1-5',
  camWand:'M8 9l2-2 11 11-2 2ZM13 10l-2 2M4 3v3M2.5 4.5h3M12 1v3M10.5 2.5h3M4 12v3M2.5 13.5h3',
  camBright:'M9 18h6m-5 3h4M9 15a6.5 6.5 0 1 1 6 0Z'
 });
 function release(s){
  clearInterval(s.tick);cancelAnimationFrame(s.frame);
  if(s.callback)s.live.cancelVideoFrameCallback?.(s.callback);
  stop(s.source);stop(s.stream);s.live.srcObject=null
 }
 function back(){
  clearTimeout(press?.timer);press=null;
  const s=session;if(!s)return false;
  session=null;
  s.intent?.telegramUpload?.abort();
  if(s.rec?.state==='recording')s.rec.stop();
  release(s);clearTimeout(s.toast);s.resize.disconnect();s.unmount?.();
  s.preview.pause();
  if(s.url){s.preview.removeAttribute('src');s.preview.load();URL.revokeObjectURL(s.url)}
  shade.hidden=true;shade.classList.remove('cameraOpen');shade.replaceChildren();
  shade.setAttribute('aria-label',s.returnLabel);
  by('room').inert=false;return true
 }
 function fail(s,msg){
  if(session!==s)return;
  back();notice(msg||label('Check camera and microphone permissions.','בדקו את הרשאות המצלמה והמיקרופון.'))
 }
 function deliver(s,file){
  if(!current(s)||!file)return;
  const kind=s.mode==='note'?'ptv':'',intent=s.intent;
  s.intent=null;
  back();
  if(window.waUpload.matches(s.contact,s.route))window.waUpload.cameraFile(s.contact,file,s.route,kind,intent);
  else intent?.telegramUpload?.abort()
 }
 function button(name,icon,fn,cls=''){
  const b=btn(null,'camKey '+cls,fn);b.setAttribute('aria-label',name);
  b.append(icon?iconEl(icon):node('span'));return b
 }
 function toast(s,text){
  clearTimeout(s.toast);s.tip.hidden=!text;s.tip.textContent=text;
  if(text)s.toast=setTimeout(()=>s.tip.hidden=true,1100)
 }
 function paint(s){
  const {el,mode}=s,ready=!!s.file,busy=s.busy,capturing=!!s.rec||!!s.starting;
  el.dataset.mode=mode;
  el.classList.toggle('recording',capturing&&!ready);
  el.classList.toggle('camReview',ready);
  el.classList.toggle('camWaiting',!s.liveReady&&!s.stopping&&!ready);
  el.classList.toggle('camLocked',!!s.locked);
  el.classList.toggle('camEffects',!!s.fx);
  const idle=!ready&&!capturing;
  s.live.hidden=ready||!s.liveReady;s.preview.hidden=!ready||s.preview.paused||s.preview.readyState<2;
  s.play.hidden=!ready||!s.preview.paused;
  s.flip.hidden=ready;s.flip.disabled=busy;
  s.flash.hidden=ready;s.flash.disabled=busy||!s.torchCap;
  s.gallery.hidden=!idle||mode==='note'||s.fx;
  s.modes.hidden=s.wand.hidden=!idle||s.fx;
  s.strip.hidden=!idle||mode==='note'||!!s.fx;
  if(!s.strip.hidden&&!s.unmount)s.mount();
  else if((!idle||mode==='note')&&s.unmount){s.unmount();s.unmount=null}
  s.wand.setAttribute('aria-pressed',String(!!(s.filter||s.frameColor)));
  s.send.hidden=s.trash.hidden=idle;s.send.disabled=busy;
  s.shutter.hidden=ready;s.shutter.disabled=busy;
  s.shutter.setAttribute('aria-label',capturing?label('Stop','עצירה'):label('Capture','צילום'));
  s.timer.hidden=ready||mode==='photo'&&!capturing;
  s.hint.hidden=!capturing||!press||!!s.locked;
  s.fxPane.hidden=!s.fx;
  s.close.setAttribute('aria-label',s.fx?label('Back','חזרה'):label('Close','סגירה'));
  for(const b of s.modes.children)b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
  centerMode(s)
 }
 function centerMode(s){
  if(current(s)&&!s.modes.hidden){
   const b=s.modes.querySelector('[aria-pressed=true]');
   s.modes.style.transform='translateX('+(s.el.clientWidth/2-b.offsetLeft-b.offsetWidth/2)+'px)'
  }
 }
 async function lens(s){
  s.busy=true;s.liveReady=false;s.torch=false;s.zoom=1;
  s.flash.replaceChildren(iconEl('camTorchOff'));s.flash.setAttribute('aria-pressed','false');
  s.live.style.setProperty('--zoom',1);
  if(s.callback)s.live.cancelVideoFrameCallback?.(s.callback);
  cancelAnimationFrame(s.frame);stop(s.source);paint(s);
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:s.facing},width:{ideal:1280},height:{ideal:720}},audio:false});
  if(!current(s)||s.stopping){stop(stream);return}
  s.source=stream;s.live.srcObject=stream;
  s.live.classList.toggle('mirror',s.facing==='user');
  const track=stream.getVideoTracks()[0];
  s.torchCap=!!track.getCapabilities?.().torch;
  track.onended=()=>fail(s);
  await s.live.play();
  if(!current(s)||s.stopping)return;
  s.liveReady=true;s.busy=false;paint(s);
  if(s.rec)render(s)
 }
 async function flash(s){
  if(s.busy||!s.torchCap||s.toggling)return;
  const track=s.source.getVideoTracks()[0];
  s.toggling=true;
  try{
   await track.applyConstraints({advanced:[{torch:!s.torch}]});
   if(!current(s)||track.readyState==='ended')return;
   s.torch=!s.torch;s.flash.setAttribute('aria-pressed',String(s.torch));
   s.flash.replaceChildren(iconEl(s.torch?'camTorch':'camTorchOff'))
  }catch{if(current(s))toast(s,label('Flash unavailable','המבזק לא זמין'))}
  finally{s.toggling=false}
 }
 function switchMode(s,mode){
  if(!current(s)||s.busy||s.rec||s.mode===mode||!mode)return;
  const facing=mode==='note'?'user':s.mode==='note'?'environment':s.facing;
  s.mode=mode;toast(s,'');
  if(facing!==s.facing){s.facing=facing;lens(s).catch(()=>fail(s))}
  else paint(s)
 }
 // Keep the object-fit:cover preview crop when a lens supplies a different
 // aspect ratio. Use even dimensions for the video encoder.
 function sizeCapture(s,c){
  if(s.mode==='note'){c.width=c.height=480;return}
  const {videoWidth:w,videoHeight:h}=s.live,ratio=s.view.clientWidth/s.view.clientHeight;
  // Subpixel rounding and safe insets can shift the frame by a few pixels.
  if(Math.abs(w/h/ratio-1)<.01){c.width=w;c.height=h;return}
  c.width=2*Math.round(Math.min(w,h*ratio)/2);
  c.height=2*Math.round(Math.min(h,w/ratio)/2)
 }
 function draw(s,c){
  const v=s.live,w=v.videoWidth,h=v.videoHeight;
  if(!s.liveReady||v.readyState<2||!w||!h)return;
  const ctx=c.getContext('2d',{alpha:false});
  const scale=Math.min(w/c.width,h/c.height)/s.zoom,a=c.width*scale,b=c.height*scale;
  const inset=s.frameColor ? .065 : 0;
  if(inset){ctx.fillStyle=s.frameColor;ctx.fillRect(0,0,c.width,c.height)}
  ctx.filter=s.filter||'none';
  ctx.drawImage(v,(w-a)/2,(h-b)/2,a,b,c.width*inset,c.height*inset,c.width*(1-2*inset),c.height*(1-2*inset));
  ctx.filter='none'
 }
 // Encode on actual camera frames. Repainting a stationary frame at display
 // refresh rate wastes work on high-refresh phones. Keep audio during flips.
 function render(s){
  if(!current(s)||s.stopping)return;
  draw(s,s.canvas);
  if(s.live.requestVideoFrameCallback)s.callback=s.live.requestVideoFrameCallback(()=>render(s));
  else s.frame=requestAnimationFrame(()=>render(s))
 }
 function finish(s,send=false){
  if(!current(s)||s.stopping||!s.rec)return;
  s.stopping=true;s.sendNow=send;s.busy=true;paint(s);
  s.rec.stop();release(s)
 }
 function sendVideo(s,event){
  if(!current(s)||s.busy||document.hidden||!window.waUpload.matches(s.contact,s.route))return;
  if(!reviewExplicitSend())s.intent={directSend:true,uploadId:s.route==='whatsapp'?window.waChat.beginUpload(s.contact):null,
   telegramUpload:beginTelegramUpload(event,s.send,s.contact,s.route,'video',replyTarget)};
  if(s.file)deliver(s,s.file);else finish(s,true)
 }
 async function record(s,gesture){
  if(s.busy||!current(s))return;
  s.busy=s.starting=true;s.fx=false;toast(s,'');paint(s);
  const mimeType=['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4',...(s.route==='whatsapp'?[]:['video/webm'])].find(t=>window.MediaRecorder?.isTypeSupported(t));
  if(!mimeType||!HTMLCanvasElement.prototype.captureStream)return fail(s,label('Video recording is unavailable here.','הקלטת וידאו אינה זמינה כאן.'));
  const mic=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
  if(!current(s)||gesture&&gesture!==press&&!gesture.locked){stop(mic);return}
  const c=s.canvas;
  sizeCapture(s,c);
  s.stream=mic;
  const track=c.captureStream(24).getVideoTracks()[0];mic.addTrack(track);
  mic.getAudioTracks()[0].onended=()=>fail(s);
  render(s);
  const r=s.rec=new MediaRecorder(mic,{mimeType,videoBitsPerSecond:s.mode==='note'?1000000:3500000});
  const chunks=[];
  r.ondataavailable=e=>{if(e.data.size&&current(s))chunks.push(e.data)};
  r.onerror=()=>fail(s);
  r.onstop=()=>{
   if(!current(s))return;
   release(s);
   if(!chunks.length)return fail(s,label('Recording interrupted.','ההקלטה נקטעה.'));
   const type=mimeType.split(';')[0];
   s.file=new File(chunks,'Genie-video.'+type.split('/')[1],{type});chunks.length=0;
   s.file.genieDuration=(performance.now()-s.start)/1000;
   if(s.sendNow)return deliver(s,s.file);
   s.busy=false;
   s.preview.src=s.url=URL.createObjectURL(s.file);paint(s)
  };
  r.start(1000);s.start=performance.now();s.busy=false;
  s.el.classList.add('camRunning');
  s.tick=setInterval(()=>{
   const text=noteClock((performance.now()-s.start)/1000);
   if(s.timer.textContent!==text)s.timer.textContent=text
  },250);
  paint(s)
 }
 function shutter(s){
  if(s.busy)return;
  if(s.rec)return finish(s);
  if(s.mode!=='photo')return record(s).catch(()=>fail(s));
  const c=node('canvas');sizeCapture(s,c);
  draw(s,c);s.busy=true;paint(s);
  c.toBlob(b=>b?deliver(s,new File([b],'photo.jpg',{type:'image/jpeg'})):fail(s),'image/jpeg',.95)
 }
 function effects(s){
  const pane=s.fxPane=node('div','camFxPane'),tabs=node('div','camFxTabs'),rail=node('div','camRail'),tools=node('div','camTools');
  const neutral=[label('Original','מקורי'),'','#fff'];
  const options=[
   [label('Effects','אפקטים'),[neutral,[label('Dream','חלום'),'brightness(1.13) contrast(.86) saturate(.75)','#f1cbf7,#acc5ff'],[label('Pop','פופ'),'saturate(1.7) contrast(1.15)','#ff607a,#f3d45b'],[label('Prism','מנסרה'),'hue-rotate(120deg)','#4bead7,#ad70ff'],[label('Negative','נגטיב'),'invert(1)','#0b122c,#c2e8ed']]],
   [label('Filters','מסננים'),[neutral,[label('Warm','חם'),'sepia(.34) saturate(1.28)','#f6ecbb,#f5b7a4'],[label('B&W','שחור־לבן'),'grayscale(1)','#bcbabb,#242528'],[label('Indie kid','אינדי'),'sepia(.65) saturate(1.6) contrast(1.12)','#ffde74,#fc9960'],[label('Cool','קר'),'hue-rotate(12deg) saturate(1.1) brightness(1.07)','#a9e4ff,#9d98ed'],[label('Pastel','פסטל'),'contrast(.82) saturate(.8) brightness(1.16)','#ffdfde,#b1c9ff']]],
   [label('Backgrounds','רקעים'),[neutral,[label('Sea','ים'),'#1d7787'],[label('Sky','שמיים'),'#829eea'],[label('Lilac','לילך'),'#be9cdc'],[label('Sunset','שקיעה'),'#ffa77d']]]
  ];
  const undo=button(label('Reset','איפוס'),'restore',()=>{s.picks=[0,0,0];s.light=s.soft=false;show(s.tab)});
  const light=button(label('Low light','תאורה חלשה'),'camBright',()=>{s.light=!s.light;update()});
  const soften=button(label('Soft contrast','ניגודיות רכה'),'smile',()=>{s.soft=!s.soft;update()});
  tools.append(undo,light,soften);
  s.picks=[0,0,0];s.tab=1;
  function update(){
   const {picks}=s;
   s.filter=[0,1].map(i=>options[i][1][picks[i]][1]).concat(s.light?'brightness(1.35)':'',s.soft?'contrast(.88)':'').filter(Boolean).join(' ');
   s.frameColor=options[2][1][picks[2]][1];
   s.live.style.filter=s.filter;
   s.view.style.backgroundColor=s.frameColor;
   s.screen.classList.toggle('camFramed',!!s.frameColor);
   light.setAttribute('aria-pressed',String(!!s.light));soften.setAttribute('aria-pressed',String(!!s.soft));
   undo.disabled=!(s.filter||s.frameColor);
   [...tabs.children].forEach((b,i)=>{b.setAttribute('aria-pressed',String(i===s.tab));b.classList.toggle('chosen',!!picks[i])});
   [...rail.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(i===picks[s.tab])))
  }
  function select(i){
   if(i===s.picks[s.tab])return;
   s.picks[s.tab]=i;update();toast(s,options[s.tab][1][i][0])
  }
  function show(tab){
   s.tab=tab;rail.replaceChildren();
   options[tab][1].forEach(([name,value,swatch],i)=>{
    const b=btn('','camSample',()=>{
     if(i===s.picks[s.tab])shutter(s);
     else{select(i);rail.scrollTo({left:i*b.offsetWidth,behavior:reduced.matches?'instant':'smooth'})}
    });
    b.setAttribute('aria-label',name);
    const disc=node('span');
    disc.style.background=swatch?.includes(',')?'linear-gradient('+swatch+')':swatch||value;
    b.append(disc);rail.append(b)
   });
   update();rail.scrollLeft=s.picks[tab]*rail.firstChild.offsetWidth
  }
  // Scrolling is native. Update the preview only when the centered swatch changes.
  rail.onscroll=()=>{
   if(!s.fx||!rail.clientWidth)return;
   const i=Math.round(rail.scrollLeft/rail.firstChild.offsetWidth);
   if(rail.children[i])select(i)
  };
  options.forEach(([title],i)=>tabs.append(btn(title,'',()=>show(i))));
  pane.append(tools,rail,tabs);s.el.append(pane);
  s.toggleFx=()=>{
   s.fx=!s.fx;toast(s,'');paint(s);
   if(s.fx)show(s.tab)
  }
 }
 function gestures(s){
  const points=new Map(),pad=s.view;
  let start,pinch,last;
  const distance=()=>{const [a,b]=points.values();return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)};
  pad.onpointerdown=e=>{
   if(s.file||e.button!==0)return;
   pad.setPointerCapture(e.pointerId);points.set(e.pointerId,e);
   if(points.size===1)start=e;
   else{start=null;pinch=s.zoom/Math.max(1,distance())}
  };
  pad.onpointermove=e=>{
   if(!points.has(e.pointerId))return;
   points.set(e.pointerId,e);
   if(points.size!==2)return;
   s.zoom=Math.max(1,Math.min(6,pinch*distance()));
   s.live.style.setProperty('--zoom',s.zoom);toast(s,s.zoom.toFixed(1)+'×')
  };
  pad.onpointerup=e=>{
   if(!points.delete(e.pointerId)||!start)return;
   const dx=e.clientX-start.clientX,dy=e.clientY-start.clientY;
   start=null;
   if(s.rec||s.busy||s.fx)return;
   if(Math.abs(dx)>48&&Math.abs(dx)>Math.abs(dy))switchMode(s,modes[modes.indexOf(s.mode)+(stage.dir==='rtl'?1:-1)*Math.sign(dx)]);
   else if(dy< -55&&s.mode!=='note')s.openGallery();
   else if(dy>55)s.collapse(true);
   else if(Math.hypot(dx,dy)<12){
    if(last&&e.timeStamp-last.timeStamp<330&&Math.hypot(e.clientX-last.clientX,e.clientY-last.clientY)<34){last=null;s.flip.click()}
    else last=e
   }
  };
  pad.onpointercancel=e=>{points.delete(e.pointerId);start=null};
  s.shutter.style.touchAction='none';
  s.shutter.oncontextmenu=e=>e.preventDefault();
  s.shutter.onpointerdown=e=>{
   s.skipClick=false;
   if(!e.isPrimary||e.button!==0||s.busy||s.rec)return;
   s.shutter.setPointerCapture(e.pointerId);
   const p=press={id:e.pointerId,y:e.clientY,contact:active};
   p.timer=setTimeout(()=>{
    if(press!==p||!current(s))return;
    p.opened=true;s.skipClick=true;
    if(s.mode==='photo')s.mode='video';
    record(s,p).catch(()=>fail(s))
   },320)
  }
 }
 function recents(s){
  const strip=s.strip=node('div','camStrip'),row=node('div','camRecents');
  s.openGallery=()=>{
   if(!current(s)||s.rec)return;
   const {contact,route}=s;back();window.waUpload.gallery(contact,route,true)
  };
  const grip=button(label('Show recent media','הצגת מדיה אחרונה'),null,()=>{
   if(dragged){dragged=false;return}
   if(strip.classList.contains('collapsed'))s.collapse(false);
   else s.openGallery()
  },'camGrip');
  s.collapse=value=>strip.classList.toggle('collapsed',value);
  let down,dragged;
  grip.onpointerdown=e=>{down=e.clientY;dragged=false;grip.setPointerCapture(e.pointerId)};
  grip.onpointerup=e=>{
   const dy=e.clientY-down;
   if(Math.abs(dy)<12)return;
   dragged=true;
   if(dy<0)s.openGallery();
   else s.collapse(true)
  };
  strip.append(grip,row);s.el.append(strip);
  s.mount=()=>s.unmount=window.genieGallery?.mount(row,{open:s.openGallery,choose:(ids,options)=>{
   if(!current(s)||s.rec)return;
   const {contact,route}=s;back();window.waUpload.galleryFiles(contact,route,ids,options)
  }})
 }
 function open(hold){
  if(window.GenieHost&&!window.GenieHost.cameraCapture?.())return false;
  if(session||!active||!window.waUpload?.route(active)||!shade.hidden||voiceNote||!navigator.mediaDevices?.getUserMedia)return false;
  const route=window.waUpload.route(active);
  if(!route)return false;
  draft.blur();hideEmojis();stopNotePlayback();
  const el=node('div','genieCam'),view=node('div','camView'),bar=node('div','camBar'),screen=node('div','camScreen');
  const s=session={el,view,screen,route,contact:active,mode:hold?'note':'photo',facing:hold?'user':'environment',live:node('video'),preview:node('video'),modes:node('div','camModes'),timer:node('span','camTime','00:00'),canvas:node('canvas','camStill'),tip:node('div','camTip'),returnLabel:shade.getAttribute('aria-label')};
  s.starting=!!hold;
  s.live.muted=true;s.live.playsInline=s.preview.playsInline=true;
  s.live.className='camLive';s.preview.className='camPlayback';
  // Android WebView's default video poster can stretch a play symbol over
  // the whole screen. Gate the camera on playing and keep real capture pixels
  // beneath playback until a decoded frame is available.
  const v=s.preview;
  v.onpause=v.onloadeddata=()=>{
   if(!current(s)||!v.paused||v.readyState<2)return;
   s.canvas.getContext('2d').drawImage(v,0,0,s.canvas.width,s.canvas.height);
   paint(s)
  };
  v.onplaying=()=>{if(current(s))paint(s)};
  v.onclick=()=>v.paused?v.play().catch(()=>fail(s,label('Preview failed','התצוגה המקדימה נכשלה'))):v.pause();
  s.play=button(label('Play','הפעלה'),'notePlay',()=>v.click(),'camPlay');
  const ring=node('div','camRing');
  ring.innerHTML='<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="49.35" fill="none" stroke="#84f5e1" stroke-width="1.3" pathLength="60"/></svg>';
  screen.append(s.live);view.append(screen,s.canvas,v,s.play,ring);
  s.close=button(label('Close','סגירה'),'x',()=>s.fx?s.toggleFx():back(),'camClose');
  s.close.append(iconEl('arrow'));
  s.flash=button(label('Flash','מבזק'),'camTorchOff',()=>flash(s),'camFlash');
  s.gallery=button(label('Gallery','גלריה'),'photo',()=>s.openGallery(),'camGallery');
  s.wand=button(label('Effects','אפקטים'),'camWand',()=>s.toggleFx(),'camWandKey');
  s.flip=button(label('Flip camera','החלפת מצלמה'),'camRotate',()=>{
   s.facing=s.facing==='user'?'environment':'user';lens(s).catch(()=>{if(!s.stopping)fail(s)})
  },'camFlip');
  s.shutter=button('',null,()=>{if(!s.skipClick)shutter(s);s.skipClick=false},'camShutter');
  s.trash=button(label('Discard','מחיקה'),'trash',back,'camTrash');
  s.send=button(label('Send','שליחה'),'dispatch',e=>sendVideo(s,e),'camSend');
  bindWhatsAppTap?.(s.send,()=>s.route==='whatsapp'&&{op:'beginUpload',kind:'upload',jid:s.contact.jid});
  for(const [mode,title] of [['video',label('Video','וידאו')],['photo',label('Photo','תמונה')],['note',label('Video note','הודעת וידאו')]]){
   const b=btn(title,'',()=>switchMode(s,mode));b.dataset.mode=mode;s.modes.append(b)
  }
  bar.append(s.gallery,s.wand,s.trash,s.shutter,s.flip,s.send);
  s.hint=node('div','camHint',label('↑ Slide up to lock','↑ החליקו למעלה לנעילה'));
  s.tip.hidden=s.hint.hidden=true;
  el.append(view,s.close,s.flash,s.timer,bar,s.modes,s.hint,s.tip);shade.replaceChildren(el);shade.classList.add('cameraOpen');shade.hidden=false;
  shade.setAttribute('aria-label',label('Camera','מצלמה'));
  by('room').inert=true;
  // Rotation changes the frame while an active capture keeps its stream.
  s.resize=new ResizeObserver(()=>centerMode(s));s.resize.observe(el);
  effects(s);recents(s);gestures(s);
  lens(s).then(()=>hold&&current(s)&&(hold===press||hold.locked)&&record(s,hold)).catch(()=>fail(s));
  return true
 }
 key.oncontextmenu=e=>e.preventDefault();
 key.style.touchAction='none';
 key.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0||!active||!window.waUpload?.route(active)||session)return;
  suppressTap=false;
  const p=press={id:e.pointerId,y:e.clientY,contact:active};
  p.timer=setTimeout(()=>{if(press===p&&active===p.contact&&open(p))p.opened=suppressTap=true},320)
 });
 document.addEventListener('pointermove',e=>{
  if(press?.id===e.pointerId&&press.opened&&session&&press.y-e.clientY>50*(session.el.getBoundingClientRect().width/session.el.offsetWidth||1)&&!press.locked){
   press.locked=session.locked=true;paint(session);
   toast(session,label('Locked','נעול'))
  }
 },true);
 function end(e){
  const p=press;if(!p||p.id!==e.pointerId)return;
  clearTimeout(p.timer);press=null;
  const s=session;
  if(!p.opened||!s)return;
  if(!p.locked){
   if(s.rec)finish(s);
   else back()
  }
 }
 document.addEventListener('pointerup',end,true);
 document.addEventListener('pointercancel',end,true);
 document.addEventListener('click',e=>{
  if(!key.disabled&&!key.dataset.blocked&&key.contains(e.target)&&(session||suppressTap&&e.detail||open(false))){suppressTap=false;e.preventDefault();e.stopImmediatePropagation()}
 },true);
 window.addEventListener('keydown',e=>{if(session&&e.key==='Escape'){e.stopImmediatePropagation();if(session.fx)session.toggleFx();else back()}},true);
 window.addEventListener('pagehide',back);
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&session&&!session.file)back()});
 return {back,open:()=>open(false)}
})();
