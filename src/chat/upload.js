// Linked files stay in memory until explicitly sent or dismissed. The bridge
// stages bounded pieces locally and confirms the final request in the host.
window.waUpload=(()=>{
 const limit=8*1024*1024,part=60*1024;
 const docs={pdf:'application/pdf',txt:'text/plain',csv:'text/csv',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
 const photos=['image/jpeg','image/png','image/webp'];
 const shade=node('section');shade.id='waUpload';shade.hidden=true;
 shade.setAttribute('role','dialog');shade.setAttribute('aria-label','אישור קובץ לשליחה');shade.setAttribute('aria-modal','true');
 glass.querySelector('.glass-content').append(shade);
 let pending=null,picker=null;
 const valid=u=>pending===u&&u.contact===active&&window.waChat.live&&active?.wa;
 const bytes=n=>n<1048576?Math.ceil(n/1024)+' KB':(n/1048576).toFixed(1)+' MB';
 function cancel(){
  picker?.remove();picker=null;
  const u=pending;if(!u)return;
  pending=null;
  u.cancelWait?.();
  if(u.transfer&&!u.confirming)window.waChat.action(u.contact,'uploadCancel',{transfer:u.transfer});
  u.media?.pause?.();
  if(u.url)URL.revokeObjectURL(u.url);
  shade.replaceChildren();shade.hidden=true;by('room').inert=false;
  if(u.contact===active)by('photo').focus({preventScroll:true})
 }
 function back(){
  if(!pending)return false;
  if(!pending.confirming)cancel();
  return true
 }
 const jpeg=(canvas,q)=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(),'image/jpeg',q));
 function scale(media,width,height,edge){
  const f=Math.min(1,edge/Math.max(width,height));
  const c=node('canvas');c.width=Math.max(1,Math.round(width*f));c.height=Math.max(1,Math.round(height*f));
  const ctx=c.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(media,0,0,c.width,c.height);
  return c
 }
 function untilReady(u,el,ready){
  return new Promise((resolve,reject)=>{
   const finish=cb=>{clearTimeout(deadline);el[ready]=el.onerror=u.cancelWait=null;cb()};
   const deadline=setTimeout(()=>finish(reject),12000);
   u.cancelWait=el.onerror=()=>finish(reject);
   el[ready]=()=>finish(resolve)
  })
 }
 function showFile(u,file,label){
  u.blob=file;u.filename=label;u.detail.textContent=label+' · '+bytes(file.size);
  u.detail.dir='auto'
 }
 async function inspect(u,file,note){
  const meta=u.meta;
  const type=file.type.split(';')[0].trim().toLowerCase();
  if(note){
   if(!['audio/webm','audio/ogg'].includes(type))throw Error('audio');
   const el=u.media=node('audio');el.controls=true;el.preload='metadata';
   u.preview.append(el);el.src=u.url=URL.createObjectURL(file);
   const sample=note.samples;
   const peaks=Array.from({length:64},(_,i)=>{
    const from=Math.floor(i*sample.length/64),to=Math.max(from+1,Math.floor((i+1)*sample.length/64));
    return Math.round(Math.max(0,...sample.slice(from,to)))
   });
   Object.assign(meta,{mime:type,seconds:note.seconds,waveform:btoa(String.fromCharCode(...peaks)),flag:note.once});
   showFile(u,file,'voice-note.ogg');
   u.detail.textContent=(note.once?'הודעה להאזנה אחת':'הודעה קולית')+' · '+noteClock(note.seconds);
   return
  }
  if(photos.includes(type)||type==='video/mp4'){
   const video=type==='video/mp4',el=u.media=node(video?'video':'img');
   if(video){el.playsInline=el.controls=true;el.preload='auto'}
   else el.alt='תצוגה מקדימה';
   u.preview.append(el);
   const ready=untilReady(u,el,video?'onloadeddata':'onload');
   el.src=u.url=URL.createObjectURL(file);
   await ready;
   if(!valid(u))return;
   const w=video?el.videoWidth:el.naturalWidth,h=video?el.videoHeight:el.naturalHeight;
   if(!w||!h||w*h>64000000||w>16384||h>16384)throw Error('dimensions');
   let thumb=scale(el,w,h,180).toDataURL('image/jpeg',.71).split(',')[1];
   if(thumb&&thumb.length<42000)meta.thumbnail=thumb;
   if(video){
    if(!Number.isFinite(el.duration)||el.duration>86400)throw Error('video');
    Object.assign(meta,{mime:type,seconds:Math.max(1,Math.round(el.duration)),width:w,height:h});
    showFile(u,file,'video.mp4')
   }else{
    // Normalize pixel orientation and strip location-bearing EXIF metadata.
    const image=scale(el,w,h,2560),blob=await jpeg(image,.9);
    if(!valid(u))return;
    Object.assign(meta,{mime:'image/jpeg',width:image.width,height:image.height});
    showFile(u,blob,'photo.jpg')
   }
  }else{
   const ext=file.name.split('.').at(-1).toLowerCase();
   if(!Object.hasOwn(docs,ext))throw Error('document');
   meta.mime=docs[ext];
   const name=file.name.replace(/[\p{Cc}\p{Cf}\\/]/gu,'').trim();
   if(!name||new TextEncoder().encode(name).length>255)throw Error('filename');
   const page=node('div','waFileIcon',ext.toUpperCase());
   u.preview.append(page);
   showFile(u,file,name)
  }
 }
 async function open(contact,file,note=null){
  if(!contact?.wa||contact!==active||!window.waChat.live||pending)return;
  if(!file?.size||(!note&&file.size>limit)){notice('אפשר לשלוח קובץ עד 8 מ״ב');return}
  hideEmojis();draft.blur();stopNotePlayback();
  const pane=node('div','selPane'),head=node('div','selHead'),desc=node('div','selDescription'),list=node('div','selList');
  const close=btn(null,'selClose',back);close.setAttribute('aria-label','סגירה');close.append(iconEl('x'));
  const detail=node('small'),preview=node('div','waFilePreview');
  desc.append(node('strong','',contact.name),detail);head.append(avatar(contact),desc,close);
  const status=node('small','waFileStatus','הכנת תצוגה מקדימה…');status.setAttribute('role','status');
  const caption=node('textarea');caption.maxLength=1024;caption.rows=2;caption.dir='auto';caption.placeholder='הוספת כיתוב';caption.setAttribute('aria-label',caption.placeholder);
  const progress=node('progress');progress.max=file.size;progress.hidden=true;progress.setAttribute('aria-label','הכנת קובץ לשליחה');
  const target=note?note.target:replyTarget;
  const submit=btn('שליחה ב־WhatsApp','selPrimary',()=>send(u));submit.disabled=true;
  submit.prepend(iconEl('dispatch'));
  const u=pending={contact,meta:{},initial:draft.value,target,caption,preview,detail,submit,status,progress,close,note:!!note};
  list.append(preview);
  if(target?.id)list.append(node('div','waFileQuote',target.text));
  if(!note){
   caption.value=u.initial;list.append(caption);
   caption.oninput=()=>{submit.disabled=!u.ready||caption.value.length>1024;status.textContent=caption.value.length>1024?'הכיתוב מוגבל ל־1,024 תווים':''}
  }
  list.append(progress,status,submit);pane.append(head,list);shade.replaceChildren(pane);
  by('room').inert=true;shade.hidden=false;close.focus({preventScroll:true});
  try{
   await inspect(u,file,note);
   if(!valid(u))return;
   if(!u.blob?.size||(!note&&u.blob.size>limit))throw Error('size');
   u.ready=true;
   progress.max=u.blob.size;submit.disabled=false;status.textContent='';
   caption.oninput?.()
  }catch{
   if(!valid(u))return;
   submit.hidden=true;
   status.textContent=note?'פורמט ההקלטה אינו נתמך במכשיר הזה':'לא ניתן לפתוח את הקובץ. אפשר לשלוח תמונה, MP4, PDF, מסמך Office או קובץ טקסט עד 8 מ״ב.'
  }
 }
 function choose(camera){
  if(!active?.wa||!window.waChat.live||pending||voiceNote||dictate?.on)return;
  const contact=active;
  picker?.remove();
  const file=picker=node('input');file.type='file';file.hidden=true;
  file.accept=camera?photos.join(','):[...photos,'video/mp4',...Object.values(docs)].join(',');
  if(camera)file.setAttribute('capture','environment');
  file.oncancel=()=>{if(picker===file)picker=null;file.remove()};
  file.onchange=()=>{
   const chosen=file.files?.[0],ok=picker===file;file.oncancel();
   if(ok&&chosen)open(contact,chosen)
  };
  glass.append(file);file.click()
 }
 function partData(blob){
  return new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve(reader.result.split(',')[1]);
   reader.onerror=reader.onabort=()=>reject();
   reader.readAsDataURL(blob)
  })
 }
 async function send(u){
  if(!valid(u)||!u.ready||u.submit.disabled)return;
  const {contact,blob,progress,status,submit,caption,close}=u;
  const transfer=u.transfer=crypto.randomUUID(),size=blob.size;
  u.ready=false;submit.disabled=caption.disabled=true;progress.value=0;progress.hidden=false;
  u.media?.pause?.();
  let error='stage';
  try{
   status.textContent='הכנת הקובץ לשליחה…';
   for(let offset=0;offset<size;offset+=part){
    const text=await partData(blob.slice(offset,offset+part));
    if(!valid(u))return;
    const cursor=u.note?{mime:u.meta.mime,cursor:offset}:{offset};
    const r=await window.waChat.action(contact,'uploadPart',{transfer,size,text,...cursor});
    if(!valid(u))return;
    if(!r.staged)throw Error('staging');
    progress.value=Math.min(offset+part,size);
    if(u.note)status.textContent='הכנת הודעה קולית · '+Math.floor(progress.value/size*100)+'%'
   }
   if(document.hidden||!valid(u)){cancel();return}
   u.confirming=close.disabled=true;progress.removeAttribute('value');status.textContent='ממתינה לאישור השליחה…';
   error='uncertain';
   const r=await window.waChat.action(contact,'upload',{...u.meta,transfer,size,text:caption.value.trim(),filename:u.filename,...(u.target?.id?{id:u.target.id}:{})});
   if(!valid(u))return;
   if(r.error||!r.id){
    if(['cancelled','offline','format','quote','transfer'].includes(r.error))error=r.error;
    throw Error('upload')
   }
   u.transfer=null;
   if(draft.value===u.initial&&!u.note)draft.value='';
   if(replyTarget===u.target)setReply();
   cancel();updateDraft();
   if(!r.cached)notice('נשלח. העותק המקומי לא נשמר');
   else notice('נשלח ב־WhatsApp')
  }catch{
   if(!valid(u))return;
   if(error!=='uncertain')window.waChat.action(contact,'uploadCancel',{transfer});
   u.transfer=null;close.disabled=u.confirming=false;
   progress.hidden=true;
   const fatal=['uncertain','quote','format'].includes(error);
   u.ready=!fatal;caption.disabled=submit.disabled=fatal;
   status.textContent=({cancelled:'השליחה בוטלה',offline:'אין כרגע חיבור ל־WhatsApp',format:'פורמט הקובץ אינו נתמך',quote:'ההודעה המקורית אינה זמינה עוד',uncertain:'לא התקבל אישור מסירה. בדקו ב־WhatsApp לפני שליחה נוספת.'})[error]||'הקובץ לא נשלח. אפשר לנסות שוב.';
   if(fatal)submit.hidden=true
  }
 }
 for(const id of ['photo','camera'])by(id).addEventListener('click',e=>{
  if(!active?.wa)return;
  e.preventDefault();e.stopImmediatePropagation();choose(id==='camera')
 },true);
 shade.onclick=e=>{if(e.target===shade)back()};
 document.addEventListener('keydown',e=>{
  if(pending&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();back()}
 },true);
 window.addEventListener('pagehide',cancel);
 return {cancel,back,note:(s,file)=>open(s.contact,file,s)}
})();
