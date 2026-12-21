// Linked files stay local until explicitly sent or dismissed. A captured
// Send gesture may already belong to the recording or camera.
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
 let pending=null,picker=null,tray=null,paused=null,fromCamera=false;
 const sendIntent=()=>pending?.destination==='whatsapp'&&pending.contact===active&&
  {op:'beginUpload',kind:pending.once?'uploadVisualOnce':'upload',jid:pending.jid};
 const telegram=destination=>typeof destination==='string'&&destination.startsWith('telegram:');
 const available=t=>t?.wa&&window.waChat.live||t?.feed==='telegram'&&t.telegramMedia;
 const valid=u=>pending===u&&u.contact===active&&available(active);
 // Pin the recipient and platform at the first gesture. A new incoming
 // message can change the default route while a system picker is open.
 const route=t=>window.chatFeeds.attachmentRoute(t);
 function matches(t,destination,jid=t?.jid){
  if(t===active&&t?.jid===jid&&destination&&route(t)===destination)return true;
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
 // Keep the review and its staged file alive for cancellation or a safe
 // retry, but let the user see the actual conversation immediately. Move
 // the existing status and progress controls instead of polling for updates.
 function transferView(contact,destination,media,text,status,progress){
  const source=telegram(destination)?'telegram':destination==='whatsapp'?'whatsapp':'genie';
  const ticket=window.outgoingUI.start(contact,{source,text,media});
  const pane=shade.firstElementChild,bar=node('div','waSending'),details=node('div');
  const restore=[];
  for(const el of [status,progress])if(el){
   const marker=document.createComment('');
   el.replaceWith(marker);details.append(el);
   restore.push(()=>marker.replaceWith(el))
  }
  const stop=btn(null,'waStopSend',cancel);
  stop.setAttribute('aria-label',l('ביטול השליחה','Cancel sending'));stop.append(iconEl('x'));
  bar.append(details);
  if(progress)bar.append(stop);
  const previousLabel=shade.getAttribute('aria-label');
  shade.setAttribute('aria-label',l('בשליחה…','Sending…'));
  pane.inert=true;shade.append(bar);bar.tabIndex=-1;bar.focus({preventScroll:true});
  return {
   lock(){stop.disabled=true},
   finish(state,id){
    if(bar.parentNode===shade)shade.setAttribute('aria-label',previousLabel);
    bar.remove();pane.inert=false;
    for(const putBack of restore)putBack();
    ticket.settle(state,id)
   }
  }
 }
 function fileLabel(icon,title,detail){
  const label=node('div','waSendingFile'),body=node('div');
  body.append(node('bdi','',title));
  if(detail)body.append(node('bdi','',detail));
  label.append(iconEl(icon),body);return label
 }
 function transferPreview(u,media){
  const {meta,kind}=u;
  if(u.note){
   if(meta.flag){media.replaceChildren(fileLabel('previewVoice',voiceMessageLabel(meta.seconds,true)));return}
   const voice=node('div','waSendingVoice');
   voice.append(iconEl('previewVoice'),window.waPlayback.wave(meta.waveform),node('bdi','',noteClock(meta.seconds)));
   media.replaceChildren(voice);return
  }
  if(kind==='photo'||kind==='video'){
   const video=kind==='video',label=video?l('סרטון','Video'):l('תמונה','Photo');
   // Never attach the original object URL, an unredacted frame from
   // before edits, or a thumbnail from a private single-use message.
   if(u.once||!meta.thumbnail){
    media.replaceChildren(fileLabel(video?'notePlay':'photo',u.once?l('צפייה חד־פעמית','View once'):label));return
   }
   const thumb=node('img','waSendingThumb');
   thumb.src='data:image/jpeg;base64,'+meta.thumbnail;thumb.alt=label;
   thumb.width=meta.width;thumb.height=meta.height;
   thumb.style.setProperty('--ratio',meta.width/meta.height);
   media.replaceChildren(thumb);return
  }
  media.replaceChildren(fileLabel(u.audio?'waMusic':'waFile',u.filename,bytes(u.blob.size)))
 }
 async function shareItem(t,destination,status,media,request){
  const view=transferView(t,destination,media,'',status);
  let result;
  try{result=await request()}catch{result={error:'uncertain'}}
  if(!result?.sent&&!result?.id&&!result?.error)result={error:'uncertain'};
  const error=result.error;
  view.finish(!error?'sent':error==='cancelled'?'cancelled':
   ['uncertain','send_unconfirmed','connection','timeout'].includes(error)?'uncertain':'failed',result.id);
  return result
 }
 function releaseGallery(){
  paused?.tray.dispose();paused=null
 }
 function leaveReview(){
  const last=paused;paused=null;
  cancel();
  if(!last)return;
  if(last.contact!==active||!matches(last.contact,last.destination,last.jid))return last.tray.dispose();
  tray=last.tray;fromCamera=last.fromCamera;shade.dataset.tray='media';shade.hidden=false;
  by('photo').setAttribute('aria-expanded','true');by('room').inert=true;
  last.restore()
 }
 function cancel(){
  releaseGallery();
  hideTray(false);
  picker?.oncancel();picker=null;
  const u=pending;if(!u)return;
  pending=null;
  u.view?.finish('cancelled');u.view=null;
  u.cancelSave?.();u.editor?.dispose();u.album?.dispose();u.cancelWait?.();
  u.controller?.abort();
  if(u.destination==='whatsapp'&&u.transfer&&!u.confirming)window.waChat.action(u.contact,'uploadCancel',{transfer:u.transfer});
  u.player?.dispose();u.media?.pause?.();
  if(u.url)URL.revokeObjectURL(u.url);
  shade.replaceChildren();shade.hidden=true;by('room').inert=false;
  if(u.contact===active)by('photo').focus({preventScroll:true})
 }
 function back(){
  if(tray?.back())return true;
  if(tray)return dismissTray();
  if(hideTray())return true;
  if(!pending)return false;
  if(pending.view){if(!pending.confirming)cancel();return true}
  if(pending.saving){cancel();return true}
  if(pending.editor?.back())return true;
  if(!pending.confirming)leaveReview();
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
 function reviewAudio(u){
  if(u.player)return;
  u.player=window.peerBubble.voice(u.preview,{audio:u.blob,mine:true,seconds:u.meta.seconds,
   waveform:u.meta.waveform,text:u.note?'':u.filename})
 }
 async function inspect(u,file,note){
  const meta=u.meta;
  const type=mime(file),direct=u.destination!=='whatsapp';
  u.kind='audio';
  if(note){
   if(!['audio/webm','audio/ogg'].includes(type))throw Error('audio');
   Object.assign(meta,{mime:type,seconds:note.seconds,waveform:note.waveform,flag:note.once});
   showFile(u,file,u.destination!=='whatsapp'&&type==='audio/webm'?'voice-note.webm':'voice-note.ogg');
   u.detail.textContent=(note.once?l('הודעה להאזנה אחת','Listen once'):l('הודעה קולית','Voice note'))+' · '+noteClock(note.seconds);
   if(!u.view)reviewAudio(u);
   return
  }
  if(u.audio){
   const audio=u.media=node('audio');audio.preload='metadata';
   const ready=untilReady(u,audio,'onloadedmetadata');
   audio.src=u.url=URL.createObjectURL(file);await ready;
   if(!valid(u))return;
   if(!Number.isFinite(audio.duration)||audio.duration<=0)throw Error('audio');
   const name=file.name.replace(/[\p{Cc}\p{Cf}\\/]/gu,'').trim();
   if(!name||new TextEncoder().encode(name).length>255)throw Error('filename');
   Object.assign(meta,{mime:audioMime(file)||type,seconds:Math.max(1,Math.round(audio.duration))});
   audio.removeAttribute('src');audio.load();URL.revokeObjectURL(u.url);u.url=null;
   showFile(u,file,name);reviewAudio(u);return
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
   const thumb=scale(el,w,h,180).toDataURL('image/jpeg',.71).split(',')[1];
   if(thumb&&thumb.length<42000)meta.thumbnail=thumb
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
 function reviewWork(contact,file,closeWork){
  if(pending||!shade.hidden||!(file instanceof File)||!file.size||!matches(contact,'whatsapp')||!closeWork())return false;
  // The returned attachment is its own draft. Keep any text or quoted
  // reply already waiting in the original composer, including after Send.
  open(contact,file,null,'whatsapp','',{work:true,drafts:[{caption:'',fromDraft:false}]});
  return true
 }
 async function open(contact,file,note=null,destination=route(contact),kind='',opts={}){
  if(!available(contact)||contact!==active||pending)return;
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
  const target=direct&&!telegram(destination)||opts.work?null:note?note.target:replyTarget;
  const submit=btn(telegram(destination)?l('שליחה בטלגרם','Send via Telegram'):direct?viaGenie():l('שליחה ב־WhatsApp','Send via WhatsApp'),'selPrimary',e=>send(u,e));submit.disabled=true;
  bindWhatsAppTap?.(submit,sendIntent);
  submit.prepend(iconEl('dispatch'));
  const asFile=direct&&kind==='doc';
  const audio=!note&&!asFile&&(!!audioMime(file)||direct&&directAudio.includes(mime(file)));
  const itemDraft=opts.drafts?.[0];
  const u=pending={contact,jid:contact.jid,destination,meta:{},initial:itemDraft&&!itemDraft.fromDraft?undefined:draft.value,target,caption,preview,detail,submit,status,progress,close,note:!!note,audio,document:asFile};
  const intent=note||opts;
  list.append(preview);
  if(target?.id||target?.key)list.append(node('div','waFileQuote',target.text||l('קובץ מצורף','Attachment')));
  if(kind==='ptv'){u.initial=undefined;if(!direct)u.meta.ptv=true}
  if(!note&&!u.audio&&kind!=='ptv'&&!intent.directSend){
   caption.value=itemDraft?.caption??u.initial;list.append(caption);
   caption.oninput=()=>{
    if(itemDraft)itemDraft.caption=caption.value;
    submit.disabled=!u.ready||caption.value.length>1024;status.textContent=caption.value.length>1024?'הכיתוב מוגבל ל־1,024 תווים':''
   }
  }
  list.append(progress,status,submit);pane.append(head,list);shade.replaceChildren(pane);
  shade.setAttribute('aria-label',l('תצוגה מקדימה','Review attachment'));
  by('room').inert=true;shade.hidden=false;
  if(intent.directSend){
   if(document.hidden||!matches(contact,destination,u.jid))return cancel();
   // Never attach an unrelated composer draft to a camera Send. Show the
   // outgoing row during decoding, with the same cancel control as a file.
   u.initial=undefined;u.uploadId=intent.uploadId;u.controller=intent.telegramUpload;
   u.sendingMedia=node('div','waSendingMedia');
   u.sendingMedia.append(fileLabel(note?'previewVoice':'notePlay',note?voiceMessageLabel(note.seconds,note.once):l('סרטון','Video')));
   status.textContent=l('בהכנה…','Preparing…');
   u.view=transferView(contact,destination,u.sendingMedia,'',status,progress)
  }else close.focus({preventScroll:true});
  try{
   await inspect(u,file,note);
   if(!valid(u))return;
   if(!u.blob?.size)throw Error('size');
   u.ready=true;
   progress.max=u.blob.size;submit.disabled=false;status.textContent='';
   caption.oninput?.();
   if(intent.directSend)return send(u);
   const onceAllowed=!direct&&window.waChat.visualOnce&&['photo','video'].includes(u.kind);
   if(itemDraft?.once&&!onceAllowed)throw Error();
   reviewMedia(u,{reduced:opts.reduced});
   if(onceAllowed)visualOnceToggle(u,itemDraft)
  }catch{
   if(!valid(u))return;
   u.view?.finish('failed');u.view=null;
   u.controller?.abort();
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
  waEvent:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18M8 15h3',
  waFile:'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8ZM14 3v5h5M9 12h6m-6 4h4',
  waMusic:'M9 17V6l11-2v11M9 9l11-2M9 17a3 2.6 0 1 1-6 0 3 2.6 0 1 1 6 0Zm11-2a3 2.6 0 1 1-6 0 3 2.6 0 1 1 6 0Z',
  waSurvey:'M4 5v12a2 2 0 0 0 2 2h14M9 14V9m5 5V5m5 9v-3'
 });
 function hideTray(focus=true){
  if(!shade.hasAttribute('data-tray'))return false;
  tray?.dispose();tray=null;fromCamera=false;
  shade.removeAttribute('data-tray');shade.hidden=true;shade.replaceChildren();
  by('room').inert=false;by('photo').setAttribute('aria-expanded','false');
  shade.setAttribute('aria-label',l('אישור קובץ לשליחה','Review attachment'));
  if(focus)by('photo').focus({preventScroll:true});
  return true
 }
 function dismissTray(){
  const camera=fromCamera;
  if(!hideTray())return false;
  if(camera)window.genieCamera?.open();
  return true
 }
 function galleryFiles(t,destination,ids,options,jid=t?.jid){
  const host=window.GenieHost;
  if(!ids.length||pending||!available(t)||!matches(t,destination,jid)){
   hideTray(false);window.genieGallery.close();return
  }
  const accept=host.galleryPick(JSON.stringify(ids));
  if(options.resume&&tray){
   paused={tray,fromCamera,contact:t,jid,destination,restore:tray.suspend()};
   tray=null
  }
  hideTray(false);
  if(!/^application\/x-genie-gallery-[a-f0-9]{32}$/.test(accept)){
   if(paused)leaveReview();else window.genieGallery.close();
   return notice(l('יש לבחור שוב','Select the media again'))
  }
  choose('gallery',null,{...options,accept})
 }
 function showTray(t=active,destination=route(t),initial=false){
  if(!available(active)||pending||voiceNote||dictate?.on||tray)return;
  if(!matches(t,destination))return;
  if(initial&&!window.genieGallery.supported)return choose('gallery');
  hideMenu();hideEmojis();draft.blur();
  const jid=t.jid,grid=node('div','waAttachGrid');
  function go(fn){
   hideTray(false);
   if(t===active&&available(t)&&matches(t,destination,jid))fn()
  }
  const system=()=>go(()=>choose('gallery'));
  const actions={
   gallery:()=>window.genieGallery.supported?tray.open():system(),
   camera:()=>go(()=>{if(!window.genieCamera?.open())choose('camera')}),
   doc:()=>go(()=>choose('doc')),
   audio:()=>go(()=>choose('audio')),
   stickers:window.waChat.stickers&&(()=>go(()=>{
    window.genieEmoji.open();by('stickerSwitch').click()
   }))
  };
  if(!telegram(destination))Object.assign(actions,{
   place:()=>go(()=>showPlace(t,destination)),
   contact:()=>go(()=>showContacts(t,destination)),
   poll:window.waChat?.createPoll&&(()=>go(()=>window.waChat.createPoll(t))),
   event:window.genieShareEvent&&(()=>go(()=>window.genieShareEvent.open(t,destination)))
  });
  chatControls.buttons(grid,actions);
  shade.setAttribute('aria-label',l('צירוף לשיחה','Attach to chat'));
  by('photo').setAttribute('aria-expanded','true');by('room').inert=true;
  shade.dataset.tray='media';shade.hidden=false;fromCamera=initial;
  tray=window.genieGallery.sheet(shade,grid,{cancel:dismissTray,system,initial,caption:draft.value,
   once:destination==='whatsapp'&&window.waChat.visualOnce,
   choose:(ids,options)=>galleryFiles(t,destination,ids,options,jid)})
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
  const reviewCard=reviewExplicitSend();
  const hint=reviewCard?l('יישלחו רק השם ומספר הטלפון','Only the name and phone number will be shared'):
   l('לחיצה על איש קשר תשלח את השם והמספר אל ','Tap a contact to send their name and number to ')+'\u2068'+t.name+'\u2069';
  function bindCard(b,person){
   if(!direct)bindWhatsAppTap?.(b,()=>present()&&{op:'sendContact',jid:t.jid,id:person.jid,text:person.name})
  }
  function reviewPerson(person){
   if(!present()||sharing||!matches(t,destination))return;
   const summary=node('div','waShareRow'),phone=node('bdi','','+'+person.jid.split('@')[0]);
   phone.dir='ltr';summary.append(node('bdi','',person.name),phone);
   const send=btn(direct?viaGenie():l('שליחה ב־WhatsApp','Send via WhatsApp'),'selPrimary',()=>choosePerson(person,send));
   bindCard(send,person);
   input.hidden=true;list.replaceChildren(summary,send);
   status.textContent=direct?l('השם והמספר יישלחו כהודעת טקסט','The name and number will be sent as text'):hint;
   send.focus({preventScroll:true})
  }
  async function choosePerson(person,b){
   if(!present()||sharing||!matches(t,destination))return;
   sharing=true;input.disabled=true;list.inert=true;b.setAttribute('aria-busy','true');
   status.textContent=l('בשליחה…','Sending…');
   let result;
   try{
    result=await shareItem(t,destination,status,fileLabel('people',person.name),()=>
     direct?directText(t,destination,person.name+'\n+'+person.jid.split('@')[0]):window.waChat.shareCard(t,person))
   }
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
     const row=btn('','waShareRow',()=>reviewCard?reviewPerson(person):choosePerson(person,row));
     const lines=node('span','selDescription'),name=node('strong','',person.name),phone=node('bdi','','+'+person.jid.split('@')[0]);
     name.dir='auto';phone.dir='ltr';lines.append(name,phone);
     const initial=node('span','waShareInitial',Array.from(person.name)[0]);initial.setAttribute('aria-hidden','true');
     row.append(initial,lines);
     if(!reviewCard){
      bindCard(row,person);
      row.append(iconEl('dispatch'));
      row.setAttribute('aria-label',l('שליחת איש קשר','Send contact')+' · '+person.name+' · '+phone.textContent+' · '+recipient.textContent)
     }
     list.append(row)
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
 // send(), and each submission owns its own gesture and transfer ID.
 // Offer only for one supported WhatsApp image or video. A separate
 // intent survives editor.apply(), which rebuilds the upload metadata.
 function visualOnceToggle(u,itemDraft){
  const row=node('div','waVisualCaption'),label=l('צפייה חד־פעמית','View once');
  const key=u.onceKey=btn(null,'waVisualOnce',()=>{
   if(!valid(u)||!u.ready||key.disabled)return;
   u.once=!u.once;if(itemDraft)itemDraft.once=u.once;
   paint()
  });
  function paint(){
   key.setAttribute('aria-pressed',String(u.once));
   u.submit.replaceChildren(iconEl('dispatch'),u.once?l('שליחה לצפייה חד־פעמית','Send for one view'):l('שליחה ב־WhatsApp','Send via WhatsApp'))
  }
  key.append(by('hearOnce').querySelector('svg').cloneNode(true));
  key.title=label;key.setAttribute('aria-label',label);
  u.once=!!itemDraft?.once;paint();
  u.caption.before(row);row.append(u.caption,key)
 }
 // Native exports go to a document chosen by the user. One ack per
 // block keeps memory bounded even for a long recording.
 let saveTicket=0;
 async function saveCopy(u){
  if(!valid(u)||!u.ready||u.saving||u.transfer||u.submit.disabled)return;
  const host=window.GenieHost,ticket=++saveTicket;
  if(host&&!(host.prepareCopy&&host.saveCopy&&host.copyChunk&&host.cancelCopy))return;
  const pane=u.preview.closest('.selPane');
  let offset=0,busy=false,finished=false,rendered=false,timeout;
  function end(result){
   if(finished)return;
   finished=true;clearTimeout(timeout);
   window.removeEventListener('genieSaveCopy',ack);
   if(result!=='saved')host?.cancelCopy(ticket);
   u.cancelSave=null;u.saving=false;
   if(!valid(u))return;
   delete pane.dataset.saving;
   u.submit.disabled=u.caption.value.length>1024;
   if(u.onceKey)u.onceKey.disabled=false;
   u.progress.hidden=true;
   u.status.textContent=result==='saved'?l('העותק נשמר','Copy saved'):result==='cancelled'?'':l('שמירת העותק נכשלה','Could not save the copy')
  }
  async function ack({detail:d}){
   if(!d||d.ticket!==ticket||finished)return;
   clearTimeout(timeout);
   if(d.error)return end(d.error);
   if(d.saved&&offset===u.blob.size)return end('saved');
   if(!rendered||!d.ready||busy||offset>=u.blob.size)return end('error');
   busy=true;
   try{
    const data=await partData(u.blob.slice(offset,offset+part));
    if(finished||!valid(u))return;
    offset=Math.min(u.blob.size,offset+part);
    u.progress.hidden=false;u.progress.max=u.blob.size;u.progress.value=offset;
    busy=false;timeout=setTimeout(()=>end('error'),30000);
    host.copyChunk(ticket,data,offset===u.blob.size)
   }catch{end('error')}
  }
  u.saving=true;u.cancelSave=()=>end('cancelled');
  u.submit.disabled=true;if(u.onceKey)u.onceKey.disabled=true;
  pane.dataset.saving='';
  try{
   window.addEventListener('genieSaveCopy',ack);
   host?.prepareCopy(ticket);
   await u.editor.apply();
   if(finished||!valid(u))return;
   rendered=true;
   if(host){host.saveCopy(ticket,u.meta.mime);return}
   const a=node('a'),url=URL.createObjectURL(u.blob);
   a.download=u.filename;a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);end('saved')
  }catch{end('error')}
 }
 function reviewMedia(u,state){
  if(!['photo','video'].includes(u.kind)||u.meta.mime==='image/gif')return;
  if(!window.GenieHost||window.GenieHost.prepareCopy)u.save=()=>saveCopy(u);
  u.editor=mediaEditor(u,state,l,()=>valid(u))
 }
 function gallery(contact,files,destination,opts={}){
  if(!available(contact)||contact!==active||pending)return;
  hideEmojis();draft.blur();stopNotePlayback();
  const jid=contact.jid,original=draft.value,reply=destination==='whatsapp'||telegram(destination)?replyTarget:null;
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
   paused?.tray.drop(opts.media?.[current.index]?.id);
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
  const submit=btn(null,'selPrimary',e=>{if(pending?.album===album)send(pending,e)});
  bindWhatsAppTap?.(submit,sendIntent);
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
    key,badge,first:index===0,text:opts.drafts?.[index]?.caption??(index===0?original:''),edits:{reduced:opts.reduced},state:'pending'};
   key.fileItem=item;key.append(iconEl(video?'notePlay':'photo'),badge);rail.append(key);
   observer.observe(key);return item
  });
  function mark(state,locked=false){
   if(state==='uncertain'&&current.state!==state&&galleryID)galleryID=crypto.randomUUID();
   current.state=state;current.locked=locked;current.status=status.textContent;
   const n=items.indexOf(current)+1;
   count.textContent=n+' / '+items.length+'  ·  '+items.filter(x=>x.state==='sent').length+' '+labels.sent;
   if(!pending.onceKey)submit.replaceChildren(iconEl('dispatch'),node('span','',l('שליחת פריט ','Send item ')+n+(destination==='whatsapp'?'':telegram(destination)?' · Telegram':' · Genie')));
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
   u.cancelSave?.();u.editor?.dispose();u.cancelWait?.();u.media?.pause?.();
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
    paused?.tray.drop(opts.media?.[current.index]?.id);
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
   const itemDraft=opts.drafts?.[item.index];
   const ownsDraft=itemDraft?itemDraft.fromDraft:item.first;
   const u=pending={album,contact,jid,destination,retrySource:item.file,initial:ownsDraft?original:undefined,target,meta:{},preview,caption,status,submit,close,detail,progress};
   preview.replaceChildren();detail.textContent=bytes(item.file.size);detail.dir='auto';
   caption.value=item.text;caption.disabled=!!item.locked;
   submit.disabled=true;submit.hidden=!!item.locked;
   progress.hidden=true;quote.hidden=!target?.id;quote.textContent=target?.text||'';
   status.textContent=item.status||'';mark(item.state,!!item.locked);
   item.key.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
   const changed=()=>{
    item.text=caption.value;
    if(itemDraft)itemDraft.caption=item.text;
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
    u.ready=!item.locked;progress.max=u.blob.size;changed();
    if(!item.locked){
     reviewMedia(u,item.edits??={});
     if(items.length===1&&destination==='whatsapp'&&window.waChat.visualOnce)visualOnceToggle(u,itemDraft)
    }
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
  const eligible=()=>available(active)&&!!route(active);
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
    label.textContent=s.thumbnail?l('לצרף את הצילום?','Attach screenshot?'):l('לבחור צילום מסך?','Choose screenshot?');
    chip.setAttribute('aria-label',l('צילום מסך אחרון','Recent screenshot'));
    pick.setAttribute('aria-label',l('פתיחת צילום מסך לבדיקה לפני שליחה','Review screenshot before sending'));
    dismiss.setAttribute('aria-label',l('הסתרת ההצעה','Dismiss suggestion'));
    timer=setTimeout(render,delay+1);render()
   })
  }
  return {watch,current:s=>s.room===token&&owner===active&&eligible(),enabled,set(value){localStorage.setItem(key,value?'on':'off');watch()}}
 })();
 function choose(kind,shot,opts={}){
  if(!available(active)||pending||voiceNote||dictate?.on)return;
  const contact=active,jid=contact.jid,destination=route(contact);
  if(!matches(contact,destination))return;
  picker?.oncancel();
  const file=picker=node('input');file.type='file';file.hidden=true;
  const types={camera:photos,gallery:[...photos,'video/mp4'],doc:Object.values(docs),audio:[...Object.values(audioFormats),'audio/x-m4a','audio/x-wav']};
  if(destination!=='whatsapp'){
   types.gallery=[...directPhotos,...directVideos];types.doc=['*/*'];types.audio=directAudio
  }
  file.accept=opts.accept||(shot?(shot.thumbnail?'application/x-genie-screenshot-'+shot.id:'image/*'):types[kind].join(','));
  file.multiple=kind==='gallery';
  if(kind==='camera')file.setAttribute('capture','environment');
  function finish(){
   if(opts.accept&&!paused)window.genieGallery.close();
   if(shot?.thumbnail)window.GenieHost?.dismissScreenshot?.(shot.id);
   picker=null;
   file.remove()
  }
  file.oncancel=()=>{
   if(picker!==file)return;
   finish();
   if(opts.accept&&paused)leaveReview()
  };
  file.onchange=()=>{
   if(picker!==file)return;
   const chosen=Array.from(file.files||[]);
   if(!chosen.length)return file.oncancel();
   finish();
   if(contact!==active||!matches(contact,destination,jid)){if(opts.accept)releaseGallery();return}
   if(opts.accept){
    // The host validates ordered gallery tickets. A partial or inconsistent
    // picker result must never inherit a different item's caption or privacy.
    const mismatch=opts.media.length!==chosen.length||chosen.some((f,i)=>!f.size||f.type&&mime(f)!==opts.media[i].mime);
    if(mismatch||chosen.length>1&&opts.drafts?.some(d=>d.once)){
     if(paused)leaveReview();
     return notice(l('יש לבחור שוב','Select the media again'))
    }
    chosen.forEach((f,i)=>{
     if(!f.type)chosen[i]=new File([f],f.name,{type:opts.media[i].mime,lastModified:f.lastModified})
    })
   }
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
   if(kind==='gallery'&&chosen.length>1)gallery(contact,chosen,destination,opts);
   else open(contact,chosen[0],null,destination,kind,opts)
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
 async function send(u,event){
  if(!valid(u)||!u.ready||u.saving||u.submit.disabled)return;
  const once=!!u.once;
  const allowed=()=>matches(u.contact,u.destination,u.jid)&&(!once||u.destination==='whatsapp'&&!u.album?.selection()&&window.waChat.visualOnce);
  if(document.hidden||!allowed())return cancel();
  // Issue this before editing or staging can outlive the gesture. A retry
  // requires a new tap and can never reuse the previous transfer ID.
  const uploadId=u.sendingMedia?u.uploadId:u.destination==='whatsapp'?window.waChat.beginUpload(u.contact,once?'uploadVisualOnce':'upload'):null;
  if(!u.sendingMedia&&telegram(u.destination))u.controller=beginTelegramUpload(event,u.submit,u.contact,u.destination,u.kind,u.target);
  u.uploadId=null;
  u.player?.audio.pause();
  if(u.onceKey)u.onceKey.disabled=true;
  const media=u.sendingMedia||node('div','waSendingMedia');
  u.sendingMedia=null;
  if(!u.editor)transferPreview(u,media);
  else media.append(fileLabel(u.kind==='video'?'notePlay':'photo',l('בהכנה…','Preparing…')));
  u.status.textContent=l('הכנת הקובץ לשליחה…','Preparing file…');
  u.view??=transferView(u.contact,u.destination,media,u.once?'':u.caption.value.trim(),u.status,u.progress);
  if(u.editor){
   const editor=u.editor;
   u.submit.disabled=true;
   try{await editor.apply()}catch{
    u.controller?.abort();
    if(valid(u)){
     u.view.finish('failed');u.view=null;
     u.status.textContent=l('העריכה נכשלה. הקובץ לא נשלח','Edit failed. Nothing sent.');u.submit.disabled=false;if(u.onceKey)u.onceKey.disabled=false
    }
    return
   }
   if(!valid(u))return;
   if(!allowed())return cancel();
   transferPreview(u,media);
   stream.scrollTop=stream.scrollHeight;
   u.progress.max=u.blob.size
  }
  const {contact,destination,blob,progress,status,submit,caption,close}=u;
  const direct=destination!=='whatsapp';
  releaseGallery();
  const transfer=u.transfer=uploadId||crypto.randomUUID(),size=blob.size;
  u.album?.mark('busy');
  u.ready=false;submit.disabled=caption.disabled=true;progress.value=0;progress.hidden=false;
  u.media?.pause?.();
  let error='stage';
  try{
   status.textContent=l('הכנת הקובץ לשליחה…','Preparing file…');
   let r;
   if(direct){
    const controller=u.controller??=new AbortController();
    const {mime,seconds,width,height,waveform}=u.meta;
    const meta={kind:u.kind,mime,filename:u.filename,seconds,width,height,waveform,text:caption.value.trim()};
    if(u.note&&u.meta.flag)meta.once=true;
    if(u.audio)meta.fileAudio=true;
    const transferFile=telegram(destination)?window.chatFeeds.telegramSendAttachment:window.genieFriends.sendAttachment;
    r=await transferFile(contact,destination,blob,meta,{reply:u.target,signal:controller.signal,retrySource:u.retrySource,onProgress(n){
     if(!valid(u)||controller.signal.aborted)return;
     progress.value=n;
     status.textContent=n>=size?l('ממתין לאישור מסירה…','Waiting for delivery…'):
      (telegram(destination)?l('שליחה בטלגרם','Sending via Telegram'):l('שליחה בג׳יני','Sending via Genie'))+' · '+Math.floor(progress.value/size*100)+'%'
    }});
    if(!valid(u))return;
    u.controller=null;
    if(r.error||!r.id){
     error=['cancelled','format','storage','busy'].includes(r.error)?r.error:telegram(destination)?'uncertain':'direct';
     throw Error('direct')
    }
   }else{
    for(let offset=0;offset<size;offset+=part){
     const text=await partData(blob.slice(offset,offset+part));
     if(!valid(u))return;
     if(!allowed())return cancel();
     const cursor={mime:u.meta.mime,cursor:offset};
     const r=await window.waChat.action(contact,once?'uploadVisualPart':'uploadPart',{transfer,size,text,...cursor,...(once?{flag:true}:{})});
     if(!valid(u))return;
     if(!r.staged)throw Error('staging');
     progress.value=Math.min(offset+part,size);
     status.textContent=(u.note?l('הכנת הודעה קולית','Preparing voice note'):l('הכנת הקובץ','Preparing file'))+' · '+Math.floor(progress.value/size*100)+'%'
    }
    if(!valid(u))return;
    if(document.hidden||!allowed())return cancel();
    u.confirming=close.disabled=true;u.view.lock();progress.removeAttribute('value');status.textContent=l('בשליחה…','Sending…');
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
   u.view.finish('sent',r.id);u.view=null;u.transfer=null;
   if(contact.jid===u.jid&&route(contact)===destination){
    if(draft.value===u.initial&&!u.note&&!u.audio)draft.value='';
    if(replyTarget===u.target)setReply()
   }
   if(u.album){updateDraft();close.disabled=u.confirming=false;u.album.sent(r.cached);return}
   cancel();updateDraft();
   if(telegram(destination))return;
   if(direct)notice(l('נשלח בג׳יני','Sent via Genie'));
   else if(!r.cached)notice('נשלח. העותק המקומי לא נשמר');
   else notice('נשלח ב־WhatsApp')
  }catch{
   if(!valid(u))return;
   u.view.finish(error==='cancelled'?'cancelled':error==='uncertain'||error==='direct'?'uncertain':'failed');u.view=null;
   if(u.note)reviewAudio(u);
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
    uncertain:telegram(destination)?l('יש לבדוק בטלגרם לפני שליחה נוספת.','Check Telegram before sending again.'):l('לא התקבל אישור מסירה. בדקו ב־WhatsApp לפני שליחה נוספת.','Delivery unconfirmed. Check WhatsApp before sending again.')
   })[error]||l('הקובץ לא נשלח. אפשר לנסות שוב.','File not sent. Try again.');
   if(fatal)submit.hidden=true;
   u.album?.mark(error==='uncertain'?'uncertain':error==='cancelled'?'cancelled':'failed',fatal)
  }
 }
 for(const id of ['photo','camera'])by(id).addEventListener('click',e=>{
  if(!available(active))return;
  e.preventDefault();e.stopImmediatePropagation();if(id==='camera')choose('camera');else showTray()
 },true);
 shade.onclick=e=>{if(e.target===shade&&!pending?.view)back()};
 document.addEventListener('keydown',e=>{
  if(shade.hidden||shade.classList.contains('cameraOpen'))return;
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();back()}
  else if(e.key==='Tab'){
   const controls=[...shade.querySelectorAll('button:enabled:not([hidden]),input:enabled,textarea:enabled,audio,video')];
   if(e.shiftKey&&e.target===controls[0]){e.preventDefault();controls.at(-1).focus()}
   else if(!e.shiftKey&&e.target===controls.at(-1)){e.preventDefault();controls[0].focus()}
  }
 },true);
 window.addEventListener('pagehide',cancel);
 return {reviewWork,cameraFile:(contact,file,destination,kind,opts)=>open(contact,file,null,destination,kind,opts),gallery:showTray,galleryFiles,cancel,leaveReview,back,route,matches,directText,watchScreenshots:shots.watch,screenshotSuggestions:shots,note:(s,file)=>open(s.contact,file,s,s.route)}
})();
