// Edits are normalized to the decoded media, independent of keyboard or device geometry.
function mediaEditor(u,state,l,current){
 const {media,preview,submit}=u,video=u.kind==='video',pane=preview.closest('.selPane');
 const source=u.blob,original={...u.meta};
 const crop=mediaCrop(media,preview,original,state,l,resize);
 let [w,h]=crop.size();
 const layers=state.layers??=[],overlay=node('canvas','meOverlay'),tools=node('div','meTools'),bar=node('div','meBar');
 const fonts=['sans-serif','serif','monospace','cursive'],filters=['none','grayscale(1)','sepia(.65)','saturate(1.5) contrast(1.1)'];
 const filterNames=[l('מקורי','Original'),l('שחור לבן','Mono'),l('חמים','Warm'),l('חי','Vivid')];
 let mode='',drag,dead=false,stop,color='#66edd4',thickness=3,sampler,discard;
 const changed=()=>state.crop||layers.length||state.filter||video&&(state.muted||state.start>0||state.end<media.duration);
 const mp4='video/mp4;codecs=avc1.42001f,mp4a.40.2';
 const editable=!video||!!(Number.isFinite(media.duration)&&window.MediaRecorder?.isTypeSupported(mp4)&&media.captureStream&&overlay.captureStream);
 // Keep the existing quality by default, including original unedited video.
 // Only a deliberate switch to Standard should trigger extra encoding.
 const standard=video?854:1600;
 function outputSize(reduced){
  if(!reduced&&!changed())return [w,h];
  const limit=reduced?standard:video?1280:2560,ratio=Math.min(1,limit/Math.max(w,h));
  const dim=n=>video?Math.max(2,Math.round(n*ratio/2)*2):Math.max(1,Math.round(n*ratio));
  return [dim(w),dim(h)]
 }
 if(!editable||Math.max(w,h)<=standard)state.reduced=false;
 const title=(b,t)=>{b.setAttribute('aria-label',t);b.title=t;return b};
 function control(parent,label,value,click){
  const b=title(btn(null,'meButton',click),label);
  b.append(typeof value==='string'?value:iconEl(value[0]));parent.append(b);return b
 }
 function fit(){
  const ratio=Math.min(preview.clientWidth/w,preview.clientHeight/h);
  crop.fit(w*ratio,h*ratio);
  overlay.style.width=w*ratio+'px';overlay.style.height=h*ratio+'px'
 }
 function draw(ctx,W,H){
  const factor=W/390;
  ctx.save();ctx.scale(factor,factor);
  const height=H/factor;
  for(const obj of layers){
   ctx.save();ctx.translate(obj.x*390,obj.y*height);
   if(obj.points){
    ctx.lineCap=ctx.lineJoin='round';ctx.strokeStyle=obj.color;ctx.lineWidth=obj.width;
    ctx.beginPath();for(const [x,y] of obj.points)ctx.lineTo(x*390,y*height);ctx.stroke()
   }else{
    const size=obj.size,lines=obj.text.split('\n');
    ctx.font='bold '+size+'px '+fonts[obj.font];ctx.textBaseline='middle';ctx.textAlign='center';
    ctx.direction=/^[\s\d]*[\u0590-\u08ff]/.test(obj.text)?'rtl':'ltr';
    const width=Math.min(364,Math.max(...lines.map(t=>ctx.measureText(t).width)))+16;
    const high=size*1.25*lines.length+8;
    obj.bounds=[width/780,high/height/2];
    if(obj.bg){
     ctx.fillStyle=obj.bg===1?'#10131bf2':'#fffffff2';ctx.beginPath();ctx.roundRect(-width/2,-high/2,width,high,9);ctx.fill()
    }else{ctx.shadowColor='#000b';ctx.shadowBlur=4*factor}
    ctx.fillStyle=obj.color;
    lines.forEach((t,i)=>ctx.fillText(t,0,(i-(lines.length-1)/2)*size*1.25,364))
   }
   ctx.restore()
  }
  ctx.restore()
 }
 function paint(){
  const ctx=overlay.getContext('2d');ctx.clearRect(0,0,overlay.width,overlay.height);
  draw(ctx,overlay.width,overlay.height);media.style.filter=filters[state.filter||0]
 }
 function resize(){
  [w,h]=crop.size();
  const scale=Math.min(1,1280/Math.max(w,h));
  overlay.width=Math.max(1,Math.round(w*scale));overlay.height=Math.max(1,Math.round(h*scale));
  fit();paint()
 }
 resize();
 preview.append(overlay);pane.classList.add('meReview');pane.querySelector('.selHead').insertBefore(tools,u.close);
 preview.after(bar);
 const observer=new ResizeObserver(fit);observer.observe(preview);fit();
 function finish(){
  if(mode==='crop')crop.end();
  preview.querySelector('.meHue')?.remove();
  mode='';bar.replaceChildren();pane.removeAttribute('data-mode');tools.hidden=false;
  if(video)media.controls=!editable;
  paint()
 }
 function enter(m){
  if(u.transfer||stop)return;
  media.pause?.();mode=m;pane.dataset.mode=m;tools.hidden=true;bar.replaceChildren();
  if(video)media.controls=false
 }
 function done(){control(bar,l('סיום','Done'),['local'],finish)}
 function palette(initial,change){
  const input=title(node('input','meColor'),l('צבע','Color'));input.type='color';input.value=initial;
  input.oninput=()=>{color=input.value;change(color);paint()};bar.append(input)
 }
 function textEdit(obj){
  enter('text');
  const field=node('input','meText');field.type='text';field.dir='auto';field.placeholder=l('הוספת טקסט','Add text');
  field.value=obj?.text||'';bar.append(field);
  const value=obj||{x:.5,y:.5,text:'',size:26,font:0,bg:1,color};
  const update=()=>{
   value.text=field.value;
   const i=layers.indexOf(value);
   if(i<0&&value.text)layers.push(value);
   if(i>=0&&!value.text)layers.splice(i,1);
   paint()
  };
  field.oninput=update;
  field.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();finish()}};
  palette(value.color,c=>value.color=c);
  control(bar,l('גופן','Font'),'Aa',e=>{value.font=(value.font+1)%fonts.length;e.currentTarget.style.fontFamily=fonts[value.font];paint()});
  control(bar,l('רקע','Background'),'▣',()=>{value.bg=(value.bg+1)%3;paint()});
  control(bar,l('גודל','Size'),'↕',()=>{value.size=value.size>=42?18:value.size+8;paint()});
  done();field.focus({preventScroll:true})
 }
 function pen(){
  enter('draw');palette(color,()=>{});
  const hue=title(node('input','meHue'),l('גוון','Hue'));
  hue.type='range';hue.min=0;hue.max=359;hue.value=167;
  hue.oninput=()=>{
   color='hsl('+hue.value+' 100% 55%)';hue.style.setProperty('--pen',color);
   const c=overlay.getContext('2d');c.fillStyle=color;color=c.fillStyle;
   bar.querySelector('.meColor').value=color
  };
  preview.append(hue);
  for(const width of [3,7,14,22]){
   const b=control(bar,l('עובי ','Width ')+width,'●',()=>{thickness=width;for(const el of bar.querySelectorAll('[data-width]'))el.setAttribute('aria-pressed',String(el===b))});
   b.style.fontSize=(width+6)+'px';b.dataset.width=width;b.setAttribute('aria-pressed',String(thickness===width))
  }
  control(bar,l('ביטול קו','Undo stroke'),'↶',()=>{const i=layers.findLastIndex(o=>o.points);if(i>=0)layers.splice(i,1);paint()});
  done()
 }
 function filter(){
  enter('filter');
  filterNames.forEach((name,i)=>control(bar,name,name,()=>{state.filter=i;finish()}));done()
 }
 if(editable){
  control(tools,l('מסננים','Filters'),'◐',filter);
  control(tools,l('מדבקות','Stickers'),'☺',()=>{
   enter('emoji');
   for(const text of ['❤️','😂','😍','🥳','👍','🔥','✨','🙏','😎','😮','🤗','🥹','💙','🌈','⭐','🌴','🍀','🌻','🌞','🌙','☕','🎈','🎉','🎂','📌','💯','✅','🚀','😻','🐶','🦋','🐬'])control(bar,text,text,()=>{
    layers.push({text,x:.5,y:.5,font:0,bg:0,color,size:42});finish()
   });done()
  });
  control(tools,l('טקסט','Text'),'Aa',()=>textEdit());
  control(tools,l('ציור','Draw'),['write'],pen);
  if(Math.max(w,h)>standard){
   const label=l('איכות המדיה','Media quality');
   const quality=control(tools,label,'HD',()=>{
    enter('quality');
    for(const reduced of [true,false]){
     const name=reduced?l('רגילה','Standard'):'HD';
     const choice=control(bar,name,name,()=>{
      state.reduced=reduced;syncQuality();finish();quality.focus({preventScroll:true})
     });
     choice.classList.add('meResolution');
     choice.setAttribute('aria-pressed',String(reduced===!!state.reduced));
     const size=node('bdi','',outputSize(reduced).join(' × '));size.dir='ltr';
     choice.append(size);title(choice,name+' · '+size.textContent)
    }
    bar.querySelector('[aria-pressed=true]').focus({preventScroll:true})
   });
   function syncQuality(){
    quality.textContent=state.reduced?'SD':'HD';
    title(quality,label+' · '+quality.textContent)
   }
   quality.classList.add('meQuality');syncQuality()
  }
 }
 if(editable){
  lineArt.meCrop='M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14';
  control(tools,l('חיתוך וסיבוב','Crop and rotate'),['meCrop'],()=>{
   enter('crop');crop.open((...args)=>control(bar,...args),finish)
  }).classList.add('meCrop')
 }
 if(u.save)control(tools,l('שמירת עותק','Save a copy'),['saveFile'],e=>{
  if(e.isTrusted)u.save()
 }).classList.add('meSave');
 const trash=node('div','meTrash');trash.append(iconEl('trash'));preview.append(trash);
 const point=e=>{const r=overlay.getBoundingClientRect();return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]};
 overlay.onpointerdown=e=>{
  if(!editable||stop||u.transfer||drag||mode&&mode!=='draw')return;
  const [x,y]=point(e);let obj;
  if(mode==='draw'){
   obj={x:0,y:0,points:[[x,y],[x+.0001,y]],color,width:thickness};layers.push(obj);paint()
  }else obj=layers.findLast(o=>o.bounds&&Math.abs(o.x-x)<o.bounds[0]&&Math.abs(o.y-y)<o.bounds[1]);
  drag={id:e.pointerId,obj,x,y,dx:x-(obj?.x||0),dy:y-(obj?.y||0)};overlay.setPointerCapture(e.pointerId)
 };
 overlay.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return;
  const [x,y]=point(e),o=drag.obj;if(!o)return;
  if(o.points)o.points.push([x,y]);
  else{
   const snap=n=>Math.abs(n-.5)<.018?.5:Math.max(0,Math.min(1,n));
   o.x=snap(x-drag.dx);o.y=snap(y-drag.dy);
   preview.toggleAttribute('data-v',o.x===.5);preview.toggleAttribute('data-h',o.y===.5);
   const r=trash.getBoundingClientRect();drag.remove=Math.hypot(e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2)<r.width;
   trash.classList.add('moving');trash.classList.toggle('over',drag.remove)
  }
  paint()
 };
 overlay.onpointerup=overlay.onpointercancel=e=>{
  if(drag?.id!==e.pointerId)return;
  const [x,y]=point(e),{obj,remove,x:a,y:b}=drag;drag=null;
  preview.removeAttribute('data-v');preview.removeAttribute('data-h');trash.className='meTrash';
  if(e.type==='pointercancel')return;
  if(remove){layers.splice(layers.indexOf(obj),1);paint()}
  else if(!obj&&b-y>.14)filter();
  else if(!obj&&u.album&&Math.abs(x-a)>.2)u.album.step(x<a?1:-1);
  else if(Math.hypot(x-a,y-b)<.02){
   if(obj?.bounds)textEdit(obj);
   else if(!obj&&video)media.paused?media.play().catch(()=>{}):media.pause()
  }
 };
 let timeline;
 if(video){
  media.controls=!editable;
  state.start??=0;state.end??=media.duration;media.muted=!!state.muted;
  if(state.start)media.currentTime=state.start;
  if(editable){
   timeline=node('div','meTimeline');timeline.dir='ltr';preview.before(timeline);
   const mute=control(timeline,l('השתקה','Mute'),'♫',()=>{media.muted=state.muted=!state.muted;mute.setAttribute('aria-pressed',String(state.muted));mute.textContent=state.muted?'×':'♫'});
   mute.setAttribute('aria-pressed',String(media.muted));if(media.muted)mute.textContent='×';
   const track=node('div','meTrack'),duration=node('small');timeline.append(track,duration);
   const update=()=>{
    duration.textContent=noteClock(Math.ceil(state.end-state.start));
    track.style.setProperty('--a',state.start/media.duration*100+'%');track.style.setProperty('--b',state.end/media.duration*100+'%')
   };
   for(const key of ['start','end']){
    const range=title(node('input'),key==='start'?l('התחלה','Trim start'):l('סוף','Trim end'));
    range.type='range';range.min=0;range.max=media.duration;range.step='any';range.value=state[key];
    range.oninput=()=>{
     media.pause();const min=Math.min(.25,media.duration);
     state[key]=key==='start'?Math.min(+range.value,state.end-min):Math.max(+range.value,state.start+min);
     range.value=state[key];media.currentTime=state[key];update()
    };track.append(range)
   }
   update();
   // A single short-lived decoder samples the trim rail. Stop as soon as
   // the user starts playback, leaves the item or begins encoding.
   const strip=node('canvas');strip.width=512;strip.height=60;track.prepend(strip);
   const sample=sampler=node('video');sample.muted=sample.playsInline=true;
   let i=0;
   function seek(){sample.currentTime=media.duration*(i+.5)/8}
   sample.onloadeddata=seek;
   sample.onseeked=()=>{
    if(dead||sample!==sampler)return;
    const w=sample.videoWidth,h=sample.videoHeight,side=Math.min(w,h);
    strip.getContext('2d').drawImage(sample,(w-side)/2,(h-side)/2,side,side,i*64,0,64,60);
    if(++i<8)seek();else releaseSampler()
   };
   sample.src=media.src;
   const play=node('span','mePlay');play.append(iconEl('notePlay'));preview.append(play);
   media.onpause=()=>play.hidden=false;
   media.ontimeupdate=()=>{if(!stop&&!media.paused&&media.currentTime>=state.end){media.pause();media.currentTime=state.start}};
   media.onplay=()=>{releaseSampler();play.hidden=true;if(media.currentTime<state.start||media.currentTime>=state.end)media.currentTime=state.start}
  }
 }
 paint();
 function render(c){
  const ctx=c.getContext('2d');ctx.filter=filters[state.filter||0];crop.render(ctx,c.width,c.height);ctx.filter='none';draw(ctx,c.width,c.height)
 }
 function releaseSampler(){
  if(!sampler)return;
  sampler.onloadeddata=sampler.onseeked=null;sampler.removeAttribute('src');sampler.load();sampler=null
 }
 async function encode(c){
  releaseSampler();
  const stream=c.captureStream(30),parts=[];let raf,input,rec;
  try{
   await new Promise((resolve,reject)=>{
    stop=reject;
    if(media.currentTime===state.start&&!media.seeking)return resolve();
    media.onseeked=resolve;media.onerror=reject;media.currentTime=state.start
   });
   await media.play();
   if(dead)throw Error();
   input=media.captureStream();
   if(!state.muted){
    const audio=input.getAudioTracks()[0];
    if(!audio&&media.webkitAudioDecodedByteCount>0)throw Error();
    if(audio)stream.addTrack(audio)
   }
   rec=new MediaRecorder(stream,{mimeType:mp4,...(state.reduced?{videoBitsPerSecond:1200000}:{})});
   await new Promise((resolve,reject)=>{
    let failed=false;
    const finish=()=>{cancelAnimationFrame(raf);if(rec.state!=='inactive')rec.stop()};
    stop=()=>{failed=true;finish()};
    rec.onerror=reject;rec.ondataavailable=e=>{if(e.data.size)parts.push(e.data)};
    rec.onstop=()=>failed?reject():resolve();
    media.onended=finish;media.onerror=stop;
    const frame=()=>{
     if(document.hidden||dead)return stop();
     render(c);u.progress.value=media.currentTime-state.start;
     if(media.currentTime>=state.end)return finish();
     raf=requestAnimationFrame(frame)
    };
    rec.start(1000);frame()
   });
   if(!parts.length)throw Error();
   return new Blob(parts,{type:'video/mp4'})
  }finally{
   media.pause();cancelAnimationFrame(raf);media.onended=media.onerror=media.onseeked=null;
   if(rec?.state==='recording')rec.stop();
   for(const s of [input,stream])s?.getTracks().forEach(t=>t.stop())
  }
 }
 return {
  back(){
   if(mode){finish();return true}
   if(discard){discard.remove();discard=null;return true}
   if(!changed()||u.transfer||u.confirming||u.submit.hidden)return false;
   discard=node('div','meDiscard');discard.setAttribute('role','alertdialog');
   const card=node('div');card.append(node('strong','',l('למחוק את העריכות?','Discard edits?')));
   control(card,l('חזרה','Cancel'),l('חזרה','Cancel'),()=>{discard.remove();discard=null});
   control(card,l('מחיקה','Discard'),l('מחיקה','Discard'),()=>window.waUpload.leaveReview());
   discard.append(card);pane.append(discard);card.querySelector('button').focus();return true
  },
  dispose(){dead=true;releaseSampler();stop?.();observer.disconnect();for(const e of [bar,overlay,trash,tools,timeline])e?.remove();pane.classList.remove('meReview');pane.removeAttribute('data-mode')},
  async apply(){
   if(mode)finish();
   u.meta={...original};u.blob=source;
   if(!changed()&&!state.reduced)return;
   const c=node('canvas');
   [c.width,c.height]=outputSize(state.reduced);
   const list=pane.querySelector('.selList');
   list.inert=tools.inert=true;
   try{
    media.pause?.();
    if(video){
     u.progress.hidden=false;u.progress.max=state.end-state.start;u.status.textContent=l('מכין סרטון…','Rendering video…');
     u.blob=await encode(c);u.meta.seconds=Math.ceil(state.end-state.start)
    }else{
     render(c);u.blob=await new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(),'image/jpeg',state.reduced?.8:.92))
    }
    if(!current())throw Error();
    const thumb=node('canvas'),r=Math.min(1,180/Math.max(c.width,c.height));
    thumb.width=Math.max(1,c.width*r);thumb.height=Math.max(1,c.height*r);
    thumb.getContext('2d').drawImage(c,0,0,thumb.width,thumb.height);
    if(video)u.meta.mime='video/mp4';
    Object.assign(u.meta,{width:c.width,height:c.height,thumbnail:thumb.toDataURL('image/jpeg',.7).split(',')[1]})
   }finally{
    stop=null;if(current()){list.inert=tools.inert=false;u.progress.hidden=true}
   }
  }
 }
}
