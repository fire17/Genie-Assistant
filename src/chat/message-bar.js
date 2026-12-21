// One source of markup and sizing. Each chat owns its draft, input handlers
// and destination. Never reuse a live form with its original send listeners.
const createMessageBar=(()=>{
 const template=by('sendForm').cloneNode(true);
 return function({pane,t,files,voice,submit,multiple=false,explainDisabled}){
  const bar=node('div','gcEdit chatBar'),input=node('input','');
  const copy=template.cloneNode(true);
  function control(name,style,label,click){
   const el=copy.querySelector('#'+name);
   el.removeAttribute('id');el.classList.add(style);
   el.setAttribute('aria-label',label);el.removeAttribute('title');
   if(el.tagName==='BUTTON'){
    el.type='button';el.innerHTML=graphic(el.dataset.i);el.onclick=click
   }
   return el
  }
  const field=control('draft','chatDraft',t('הודעה','Message'));
  field.placeholder=field.getAttribute('aria-label');
  const emoji=control('happy','chatEmoji',t('אימוג׳י','Emoji'),()=>window.genieEmoji.openFor(field,emoji,pane));
  const attach=control('photo','chatFile',t('צירוף קובץ','Attach file'),openAttachments);
  const camera=control('camera','chatCamera',t('צילום תמונה','Take photo'),()=>choose('camera'));
  const send=control('send','chatSend',t('שליחה','Send'),submit);
  send.classList.add('gcSend');
  let reasons={},pickedKind='';
  const mic=control('record','chatMic',t('הקלטת הודעה קולית','Record voice note'),e=>{
   if(!e.detail){hideEmojis();voice()}
  });
  const ui={field,emoji,attach,camera,mic,send};
  function blocked(reason,key){
   if(explainDisabled&&explainDisabled(key,reason)!==false)return;
   chatControls.feedback(bar,reason)
  }
  chatControls.intercept(bar,(reason,button)=>blocked(reason,button===mic?'voice':button===attach?'files':'camera'));
  mic.oncontextmenu=e=>e.preventDefault();
  mic.onpointerdown=e=>{
   if(!e.isPrimary||e.button!==0||mic.disabled||mic.dataset.blocked)return;
   e.preventDefault();hideEmojis();
   // The pane stays mounted when its editor gives way to recording.
   // Only the current synchronous start may claim this gesture.
   // Android can retarget a mic tap to Finish (or preview Send) when
   // the controls swap under the finger. Only a fresh press may do that.
   const guard=new AbortController(),opts={capture:true,signal:guard.signal};
   pane.addEventListener('pointerdown',()=>guard.abort(),opts);
   pane.addEventListener('click',event=>{
    guard.abort();
    if(event.detail){event.preventDefault();event.stopImmediatePropagation()}
   },opts);
   let gesture;
   pane.notePress=gesture=notePress(e);
   try{voice()}finally{if(pane.notePress===gesture)delete pane.notePress}
  };
  const wrap=copy.querySelector('#messageField');wrap.removeAttribute('id');wrap.classList.add('chatField');
  input.hidden=true;input.type='file';input.multiple=multiple;input.accept='*/*';
  function openAttachments(){
   if(attach.disabled||reasons.files||pane.querySelector('.chatAttachMask'))return;
   field.blur();hideEmojis();
   const mask=node('div','chatAttachMask'),card=node('div','chatAttachmentSheet'),grid=node('div','waAttachGrid');
   card.setAttribute('role','dialog');card.setAttribute('aria-label',attach.getAttribute('aria-label'));
   const siblings=Array.from(pane.children).filter(el=>!el.inert);
   function close(){
    mask.remove();attach.setAttribute('aria-expanded','false');
    for(const el of siblings)el.inert=false;
    attach.focus({preventScroll:true})
   }
   mask.dismiss=close;
   mask.onclick=e=>{if(e.target===mask)close()};
   mask.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();close()}};
   const choices={};
   for(const kind of ['gallery','camera','doc','audio'])choices[kind]=()=>{close();choose(kind)};
   chatControls.buttons(grid,choices,reasons,(reason,key)=>{
    if(reasons[key]&&explainDisabled){close();blocked(reason,key)}
    else chatControls.feedback(bar,reason)
   });
   card.append(grid,btn(t('ביטול','Cancel'),'gcFinish',close));mask.append(card);
   attach.setAttribute('aria-expanded','true');
   for(const el of siblings)el.inert=true;
   pane.append(mask);grid.firstChild.focus({preventScroll:true})
  }
  function choose(kind){
   if(attach.disabled||reasons.files||reasons[kind])return;
   pickedKind=kind;
   const photo=kind==='camera';
   hideEmojis();input.multiple=multiple&&!photo;
   input.accept=({camera:'image/*',gallery:'image/*,video/*',audio:'audio/*'})[kind]||'*/*';
   if(photo)input.setAttribute('capture','environment');else input.removeAttribute('capture');
   input.click()
  }
  input.onchange=()=>{
   const picked=Array.from(input.files||[]);input.value='';
   const kind=pickedKind;pickedKind='';
   if(picked.length&&bar.isConnected&&!attach.disabled&&!reasons.files&&!reasons[kind])files(picked)
  };
  keepTypingOnSend(send,field);
  field.addEventListener('focus',hideEmojis);
  bar.append(input,wrap,send,mic);
  function update(hasMedia=false,stop=false,locked=false,restrictions={}){
   reasons=restrictions;
   chatControls.paint(ui,hasMedia,stop,locked,reasons)
  }
  function resize(){
   field.style.height='auto';
   if(field.value)field.style.height=Math.min(115,field.scrollHeight)+'px'
  }
  return {bar,field,send,mic,update,resize}
 }
})();

