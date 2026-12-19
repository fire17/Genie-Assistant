// One source of markup and sizing. Each chat owns its draft, input handlers
// and destination. Never reuse a live form with its original send listeners.
const createMessageBar=(()=>{
 const template=by('sendForm').cloneNode(true);
 return function({pane,t,files,voice,submit,multiple=false}){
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
  const mic=control('record','chatMic',t('הקלטת הודעה קולית','Record voice note'),()=>{hideEmojis();voice()});
  const wrap=copy.querySelector('#messageField');wrap.removeAttribute('id');wrap.classList.add('chatField');
  input.hidden=true;input.type='file';input.multiple=multiple;input.accept='*/*';
  function openAttachments(){
   if(attach.disabled||pane.querySelector('.chatAttachMask'))return;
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
   for(const [kind,symbol,label] of [
    ['gallery','photo',t('גלריה','Gallery')],['camera','snap',t('מצלמה','Camera')],
    ['doc','waFile',t('מסמך','Document')],['audio','waMusic',t('שמע','Audio')]
   ]){
    const b=btn(null,'',()=>{close();choose(kind)});
    b.dataset.attach=kind;b.append(iconEl(symbol),node('span','',label));grid.append(b)
   }
   card.append(grid,btn(t('ביטול','Cancel'),'gcFinish',close));mask.append(card);
   attach.setAttribute('aria-expanded','true');
   for(const el of siblings)el.inert=true;
   pane.append(mask);grid.firstChild.focus({preventScroll:true})
  }
  function choose(kind){
   const photo=kind==='camera';
   hideEmojis();input.multiple=multiple&&!photo;
   input.accept=({camera:'image/*',gallery:'image/*,video/*',audio:'audio/*'})[kind]||'*/*';
   if(photo)input.setAttribute('capture','environment');else input.removeAttribute('capture');
   input.click()
  }
  input.onchange=()=>{
   const picked=Array.from(input.files||[]);input.value='';
   if(picked.length&&bar.isConnected&&!attach.disabled)files(picked)
  };
  keepTypingOnSend(send,field);
  field.addEventListener('focus',hideEmojis);
  bar.append(input,wrap,send,mic);
  function update(hasMedia=false,stop=false,locked=false){
   const sending=!!field.value.trim()||hasMedia;
   send.hidden=stop||!sending;mic.hidden=stop||sending;
   attach.disabled=camera.disabled=mic.disabled=locked;
   send.disabled=locked||!sending
  }
  function resize(){
   field.style.height='auto';
   if(field.value)field.style.height=Math.min(115,field.scrollHeight)+'px'
  }
  return {bar,field,send,mic,update,resize}
 }
})();

// Hold the stream only while recording. A completed note always goes to
// the destination's preview, never straight to a provider.
function chatVoiceRecorder({pane,t,icon,done,error}){
 let rec,clock,media,source,finished=false,stopping=false,review=true,since,elapsed=0;
 const parts=[],edit=pane.querySelector('.gcEdit'),bar=node('div','gcFile'),timer=node('strong','','0:00');
 const discard=icon('trash',t('ביטול','Discard'),cancel);
 const finish=btn(t('סיום הקלטה','Stop recording'),'gcFinish',()=>end(false));
 function stopClock(){
  clearInterval(clock);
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
  finished=true;release();source?.dispose();
  document.removeEventListener('visibilitychange',visibility);
  window.removeEventListener('pagehide',background);
  window.removeEventListener('genieRecordingInterrupted',background);
  bar.remove();edit.hidden=false;parts.length=0;
  done(file,Math.max(.1,elapsed/1000),review)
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
  // Cache the reason now. The recorder may post its final data later.
  bar.inert=true;stopClock();
  try{if(rec.state!=='inactive')rec.stop()}catch{ready()}
  release()
 }
 function running(){
  since=performance.now();bar.classList.remove('gcRecordingChoice');
  bar.replaceChildren(discard,timer,finish);
  clock=setInterval(()=>{
   const s=Math.floor((elapsed+performance.now()-since)/1000);
   timer.textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0')
  },500)
 }
 function back(){
  if(finished||stopping)return;
  if(document.hidden||rec?.state!=='recording'||!source?.resumable||!rec.pause||!rec.resume||window.recordingBackMode?.()!=='ask')return end(true);
  try{rec.pause()}catch{return end(true)}
  release();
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
  bar.classList.add('gcRecordingChoice');
  bar.replaceChildren(node('strong','',t('ההקלטה מושהית','Recording paused')),save,resume);
  resume.focus({preventScroll:true})
 }
 async function begin(){
  if(finished||document.hidden||!bar.isConnected)return cancel();
  try{
   media=await navigator.mediaDevices.getUserMedia({audio:true});
   if(finished||!bar.isConnected||document.hidden){release();cancel();return}
   if(window.recordingBackMode?.()==='ask')source=window.createRecordingSource(null,media);
   rec=new MediaRecorder(source?.stream||media);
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
 bar.append(discard,timer,finish);
 edit.hidden=true;pane.append(bar);document.addEventListener('visibilitychange',visibility);
 window.addEventListener('pagehide',background);
 window.addEventListener('genieRecordingInterrupted',background);
 queueMicrotask(begin);
 cancel.back=back;return cancel
}
