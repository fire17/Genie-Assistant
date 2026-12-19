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
 let rec,clock,cancelled=false;
 const parts=[],edit=pane.querySelector('.gcEdit'),bar=node('div','gcFile'),timer=node('strong','','0:00');
 function visibility(){if(document.hidden)cancel()}
 function cancel(file,seconds){
  if(cancelled)return;
  cancelled=true;clearInterval(clock);document.removeEventListener('visibilitychange',visibility);
  if(rec){
   if(rec.state!=='inactive')rec.stop();
   rec.stream.getTracks().forEach(x=>x.stop())
  }
  bar.remove();edit.hidden=false;parts.length=0;done(file,seconds)
 }
 async function begin(){
  let media;
  try{
   media=await navigator.mediaDevices.getUserMedia({audio:true});
   if(cancelled||!bar.isConnected||document.hidden){media.getTracks().forEach(x=>x.stop());cancel();return}
   rec=new MediaRecorder(media);
   const start=Date.now();
   rec.ondataavailable=e=>{if(!cancelled&&e.data.size)parts.push(e.data)};
   rec.onstop=()=>{
    if(cancelled)return;
    const mime=rec.mimeType||parts[0]?.type||'audio/webm',ext=mime.includes('mp4')?'m4a':mime.includes('ogg')?'ogg':'webm';
    if(parts.length)cancel(new File(parts,['Voice.'+ext],{type:mime}),Math.max(.1,(Date.now()-start)/1000));
    else{cancel();error()}
   };
   rec.onerror=()=>{if(!cancelled){cancel();error()}};
   rec.start(1000);
   clock=setInterval(()=>{const s=Math.floor((Date.now()-start)/1000);timer.textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0')},500)
  }catch{media?.getTracks().forEach(x=>x.stop());if(!cancelled){cancel();error()}}
 }
 bar.append(icon('trash',t('ביטול','Discard'),()=>cancel()),timer,btn(t('סיום הקלטה','Stop recording'),'gcFinish',()=>{
  if(rec?.state==='recording')rec.stop()
 }));
 edit.hidden=true;pane.append(bar);document.addEventListener('visibilitychange',visibility);
 queueMicrotask(begin);
 return ()=>cancel()
}
