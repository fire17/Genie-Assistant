// UI choices are hints only. Native code revalidates the account, catalog,
// reasoning effort and file types at send time. No bytes in localStorage.
function providerTools(r,{pane,t,icon,link,sheet,dismiss,controls,explain,current,enabled,agentEnabled,ready,refresh,modelButton,voiceAvatar,resultHandler,sendVoice}){
 const tray=node('div','prTray'),items=[],storage='genie.providerChoices.v1';
 const title=t('מודל ורמת חשיבה','Model & effort');
 let disposed=false,cancelVoice,serial=Promise.resolve(),activeModel;
 const alive=()=>!disposed&&current();
 // The active phone room can preview its own recent attachments. Never
 // reconstruct one from a server path, name, staging token or another room.
 const originals=new Map(),players=new Map();
 let previewProvider=r.k;
 function releasePlayers(detachedOnly=false){
  for(const [wrapper,player] of players){
   if(detachedOnly&&wrapper.isConnected)continue;
   player.dispose();players.delete(wrapper)
  }
 }
 function forgetPreviews(){releasePlayers();originals.clear()}
 function forgetMedia(id){
  for(const key of originals.keys())if(key.startsWith(id+':'))originals.delete(key)
 }
 function rememberMedia(id){
  items.forEach((item,index)=>{
   if(!item.ready||!item.file||item.target.provider!==r.k)return;
   const {file,seconds,mode}=item;
   const visual=item.visual;
   if(!item.player&&(!visual||file.size>12*1024*1024))return;
   originals.set(id+':'+index,{file,seconds,mode,visual,
    width:item.preview?.naturalWidth||item.preview?.videoWidth,height:item.preview?.naturalHeight||item.preview?.videoHeight});
   // Evict older references first. Even a long note can be sent and
   // played without copying it or imposing a recording size limit.
   let bytes=0;
   for(const [key,entry] of [...originals].reverse()){
    bytes+=entry.file.size;
    if(entry.file!==file&&bytes>12*1024*1024)originals.delete(key)
   }
   while(originals.size>8)originals.delete(originals.keys().next().value)
  })
 }
 function playNote(wrapper,file,seconds){
  return window.peerBubble.voice(wrapper,{audio:file,seconds,mine:true,text:seconds?voiceMessageLabel(seconds):file.name},{avatar:voiceAvatar})
 }
 // An original can age out while its message is still in the transcript.
 // Invalidate just that row, without a second cache of the File handles.
 function previewSlots(m){
  if(m.provider!==previewProvider||m.provider!==r.k||!m.mine||!Array.isArray(m.extras?.media))return '';
  return m.extras.media.map((_,i)=>originals.has(m.id+':'+i)?1:0).join('')
 }
 function sentPreview(m,media,index){
  if(m.provider!==previewProvider||m.provider!==r.k||!m.mine)return;
  const entry=originals.get(m.id+':'+index);
  if(!entry||entry.file.name!==media.name||entry.mode!==media.mode||entry.file.size!==media.size)return;
  if(entry.visual)return sentVisual(entry);
  const wrapper=node('div','prVoice');
  players.set(wrapper,playNote(wrapper,entry.file,entry.seconds));
  return wrapper
 }
 function sentVisual({file,visual,width,height}){
  const video=visual==='video',url=URL.createObjectURL(file);
  const label=video?t('פתיחת סרטון','Open video'):t('פתיחת תמונה','Open photo');
  const key=btn(null,'waPreview waReady',e=>{
   e.stopPropagation();
   if(!alive()||!players.has(key)||document.hidden)return;
   window.peerBubble.pause();
   const card=sheet(file.name),full=node(visual,'prFull');
   if(video){full.controls=true;full.playsInline=true;full.disableRemotePlayback=true}
   else full.alt=file.name;
   full.src=url;card.append(full)
  });
  key.setAttribute('aria-label',label);key.dataset.mediaState='preview';
  key.style.aspectRatio='1.5';window.waChat.fitMedia(key,width,height);
  const preview=node(visual,'waThumb');
  if(video){
   preview.preload='metadata';preview.muted=true;preview.playsInline=true;
   preview.onloadedmetadata=()=>window.waChat.fitMedia(key,preview.videoWidth,preview.videoHeight)
  }else{
   preview.alt='';preview.loading='lazy';preview.decoding='async';
   preview.onload=()=>window.waChat.fitMedia(key,preview.naturalWidth,preview.naturalHeight)
  }
  preview.onerror=()=>{
   if(!players.has(key))return;
   key.disabled=true;key.replaceChildren(node('bdi','',file.name),node('small','',t('התצוגה אינה זמינה','Preview unavailable')))
  };
  key.append(preview);preview.src=url;
  if(video){
   const play=node('span','waPlay');play.append(iconEl('notePlay'));key.append(play)
  }
  players.set(key,{dispose(){
   preview.onload=preview.onerror=preview.onloadedmetadata=null;
   preview.removeAttribute('src');if(video)preview.load();
   URL.revokeObjectURL(url)
  }});
  return key
 }
 function preferences(){
  const prefs=localRead(storage,[]);
  return Array.isArray(prefs)?prefs.filter(x=>x&&typeof x.model==='string'&&typeof x.effort==='string'):[]
 }
 function remember(value){
  const entries=preferences().filter(x=>x.room!==r.id||x.provider!==r.k);
  try{localStorage.setItem(storage,JSON.stringify([{room:r.id,provider:r.k,...value},...entries].slice(0,512)))}catch{}
 }
 function selection(){
  if(!enabled()||r.k==='antigravity')return null;
  if(activeModel?.provider!==r.k){
   const saved=preferences().find(x=>x.room===r.id&&x.provider===r.k);
   activeModel={provider:r.k,model:'',effort:'',...saved}
  }
  return activeModel
 }
 function issue(code){if(alive()){r.error=code;controls(r)}}
 function formatEffort(e){
  return ({minimal:t('מזערית','Minimal'),low:t('נמוכה','Low'),medium:t('בינונית','Medium'),
   high:t('גבוהה','High'),xhigh:t('גבוהה מאוד','Extra high'),none:t('ללא','None')})[e]||e||t('ברירת מחדל','Default')
 }
 const supports=(m,type)=>Array.isArray(m?.media)&&m.media.includes(type);
 async function picker(){
  if(modelButton.disabled||!selection())return;
  const k=r.k,card=sheet(title),body=node('div','prModelList'),choices=node('div','prEfforts');
  const loading=node('p','prHint',t('בודקים אילו מודלים זמינים…','Checking available models…'));
  card.append(loading);
  const out=await link.providers('models',{provider:k});
  if(!alive()||!card.isConnected||k!==r.k)return;
  const rows=Array.isArray(out.models)?out.models.filter(m=>m?.id&&Array.isArray(m.efforts)):[];
  if(!rows.length){loading.textContent=explain(out.error||'unsupported');return}
  loading.remove();
  const saved=selection();
  let chosen=rows.find(m=>m.id===saved.model)||rows.find(m=>m.default)||rows[0];
  let effort=chosen.id===saved.model&&(!saved.effort||chosen.efforts.includes(saved.effort))?saved.effort:chosen.defaultEffort||'';
  function refresh(){
   for(const b of body.children)b.setAttribute('aria-pressed',String(b.dataset.model===chosen.id));
   choices.replaceChildren();
   for(const value of ['',...chosen.efforts.filter(Boolean)]){
    const b=btn(formatEffort(value),'',()=>{effort=value;refresh()});
    b.dataset.effort=value;b.setAttribute('aria-pressed',String(value===effort));
    choices.append(b)
   }
   if(!chosen.efforts.length)choices.replaceChildren(node('small','prHint',t('רמת החשיבה נקבעת על ידי המודל','This model sets its own effort.')))
  }
  for(const m of rows){
   const b=btn(null,'prModelRow',()=>{chosen=m;effort=m.defaultEffort||'';refresh()});
   b.dataset.model=m.id;
   const types=[t('טקסט','Text')];
   if(supports(m,'image'))types.push(t('תמונות','Images'));
   if(supports(m,'file'))types.push(t('קבצים','Files'));
   if(supports(m,'audio'))types.push(t('קול','Voice'));
   b.append(node('strong','',m.name||m.id),node('small','',types.join(' · ')));body.append(b)
  }
  const apply=btn(t('החלה בשיחה הזו','Use in this chat'),'gcPrimary',()=>{
   if(!alive()||r.k!==k||modelButton.disabled)return;
   const value={agent:selection().agent,model:chosen.id,effort,name:chosen.name||chosen.id,media:chosen.media};
   activeModel={provider:k,...value};remember(value);r.error='';dismiss();controls(r)
  });
  apply.id='providerApply';
  card.append(body,node('strong','',t('רמת חשיבה','Reasoning effort')),choices,apply);
  refresh();body.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
 }
 modelButton.onclick=picker;
 // Each provider gets its own files and its own mode, even when the
 // conversation is shared. Older bridges never get an agent request.
 // A coordinator can use only ordinary chat media, even if an old
 // preference for the same provider would otherwise enable Agent mode.
 const available=()=>!r.superGenie&&agentEnabled()&&!!selection();
 const agent=()=>available()&&selection().agent!==false;
 const modeName=on=>on?t('סוכן','Agent'):t('צ׳אט','Chat');
 const workspace=btn(null,'prWorkspace',()=>openFiles());
 workspace.id='providerWorkspace';workspace.setAttribute('aria-haspopup','dialog');
 function stepName(name){
  return ({
   list_files:t('רשימת קבצים','List files'),read_text:t('קריאת טקסט','Read text'),
   write_text:t('כתיבת קובץ','Write file'),run_lua:t('הרצת קוד','Run code'),
   media_info:t('בדיקת מדיה','Inspect media'),view_frame:t('צפייה בתמונה','View frame'),
   audio_levels:t('בדיקת עוצמה','Measure audio'),extract_audio:t('חילוץ שמע','Extract audio'),
   trim_video:t('חיתוך סרטון','Trim video')
  })[name]||modeName(true)
 }
 function activity(bubble,message){
  if(r.superGenie)return;
  const steps=message.extras?.steps;
  if(!Array.isArray(steps)||!steps.length)return;
  const panel=node('details','prShared prActivity');
  panel.append(node('summary','',t('פעולות הסוכן','Agent activity')+' · '+steps.length));
  for(const step of steps){
   const row=node('div','',stepName(step.tool));
   if(step.error)row.append(' · '+t('נכשל','Failed'));
   else if(step.path)row.append(' · ',node('bdi','',step.path));
   panel.append(row)
  }
  bubble.append(panel)
 }
 async function openFiles(offset=0){
  if(!alive()||!available()||workspace.disabled)return;
  const target={room:r.id,provider:r.k},valid=()=>alive()&&target.provider===r.k&&card.isConnected;
  const card=sheet(t('קבצים בשיחה','Chat files')),toggle=node('div','prModes'),list=node('div','prFiles');
  card.id='providerFileSheet';
  for(const on of [true,false]){
   const b=btn(modeName(on),'',()=>{
    if(!valid()||workspace.disabled)return;
    const choice=selection();choice.agent=on;remember(choice);dismiss();controls(r);refresh()
   });
   b.dataset.agent=String(on);b.setAttribute('aria-pressed',String(agent()===on));toggle.append(b)
  }
  card.append(toggle,node('p','prHint',agent()?
    t('הסוכן יכול לעבד את הקבצים של הספק הזה בשיחה. המקור נשמר בטלפון. טקסט, תמונות ותוצאות עשויים להישלח לספק.',
      'This provider’s files stay available in this chat. The provider can receive text, frames, tool results and supported attachments.'):
    t('בצ׳אט הקבצים השמורים אינם נגישים למודל.','In Chat mode the model has no tools to open saved files.')),
    node('strong','',r.k==='codex'?'Codex':'ChatGPT'),list);
  list.textContent=t('טוען…','Loading…');
  const data=await link.providers('agentFiles',{...target,offset});
  if(!valid())return;
  if(!Array.isArray(data.files)){list.textContent=explain(data.error);return}
  list.replaceChildren();
  if(!data.files.length)list.append(node('p','prHint',t('קבצים מצורפים ותוצרים של הסוכן יופיעו כאן.','Files you send in Agent mode and results will appear here.')));
  for(const f of data.files){
   const row=node('div','prFileRow'),label=node('div','prFileName');
   const size=f.bytes>=1048576?(f.bytes/1048576).toFixed(1)+' MB':Math.ceil(f.bytes/1024)+' KB';
   const path=node('bdi','',f.path);path.dir='ltr';
   const info=node('small','',size);
   label.append(path,info);
   const save=btn(t('שמירה','Save'),'prLink',async()=>{
    if(!valid()||save.disabled)return;
    save.disabled=true;
    const result=await link.providers('agentSave',{...target,path:f.path});
    if(!valid())return;
    info.textContent=result.ok?t('נשמר','Saved'):result.error==='cancelled'?size:explain(result.error);
    save.disabled=false
   });
   save.setAttribute('aria-label',save.textContent+' '+f.path);row.append(label,save);
   const onResult=resultHandler();
   if(onResult&&f.offer&&workResultType(f.path)){
    const name=f.path.slice(4);
    const use=btn(t('החזרה כטיוטה','Return as draft'),'prLink prReturn',async()=>{
     if(!valid()||workspace.disabled||use.disabled||save.disabled)return;
     use.disabled=true;dismiss();
     try{await returnWorkFile(link,target,f,()=>alive()&&r.k===target.provider&&resultHandler()===onResult,onResult)}
     catch{if(alive())issue('unavailable')}
    });
    use.setAttribute('aria-label',use.textContent+' '+name);
    row.append(use)
   }
   list.append(row)
  }
  const nav=node('div','prSplit');
  if(offset)nav.append(btn(t('הקודם','Previous'),'prLink',()=>openFiles(Math.max(0,offset-40))));
  if(offset+data.files.length<data.count)nav.append(btn(t('הבא','Next'),'prLink',()=>openFiles(offset+40)));
  if(nav.childElementCount)card.append(nav);
  const clearTitle=t('מחיקת הקבצים','Clear files');
  if(data.count)card.append(btn(clearTitle,'prDelete',()=>{
   if(!valid()||workspace.disabled)return;
   const confirm=sheet(clearTitle);
   const proceed=btn(clearTitle,'prDelete',async()=>{
    proceed.disabled=true;
    const out=await link.providers('agentClear',target);
    if(out.ok&&alive()&&target.provider===r.k){forgetPreviews();refresh()}
    if(!confirm.isConnected)return;
    if(out.ok)dismiss();else{proceed.disabled=false;confirm.append(node('p','prHint',explain(out.error)))}
   });
   confirm.append(node('p','prHint',t('כל קבצי הספק הזה בשיחה יימחקו מהטלפון. ההודעות והעותקים שייצאת יישארו.','Delete this provider’s files in this chat from the phone? Messages and exported copies will remain.')),proceed)
  }))
 }
 // Match the native bridge. Agent workspaces can receive the original
 // file even if the model itself cannot hear or see it. Only send audio
 // directly to a model the owner chose with an explicit audio grant.
 function can(kind){
  const choice=selection();
  if(!choice||kind==='audio'&&r.k!=='codex'||kind==='file'&&r.k!=='chatgpt')return false;
  return choice.model?supports(choice,kind):kind!=='audio'
 }
 function unavailable(){
  const textOnly=t('החיבור הזה תומך בטקסט בלבד.','This connection accepts text only.');
  const camera=agent()||can('image')?'':!selection()?textOnly:
   t('המודל הזה לא מקבל תמונות או סרטונים.','This model does not accept images or videos.');
  const voice=agent()||can('audio')?'':!selection()?textOnly:r.k==='codex'?
   t('להקלטה יש לבחור מודל שתומך בקול.','Choose a model marked Voice to send a recording.'):
   t('המודל הזה לא מקבל הקלטות.','This model does not accept recordings.');
  const files=enabled()?'':textOnly;
  return {voice,files,camera,gallery:camera,audio:voice,doc:files}
 }
 function mode(file){
  const type=file.type.toLowerCase(),name=file.name.toLowerCase();
  if(agent()){
   if(can('image')&&/^(image\/(jpeg|png|gif|webp))$/.test(type))return 'workspaceImage';
   if(r.k==='codex'&&can('audio')&&/^audio\/(webm|ogg|mpeg|wav|mp4)(;|$)/.test(type))return 'workspaceVoice';
   if(r.k==='chatgpt'&&can('file')&&file.size<50000000&&/\.(pdf|docx?|odt|rtf|xlsx?|pptx?)$/.test(name))return 'workspaceDocument';
   return 'workspace'
  }
  if(type.startsWith('image/')||/\.(jpe?g|png|webp|gif)$/.test(name))return can('image')?'image':'';
  if(type.startsWith('audio/')||/\.(mp3|m4a|wav|opus|ogg)$/.test(name))return can('audio')?'voice':'';
  if(type.startsWith('video/')||/\.(mp4|mov|m4v|webm)$/.test(name))return can('image')?'frames':'';
  const plain=type.startsWith('text/')||/\.(txt|md|log|csv|json|xml|html?|tsv|js|ts|py|java|css|sh|cpp|kt|go|rb|ya?ml)$/.test(name);
  if(can('file')&&(plain||/\.(pdf|docx?|odt|rtf|xlsx?|pptx?)$/.test(name)))return 'document';
  return plain?'text':''
 }
 function description(mode,mime=''){
  if(mode==='workspace'&&mime.startsWith('audio/'))return t('קובץ לסוכן בלבד · המודל לא ישמע את ההקלטה','Workspace file only · The model won’t hear this recording');
  if(mode==='workspace'&&!mime.startsWith('video/'))return t('מקור בתיקיית הסוכן','Original in workspace');
  return ({workspace:t('מקור בתיקיית הסוכן · ללא תמלול','Original in workspace · No transcription'),
   workspaceImage:t('תמונה למודל ולתיקיית הסוכן','Image to model + workspace'),
   workspaceDocument:t('מסמך למודל ולתיקיית הסוכן','Document to model + workspace'),
   workspaceVoice:t('הקלטה למודל ולתיקיית הסוכן','Recording to model + workspace'),
   frames:t('יישלחו 4 תמונות מהסרטון בלי קול','4 video frames only · No audio'),
   voice:t('הקלטה מקורית','Original recording'),text:t('יישלח תוכן הטקסט','Text contents only'),
   image:t('תמונה','Image'),document:t('קובץ','File')})[mode]||''
 }
 function drop(item){
  if(!item.token)return;
  link.providers('mediaDrop',{...item.target,token:item.token});item.token=null
 }
 // Native preflight rejects the entire batch without naming the missing
 // token. Keep the originals under the existing room draft lifetime only.
 function expire({room,provider,media},parts=items){
  for(const item of parts){
   if(!item.token||!media.includes(item.token))continue;
   link.providers('mediaDrop',{room,provider,token:item.token});
   item.token=null;item.ready=false;item.expired=true
  }
 }
 const prepare=btn(t('פג תוקף הקבצים · הכנה מחדש','Attachments expired · Prepare again'),'prLink',()=>{
  if(!alive()||document.hidden||prepare.disabled||!enabled()||!ready())return;
  const stale=items.filter(item=>item.expired&&item.file);
  if(!stale.length)return;
  for(const item of stale){
   if(item.review||item.target.room!==r.id||item.target.provider!==r.k)return;
   if(mode(item.file)!==item.mode)return issue('media-format')
  }
  r.error='';
  for(const item of stale){
   item.expired=false;item.progress=0;item.progressLabel.textContent='0%';
   item.cancel.before(item.progressLabel);
   serial=serial.then(()=>stage(item,item.file))
  }
  controls(r)
 });
 prepare.id='providerPrepare';prepare.hidden=true;
 function remove(item,discard=true){
  if(item.removed)return;
  item.removed=true;items.splice(items.indexOf(item),1);
  if(item.url)URL.revokeObjectURL(item.url);
  item.player?.dispose();
  item.row.remove();if(discard)drop(item);
  if(alive())controls(r)
 }
 function clear(discard){for(const item of [...items])remove(item,discard)}
 async function stage(item,file){
  if(item.removed)return;
  try{
   // Seconds come from the recorder only. A picked song can use the
   // same transport and filename, but its label must stay the filename.
   const result=await link.providers('mediaStart',{...item.target,name:file.name,mime:file.type,size:file.size,mode:item.mode,
    ...(item.seconds>0?{recordingSeconds:Math.ceil(item.seconds)}:{})});
   if(result.error||!result.token)throw result.error||'unavailable';
   item.token=result.token;
   if(item.removed){drop(item);return}
   let offset=0;
   while(offset<file.size){
    const chunk=new Uint8Array(await file.slice(offset,offset+49152).arrayBuffer());
    if(item.removed)return;
    let data='';
    for(let i=0;i<chunk.length;i+=8192)data+=String.fromCharCode(...chunk.subarray(i,i+8192));
    const response=await link.providers('mediaChunk',{...item.target,token:item.token,offset,data:btoa(data)});
    if(item.removed)return;
    if(response.error||response.offset!==offset+chunk.length||!chunk.length)throw response.error||'unavailable';
    offset=response.offset;
    const pct=Math.floor(offset/file.size*100);
    if(item.progress!==pct){item.progress=pct;item.progressLabel.textContent=pct+'%'}
   }
   item.ready=true;item.at=Date.now();item.progressLabel.remove();controls(r)
  }catch(e){
   if(!item.removed){
    drop(item);
    if(e==='media-expired'){
     item.expired=true;item.progressLabel.remove();controls(r);return
    }
    item.progressLabel.textContent=t('נכשל','Failed');
    issue(typeof e==='string'?e:'media-format')
   }
  }
 }
 // File objects remain private to the active WebView. Reopening a draft
 // reuses staged tokens and rebuilds previews, never a stale DOM or blob URL.
 function snapshot(){
  return items.map(({file,name,mime,mode,ready,token,at,seconds,review,expired})=>({file,name,mime,mode,token:ready?token:null,at,seconds,review,expired}))
 }
 function restore(parts,pending){
  for(const part of parts){
   if(part.token&&!pending&&Date.now()-part.at>25*60*1000){
    drop({...part,target:{room:r.id,provider:r.k}});part.token=null
   }
   append(part)
  }
 }
 // The legacy computer link can only carry text. Offer an explicit,
 // local import into the editable draft instead of simulating a file send.
 function importText(reason){
  const k=r.k,card=sheet(t('מסמך','Document')),input=node('input','');
  const valid=()=>alive()&&r.k===k&&card.isConnected&&!enabled();
  input.type='file';input.hidden=true;input.accept='text/plain,.txt,.md,.csv';
  const label=t('הוספת טקסט לטיוטה','Insert text into draft');
  const choose=btn(label,'gcPrimary',()=>{if(valid())input.click()});
  input.onchange=async()=>{
   const file=input.files?.[0];input.value='';
   if(!valid()||!file||choose.disabled)return;
   choose.disabled=true;
   let text;
   try{
    if(file.size>48000){dismiss();issue('media-size');return}
    if(!file.size||mode(file)!=='text')throw Error();
    text=await file.text();
    if(!text.trim()||text.includes('\u0000'))throw Error()
   }catch{
    if(valid()){dismiss();issue('media-format')}
    return
   }
   if(!valid())return;
   dismiss();
   const draft=r.field.value+(r.field.value?'\n':'')+text;
   if(Array.from(draft).length>12000)return issue('media-size');
   r.field.value=draft;r.field.oninput();r.field.focus({preventScroll:true})
  };
  card.append(node('p','prHint',reason+' '+t('אפשר להוסיף את תוכן הקובץ לטיוטה ולבדוק אותו לפני השליחה.',
   'You can insert a text file into your draft and review it before sending.')),input,choose)
 }
 function files(list,seconds){
  if(!alive()||r.busy||r.wait||r.change.disabled&&!items.length)return;
  if(!enabled())return issue('media-format');
  r.error='';
  for(const file of list){
   const type=mode(file);
   if(!type||!file.size){issue(file.type.startsWith('audio/')?'audio-format':'media-format');continue}
   append({file,mode:type,name:file.name,mime:file.type,seconds})
  }
 }
 function append(part){
  const {file,mode:type,mime,name,token}=part;
  const row=node('div','prAttachment'),details=node('div','prText'),progressLabel=node('small','','0%');
  const item={...part,row,target:{room:r.id,provider:r.k},progressLabel,ready:!!token};
  item.cancel=icon('x',t('הסרה','Remove'),()=>remove(item));
  const kind=type.startsWith('workspace')?({image:'image',video:'frames',audio:'voice'})[mime.split('/')[0]]:type;
  if(file&&kind==='voice'){
   row.classList.add('prVoiceDraft');
   item.player=playNote(row,file,item.seconds)
  }else if(file&&['image','frames'].includes(kind)){
   const preview=item.preview=node(kind==='image'?'img':'video','');
   if(/^(image\/(jpeg|png|gif|webp)|video\/(mp4|webm|quicktime))$/i.test(mime))item.visual=kind==='image'?'img':'video';
   preview.src=item.url=URL.createObjectURL(file);preview.preload='metadata';preview.muted=kind==='frames';
   row.append(preview)
  }
  details.append(node('strong','',item.seconds?voiceMessageLabel(item.seconds):name),node('small','',file?description(type,mime):explain('media-expired')));
  row.append(details);
  if(file&&item.review){
   // An interrupted note is just a local draft. Restoring the room or
   // returning from the background cannot start native staging.
   const use=btn(t('צירוף ההקלטה','Attach recording'),'gcUseVoice',()=>{
    if(!alive()||r.wait||r.busy||r.loading||item.removed||!item.review||r.k!==item.target.provider||document.hidden)return;
    if(!enabled()||mode(file)!==item.mode)return issue('audio-format');
    item.review=false;use.replaceWith(progressLabel);
    serial=serial.then(()=>stage(item,file))
   });
   item.use=use;row.append(use)
  }else if(file&&!token&&!item.expired){
   row.append(progressLabel);
   serial=serial.then(()=>stage(item,file))
  }
  row.append(item.cancel);items.push(item);tray.append(row);controls(r);return item
 }
 function dictate(){
  dismiss();
  const strip=node('div','gcFile');
  const stop=()=>{if(cancelVoice===stop){link.providers('dictateCancel',{});reset()}};
  function reset(){
   cancelVoice=null;strip.remove();r.ui.bar.hidden=false;
   if(alive())controls(r)
  }
  cancelVoice=stop;
  strip.append(icon('trash',t('ביטול','Discard'),stop),node('strong','',t('מקשיב…','Listening…')),
   btn(t('סיום','Finish'),'gcFinish',()=>link.providers('dictateFinish',{})));
  r.ui.bar.hidden=true;pane.append(strip);controls(r);
  link.providers('dictate',{language:t('he-IL','en-US')}).then(out=>{
   if(!alive()||cancelVoice!==stop)return;
   reset();
   if(out.error||!out.text){if(out.error!=='cancelled')issue(out.error||'speech-empty');return}
   r.field.value+=(r.field.value?' ':'')+out.text;r.field.oninput();r.field.focus({preventScroll:true})
  })
 }
 function voice(){
  if(!alive()||cancelVoice||r.ui.mic.disabled)return;
  window.peerBubble.pause();
  if(agent()||can('audio')){
   const target=r.k,reply=r.reply;
   cancelVoice=chatVoiceRecorder({pane,t,icon,done(file,seconds,review,sentAt){
    cancelVoice=null;if(!alive())return;
    controls(r);if(!file||target!==r.k)return;
    // Keep an interrupted recording even if the catalog went offline or
    // its controls became locked. Recheck the mode on explicit attach.
    if(review||r.change.disabled||!enabled()||!mode(file)){
     append({file,mode:mode(file)||'voice',name:file.name,mime:file.type,seconds,review:true})
     return
    }
    const item=append({file,mode:mode(file),name:file.name,mime:file.type,seconds});
    if(reviewExplicitSend()||!ready()||items.length!==1||r.brief||r.field.value||document.hidden)return;
    // Staging may outlast the native gesture. Keep a ready draft in
    // that case, or after any interruption, navigation or subsequent edit.
    const guard=new AbortController(),expire=setTimeout(()=>guard.abort(),1200);
    for(const event of ['visibilitychange','pointerdown','keydown','input'])
     document.addEventListener(event,()=>guard.abort(),{capture:true,signal:guard.signal});
    serial.then(()=>{
     if(guard.signal.aborted||!alive()||document.hidden||performance.now()-sentAt>=1200)return;
     if(item.ready&&!item.removed&&items.length===1&&r.k===target&&r.reply===reply&&!r.brief&&!r.field.value&&ready())sendVoice()
    }).finally(()=>{clearTimeout(expire);guard.abort()})
   },error:()=>issue('speech-denied')});controls(r);return cancelVoice
  }
  explainDisabled('voice',unavailable().voice)
 }
 function explainDisabled(key,reason){
  if(!alive()||cancelVoice)return;
  if(!enabled()&&(key==='files'||key==='doc'))return importText(reason);
  if(key!=='voice')return false;
  const card=sheet(t('הודעה קולית','Voice message'));
  card.append(node('p','prHint',reason+' '+(enabled()?
   t('אפשר להכתיב ולבדוק את הטקסט לפני השליחה.','Dictate on this phone and review the text before sending.'):
   t('אפשר להכתיב באמצעות המקלדת.','Use the microphone on your keyboard to dictate.'))));
  if(enabled())card.append(btn(t('הכתבה במכשיר','Dictate on device'),'gcPrimary',dictate));
  if(enabled()&&r.k==='codex')card.append(btn(title,'prLink',picker))
 }
 tray.hidden=true;
 return {tray,files,voice,explainDisabled,description,clear,agent,workspace,stepName,activity,snapshot,restore,prepare,expire,rememberMedia,forgetMedia,sentPreview,previewSlots,releasePlayers,
  metadata:()=>items.map(({name,mime,mode,file,seconds})=>({name,mime,mode,size:file?.size,recordingSeconds:seconds>0?Math.ceil(seconds):undefined})),
  update(locked){
   if(previewProvider!==r.k){forgetPreviews();previewProvider=r.k}
   const choice=selection();
   modelButton.hidden=!choice;
   modelButton.textContent=choice?.model?(choice.name||choice.model)+' · '+formatEffort(choice.effort):title;
   modelButton.setAttribute('aria-label',title+' · '+modelButton.textContent);
   modelButton.disabled=r.change.disabled=locked||!!items.length||!!cancelVoice;
   if(cancelVoice)r.del.disabled=true;
   if(r.settings)r.settings.disabled=!!cancelVoice;
   workspace.hidden=!available();workspace.disabled=modelButton.disabled;
   const caption=modeName(agent())+t(' · קבצים',' · Files');
   if(workspace.textContent!==caption)workspace.textContent=caption;
   tray.hidden=!items.length;
   prepare.hidden=!items.some(item=>item.expired&&item.file);
   prepare.disabled=prepare.hidden||locked||!!cancelVoice||!enabled()||!ready();
   for(const item of items){
    item.cancel.disabled=locked;
    if(item.use)item.use.disabled=locked
   }
   r.ui.update(!!items.length,!!r.wait,locked||!!cancelVoice,unavailable());
   return items.every(i=>i.ready&&enabled()&&i.target.provider===r.k&&i.target.room===r.id&&i.mode.startsWith('workspace')===agent())
  },
  params(){
   const choice=selection(),params={};
   if(choice?.model){params.model=choice.model;params.effort=choice.effort}
   if(agent())params.agent=true;
   if(items.length)params.media=items.map(item=>item.token);
   return params
  },
  cancel(){if(!cancelVoice)return false;if(cancelVoice.back)cancelVoice.back();else cancelVoice();return true},
  destroy(keepReady){
   disposed=true;
   forgetPreviews();
   cancelVoice?.();
   for(const item of [...items])remove(item,!keepReady||!item.ready)
  }
 }
}
