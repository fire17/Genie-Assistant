// Voice notes use MediaRecorder. Release or Send submits a recording once. Interrupted notes stay in drafts.
let voiceNote=null,notePlayback=null;
const recordings=new Map(),noteTray=by('voiceNote'),recordKey=by('record');
const noteClock=seconds=>seconds>=3600?Math.floor(seconds/3600)+':'+callTime(Math.floor(seconds%3600)).padStart(5,'0'):callTime(Math.max(0,Math.floor(seconds)));
const noteElapsed=s=>s.elapsed+(s.since===null?0:performance.now()-s.since);
const noteText=(en,he)=>stage.dir==='rtl'?he:en;
function notePress(e){
 return {id:e.pointerId,x:e.clientX,y:e.clientY,at:performance.now()}
}
function moveNotePress(e,p,tray,hint){
 const scale=surfaceScale();
 const dx=(e.clientX-p.x)/scale*(stage.dir==='rtl'?-1:1),dy=(e.clientY-p.y)/scale;
 if(dy<-60&&dx>-68){
  tray.classList.remove('cancelling');tray.style.removeProperty('--lockLift');return true
 }
 tray.style.setProperty('--lockLift',Math.max(0,Math.min(1,-dy/60)));
 p.cancel=dx<-68;tray.classList.toggle('cancelling',p.cancel);
 hint.textContent=p.cancel?noteText('Release to cancel','שחרור לביטול'):slideHint();
 return false
}
function slideHint(){
 return noteText('‹  Slide to cancel','החלקה לביטול  ›')
}
const lockNote=node('span','noteLock');
lockNote.setAttribute('aria-hidden','true');
lockNote.innerHTML='<svg viewBox="0 0 24 40" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10" width="14" height="11" rx="2" fill="currentColor"/><path d="M8 10V7a4 4 0 0 1 8 0v3M8 34l4-4 4 4"/></svg>';
noteTray.append(lockNote);
const reviewNote=node('button','icon'),noteMeter=noteTray.querySelector('.noteMeter');
reviewNote.id='reviewNote';reviewNote.type='button';
const noteTrack=node('div','noteTrack'),seekNote=node('input');
seekNote.type='range';seekNote.min=0;seekNote.step=.01;seekNote.dir='ltr';
noteMeter.prepend(reviewNote);
noteMeter.querySelector('canvas').before(noteTrack);
noteTrack.append(noteMeter.querySelector('canvas'),seekNote);
function stopReview(s){
 s.reviewPending=false;
 const a=s.review;
 if(!a)return;
 s.review=null;a.onpause=a.onplay=a.ontimeupdate=a.onended=null;
 a.pause();URL.revokeObjectURL(a.src);a.removeAttribute('src');a.load()
}
function paintReview(s){
 if(voiceNote!==s||!pausedNote(s))return;
 const a=s.review,time=a?.currentTime||0,playing=a&&!a.paused;
 const length=Number.isFinite(a?.duration)?a.duration:s.elapsed/1000;
 reviewNote.disabled=!a;
 reviewNote.setAttribute('aria-label',playing?noteText('Pause playback','השהיית השמעה'):noteText('Play recording','השמעת הקלטה'));
 reviewNote.replaceChildren(iconEl(playing?'notePause':'notePlay'));
 seekNote.disabled=!a;seekNote.max=length;seekNote.value=time;
 noteMeter.querySelector('time').textContent=noteClock(time||length);
 const ctx=noteTrack.querySelector('canvas').getContext('2d'),x=8+404*time/(length||1);
 ctx.clearRect(0,0,420,68);
 for(let i=0;i<64;i++){
  const h=5+s.reviewBars.charCodeAt(i)*.55;
  ctx.fillStyle=i*6.4+8<=x?'#a0fff3':'#e1e7ff66';
  ctx.beginPath();ctx.roundRect(8+i*6.4,34-h/2,3.6,h,2);ctx.fill()
 }
 ctx.beginPath();ctx.arc(x,34,8,0,2*Math.PI);ctx.fillStyle='#a0fff3';ctx.fill()
}
function prepareReview(s){
 if(!s.reviewPending||voiceNote!==s||!pausedNote(s)||s.finalizing)return;
 s.reviewPending=false;
 if(!s.chunks.length)return;
 // Snapshot only. Never restart the stream or splice encoded files on resume.
 const blob=new Blob(s.chunks,{type:s.mime||s.chunks[0].type});
 const a=s.review=new Audio(URL.createObjectURL(blob));
 a.onpause=a.onplay=a.ontimeupdate=()=>paintReview(s);
 a.onended=()=>{a.currentTime=0;paintReview(s)};
 paintReview(s)
}
reviewNote.onclick=()=>{
 const a=voiceNote?.review;if(!a)return;
 if(!a.paused)return a.pause();
 stopNotePlayback();
 a.play().catch(()=>{if(voiceNote?.review===a)notice(noteText('Preview unavailable','התצוגה המקדימה אינה זמינה'))})
};
seekNote.oninput=()=>{
 const s=voiceNote;if(!s?.review)return;
 s.review.currentTime=+seekNote.value;paintReview(s)
};
function paintNote(s){
 const paused=pausedNote(s),pending=(!s.rec&&!s.sealed)||!!s.finalizing||!!s.resuming;
 const actions=noteTray.querySelector('.noteActions'),choice=by('noteChoice');
 actions.hidden=!!s.ask;choice.hidden=!s.ask;
 noteTray.classList.toggle('sealed',!!s.sealed);
 actions.dataset.saved=noteText('Voice draft','טיוטה קולית');
 by('pauseNote').hidden=!!s.sealed;
 if(s.ask){
  choice.setAttribute('aria-label',noteText('Recording paused','ההקלטה הושהתה'));
  by('keepNote').textContent=noteText('Save draft','שמירת טיוטה');
  by('continueNote').replaceChildren(iconEl('mic'),noteText('Continue recording','המשך הקלטה'));
  by('continueNote').disabled=pending
 }
 noteTray.classList.toggle('holding',!!s.pointer);
 noteTray.classList.toggle('paused',paused);
 noteTray.classList.toggle('pending',pending);
 if(!by('sendNote').querySelector('.mic'))by('sendNote').innerHTML=graphic('mic')+graphic('dispatch');
 by('pauseNote').replaceChildren(iconEl(paused?'mic':'notePause'),paused?noteText('Resume','המשך'):noteText('Pause','השהיה'));
 seekNote.setAttribute('aria-label',noteText('Recording position','מיקום בהקלטה'));
 by('hearOnce').setAttribute('aria-label',noteText('Listen once','האזנה חד־פעמית'));
 by('trashNote').setAttribute('aria-label',noteText('Delete recording','מחיקת הקלטה'));
 by('sendNote').setAttribute('aria-label',noteText('Send recording','שליחת הקלטה'));
 if(!s.pointer)noteTray.style.removeProperty('--lockLift');
 by('pauseNote').disabled=by('sendNote').disabled=pending||!!s.pointer;
 chatControls.explain(by('hearOnce'),s.route?.startsWith('telegram:')?chatControls.unavailable():'');
 by('hearOnce').setAttribute('aria-pressed',s.once);
 by('noteHint').textContent=s.pointer?.cancel?noteText('Release to cancel','שחרור לביטול'):pending?noteText('Waiting for microphone…','ממתינה למיקרופון…'):slideHint()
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
 paintRecordingWave(s,noteTray,noteElapsed(s));
 s.frame=requestAnimationFrame(()=>drawNote(s))
}
function paintRecordingWave(s,tray,duration){
 const timer=tray.querySelector('time'),label=noteClock(duration/1000);
 if(timer.textContent!==label)timer.textContent=label;
 // The newest sample is always at the right edge, independent of UI direction.
 if(!s.analyser||s.rec?.state!=='recording'||duration-s.last<65)return;
 {
  s.last=duration;
  s.analyser.getByteTimeDomainData(s.data);
  let rms=0;
  for(const n of s.data)rms+=(n-128)**2;
  const amplitude=Math.sqrt(rms/s.data.length);
  s.heights.unshift(Math.min(60,5+amplitude*3.8));
  s.envelope?.observe(duration,amplitude);
  if(s.heights.length>42)s.heights.pop()
 }
 const ctx=tray.querySelector('canvas').getContext('2d');
 ctx.clearRect(0,0,420,68);
 ctx.fillStyle='#a0fff3';
 s.heights.forEach((h,i)=>{
  ctx.beginPath();ctx.roundRect(414-i*10,34-h/2,5,h,2.5);ctx.fill()
 })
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
// Unsent audio never enters the text draft store or the linked account.
// Only the visible room may keep a paused encoder. Parked drafts hold blobs.
const savedNotes=new Map();
const noteKey=t=>t.wa?'wa:'+t.jid:t.feed==='telegram'?'telegram:'+t.id:t;
const pausedNote=s=>s.sealed||s.rec?.state==='paused';
const noteInput=()=>navigator.mediaDevices.getUserMedia({audio:{channelCount:1,noiseSuppression:true},video:false});
function currentNote(s){
 return voiceNote===s&&active===s.contact&&noteKey(active)===s.key&&!document.hidden&&
  (!(active.wa||active.feed)||window.waUpload.matches(active,s.route,s.jid))
}
function watchNoteMic(s,media){
 const track=s.track=media.getAudioTracks()[0];
 track.onmute=track.onended=()=>{if(voiceNote===s&&s.track===track)interruptNote()}
}
function releaseNoteMic(s){
 if(s.track)s.track.onmute=s.track.onended=null;
 s.track=null;s.input?.release()
}
function sealNote(s){
 if(s.sealed)return;
 window.waChat?.activity?.recording(s,false);
 s.sealed=true;s.ask=false;s.resuming=null;s.pointer=null;s.sendPressed=false;
 s.elapsed=noteElapsed(s);s.since=null;
 s.reviewBars=atob(s.envelope.encode(s.elapsed));
 cancelAnimationFrame(s.frame);stopReview(s);
 if(s.rec&&s.rec.state!=='inactive'){s.finalizing=true;s.rec.stop()}
 releaseNoteMic(s);s.input?.dispose();s.audio?.close().catch(()=>{});
 s.audio=s.input=s.analyser=s.data=null
}
function showSavedNote(s){
 s.telegramUpload?.abort();s.telegramUpload=null;
 if(voiceNote!==s)return;
 if(!s.finalizing&&!s.chunks.length){
  finishNote(false);notice(noteText('No audio was captured','לא נקלט שמע'));return
 }
 s.reviewPending=true;paintNote(s);paintReview(s);prepareReview(s)
}
function closedNote(s){
 s.rec=null;s.finalizing=false;
 if(s.discard)return;
 if(!s.sealed)sealNote(s);
 if(s.post){
  s.post=false;
  if(currentNote(s)&&s.chunks.length){
   hideNote(s);deliverNote(s);return
  }
 }
 if(voiceNote===s)showSavedNote(s)
}
function hideNote(s){
 voiceNote=null;stopReview(s);
 if(arm?.listening)resetListener(arm,120);
 noteForm.hidden=false;
 by('room').removeAttribute('data-recording');
 by('quoteBox').hidden=!quote&&!previewURL;
 moveNoteTray(false)
}
function finishNote(send,event){
 const s=voiceNote;if(!s)return;
 if(!send){s.telegramUpload?.abort();s.discard=true;sealNote(s);hideNote(s);return}
 if(s.finalizing||s.resuming||s.ask)return;
 if(!currentNote(s))return interruptNote();
 if((!s.rec&&!s.sealed)||noteElapsed(s)<350){
  notice(noteText('Recording too short','ההקלטה קצרה מדי'));interruptNote();return
 }
 // Bind the trusted release to this upload before the encoder posts
 // its final blob. Interruptions still keep an unsent local draft.
 s.directSend=!reviewExplicitSend();
 s.uploadId=s.directSend&&s.route==='whatsapp'?window.waChat.beginUpload(s.contact):null;
 if(s.directSend)s.telegramUpload=beginTelegramUpload(event,event?.type==='pointerup'?composer:by('sendNote'),s.contact,s.route,'audio',s.target);
 sealNote(s);
 s.seconds=Math.max(1,Math.round(s.elapsed/1000));
 s.waveform=s.envelope.encode(s.elapsed);
 s.post=true;
 if(!s.finalizing)return closedNote(s);
 paintNote(s)
}
function parkNote(){
 const s=voiceNote;if(!s)return;
 s.telegramUpload?.abort();s.telegramUpload=null;
 if(!s.rec&&!s.sealed)return finishNote(false);
 s.post=false;sealNote(s);hideNote(s);
 // Drop the room object and its history. Expire inactive drafts just like
 // the other session-only attachments.
 s.contact=null;
 s.draftAt=Date.now();savedNotes.set(s.key,s);
 s.expire=setTimeout(()=>{if(savedNotes.get(s.key)===s){savedNotes.delete(s.key);if(!active)makeList()}},30*60*1000)
}
function restoreNote(t){
 const s=savedNotes.get(noteKey(t));
 if(!s||voiceNote||tab!=='chat')return;
 clearTimeout(s.expire);savedNotes.delete(s.key);
 s.contact=t;voiceNote=s;
 if(s.reply)setReply(s.reply,s.target);
 by('quoteBox').hidden=true;by('room').setAttribute('data-recording','');
 settleNoteTray(true);showSavedNote(s)
}
function clearLinkedNotes(){
 if(voiceNote?.contact.wa||voiceNote?.contact.feed)finishNote(false);
 for(const [key,s] of savedNotes)if(s.jid||s.route?.startsWith('telegram:')){clearTimeout(s.expire);savedNotes.delete(key)}
}
function pauseNoteRecording(s,ask){
 s.pointer=null;s.sendPressed=false;noteTray.classList.remove('cancelling');
 if(!s.input.resumable||!s.rec.pause||!s.rec.resume){sealNote(s);showSavedNote(s);return}
 s.elapsed=noteElapsed(s);s.since=null;s.ask=ask;
 cancelAnimationFrame(s.frame);
 try{
  s.rec.pause();window.waChat?.activity?.recording(s,false);s.reviewBars=atob(s.envelope.encode(s.elapsed));
  s.reviewPending=true;
  if(s.rec.requestData)s.rec.requestData();else prepareReview(s)
 }catch{sealNote(s);showSavedNote(s);return}
 releaseNoteMic(s);paintNote(s);paintReview(s)
}
function interruptNote(){
 const s=voiceNote;if(!s)return;
 s.telegramUpload?.abort();s.telegramUpload=null;
 s.post=false;s.ask=false;s.resuming=null;s.pointer=null;s.sendPressed=false;
 s.review?.pause();
 if(s.sealed)return paintNote(s);
 if(!s.rec)return finishNote(false);
 if(s.rec.state==='recording')pauseNoteRecording(s,false);
 else paintNote(s)
}
function backFromNote(){
 const s=voiceNote;if(!s)return false;
 if(s.ask||s.resuming){interruptNote();return true}
 if(pausedNote(s))return false;
 if(!s.rec)finishNote(false);
 else pauseNoteRecording(s,window.recordingBackMode?.()==='ask');
 return true
}
async function resumeNote(s){
 if(!s||s.resuming||s.sealed||s.rec?.state!=='paused'||!currentNote(s)||call||dictate?.on)return;
 const token=s.resuming={};
 s.review?.pause();paintNote(s);
 try{
  const media=await noteInput();
  if(s.resuming!==token||!currentNote(s)||call||dictate?.on){media.getTracks().forEach(t=>t.stop());return}
  s.input.attach(media);s.input.source.connect(s.analyser);watchNoteMic(s,media);
  s.rec.resume();window.waChat?.activity?.recording(s,true);stopReview(s);s.ask=false;s.since=performance.now();drawNote(s)
 }catch{
  if(s.resuming===token){
   releaseNoteMic(s);notice(noteText('Microphone unavailable. Draft kept.','המיקרופון לא זמין. הטיוטה נשמרה.'))
  }
 }finally{
  if(s.resuming===token){s.resuming=null;paintNote(s)}
 }
}
by('continueNote').onclick=()=>resumeNote(voiceNote);
by('keepNote').onclick=interruptNote;
function deliverNote(s){
 if(!s.chunks.length)return;
 const blob=new Blob(s.chunks,{type:s.mime||s.chunks[0].type});
 s.chunks.length=0;
 if(!blob.size)return;
 if(s.contact.wa||s.contact.feed)return window.waUpload.note(s,blob);
 setReply();
 const t=s.contact,msg={text:'',note:crypto.randomUUID(),seconds:s.seconds,once:s.once,at:Date.now(),mine:true,local:true,reply:s.reply};
 recordings.set(msg.note,URL.createObjectURL(blob));
 t.posts.push(msg);t.archived=false;chats.splice(chats.indexOf(t),1);chats.unshift(t);
 saveChat();
 if(active===t){
  const row=addPost(msg);window.outgoingUI.pop(row);stream.scrollTop=stream.scrollHeight
 }
 else makeList()
}
async function beginNote(e){
 if(voiceNote||recordKey.disabled||recordKey.dataset.blocked||!active||document.hidden||by('sendForm').hidden||!by('send').hidden)return;
 const linked=active.wa||active.feed,route=linked?window.waUpload.route(active):null;
 if(linked?!route:window.chatFeeds?.external())return;
 if(call||dictate?.on){notice('כדי להקליט הודעה צריך לסיים את השיחה עם ג׳יני');return}
 if(!window.MediaRecorder||!navigator.mediaDevices?.getUserMedia){notice('הקלטה לא זמינה בדפדפן הזה');return}
 const oldHeight=composer.offsetHeight;
 if(dictate)endDictation();
 stopNotePlayback();hideEmojis();draft.blur();
 const s=voiceNote={contact:active,key:noteKey(active),jid:linked?active.jid:null,route,reply:quote,target:replyTarget,envelope:noteEnvelope(),elapsed:0,since:null,once:false,chunks:[],heights:[],last:0,
  pointer:e?notePress(e):null};
 if(e)composer.setPointerCapture(e.pointerId);
 by('quoteBox').hidden=true;
 by('room').setAttribute('data-recording','');
 noteTray.hidden=false;noteTray.classList.remove('cancelling');paintNote(s);drawNote(s);moveNoteTray(true,oldHeight);
 try{
  s.audio=context();s.audio.resume().catch(()=>{});
  const media=await noteInput();
  if(!currentNote(s)||call||dictate?.on){media.getTracks().forEach(t=>t.stop());if(voiceNote===s)finishNote(false);return}
  s.input=window.createRecordingSource(s.audio,media);
  watchNoteMic(s,media);
  s.analyser=s.audio.createAnalyser();s.analyser.fftSize=1024;s.data=new Uint8Array(1024);
  (s.input.source||s.audio.createMediaStreamSource(media)).connect(s.analyser);
  const mimeType=linked&&['audio/ogg;codecs=opus','audio/webm;codecs=opus'].find(type=>MediaRecorder.isTypeSupported(type));
  if(linked&&!mimeType){finishNote(false);notice('הקלטת Opus אינה זמינה במכשיר הזה');return}
  s.rec=new MediaRecorder(s.input.stream,mimeType?{mimeType,audioBitsPerSecond:48000}:{});
  s.rec.ondataavailable=ev=>{
   if(s.discard)return;
   if(!ev.data.size)return prepareReview(s);
   s.chunks.push(ev.data);prepareReview(s);
   // Retain blob handles, never materialize the recording as one byte array.
   if(s.chunks.length===128)s.chunks=[new Blob(s.chunks,{type:s.mime||s.chunks[0].type})]
  };
  s.rec.onstop=()=>{window.waChat?.activity?.recording(s,false);closedNote(s)};
  s.rec.onerror=()=>{window.waChat?.activity?.recording(s,false);s.post=false;if(voiceNote===s)notice(noteText('Recording interrupted','ההקלטה נקטעה'))};
  s.rec.start(4000);window.waChat?.activity?.recording(s,true);s.mime=s.rec.mimeType;s.since=performance.now();paintNote(s)
 }catch{
  if(voiceNote===s){finishNote(false);notice('אי אפשר להקליט. כדאי לבדוק את הרשאת המיקרופון.')}
 }
}
recordKey.oncontextmenu=e=>e.preventDefault();
recordKey.onpointerdown=e=>{if(e.button===0&&e.isPrimary){e.preventDefault();beginNote(e)}};
recordKey.onclick=e=>{if(!e.detail)beginNote()};
if(bindWhatsAppTap){
 const intent=()=>voiceNote?.route==='whatsapp'&&{op:'beginUpload',kind:'upload',jid:voiceNote.contact.jid};
 bindWhatsAppTap(by('sendNote'),e=>(!e.detail||voiceNote?.sendPressed)&&intent());
 bindWhatsAppTap(composer,e=>{
  const p=voiceNote?.pointer;
  return p&&p.id===e.pointerId&&!p.cancel&&performance.now()-p.at>440&&intent()
 },'pointerup')
}
composer.onpointermove=e=>{
 const s=voiceNote,p=s?.pointer;if(!p||p.id!==e.pointerId)return;
 if(moveNotePress(e,p,noteTray,by('noteHint'))){s.pointer=null;paintNote(s)}
};
composer.onpointerup=e=>{
 const s=voiceNote,p=s?.pointer;if(!p||p.id!==e.pointerId)return;
 s.pointer=null;
 if(p.cancel)return finishNote(false);
 if(performance.now()-p.at>440)return finishNote(true,e);
 paintNote(s)
};
composer.onpointercancel=composer.onlostpointercapture=e=>{if(voiceNote?.pointer?.id===e.pointerId)interruptNote()};
by('trashNote').onclick=()=>finishNote(false);
// Mobile browsers can retarget the initiating tap to the new button.
by('sendNote').onpointerdown=()=>{if(voiceNote)voiceNote.sendPressed=true};
by('sendNote').onpointercancel=()=>{if(voiceNote)voiceNote.sendPressed=false};
by('sendNote').onclick=e=>{if(!e.detail||voiceNote?.sendPressed)finishNote(true,e)};
by('hearOnce').onclick=()=>{
 const s=voiceNote;if(!s)return;
 if(by('hearOnce').dataset.blocked)return notice(by('hearOnce').dataset.blocked);
 s.once=!s.once;paintNote(s)
};
by('pauseNote').onclick=()=>{
 const s=voiceNote;if(!s?.rec||s.sealed)return;
 if(pausedNote(s))resumeNote(s);else pauseNoteRecording(s,false)
};
function stopNotePlayback(){notePlayback?.pause();notePlayback=null;window.waPlayback?.pause()}
function renderNote(post,bubble){
 const url=recordings.get(post.note);
 if(!url){
  const status=node('span','noteOnce',post.played?noteText('Played','ההודעה הושמעה'):noteText('Recording unavailable after refresh','ההקלטה זמינה רק עד לרענון'));
  status.prepend(iconEl('mic'));bubble.append(status);return
 }
 if(!post.once){
  return window.waPlayback.render({kind:'audio',localNote:true,id:post.note,mine:post.mine,seconds:post.seconds},bubble,null,null,url)
 }
 // A listen-once clip has no replay, speed or seek controls.
 const audio=new Audio(url),row=node('div','noteAudio'),time=node('time','',noteClock(post.seconds));
 const label=noteText('Play voice message','השמעה');
 const play=dockBtn('notePlay',label,()=>{
  if(!audio.paused)return audio.pause();
  stopNotePlayback();notePlayback=audio;
  audio.play().catch(()=>notice(noteText('Audio unavailable','לא ניתן להשמיע את ההקלטה')))
 });
 audio.ontimeupdate=()=>{time.textContent=noteClock(audio.currentTime)};
 audio.onplay=()=>{play.innerHTML=graphic('notePause');play.setAttribute('aria-label',noteText('Pause','השהיה'))};
 audio.onpause=()=>{play.innerHTML=graphic('notePlay');play.setAttribute('aria-label',label)};
 audio.onended=()=>{
  post.played=true;recordings.delete(post.note);URL.revokeObjectURL(url);audio.removeAttribute('src');
  row.replaceWith(node('span','noteOnce',noteText('Played','ההודעה הושמעה')));saveChat()
 };
 row.onclick=e=>e.stopPropagation();
 const once=node('span','noteOnce',noteText('Listen once','האזנה אחת'));
 once.prepend(by('hearOnce').querySelector('svg').cloneNode(true));
 row.append(play,once,time);bubble.append(row)
}
window.addEventListener('genieRecordingInterrupted',interruptNote);
window.addEventListener('pagehide',interruptNote);
document.addEventListener('visibilitychange',()=>{if(document.hidden){interruptNote();stopNotePlayback()}});
