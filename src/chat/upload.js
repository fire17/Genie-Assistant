// Linked files stay local until explicitly sent or dismissed. The bridge
// stages bounded pieces locally and confirms the final request in the host.
window.waUpload=(()=>{
 const part=60*1024;
 const docs={pdf:'application/pdf',txt:'text/plain',csv:'text/csv',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
 const photos=['image/jpeg','image/png','image/webp'];
 const shade=node('section');shade.id='waUpload';shade.hidden=true;
 shade.setAttribute('role','dialog');shade.setAttribute('aria-label','אישור קובץ לשליחה');shade.setAttribute('aria-modal','true');
 glass.querySelector('.glass-content').append(shade);
 let pending=null,picker=null;
 const valid=u=>pending===u&&u.contact===active&&window.waChat.live&&active?.wa;
 const bytes=n=>n<1048576?Math.ceil(n/1024)+' KB':(n/1048576).toFixed(1)+' MB';
 function cancel(){
  hideTray(false);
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
  if(hideTray())return true;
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
   Object.assign(meta,{mime:type,seconds:note.seconds,waveform:note.waveform,flag:note.once});
   showFile(u,file,'voice-note.ogg');
   u.detail.textContent=(note.once?'הודעה להאזנה אחת':'הודעה קולית')+' · '+noteClock(note.seconds);
   return
  }
  if(u.audio){
   const audio=u.media=node('audio');audio.controls=true;audio.preload='metadata';
   const ready=untilReady(u,audio,'onloadedmetadata');
   u.preview.append(audio);audio.src=u.url=URL.createObjectURL(file);await ready;
   if(!valid(u))return;
   if(!Number.isFinite(audio.duration)||audio.duration<=0)throw Error('audio');
   const name=file.name.replace(/[\p{Cc}\p{Cf}\\/]/gu,'').trim();
   if(!name||new TextEncoder().encode(name).length>255)throw Error('filename');
   Object.assign(meta,{mime:audioMime(file),seconds:Math.max(1,Math.round(audio.duration))});
   showFile(u,file,name);return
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
    if(!Number.isFinite(el.duration))throw Error('video');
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
  if(!file?.size){notice('הקובץ ריק');return}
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
  const u=pending={contact,meta:{},initial:draft.value,target,caption,preview,detail,submit,status,progress,close,note:!!note,audio:!note&&!!audioMime(file)};
  list.append(preview);
  if(target?.id)list.append(node('div','waFileQuote',target.text));
  if(!note&&!u.audio){
   caption.value=u.initial;list.append(caption);
   caption.oninput=()=>{submit.disabled=!u.ready||caption.value.length>1024;status.textContent=caption.value.length>1024?'הכיתוב מוגבל ל־1,024 תווים':''}
  }
  list.append(progress,status,submit);pane.append(head,list);shade.replaceChildren(pane);
  by('room').inert=true;shade.hidden=false;close.focus({preventScroll:true});
  try{
   await inspect(u,file,note);
   if(!valid(u))return;
   if(!u.blob?.size)throw Error('size');
   u.ready=true;
   progress.max=u.blob.size;submit.disabled=false;status.textContent='';
   caption.oninput?.()
  }catch{
   if(!valid(u))return;
   submit.hidden=true;
   status.textContent=note?'פורמט ההקלטה אינו נתמך במכשיר הזה':'לא ניתן לפתוח את הקובץ. אפשר לשלוח תמונה, שמע, MP4, PDF, מסמך Office או קובץ טקסט.'
  }
 }
 const audioFormats={mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',aac:'audio/aac'};
 const l=(he,en)=>stage.dir==='ltr'?en:he;
 const audioMime=f=>Object.hasOwn(audioFormats,f.name.split('.').at(-1).toLowerCase())?audioFormats[f.name.split('.').at(-1).toLowerCase()]:'';
 Object.assign(lineArt,{
  waPlacePin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  waFile:'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8ZM14 3v5h5M9 12h6m-6 4h4',
  waMusic:'M9 17V6l11-2v11M9 9l11-2M9 17a3 2.6 0 1 1-6 0 3 2.6 0 1 1 6 0Zm11-2a3 2.6 0 1 1-6 0 3 2.6 0 1 1 6 0Z',
  waSurvey:'M4 5v12a2 2 0 0 0 2 2h14M9 14V9m5 5V5m5 9v-3'
 });
 function hideTray(focus=true){
  if(!shade.hasAttribute('data-tray'))return false;
  shade.removeAttribute('data-tray');shade.hidden=true;shade.replaceChildren();
  by('room').inert=false;by('photo').setAttribute('aria-expanded','false');
  shade.setAttribute('aria-label',l('אישור קובץ לשליחה','Review attachment'));
  if(focus)by('photo').focus({preventScroll:true});
  return true
 }
 function showTray(){
  if(!active?.wa||!window.waChat.live||pending||voiceNote||dictate?.on)return;
  const t=active;
  hideMenu();hideEmojis();draft.blur();
  const pane=node('div','selPane'),head=node('div','selHead'),info=node('div','selDescription'),grid=node('div','waAttachGrid');
  const name=node('strong');name.append(node('bdi','',t.name));
  info.append(node('small','',l('צירוף לשיחה עם','Attach to')),name);
  const close=btn('','selClose',back);close.setAttribute('aria-label',l('סגירה','Close'));close.append(iconEl('x'));
  head.append(avatar(t),info,close);
  function item(id,title,symbol,fn){
   const b=btn('','',()=>{
    hideTray(false);
    if(t===active&&window.waChat.live)fn()
   });
   b.dataset.attach=id;
   b.append(iconEl(symbol),node('span','',title));
   grid.append(b)
  }
  item('gallery',l('גלריה','Gallery'),'photo',()=>choose('gallery'));
  item('camera',l('מצלמה','Camera'),'snap',()=>choose('camera'));
  item('doc',l('מסמך','Document'),'waFile',()=>choose('doc'));
  item('audio',l('שמע','Audio'),'waMusic',()=>choose('audio'));
  if(window.waChat.stickers)item('stickers',l('מדבקות','Stickers'),'waStickerTab',()=>{
   window.genieEmoji.open();by('stickerSwitch').click()
  });
  if(typeof window.waChat?.createPoll==='function')item('poll',l('סקר','Poll'),'waSurvey',()=>window.waChat?.createPoll?.(active));
  item('contact',l('איש קשר','Contact'),'people',()=>showContacts(t));
  item('place',l('מיקום','Location'),'waPlacePin',()=>showPlace(t));
  pane.append(head,grid);shade.replaceChildren(pane);
  shade.setAttribute('aria-label',l('צירוף לשיחה','Attach to chat'));
  by('photo').setAttribute('aria-expanded','true');by('room').inert=true;
  shade.dataset.tray='';shade.hidden=false;
  grid.firstChild.focus({preventScroll:true})
 }
 let sharing=false;
 PLACE_PICKER
 async function showContacts(t){
  if(sharing)return notice(l('שיתוף כבר מתבצע','Sharing in progress'));
  const pane=node('div','selPane waShareContacts'),head=node('div','selHead'),info=node('div','selDescription');
  const title=l('שיתוף איש קשר','Share contact');
  const recipient=node('small');recipient.append(l('אל ','To '),node('bdi','',t.name));
  info.append(node('strong','',title),recipient);
  const close=btn('','selClose',back);close.setAttribute('aria-label',l('סגירה','Close'));close.append(iconEl('x'));
  head.append(iconEl('people','waShareIcon'),info,close);
  const input=node('input'),list=node('div','selList'),status=node('div','waCardStatus');
  input.type='search';input.dir='auto';input.autocomplete='off';
  input.placeholder=l('חיפוש לפי שם או מספר','Search by name or number');
  input.setAttribute('aria-label',input.placeholder);
  status.setAttribute('role','status');
  status.textContent=l('טוען אנשי קשר מ־WhatsApp…','Loading WhatsApp contacts…');
  pane.append(head,input,list,status);shade.replaceChildren(pane);
  shade.setAttribute('aria-label',title);shade.dataset.tray='contacts';shade.hidden=false;
  by('room').inert=true;by('photo').setAttribute('aria-expanded','true');
  close.focus({preventScroll:true});
  const present=()=>pane.isConnected&&active===t&&window.waChat.live;
  const book=await window.waChat.shareCard(t);
  if(!present())return;
  if(book.error){
   status.textContent=l('לא ניתן לטעון את אנשי הקשר','Could not load contacts');
   list.append(btn(l('ניסיון נוסף','Retry'),'selPrimary',()=>showContacts(t)));return
  }
  // Do not merge chat history, group participants, device contacts or
  // manually typed numbers into the linked account's saved address book.
  const contacts=(book.contacts||[]).filter(c=>c.name&&c.jid!==book.self&&/^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(c.jid));
  pane.style.height=Math.min(560,240+contacts.length*60)+'px';
  const collate=new Intl.Collator(l('he','en'),{sensitivity:'base'}),fold=x=>x.toLocaleLowerCase().replace(/[׳’']/g,'');
  contacts.sort((a,b)=>collate.compare(a.name,b.name));
  const hint=l('יישלחו רק השם ומספר הטלפון','Only the name and phone number will be shared');
  async function choosePerson(person,b){
   if(!present()||sharing)return;
   sharing=true;input.disabled=true;list.inert=true;b.setAttribute('aria-busy','true');
   status.textContent=l('ממתין לאישור…','Waiting for confirmation…');
   let result;
   try{result=await window.waChat.shareCard(t,person)}
   finally{sharing=false}
   if(!present())return;
   input.disabled=false;list.inert=false;b.removeAttribute('aria-busy');
   if(result.error==='cancelled'){status.textContent=hint;b.focus({preventScroll:true});return}
   if(result.error==='changed'){
    status.textContent=l('איש הקשר השתנה. יש לבחור מחדש','The contact changed. Refresh to choose again.');
    list.replaceChildren(btn(l('רענון','Refresh'),'selPrimary',()=>showContacts(t)));
    input.disabled=true;return
   }
   hideTray();
   if(!result.error)return notice(result.cached===false?l('נשלח, העותק המקומי לא נשמר','Sent without a local copy'):l('איש הקשר נשלח','Contact shared'));
   if(['uncertain','connection','timeout'].includes(result.error))return notice(l('מצב השליחה לא ידוע. יש לבדוק את השיחה לפני ניסיון נוסף','Delivery is uncertain. Check the chat before trying again.'));
   notice(l('לא ניתן לשתף את איש הקשר כעת','Unable to share contact'))
  }
  function render(){
   const q=fold(input.value.trim()),digits=q.replace(/[\s().-]/g,'');
   const matches=contacts.filter(c=>!q||fold(c.name).includes(q)||/^\+?\d+$/.test(digits)&&('+'+c.jid.split('@')[0]).includes(digits));
   list.replaceChildren();list.scrollTop=0;
   status.textContent=matches.length?hint:q?l('לא נמצאו אנשי קשר','No matching contacts'):l('אין אנשי קשר מסונכרנים','No synced contacts');
   let offset=0;
   function more(){
    const page=matches.slice(offset,offset+40);
    for(const person of page){
     const row=btn('','waShareRow',()=>choosePerson(person,row));
     const lines=node('span','selDescription'),name=node('strong','',person.name),phone=node('bdi','','+'+person.jid.split('@')[0]);
     name.dir='auto';phone.dir='ltr';lines.append(name,phone);
     const initial=node('span','waShareInitial',Array.from(person.name)[0]);initial.setAttribute('aria-hidden','true');
     row.append(initial,lines);list.append(row)
    }
    offset+=page.length;
    if(offset<matches.length){
     const next=btn(l('עוד אנשי קשר','More contacts'),'waLoad',()=>{next.remove();more()});
     list.append(next)
    }
   }
   more()
  }
  input.oninput=render;render()
 }
 function choose(kind){
  if(!active?.wa||!window.waChat.live||pending||voiceNote||dictate?.on)return;
  const contact=active;
  picker?.remove();
  const file=picker=node('input');file.type='file';file.hidden=true;
  const types={camera:photos,gallery:[...photos,'video/mp4'],doc:Object.values(docs),audio:[...Object.values(audioFormats),'audio/x-m4a','audio/x-wav']};
  file.accept=types[kind].join(',');
  if(kind==='camera')file.setAttribute('capture','environment');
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
    const cursor={mime:u.meta.mime,cursor:offset};
    const r=await window.waChat.action(contact,'uploadPart',{transfer,size,text,...cursor});
    if(!valid(u))return;
    if(!r.staged)throw Error('staging');
    progress.value=Math.min(offset+part,size);
    status.textContent=(u.note?'הכנת הודעה קולית':'הכנת הקובץ')+' · '+Math.floor(progress.value/size*100)+'%'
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
   if(draft.value===u.initial&&!u.note&&!u.audio)draft.value='';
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
  e.preventDefault();e.stopImmediatePropagation();if(id==='camera')choose('camera');else showTray()
 },true);
 shade.onclick=e=>{if(e.target===shade)back()};
 document.addEventListener('keydown',e=>{
  if(shade.hidden)return;
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();back()}
  else if(e.key==='Tab'){
   const controls=[...shade.querySelectorAll('button:enabled:not([hidden]),input:enabled,textarea:enabled,audio,video')];
   if(e.shiftKey&&e.target===controls[0]){e.preventDefault();controls.at(-1).focus()}
   else if(!e.shiftKey&&e.target===controls.at(-1)){e.preventDefault();controls[0].focus()}
  }
 },true);
 window.addEventListener('pagehide',cancel);
 return {cancel,back,note:(s,file)=>open(s.contact,file,s)}
})();
