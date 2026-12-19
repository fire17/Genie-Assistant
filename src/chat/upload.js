// Linked files stay local until explicitly sent or dismissed. The bridge
// stages bounded pieces locally and confirms the final request in the host.
window.waUpload=(()=>{
 const part=60*1024;
 const docs={pdf:'application/pdf',txt:'text/plain',csv:'text/csv',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
 const photos=['image/jpeg','image/png','image/webp'];
 const directPhotos=[...photos,'image/gif'],directVideos=['video/mp4','video/webm','video/3gpp'];
 const directAudio=['webm','ogg','mp4','mpeg','aac','mp3','opus','wav','x-wav','x-m4a','m4a','3gpp','amr','flac','x-flac'].map(ext=>'audio/'+ext);
 const mime=f=>f.type.split(';')[0].trim().toLowerCase();
 const isVideo=(type,destination)=>destination==='whatsapp'?type==='video/mp4':directVideos.includes(type);
 const isPhoto=(type,destination)=>destination==='whatsapp'?photos.includes(type):directPhotos.includes(type);

 const shade=node('section');shade.id='waUpload';shade.hidden=true;
 shade.setAttribute('role','dialog');shade.setAttribute('aria-label','אישור קובץ לשליחה');shade.setAttribute('aria-modal','true');
 glass.querySelector('.glass-content').append(shade);
 let pending=null,picker=null;
 const valid=u=>pending===u&&u.contact===active&&window.waChat.live&&active?.wa;
 // Pin the recipient and platform at the first gesture. A new incoming
 // message can change the default route while a system picker is open.
 const route=t=>window.chatFeeds.attachmentRoute(t);
 function matches(t,destination){
  if(t===active&&destination&&route(t)===destination)return true;
  notice(l('ערוץ השליחה השתנה. יש לבחור מחדש.','The sending platform changed. Select again.'));
  return false
 }
 const viaGenie=()=>l('שליחה בג׳יני','Send via Genie');
 async function directText(t,destination,text){
  try{
   const result=await window.genieFriends.sendText(t,destination,text);
   return result?.sent?result:{error:result?.error||'uncertain'}
  }catch{return {error:'uncertain'}}
 }
 const bytes=n=>n<1048576?Math.ceil(n/1024)+' KB':(n/1048576).toFixed(1)+' MB';
 function cancel(){
  hideTray(false);
  picker?.remove();picker=null;
  const u=pending;if(!u)return;
  pending=null;
  u.editor?.dispose();u.album?.dispose();u.cancelWait?.();
  u.controller?.abort();
  if(u.destination==='whatsapp'&&u.transfer&&!u.confirming)window.waChat.action(u.contact,'uploadCancel',{transfer:u.transfer});
  u.media?.pause?.();
  if(u.url)URL.revokeObjectURL(u.url);
  shade.replaceChildren();shade.hidden=true;by('room').inert=false;
  if(u.contact===active)by('photo').focus({preventScroll:true})
 }
 function back(){
  if(hideTray())return true;
  if(!pending)return false;
  if(pending.editor?.back())return true;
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
  const type=mime(file),direct=u.destination!=='whatsapp';
  u.kind='audio';
  if(note){
   if(!['audio/webm','audio/ogg'].includes(type))throw Error('audio');
   const el=u.media=node('audio');el.controls=true;el.preload='metadata';
   u.preview.append(el);el.src=u.url=URL.createObjectURL(file);
   Object.assign(meta,{mime:type,seconds:note.seconds,waveform:note.waveform,flag:note.once});
   showFile(u,file,u.destination!=='whatsapp'&&type==='audio/webm'?'voice-note.webm':'voice-note.ogg');
   u.detail.textContent=(note.once?l('הודעה להאזנה אחת','Listen once'):l('הודעה קולית','Voice note'))+' · '+noteClock(note.seconds);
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
   Object.assign(meta,{mime:audioMime(file)||type,seconds:Math.max(1,Math.round(audio.duration))});
   showFile(u,file,name);return
  }
  const video=isVideo(type,u.destination);
  if(!u.document&&(isPhoto(type,u.destination)||video)){
   u.kind=video?'video':'photo';
   const el=u.media=node(video?'video':'img');
   if(video){el.playsInline=el.controls=true;el.preload='auto'}
   else el.alt=l('תצוגה מקדימה','Preview');
   u.preview.append(el);
   const ready=untilReady(u,el,video?'onloadeddata':'onload');
   el.src=u.url=URL.createObjectURL(file);
   await ready;
   if(!valid(u))return;
   const w=video?el.videoWidth:el.naturalWidth,h=video?el.videoHeight:el.naturalHeight;
   if(!w||!h||w*h>64000000||w>16384||h>16384)throw Error('dimensions');
   if(!direct||u.album){
    const thumb=scale(el,w,h,180).toDataURL('image/jpeg',.71).split(',')[1];
    if(thumb&&thumb.length<42000)meta.thumbnail=thumb
   }
   if(video){
    const duration=Number.isFinite(el.duration)?el.duration:file.genieDuration;
    if(!Number.isFinite(duration)||duration<=0)throw Error('video');
    Object.assign(meta,{mime:type,seconds:Math.max(1,Math.round(duration)),width:w,height:h});
    showFile(u,file,'video.'+({'video/webm':'webm','video/3gpp':'3gp'}[type]||'mp4'))
   }else if(type==='image/gif'){
    Object.assign(meta,{mime:type,width:w,height:h});
    showFile(u,file,'photo.gif')
   }else{
    // Normalize pixel orientation and strip location-bearing EXIF metadata.
    const image=scale(el,w,h,2560),blob=await jpeg(image,.9);
    if(!valid(u))return;
    Object.assign(meta,{mime:'image/jpeg',width:image.width,height:image.height});
    showFile(u,blob,'photo.jpg')
   }
  }else{
   const ext=file.name.split('.').at(-1).toLowerCase();
   u.kind='file';
   if(!direct&&!Object.hasOwn(docs,ext))throw Error('document');
   meta.mime=Object.hasOwn(docs,ext)?docs[ext]:type||'application/octet-stream';
   const name=file.name.replace(/[\p{Cc}\p{Cf}\\/]/gu,'').trim();
   if(!name||new TextEncoder().encode(name).length>255)throw Error('filename');
   const page=node('div','waFileIcon',/^[a-z0-9]{1,6}$/.test(ext)?ext.toUpperCase():'FILE');
   u.preview.append(page);
   showFile(u,file,name)
  }
 }
 async function open(contact,file,note=null,destination=route(contact),kind=''){
  if(!contact?.wa||contact!==active||!window.waChat.live||pending)return;
  const direct=destination!=='whatsapp';
  if(!destination)return notice(l('ההודעה לא נשלחה. יש לבדוק את ערוץ השליחה.','Message not sent. Check your sending platform.'));
  if(!file?.size){notice(l('הקובץ ריק','The file is empty'));return}
  hideEmojis();draft.blur();stopNotePlayback();
  const pane=node('div','selPane'),head=node('div','selHead'),desc=node('div','selDescription'),list=node('div','selList');
  const close=btn(null,'selClose',back);close.setAttribute('aria-label',l('סגירה','Close'));close.append(iconEl('x'));
  const detail=node('small'),preview=node('div','waFilePreview');
  desc.append(node('strong','',contact.name),detail);head.append(avatar(contact),desc,close);
  const status=node('small','waFileStatus',l('הכנת תצוגה מקדימה…','Preparing preview…'));status.setAttribute('role','status');
  const caption=node('textarea');caption.maxLength=1024;caption.rows=2;caption.dir='auto';caption.placeholder=l('הוספת כיתוב','Add a caption');caption.setAttribute('aria-label',caption.placeholder);
  const progress=node('progress');progress.max=file.size;progress.hidden=true;progress.setAttribute('aria-label',l('הכנת קובץ לשליחה','Preparing attachment'));
  const target=direct?null:note?note.target:replyTarget;
  const submit=btn(direct?viaGenie():l('שליחה ב־WhatsApp','Send via WhatsApp'),'selPrimary',()=>send(u));submit.disabled=true;
  submit.prepend(iconEl('dispatch'));
  const asFile=direct&&kind==='doc';
  const audio=!note&&!asFile&&(!!audioMime(file)||direct&&directAudio.includes(mime(file)));
  const u=pending={contact,destination,meta:{},initial:draft.value,target,caption,preview,detail,submit,status,progress,close,note:!!note,audio,document:asFile};
  list.append(preview);
  if(target?.id)list.append(node('div','waFileQuote',target.text));
  if(kind==='ptv'){u.initial=undefined;if(!direct)u.meta.ptv=true}
  if(!note&&!u.audio&&kind!=='ptv'){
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
   caption.oninput?.();
   if(kind==='ptv')return send(u);
   reviewMedia(u,{});
   if(!direct&&window.waChat.visualOnce&&['photo','video'].includes(u.kind))visualOnceToggle(u)
  }catch{
   if(!valid(u))return;
   submit.hidden=true;
   status.textContent=note?l('פורמט ההקלטה אינו נתמך במכשיר הזה','Recording format unsupported on this device'):
    direct?l('לא ניתן להציג את הקובץ. אפשר לנסות לשלוח אותו כמסמך.','Preview unavailable. Try sending as a document.'):
    l('לא ניתן לפתוח את הקובץ. אפשר לשלוח תמונה, שמע, MP4, PDF, מסמך Office או קובץ טקסט.','Cannot open file. Try a photo, audio, MP4, PDF, Office document or text file.')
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
  const t=active,destination=route(t);
  if(!matches(t,destination))return;
  hideMenu();hideEmojis();draft.blur();
  const pane=node('div','selPane'),head=node('div','selHead'),info=node('div','selDescription'),grid=node('div','waAttachGrid');
  const name=node('strong');name.append(node('bdi','',t.name));
  info.append(node('small','',l('צירוף לשיחה עם','Attach to')),name);
  const close=btn('','selClose',back);close.setAttribute('aria-label',l('סגירה','Close'));close.append(iconEl('x'));
  head.append(avatar(t),info,close);
  function item(id,title,symbol,fn){
   const b=btn('','',()=>{
    hideTray(false);
    if(t===active&&window.waChat.live&&matches(t,destination))fn()
   });
   b.dataset.attach=id;
   b.append(iconEl(symbol),node('span','',title));
   grid.append(b)
  }
  item('gallery',l('גלריה','Gallery'),'photo',()=>choose('gallery'));
  item('camera',l('מצלמה','Camera'),'snap',()=>{if(!window.genieCamera?.open())choose('camera')});
  item('doc',l('מסמך','Document'),'waFile',()=>choose('doc'));
  item('audio',l('שמע','Audio'),'waMusic',()=>choose('audio'));
  if(window.waChat.stickers)item('stickers',l('מדבקות','Stickers'),'waStickerTab',()=>{
   window.genieEmoji.open();by('stickerSwitch').click()
  });
  if(typeof window.waChat?.createPoll==='function')item('poll',l('סקר','Poll'),'waSurvey',()=>window.waChat?.createPoll?.(active));
  item('contact',l('איש קשר','Contact'),'people',()=>showContacts(t,destination));
  item('place',l('מיקום','Location'),'waPlacePin',()=>showPlace(t,destination));
  pane.append(head,grid);shade.replaceChildren(pane);
  shade.setAttribute('aria-label',l('צירוף לשיחה','Attach to chat'));
  by('photo').setAttribute('aria-expanded','true');by('room').inert=true;
  shade.dataset.tray='';shade.hidden=false;
  grid.firstChild.focus({preventScroll:true})
 }
 let sharing=false;
 PLACE_PICKER
 async function showContacts(t,destination){
  const direct=destination!=='whatsapp';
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
   list.append(btn(l('ניסיון נוסף','Retry'),'selPrimary',()=>showContacts(t,destination)));return
  }
  // Do not merge chat history, group participants, device contacts or
  // manually typed numbers into the linked account's saved address book.
  const contacts=(book.contacts||[]).filter(c=>c.name&&c.jid!==book.self&&/^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(c.jid));
  pane.style.height=Math.min(560,240+contacts.length*60)+'px';
  const collate=new Intl.Collator(l('he','en'),{sensitivity:'base'}),fold=x=>x.toLocaleLowerCase().replace(/[׳’']/g,'');
  contacts.sort((a,b)=>collate.compare(a.name,b.name));
  const hint=l('יישלחו רק השם ומספר הטלפון','Only the name and phone number will be shared');
  function reviewPerson(person){
   if(!present()||sharing||!matches(t,destination))return;
   const summary=node('div','waShareRow'),phone=node('bdi','','+'+person.jid.split('@')[0]);
   phone.dir='ltr';summary.append(node('bdi','',person.name),phone);
   const send=btn(viaGenie(),'selPrimary',()=>choosePerson(person,send));
   input.hidden=true;list.replaceChildren(summary,send);
   status.textContent=l('השם והמספר יישלחו כהודעת טקסט','The name and number will be sent as text');
   send.focus({preventScroll:true})
  }
  async function choosePerson(person,b){
   if(!present()||sharing||!matches(t,destination))return;
   sharing=true;input.disabled=true;list.inert=true;b.setAttribute('aria-busy','true');
   status.textContent=direct?l('בשליחה…','Sending…'):l('ממתין לאישור…','Waiting for confirmation…');
   let result;
   try{result=direct?await directText(t,destination,person.name+'\n+'+person.jid.split('@')[0]):await window.waChat.shareCard(t,person)}
   finally{sharing=false}
   if(!present())return;
   input.disabled=false;list.inert=false;b.removeAttribute('aria-busy');
   if(direct&&result.error){
    status.textContent=l('המסירה לא אושרה. כדאי לבדוק את השיחה לפני ניסיון נוסף.','Delivery unconfirmed. Check the chat before retrying.');return
   }
   if(result.error==='cancelled'){status.textContent=hint;b.focus({preventScroll:true});return}
   if(result.error==='changed'){
    status.textContent=l('איש הקשר השתנה. יש לבחור מחדש','The contact changed. Refresh to choose again.');
    list.replaceChildren(btn(l('רענון','Refresh'),'selPrimary',()=>showContacts(t,destination)));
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
     const row=btn('','waShareRow',()=>direct?reviewPerson(person):choosePerson(person,row));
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
 // Multiple files share a local review sheet. Only the selected item can enter
 // send(), and each submission still needs its own native recipient approval.
 // Offer only for one supported WhatsApp image or video. A separate
 // intent survives editor.apply(), which rebuilds the upload metadata.
 function visualOnceToggle(u){
  const row=node('div','waVisualCaption'),label=l('צפייה חד־פעמית','View once');
  const key=u.onceKey=btn(null,'waVisualOnce',()=>{
   if(!valid(u)||!u.ready||key.disabled)return;
   u.once=!u.once;
   key.setAttribute('aria-pressed',String(u.once));
   u.submit.replaceChildren(iconEl('dispatch'),u.once?l('שליחה לצפייה חד־פעמית','Send for one view'):l('שליחה ב־WhatsApp','Send via WhatsApp'))
  });
  key.append(by('hearOnce').querySelector('svg').cloneNode(true));
  key.title=label;key.setAttribute('aria-label',label);key.setAttribute('aria-pressed','false');
  u.caption.before(row);row.append(u.caption,key)
 }
 function reviewMedia(u,state){
  if(!['photo','video'].includes(u.kind)||u.meta.mime==='image/gif')return;
  u.editor=mediaEditor(u,state,l,()=>valid(u))
 }
 function gallery(contact,files,destination){
  if(!contact?.wa||contact!==active||!window.waChat.live||pending)return;
  hideEmojis();draft.blur();stopNotePlayback();
  const original=draft.value,reply=destination==='whatsapp'?replyTarget:null;
  const pane=node('div','selPane waAlbum'),head=node('div','selHead'),desc=node('div','selDescription');
  const count=node('small'),name=node('strong');name.append(node('bdi','',contact.name));
  const close=btn(null,'selClose',back);close.setAttribute('aria-label',l('סגירה','Close'));close.append(iconEl('x'));
  desc.append(name,count);head.append(avatar(contact),desc,close);
  const list=node('div','selList'),preview=node('div','waFilePreview'),rail=node('div','waFilmstrip');
  rail.setAttribute('role','group');rail.setAttribute('aria-label',l('פריטים שנבחרו','Selected items'));
  const meta=node('div','waAlbumMeta'),detail=node('small');
  const remove=btn(null,'waDrop',()=>{
   if(!pending||pending.transfer||current.locked)return;
   const i=items.indexOf(current);
   observer.unobserve(current.key);visible.delete(current);current.key.remove();
   items.splice(i,1);
   if(!items.length||items.every(item=>item.state==='sent'))return cancel();
   show(items[Math.min(i,items.length-1)])
  });
  remove.setAttribute('aria-label',l('הסרה מהבחירה','Remove from selection'));remove.append(iconEl('selDelete'));
  meta.append(detail,remove);
  const quote=node('div','waFileQuote'),caption=node('textarea');
  caption.maxLength=1024;caption.rows=2;caption.dir='auto';
  caption.placeholder=l('הוספת כיתוב לפריט הזה','Caption for this item');caption.setAttribute('aria-label',caption.placeholder);
  const progress=node('progress'),status=node('small','waFileStatus');
  progress.hidden=true;progress.setAttribute('aria-label',l('הכנת קובץ לשליחה','Preparing attachment'));
  status.setAttribute('role','status');
  const submit=btn(null,'selPrimary',()=>{if(pending?.album===album)send(pending)});
  list.append(preview,rail,meta,quote,caption,progress,status);pane.append(head,list,submit);
  shade.replaceChildren(pane);shade.setAttribute('aria-label',l('סקירת תמונות וסרטונים','Review photos and videos'));
  by('room').inert=true;shade.hidden=false;close.focus({preventScroll:true});
  let current,worker,disposed=false;
  // One key per review sheet. Only a successful final upload stores
  // it locally. Never group a possibly delivered item across a retry.
  let galleryID=destination==='whatsapp'?crypto.randomUUID():null;
  const visible=new Set(),labels={
   pending:l('ממתין','Pending'),busy:l('בהכנה','Preparing'),sent:l('נשלח','Sent'),
   cancelled:l('בוטל','Cancelled'),failed:l('לא נשלח','Not sent'),uncertain:l('המסירה לא אושרה','Delivery unconfirmed')
  };
  // Materialize a single small thumbnail at a time for the visible strip.
  // Never keep a video decoder or a full-resolution preview per selection.
  const observer=new IntersectionObserver(entries=>{
   for(const {target,isIntersecting} of entries){
    const item=target.fileItem;
    if(isIntersecting&&target.isConnected)visible.add(item);else visible.delete(item)
   }
   thumbnails()
  },{root:rail,rootMargin:'0px 70px'});
  function miniature(item,src){
   if(!src||item.thumb||!item.key.isConnected)return;
   const img=node('img');img.alt='';img.src=src;
   item.key.prepend(img);item.thumb=true;observer.unobserve(item.key);visible.delete(item)
  }
  async function thumbnails(){
   if(worker||disposed)return;
   const item=[...visible].find(it=>it!==current&&it.supported&&!it.thumb);
   if(!item)return;
   visible.delete(item);
   const el=node(item.video?'video':'img'),job=worker={};
   if(item.video){el.muted=el.playsInline=true;el.preload='auto'}
   try{
    const done=untilReady(job,el,item.video?'onloadeddata':'onload');
    el.src=job.url=URL.createObjectURL(item.file);await done;
    const w=el.videoWidth||el.naturalWidth,h=el.videoHeight||el.naturalHeight;
    if(!disposed&&w&&h&&w*h<=64000000&&w<=16384&&h<=16384)miniature(item,scale(el,w,h,104).toDataURL('image/jpeg',.69))
   }catch{}finally{
    el.removeAttribute('src');if(item.video)el.load();
    if(job.url)URL.revokeObjectURL(job.url);
    worker=null;thumbnails()
   }
  }
  const items=files.map((file,index)=>{
   const type=mime(file),video=isVideo(type,destination);
   const key=btn('','waFrame',()=>{if(!pending?.transfer&&item!==current)show(item)});
   const badge=node('bdi','waIndex'),item={file,video,index,supported:file.size&&(video||isPhoto(type,destination)),
    key,badge,first:index===0,text:index===0?original:'',state:'pending'};
   key.fileItem=item;key.append(iconEl(video?'notePlay':'photo'),badge);rail.append(key);
   observer.observe(key);return item
  });
  function mark(state,locked=false){
   if(state==='uncertain'&&current.state!==state&&galleryID)galleryID=crypto.randomUUID();
   current.state=state;current.locked=locked;current.status=status.textContent;
   const n=items.indexOf(current)+1;
   count.textContent=n+' / '+items.length+'  ·  '+items.filter(x=>x.state==='sent').length+' '+labels.sent;
   submit.replaceChildren(iconEl('dispatch'),node('span','',l('שליחת פריט ','Send item ')+n+(destination==='whatsapp'?'':' · Genie')));
   remove.disabled=locked||!!pending.transfer;
   for(const [i,item] of items.entries()){
    item.key.disabled=!!pending.transfer;
    item.key.dataset.state=item.state;
    item.key.setAttribute('aria-pressed',String(current===item));
    item.key.setAttribute('aria-label',(item.video?l('סרטון','Video'):l('תמונה','Photo'))+' '+(i+1)+' · '+labels[item.state]);
    item.badge.textContent=({sent:'✓',uncertain:'?',failed:'!',cancelled:'×',busy:'…'})[item.state]||String(i+1)
   }
  }
  function release(){
   const u=pending;
   if(!u)return;
   u.editor?.dispose();u.cancelWait?.();u.media?.pause?.();
   if(u.url)URL.revokeObjectURL(u.url)
  }
  const album={
   selection(){if(galleryID&&items.length>1)return {id:galleryID,index:current.index}},
   dispose(){disposed=true;observer.disconnect();visible.clear();worker?.cancelWait?.()},
   step(delta){
    const next=items[items.indexOf(current)+(stage.dir==='rtl'?-delta:delta)];
    if(next&&!pending.transfer)show(next)
   },
   mark,
   sent(cached){
    status.textContent=cached?labels.sent:l('נשלח. העותק המקומי לא נשמר','Sent. Local copy unavailable');
    mark('sent',true);
    const i=items.indexOf(current);
    const order=items.slice(i+1).concat(items.slice(0,i));
    const next=order.find(item=>item.state==='pending')||order.find(item=>!item.locked);
    if(next)return show(next);
    if(items.every(item=>item.state==='sent')){
     cancel();return notice(l('כל הפריטים נשלחו','All items sent'))
    }
    show(items.find(item=>item.state!=='sent'))
   }
  };
  async function show(item){
   if(disposed||contact!==active||pending?.transfer)return;
   release();current=item;
   const target=item.first&&reply===replyTarget?reply:null;
   // Re-encoding a photo after a thumbnail switch creates a new Blob. Its
   // source File stays stable for deduplication across an uncertain retry.
   const u=pending={album,contact,destination,retrySource:item.file,initial:item.first?original:undefined,target,meta:{},preview,caption,status,submit,close,detail,progress};
   preview.replaceChildren();detail.textContent=bytes(item.file.size);detail.dir='auto';
   caption.value=item.text;caption.disabled=!!item.locked;
   submit.disabled=true;submit.hidden=!!item.locked;
   progress.hidden=true;quote.hidden=!target?.id;quote.textContent=target?.text||'';
   status.textContent=item.status||'';mark(item.state,!!item.locked);
   item.key.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
   const changed=()=>{
    item.text=caption.value;
    submit.disabled=!u.ready||item.text.length>1024;
    if(item.text.length>1024)status.textContent=l('הכיתוב מוגבל ל־1,024 תווים','Maximum 1,024 characters');
    else status.textContent=item.status||''
   };
   caption.oninput=changed;
   try{
    if(!item.supported)throw Error();
    await inspect(u,item.file);
    if(!valid(u))return;
    if(!u.blob?.size)throw Error();
    if(u.meta.thumbnail)miniature(item,'data:image/jpeg;base64,'+u.meta.thumbnail);
    u.ready=!item.locked;progress.max=u.blob.size;changed();if(!item.locked)reviewMedia(u,item.edits??={})
   }catch{
    if(!valid(u))return;
    submit.hidden=true;caption.disabled=true;
    if(!item.locked){
     status.textContent=l('הקובץ לא זמין. אפשר להסיר אותו מהבחירה.','File unavailable. Remove it from the selection.');
     mark('failed')
    }
   }
  }
  show(items[0])
 }
 // A recent screenshot is a local suggestion only. Android supplies a small
 // preview scoped to this open conversation and rechecks the file on a tap.
 const shots=(()=>{
  const host=window.GenieHost,room=by('room'),chip=node('div');
  const key='genie.chat.screenshotSuggestions';
  const thumb=node('img'),label=node('span'),generic=iconEl('photo');
  const pick=btn('','shotPick',e=>{
   if(!e.isTrusted||!eligible()||!offer||chip.hidden||owner!==active)return;
   if(Date.now()>=offer.expires||!matches(owner,destination))return drop();
   const shot=offer;
   drop(!shot.thumbnail);
   choose('screenshot',shot)
  });
  const dismiss=btn('','shotClose',()=>drop());
  chip.id='recentShot';chip.hidden=true;chip.setAttribute('role','group');
  thumb.alt='';thumb.draggable=false;dismiss.append(iconEl('x'));
  pick.append(thumb,generic,label);chip.append(pick,dismiss);
  // Float over history and inherit the exact keyboard motion of the composer.
  composer.prepend(chip);
  let token='',owner=null,destination=null,offer=null,timer;
  const enabled=()=>localStorage.getItem(key)!=='off';
  const eligible=()=>active?.wa&&window.waChat?.live&&!!route(active);
  function drop(notify=true){
   if(offer&&notify)host?.dismissScreenshot?.(offer.id);
   clearTimeout(timer);offer=null;thumb.removeAttribute('src');chip.hidden=true
  }
  function render(){
   if(stage.imeSliding)return;
   if(offer&&Date.now()>=offer.expires)return drop();
   chip.hidden=!offer||!eligible()||owner!==active||room.inert||!!voiceNote||
    room.hasAttribute('data-recording')||composer.hasAttribute('data-morph')||
    !by('dictationBar').hidden||!by('emojis').hidden||glass.hasAttribute('data-picking')
  }
  function watch(){
   if(!host?.watchScreenshots)return;
   const current=eligible()&&enabled()?active:null;
   const next=current?route(current):null;
   if(current===owner&&next===destination)return;
   drop();owner=current;destination=next;
   token=current?Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(36)).join(''):'';
   host.watchScreenshots(token)
  }
  if(host?.watchScreenshots){
   const routes=new MutationObserver(watch);
   routes.observe(glass,{attributes:true,attributeFilter:['data-feed-route']});
   const controls=new MutationObserver(render);
   for(const [target,attrs] of [[room,['inert','data-recording']],[composer,['data-morph']],
      [glass,['data-picking']],[by('dictationBar'),['hidden']],[by('emojis'),['hidden']]])
    controls.observe(target,{attributes:true,attributeFilter:attrs});
   document.addEventListener('visibilitychange',render);
   stage.addEventListener('imeend',render);
   window.addEventListener('genieScreenshot',({detail:s})=>{
    if(!s||!token||room.inert||s.room!==token||owner!==active||!eligible()||!enabled()||
       !/^[0-9a-f]{32}$/.test(s.id)||!Number.isSafeInteger(s.expires)||
       typeof s.thumbnail!=='string'||s.thumbnail.length>66000||
       (s.thumbnail&&!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(s.thumbnail)))return;
    const delay=s.expires-Date.now();
    if(delay<=0||delay>91000)return;
    clearTimeout(timer);offer={id:s.id,room:s.room,thumbnail:s.thumbnail,mime:s.mime,expires:s.expires};
    thumb.hidden=!s.thumbnail;generic.hidden=!!s.thumbnail;
    if(s.thumbnail)thumb.src=s.thumbnail;else thumb.removeAttribute('src');
    label.textContent=s.thumbnail?l('לצרף את הצילום?','Send photo?'):l('לבחור צילום מסך?','Choose screenshot?');
    chip.setAttribute('aria-label',l('צילום מסך אחרון','Recent screenshot'));
    pick.setAttribute('aria-label',l('פתיחת צילום מסך לבדיקה לפני שליחה','Review screenshot before sending'));
    dismiss.setAttribute('aria-label',l('הסתרת ההצעה','Dismiss suggestion'));
    timer=setTimeout(render,delay+1);render()
   })
  }
  return {watch,current:s=>s.room===token&&owner===active&&eligible(),enabled,set(value){localStorage.setItem(key,value?'on':'off');watch()}}
 })();
 function choose(kind,shot){
  if(!active?.wa||!window.waChat.live||pending||voiceNote||dictate?.on)return;
  const contact=active,destination=route(contact);
  if(!matches(contact,destination))return;
  picker?.remove();
  const file=picker=node('input');file.type='file';file.hidden=true;
  const types={camera:photos,gallery:[...photos,'video/mp4'],doc:Object.values(docs),audio:[...Object.values(audioFormats),'audio/x-m4a','audio/x-wav']};
  if(destination!=='whatsapp'){
   types.gallery=[...directPhotos,...directVideos];types.doc=['*/*'];types.audio=directAudio
  }
  file.accept=shot?(shot.thumbnail?'application/x-genie-screenshot-'+shot.id:'image/*'):types[kind].join(',');
  file.multiple=kind==='gallery';
  if(kind==='camera')file.setAttribute('capture','environment');
  file.oncancel=()=>{
   if(shot?.thumbnail)window.GenieHost?.dismissScreenshot?.(shot.id);
   if(picker===file)picker=null;
   file.remove()
  };
  file.onchange=()=>{
   const chosen=Array.from(file.files||[]),ok=picker===file;file.oncancel();
   if(!ok||!chosen.length||contact!==active||!matches(contact,destination))return;
   if(shot){
    if(!shots.current(shot)||chosen.length!==1)return;
    let photo=chosen[0];
    // Some WebViews return no type for a content URI. Only the native
    // screenshot handle has a second, independently verified image type.
    if(shot.thumbnail&&!photos.includes(photo.type)&&photos.includes(shot.mime))
     photo=new File([photo],photo.name,{type:shot.mime,lastModified:photo.lastModified});
    if(!photos.includes(photo.type))return notice(l('בחרו תמונת PNG, JPEG או WebP','Choose a PNG, JPEG or WebP image'));
    return open(contact,photo,null,destination)
   }
   if(kind==='gallery'&&chosen.length>1)gallery(contact,chosen,destination);
   else open(contact,chosen[0],null,destination,kind)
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
  if(!matches(u.contact,u.destination))return cancel();
  const once=!!u.once;
  if(once&&(u.destination!=='whatsapp'||u.album||!window.waChat.visualOnce))return cancel();
  if(u.onceKey)u.onceKey.disabled=true;
  if(u.editor){
   const editor=u.editor;
   u.submit.disabled=true;
   try{await editor.apply()}catch{
    if(valid(u)){u.status.textContent=l('העריכה נכשלה. הקובץ לא נשלח','Edit failed. Nothing sent.');u.submit.disabled=false;if(u.onceKey)u.onceKey.disabled=false}
    return
   }
   if(!valid(u))return;
   if(!matches(u.contact,u.destination))return cancel();
   u.progress.max=u.blob.size
  }
  const {contact,destination,blob,progress,status,submit,caption,close}=u;
  const direct=destination!=='whatsapp';
  const transfer=u.transfer=crypto.randomUUID(),size=blob.size;
  u.album?.mark('busy');
  u.ready=false;submit.disabled=caption.disabled=true;progress.value=0;progress.hidden=false;
  u.media?.pause?.();
  let error='stage';
  try{
   status.textContent=l('הכנת הקובץ לשליחה…','Preparing file…');
   let r;
   if(direct){
    const controller=u.controller=new AbortController();
    const {mime,seconds,width,height,waveform}=u.meta;
    const meta={kind:u.kind,mime,filename:u.filename,seconds,width,height,waveform,text:caption.value.trim()};
    if(u.note&&u.meta.flag)meta.once=true;
    if(u.audio)meta.fileAudio=true;
    r=await window.genieFriends.sendAttachment(contact,destination,blob,meta,{signal:controller.signal,retrySource:u.retrySource,onProgress(n){
     if(!valid(u)||controller.signal.aborted)return;
     progress.value=n;
     status.textContent=n>=size?l('ממתין לאישור מסירה…','Waiting for delivery…'):
      l('שליחה בג׳יני','Sending via Genie')+' · '+Math.floor(progress.value/size*100)+'%'
    }});
    if(!valid(u))return;
    u.controller=null;
    if(r.error||!r.id){
     error=['cancelled','format','storage','busy'].includes(r.error)?r.error:'direct';
     throw Error('direct')
    }
   }else{
    for(let offset=0;offset<size;offset+=part){
     const text=await partData(blob.slice(offset,offset+part));
     if(!valid(u))return;
     const cursor={mime:u.meta.mime,cursor:offset};
     const r=await window.waChat.action(contact,once?'uploadVisualPart':'uploadPart',{transfer,size,text,...cursor,...(once?{flag:true}:{})});
     if(!valid(u))return;
     if(!r.staged)throw Error('staging');
     progress.value=Math.min(offset+part,size);
     status.textContent=(u.note?l('הכנת הודעה קולית','Preparing voice note'):l('הכנת הקובץ','Preparing file'))+' · '+Math.floor(progress.value/size*100)+'%'
    }
    if(!valid(u))return;
    if(document.hidden||!matches(contact,destination))return cancel();
    u.confirming=close.disabled=true;progress.removeAttribute('value');status.textContent=l('ממתינה לאישור השליחה…','Waiting for confirmation…');
    error='uncertain';
    const meta=once?{...u.meta,flag:true,thumbnail:undefined}:u.meta;
    r=await window.waChat.action(contact,once?'uploadVisualOnce':'upload',{...meta,transfer,size,text:caption.value.trim(),filename:u.filename,
     localAlbum:u.album?.selection(),...(u.target?.id?{id:u.target.id}:{})});
    if(!valid(u))return;
    if(r.error||!r.id){
     if(['cancelled','offline','format','quote','transfer'].includes(r.error))error=r.error;
     throw Error('upload')
    }
   }
   u.transfer=null;
   if(route(contact)===destination){
    if(draft.value===u.initial&&!u.note&&!u.audio)draft.value='';
    if(replyTarget===u.target)setReply()
   }
   if(u.album){updateDraft();close.disabled=u.confirming=false;u.album.sent(r.cached);return}
   cancel();updateDraft();
   if(direct)notice(l('נשלח בג׳יני','Sent via Genie'));
   else if(!r.cached)notice('נשלח. העותק המקומי לא נשמר');
   else notice('נשלח ב־WhatsApp')
  }catch{
   if(!valid(u))return;
   if(!direct&&error!=='uncertain')window.waChat.action(contact,'uploadCancel',{transfer});
   u.transfer=null;close.disabled=u.confirming=false;
   progress.hidden=true;
   const fatal=['uncertain','quote','format'].includes(error);
   u.ready=!fatal;caption.disabled=submit.disabled=fatal;
   if(u.onceKey)u.onceKey.disabled=fatal;
   status.textContent=({
    cancelled:l('השליחה בוטלה','Sending cancelled'),
    storage:l('לא ניתן לשמור את הקובץ. בדקו את המקום הפנוי ונסו שוב.','Couldn’t save the file. Check available storage and retry.'),
    busy:l('יש העברות פעילות. נסו שוב בעוד רגע.','Other transfers are running. Try again in a moment.'),
    direct:l('לא התקבל אישור מסירה. נסו שוב כששני המכשירים מחוברים.','Delivery unconfirmed. Retry when both devices are online.'),
    offline:l('אין כרגע חיבור ל־WhatsApp','WhatsApp is offline'),
    format:l('פורמט הקובץ אינו נתמך','Unsupported file format'),
    quote:l('ההודעה המקורית אינה זמינה עוד','Original message unavailable'),
    uncertain:l('לא התקבל אישור מסירה. בדקו ב־WhatsApp לפני שליחה נוספת.','Delivery unconfirmed. Check WhatsApp before sending again.')
   })[error]||l('הקובץ לא נשלח. אפשר לנסות שוב.','File not sent. Try again.');
   if(fatal)submit.hidden=true;
   u.album?.mark(error==='uncertain'?'uncertain':error==='cancelled'?'cancelled':'failed',fatal)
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
 return {cameraFile:(contact,file,destination,kind)=>open(contact,file,null,destination,kind),gallery:()=>choose('gallery'),cancel,back,route,matches,directText,watchScreenshots:shots.watch,screenshotSuggestions:shots,note:(s,file)=>open(s.contact,file,s,s.route)}
})();