// This optional second look applies only after an explicit send. Picking
// a file, stopping capture and recovering a draft are never send gestures.
function reviewExplicitSend(){return localRead('genie.chat.reviewBeforeSend',false)===true}

function chatVoiceRecorder({pane,t,icon,done,error}){
 let rec,clock,media,source,finished=false,stopping=false,review=true,since,elapsed=0,sentAt;
 const parts=[],edit=pane.querySelector('.gcEdit'),bar=node('div','gcFile gcRecording');
 const discard=icon('trash',t('מחיקת הקלטה','Delete recording'),cancel,'gcDiscard');
 const finish=icon('dispatch',reviewExplicitSend()?t('סיום ומעבר לתצוגה מקדימה','Finish and preview'):t('שליחת הקלטה','Send recording'),()=>end(false),'gcFinish pearl');
 const pause=btn(null,'gcPause',()=>pauseInput(false));
 const once=by('hearOnce').cloneNode(true);once.removeAttribute('id');once.hidden=false;
 once.setAttribute('aria-label',t('האזנה חד־פעמית','Listen once'));once.setAttribute('aria-pressed','false');
 chatControls.explain(once,chatControls.unavailable());
 once.onclick=()=>chatControls.feedback(bar,once.dataset.blocked);
 const meter=node('div','noteMeter'),timer=node('time','','0:00'),wave=node('canvas'),actions=node('div','noteActions');
 timer.dir='ltr';wave.width=420;wave.height=68;
 meter.append(timer,wave,once);
 const lock=lockNote.cloneNode(true),hint=node('span','gcSlide',slideHint());
 const events=new AbortController(),waveState={heights:[],last:0,data:new Uint8Array(1024)};
 let press=pane.notePress;
 function gesture(){
  bar.classList.toggle('holding',!!press);
  if(!press)bar.classList.remove('cancelling');
  finish.innerHTML=graphic(press?'mic':'dispatch');
  finish.disabled=!rec||!!press;pause.disabled=!rec||!!press;
  pause.replaceChildren(iconEl('notePause'),t('השהיה','Pause'))
 }
 function releasePress(){
  const id=press?.id;press=null;
  if(id!=null&&pane.hasPointerCapture(id))pane.releasePointerCapture(id)
 }
 if(press){
  pane.setPointerCapture(press.id);
  const on=(type,fn)=>pane.addEventListener(type,e=>{if(press?.id===e.pointerId)fn(e)},{signal:events.signal});
  on('pointermove',e=>{if(moveNotePress(e,press,bar,hint)){releasePress();gesture()}});
  on('pointerup',()=>{
   const p=press;releasePress();
   if(p.cancel)return cancel();
   // A short tap locks recording. Only release of a hold means Send.
   if(performance.now()-p.at>440)return end(false);
   gesture()
  });
  for(const type of ['pointercancel','lostpointercapture'])on(type,background)
 }
 function stopClock(){
  clearInterval(clock);waveState.analyser?.disconnect();waveState.analyser=null;
  if(since!=null){elapsed+=performance.now()-since;since=null}
 }
 function release(){
  stopClock();
  for(const track of media?.getTracks()||[]){
   track.onended=track.onmute=null;
   if(!source)track.stop()
  }
  source?.release();
  media=null
 }
 function watchInput(){
  for(const track of media.getTracks())track.onended=track.onmute=background
 }
 function visibility(){if(document.hidden)end(true)}
 function background(){end(true)}
 function settle(file){
  if(finished)return;
  finished=true;events.abort();releasePress();release();source?.dispose();
  document.removeEventListener('visibilitychange',visibility);
  window.removeEventListener('pagehide',background);
  window.removeEventListener('genieRecordingInterrupted',background);
  bar.remove();edit.hidden=false;parts.length=0;
  done(file,Math.max(.1,elapsed/1000),review,sentAt)
 }
 function cancel(){
  if(finished)return;
  settle();
  if(rec&&rec.state!=='inactive')try{rec.stop()}catch{}
 }
 function ready(){
  if(finished)return;
  const mime=rec.mimeType||parts[0]?.type||'audio/webm',ext=mime.includes('mp4')?'m4a':mime.includes('ogg')?'ogg':'webm';
  if(parts.length)settle(new File(parts,'Voice.'+ext,{type:mime}));
  else{settle();error()}
 }
 function end(local){
  if(finished)return;
  if(local)review=true;
  if(stopping)return;
  if(!rec)return cancel();
  stopping=true;review=local||document.hidden;
  if(!review)sentAt=performance.now();
  // Cache the reason now. The recorder may post its final data later.
  bar.inert=true;releasePress();stopClock();
  try{if(rec.state!=='inactive')rec.stop()}catch{ready()}
  release()
 }
 function running(){
  since=performance.now();bar.classList.remove('gcRecordingChoice');
  bar.classList.remove('paused','pending');
  actions.replaceChildren(discard,pause,finish);gesture();
  waveState.rec=rec;
  if(source?.source){
   const analyser=waveState.analyser=source.context.createAnalyser();
   analyser.fftSize=1024;source.source.connect(analyser)
  }
  clock=setInterval(()=>paintRecordingWave(waveState,bar,elapsed+performance.now()-since),80)
 }
 function back(){
  if(window.recordingBackMode?.()!=='ask')return end(true);
  pauseInput(true)
 }
 function pauseInput(ask){
  if(finished||stopping)return;
  if(document.hidden||rec?.state!=='recording'||!source?.resumable||!rec.pause||!rec.resume)return end(true);
  try{rec.pause()}catch{return end(true)}
  releasePress();release();bar.classList.add('paused');
  const resume=btn(t('המשך הקלטה','Continue recording'),'gcContinueRecording',async()=>{
   if(finished||stopping||document.hidden||!resume.isConnected||resume.disabled||rec.state!=='paused')return;
   resume.disabled=true;
   try{
    const next=await navigator.mediaDevices.getUserMedia({audio:true});
    if(finished||stopping||document.hidden||!resume.isConnected||rec.state!=='paused'){
     next.getTracks().forEach(track=>track.stop());end(true);return
    }
    source.attach(next);media=next;
    watchInput();
    rec.resume();running()
   }catch{if(!finished&&!stopping){end(true);error()}}
  });
  const save=btn(t('שמירת טיוטה','Save draft'),'gcSaveVoice',()=>end(true));
  if(ask){
   bar.classList.add('gcRecordingChoice');actions.replaceChildren(save,resume)
  }else{
   resume.classList.add('gcPause');resume.replaceChildren(iconEl('mic'),t('המשך','Resume'));
   actions.replaceChildren(discard,resume,finish)
  }
  resume.focus({preventScroll:true})
 }
 async function begin(){
  if(finished||document.hidden||!bar.isConnected)return cancel();
  try{
   media=await navigator.mediaDevices.getUserMedia({audio:true});
   if(finished||!bar.isConnected||document.hidden){release();cancel();return}
   source=window.createRecordingSource(null,media);
   const opus=['audio/webm;codecs=opus','audio/ogg;codecs=opus'].find(type=>MediaRecorder.isTypeSupported?.(type));
   rec=new MediaRecorder(source.stream,opus?{mimeType:opus,audioBitsPerSecond:48000}:{});
   rec.ondataavailable=e=>{
    if(finished||!e.data.size)return;
    parts.push(e.data);
    if(parts.length>=128)parts.splice(0,parts.length,new Blob(parts,{type:rec.mimeType||e.data.type}))
   };
   rec.onstop=ready;rec.onerror=()=>end(true);
   watchInput();
   rec.start(1000);running()
  }catch{if(!finished){cancel();error()}}
 }
 bar.classList.add('pending');actions.append(discard,pause,finish);gesture();
 bar.append(meter,actions,hint,lock);
 edit.hidden=true;pane.append(bar);document.addEventListener('visibilitychange',visibility);
 window.addEventListener('pagehide',background);
 window.addEventListener('genieRecordingInterrupted',background);
 queueMicrotask(begin);
 cancel.back=back;return cancel
}
