// Voice notes use MediaRecorder. Linked notes require a preview and host confirmation.
let voiceNote=null,notePlayback=null;
const recordings=new Map(),noteTray=by('voiceNote'),recordKey=by('record');
const noteClock=seconds=>seconds>=3600?Math.floor(seconds/3600)+':'+callTime(Math.floor(seconds%3600)).padStart(5,'0'):callTime(Math.max(0,Math.floor(seconds)));
const noteElapsed=s=>s.elapsed+(s.since===null?0:performance.now()-s.since);
function slideHint(){
 return stage.dir==='rtl'?'החלקה ימינה לביטול · למעלה לנעילה':'החלקה שמאלה לביטול · למעלה לנעילה'
}
function paintNote(s){
 const pending=!s.rec,paused=s.rec?.state==='paused';
 noteTray.classList.toggle('holding',!!s.pointer);
 noteTray.classList.toggle('paused',paused);
 noteTray.classList.toggle('pending',pending);
 if(!by('sendNote').querySelector('.mic'))by('sendNote').innerHTML=graphic('mic')+graphic('dispatch');
 by('pauseNote').replaceChildren(iconEl(paused?'notePlay':'notePause'),paused?'המשך':'השהיה');
 by('pauseNote').disabled=by('sendNote').disabled=pending||!!s.pointer;
 by('hearOnce').hidden=!!s.contact.wa&&s.route!=='whatsapp';
 by('hearOnce').setAttribute('aria-pressed',s.once);
 by('noteHint').textContent=s.pointer?.cancel?'שחרור לביטול':pending?'ממתינה למיקרופון…':slideHint()
}
// A fixed 512-byte envelope for any duration. Use elapsed recording time,
// excluding pauses, so varying display refresh rates don't shift the peaks.
function noteEnvelope(){
 const peaks=new Uint8Array(512);
 let step=65;
 function fit(ms){
  while(ms>step*peaks.length){
   for(let i=0;i<256;i++)peaks[i]=Math.max(peaks[i*2],peaks[i*2+1]);
   peaks.fill(0,256);step*=2
  }
 }
 return {
  observe(ms,rms){
   fit(ms);
   const bin=Math.max(0,Math.ceil(ms/step)-1);
   // Compression preserves quiet speech and leaves silence at zero.
   peaks[bin]=Math.max(peaks[bin],Math.round(100*Math.log1p(rms)/Math.log(129)))
  },
  encode(ms){
   fit(ms);
   const width=ms/(64*step),wave=new Uint8Array(64);
   for(let i=0;i<64;i++){
    for(let j=Math.floor(i*width);j<(i+1)*width;j++)wave[i]=Math.max(wave[i],peaks[j])
   }
   return btoa(String.fromCharCode(...wave))
  }
 }
}
function drawNote(s){
 if(voiceNote!==s)return;
 const duration=noteElapsed(s);
 noteTray.querySelector('time').textContent=noteClock(duration/1000);
 // The newest sample is always at the right edge, independent of UI direction.
 if(s.rec?.state==='recording'&&duration-s.last>=65){
  s.last=duration;
  s.analyser.getByteTimeDomainData(s.data);
  let rms=0;
  for(const n of s.data)rms+=(n-128)**2;
  const amplitude=Math.sqrt(rms/s.data.length);
  s.heights.unshift(Math.min(60,5+amplitude*3.8));
  s.envelope?.observe(duration,amplitude);
  if(s.heights.length>42)s.heights.pop()
 }
 const ctx=noteTray.querySelector('canvas').getContext('2d');
 ctx.clearRect(0,0,420,68);
 ctx.fillStyle='#a0fff3';
 s.heights.forEach((h,i)=>{
  ctx.beginPath();ctx.roundRect(414-i*10,34-h/2,5,h,2.5);ctx.fill()
 });
 s.frame=requestAnimationFrame(()=>drawNote(s))
}
// A reversible playhead. Geometry follows the line, then the glass and the
// controls catch up. Audio starts and stops independently of this animation.
const noteForm=by('sendForm');
let noteMotion=null;
function settleNoteTray(open){
 if(noteMotion)cancelAnimationFrame(noteMotion.frame);
 noteMotion=null;
 noteTray.hidden=!open;noteForm.hidden=open;
 noteTray.inert=!open;noteForm.inert=open;
 composer.removeAttribute('data-morph');
 composer.style.removeProperty('height');
 for(const key of ['--input-alpha','--tray-alpha','--meter-alpha','--actions-alpha','--trail','--glint-x'])
  composer.style.removeProperty(key);
 syncThread()
}
function moveNoteTray(open,oldHeight){
 if(document.hidden||reduced.matches||!active||tab!=='chat')return settleNoteTray(open);
 const m=noteMotion||{p:open?0:1};
 cancelAnimationFrame(m.frame);
 const now=performance.now();
 noteMotion=m;
 noteTray.hidden=noteForm.hidden=false;
 noteTray.inert=!open;noteForm.inert=open;
 // Both rows share the same bottom edge for the whole gesture, including
 // permission waits, tap-to-lock and interruptions.
 composer.dataset.morph=open?'opening':'closing';
 const top=parseFloat(getComputedStyle(composer).paddingTop);
 const normal=top+noteForm.offsetHeight+(by('quoteBox').hidden?0:by('quoteBox').offsetHeight+6);
 const expanded=top+noteTray.offsetHeight;
 m.rest=open?(m.rest??oldHeight):normal;
 let lastFrame=now;
 const pinned=stream.scrollHeight-stream.clientHeight-stream.scrollTop<4;
 function frame(t){
  if(noteMotion!==m)return;
  const delta=Math.min(34,Math.max(0,t-lastFrame));
  lastFrame=Math.max(lastFrame,t);
  const p=m.p=clamp(m.p+delta/(open?455:-355));
  const lift=curve(p/.8),tray=curve((p-.08)/.81);
  const meter=curve((p-.24)/.75),actions=curve((p-.34)/.58);
  const glint=curve(p/.94);
  composer.style.height=mix(m.rest,expanded,lift)+'px';
  composer.style.setProperty('--input-alpha',1-curve((p-.04)/.44));
  composer.style.setProperty('--tray-alpha',tray);
  composer.style.setProperty('--meter-alpha',meter);
  composer.style.setProperty('--actions-alpha',actions);
  composer.style.setProperty('--trail',4*glint*(1-glint));
  composer.style.setProperty('--glint-x',((stage.dir==='rtl'?glint:1-glint)*88+6)+'%');
  syncThread();
  if(pinned)stream.scrollTop=stream.scrollHeight;
  if(p===(open?1:0))return settleNoteTray(open);
  m.frame=requestAnimationFrame(frame)
 }
 frame(now)
}
function finishNote(send){
 const s=voiceNote;if(!s)return;
 voiceNote=null;
 const ms=noteElapsed(s);
 s.post=!!(send&&s.rec&&ms>=350&&s.contact===active&&!document.hidden);
 if(send&&!s.post)notice('ההקלטה קצרה מדי');
 cancelAnimationFrame(s.frame);
 if(s.rec&&s.rec.state!=='inactive')s.rec.stop();
 s.source?.disconnect();s.audio?.close().catch(()=>{});
 s.media?.getTracks().forEach(t=>t.stop());
 if(arm?.listening)resetListener(arm,120);
 noteForm.hidden=false;
 by('room').removeAttribute('data-recording');
 by('quoteBox').hidden=!quote&&!previewURL;
 if(s.post){
  s.seconds=Math.max(1,Math.round(ms/1000));
  if(s.envelope)s.waveform=s.envelope.encode(ms);
  if(!s.contact.wa)setReply()
 }
 moveNoteTray(false)
}
function deliverNote(s){
 if(!s.post||!s.chunks.length)return;
 const blob=new Blob(s.chunks,{type:s.rec.mimeType||s.chunks[0].type});
 s.chunks.length=0;
 if(!blob.size)return;
 if(s.contact.wa)return window.waUpload.note(s,blob);
 const t=s.contact,msg={text:'',note:crypto.randomUUID(),seconds:s.seconds,once:s.once,at:Date.now(),mine:true,local:true,reply:s.reply};
 recordings.set(msg.note,URL.createObjectURL(blob));
 t.posts.push(msg);t.archived=false;chats.splice(chats.indexOf(t),1);chats.unshift(t);
 saveChat();
 if(active===t){
  const oldTop=stream.scrollTop;
  const row=addPost(msg);stream.scrollTop=stream.scrollHeight;
  if(!reduced.matches){
   const delta=Math.min(row.offsetHeight+12,stream.scrollTop-oldTop);
   const timing={duration:340,easing:'cubic-bezier(.22,.66,.24,1)'};
   for(let el=row.previousElementSibling;el&&el.offsetTop+el.offsetHeight>=oldTop;el=el.previousElementSibling){
    el.animate([{translate:'0 '+delta+'px'},{translate:'0 0'}],timing)
   }
   row.animate([{opacity:0,translate:'0 '+Math.max(18,delta)+'px'},{opacity:1,translate:'0 0'}],timing)
  }
 }
 else makeList()
}
async function beginNote(e){
 if(voiceNote||!active||document.hidden||by('sendForm').hidden||!by('send').hidden)return;
 const route=active.wa?window.waUpload.route(active):null;
 if(active.wa?!route:window.chatFeeds?.external())return;
 if(call||dictate?.on){notice('כדי להקליט הודעה צריך לסיים את השיחה עם ג׳יני');return}
 if(!window.MediaRecorder||!navigator.mediaDevices?.getUserMedia){notice('הקלטה לא זמינה בדפדפן הזה');return}
 const oldHeight=composer.offsetHeight;
 if(dictate)endDictation();
 stopNotePlayback();hideEmojis();draft.blur();
 const s=voiceNote={contact:active,route,reply:quote,target:replyTarget,envelope:active.wa?noteEnvelope():null,elapsed:0,since:null,once:false,chunks:[],heights:[],last:0,
  pointer:e?{id:e.pointerId,x:e.clientX,y:e.clientY,at:performance.now()}:null};
 if(e)composer.setPointerCapture(e.pointerId);
 by('quoteBox').hidden=true;
 by('room').setAttribute('data-recording','');
 noteTray.hidden=false;noteTray.classList.remove('cancelling');paintNote(s);drawNote(s);moveNoteTray(true,oldHeight);
 try{
  s.audio=context();s.audio.resume().catch(()=>{});
  const media=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,noiseSuppression:true},video:false});
  if(voiceNote!==s){media.getTracks().forEach(t=>t.stop());return}
  s.media=media;
  s.source=s.audio.createMediaStreamSource(media);
  s.analyser=s.audio.createAnalyser();s.analyser.fftSize=1024;s.data=new Uint8Array(1024);s.source.connect(s.analyser);
  const mimeType=active.wa&&['audio/ogg;codecs=opus','audio/webm;codecs=opus'].find(type=>MediaRecorder.isTypeSupported(type));
  if(active.wa&&!mimeType){finishNote(false);notice('הקלטת Opus אינה זמינה במכשיר הזה');return}
  s.rec=new MediaRecorder(media,mimeType?{mimeType,audioBitsPerSecond:48000}:{});
  s.rec.ondataavailable=ev=>{
   if(!ev.data.size)return;
   s.chunks.push(ev.data);
   // Retain blob handles, never materialize the recording as one byte array.
   if(s.chunks.length===128)s.chunks=[new Blob(s.chunks,{type:s.rec.mimeType||s.chunks[0].type})]
  };
  s.rec.onstop=()=>{if(voiceNote===s)finishNote(false);else deliverNote(s)};
  s.rec.onerror=()=>{s.post=false;if(voiceNote===s){finishNote(false);notice('ההקלטה נקטעה')}};
  media.getAudioTracks()[0].onended=()=>{if(voiceNote===s)finishNote(false)};
  s.rec.start(4000);s.since=performance.now();paintNote(s)
 }catch{
  if(voiceNote===s){finishNote(false);notice('אי אפשר להקליט. כדאי לבדוק את הרשאת המיקרופון.')}
 }
}
recordKey.oncontextmenu=e=>e.preventDefault();
recordKey.onpointerdown=e=>{if(e.button===0&&e.isPrimary){e.preventDefault();beginNote(e)}};
recordKey.onclick=e=>{if(!e.detail)beginNote()};
composer.onpointermove=e=>{
 const s=voiceNote,p=s?.pointer;if(!p||p.id!==e.pointerId)return;
 const scale=stage.getBoundingClientRect().width/W;
 const dx=(e.clientX-p.x)/scale*(stage.dir==='rtl'?-1:1),dy=(e.clientY-p.y)/scale;
 if(dy<-60&&dx>-68){s.pointer=null;noteTray.classList.remove('cancelling');paintNote(s);return}
 p.cancel=dx<-68;noteTray.classList.toggle('cancelling',p.cancel);
 by('noteHint').textContent=p.cancel?'שחרור לביטול':slideHint()
};
composer.onpointerup=e=>{
 const s=voiceNote,p=s?.pointer;if(!p||p.id!==e.pointerId)return;
 s.pointer=null;
 if(p.cancel)return finishNote(false);
 if(performance.now()-p.at>440)return finishNote(true);
 paintNote(s)
};
composer.onpointercancel=composer.onlostpointercapture=e=>{if(voiceNote?.pointer?.id===e.pointerId)finishNote(false)};
by('trashNote').onclick=()=>finishNote(false);
// Mobile browsers can retarget the initiating tap to the new button.
by('sendNote').onpointerdown=()=>{if(voiceNote)voiceNote.sendPressed=true};
by('sendNote').onpointercancel=()=>{if(voiceNote)voiceNote.sendPressed=false};
by('sendNote').onclick=e=>{if(!e.detail||voiceNote?.sendPressed)finishNote(true)};
by('hearOnce').onclick=()=>{
 const s=voiceNote;if(!s||by('hearOnce').hidden)return;
 s.once=!s.once;paintNote(s)
};
by('pauseNote').onclick=()=>{
 const s=voiceNote;if(!s?.rec)return;
 if(s.rec.state==='paused'){
  s.media.getAudioTracks().forEach(t=>t.enabled=true);s.rec.resume();s.since=performance.now()
 }else{s.elapsed=noteElapsed(s);s.since=null;s.rec.pause();s.media.getAudioTracks().forEach(t=>t.enabled=false)}
 paintNote(s)
};
function stopNotePlayback(){notePlayback?.pause();notePlayback=null;window.waPlayback?.pause()}
function renderNote(post,bubble){
 const url=recordings.get(post.note);
 if(!url){bubble.append(node('span','noteOnce',post.played?'ההודעה הושמעה':'ההקלטה זמינה רק עד לרענון'));return}
 const audio=new Audio(url),row=node('div','noteAudio'),time=node('time','',noteClock(post.seconds));
 const play=dockBtn('notePlay','השמעה',()=>{if(!audio.paused)return audio.pause();stopNotePlayback();notePlayback=audio;audio.play().catch(()=>notice('לא ניתן להשמיע את ההקלטה'))});
 const scrub=node('input');scrub.type='range';scrub.min=0;scrub.max=post.seconds;scrub.step=.01;scrub.value=0;scrub.setAttribute('aria-label','מיקום בהקלטה');
 scrub.oninput=()=>{audio.currentTime=+scrub.value};
 audio.ontimeupdate=()=>{if(Number.isFinite(audio.duration))scrub.max=audio.duration;scrub.value=audio.currentTime;time.textContent=noteClock(audio.currentTime)};
 audio.onplay=()=>{play.innerHTML=graphic('notePause');play.setAttribute('aria-label','השהיה')};
 audio.onpause=()=>{play.innerHTML=graphic('notePlay');play.setAttribute('aria-label','השמעה')};
 audio.onended=()=>{
  if(!post.once){scrub.value=0;time.textContent=noteClock(post.seconds);return}
  post.played=true;recordings.delete(post.note);URL.revokeObjectURL(url);audio.removeAttribute('src');row.replaceWith(node('span','noteOnce','ההודעה הושמעה'));saveChat()
 };
 row.onclick=e=>e.stopPropagation();
 const once=node('span','noteOnce','האזנה אחת');
 if(post.once)once.prepend(by('hearOnce').querySelector('svg').cloneNode(true));
 row.append(play,post.once?once:scrub,time);bubble.append(row)
}
window.addEventListener('pagehide',()=>finishNote(false));
document.addEventListener('visibilitychange',()=>{if(document.hidden){finishNote(false);stopNotePlayback()}});
