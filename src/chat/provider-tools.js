// UI choices are hints only. Native code revalidates the account, catalog,
// reasoning effort and file types at send time. No bytes in localStorage.
function providerTools(r,{pane,t,icon,link,sheet,dismiss,controls,explain,current,enabled,modelButton}){
 const tray=node('div','prTray'),items=[],storage='genie.providerChoices.v1';
 const title=t('מודל ורמת חשיבה','Model & effort');
 let disposed=false,cancelVoice,serial=Promise.resolve(),activeModel;
 const alive=()=>!disposed&&current();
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
   const value={model:chosen.id,effort,name:chosen.name||chosen.id,media:chosen.media};
   activeModel={provider:k,...value};remember(value);r.error='';dismiss();controls(r)
  });
  apply.id='providerApply';
  card.append(body,node('strong','',t('רמת חשיבה','Reasoning effort')),choices,apply);
  refresh();body.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
 }
 modelButton.onclick=picker;
 function mode(file){
  const type=file.type.toLowerCase(),name=file.name.toLowerCase(),choice=selection();
  const can=kind=>choice&&(choice.model?supports(choice,kind):kind==='image'||(kind==='file'&&r.k==='chatgpt'));
  if(type.startsWith('image/')||/\.(jpe?g|png|webp|gif)$/.test(name))return can('image')?'image':'';
  if(type.startsWith('audio/')||/\.(mp3|m4a|wav|opus|ogg)$/.test(name))return can('audio')?'voice':'';
  if(type.startsWith('video/')||/\.(mp4|mov|m4v|webm)$/.test(name))return can('image')?'frames':'';
  const plain=type.startsWith('text/')||/\.(txt|md|log|csv|json|xml|html?|tsv|js|ts|py|java|css|sh|cpp|kt|go|rb|ya?ml)$/.test(name);
  if(can('file')&&(plain||/\.(pdf|docx?|odt|rtf|xlsx?|pptx?)$/.test(name)))return 'document';
  return plain?'text':''
 }
 function description(mode){
  return ({frames:t('יישלחו 4 תמונות מהסרטון בלי קול','4 video frames only · No audio'),
   voice:t('הקלטה מקורית','Original recording'),text:t('יישלח תוכן הטקסט','Text contents only'),
   image:t('תמונה','Image'),document:t('קובץ','File')})[mode]||''
 }
 function drop(item){
  if(!item.token)return;
  link.providers('mediaDrop',{...item.target,token:item.token});item.token=null
 }
 function remove(item,discard=true){
  if(item.removed)return;
  item.removed=true;items.splice(items.indexOf(item),1);
  if(item.url)URL.revokeObjectURL(item.url);
  item.row.remove();if(discard)drop(item);
  if(alive())controls(r)
 }
 function clear(discard){for(const item of [...items])remove(item,discard)}
 async function stage(item,file){
  if(item.removed)return;
  try{
   const result=await link.providers('mediaStart',{...item.target,name:file.name,mime:file.type,size:file.size,mode:item.mode});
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
   item.ready=true;item.progressLabel.remove();controls(r)
  }catch(e){
   if(!item.removed){remove(item);issue(typeof e==='string'?e:'media-format')}
  }
 }
 function files(list){
  if(!alive()||r.busy||r.wait||r.change.disabled&&!items.length)return;
  r.error='';
  for(const file of list){
   const type=mode(file);
   if(!enabled()){
    if(type==='text'&&file.size<=48000){
     const k=r.k;
     file.text().then(text=>{
      if(!alive()||r.k!==k)return;
      if(r.field.value.length+text.length>12000||text.includes('\u0000'))return issue('media-size');
      r.field.value+=(r.field.value?'\n':'')+text;r.field.oninput()
     }).catch(()=>issue('media-format'))
    }else issue('media-format');
    continue
   }
   if(!type||!file.size){issue(file.type.startsWith('audio/')?'audio-format':'media-format');continue}
   const row=node('div','prAttachment'),details=node('div','prText'),progressLabel=node('small','','0%');
   const item={row,mode:type,target:{room:r.id,provider:r.k},progressLabel};
   const cancel=icon('x',t('הסרה','Remove'),()=>remove(item));
   item.cancel=cancel;
   if(['image','frames','voice'].includes(type)){
    const preview=node(type==='image'?'img':type==='frames'?'video':'audio','');
    preview.src=item.url=URL.createObjectURL(file);preview.controls=type==='voice';preview.preload='metadata';preview.muted=type==='frames';
    row.append(preview)
   }
   details.append(node('strong','',file.name),node('small','',description(type)));
   row.append(details,progressLabel,cancel);items.push(item);tray.append(row);controls(r);
   serial=serial.then(()=>stage(item,file))
  }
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
  if(!alive()||cancelVoice)return;
  if(supports(selection(),'audio')){
   cancelVoice=chatVoiceRecorder({pane,t,icon,done(file){
    cancelVoice=null;if(!alive())return;
    controls(r);if(file)files([file])
   },error:()=>issue('speech-denied')});controls(r);return
  }
  const card=sheet(t('הודעה קולית','Voice message'));
  const copy=enabled()?t('המודל הזה לא מקבל הקלטות. אפשר להכתיב במכשיר ולבדוק את הטקסט לפני השליחה.','This model doesn’t accept recordings. Dictate on this phone and review the text before sending.'):
   t('החיבור הזה תומך בטקסט. אפשר להכתיב באמצעות המקלדת.','This connection accepts text. Use the microphone on your keyboard to dictate.');
  const unknownAudio=enabled()&&r.k==='codex'&&!selection().model;
  card.append(node('p','prHint',unknownAudio?
   t('להקלטה יש לבחור מודל שתומך בקול. אפשר גם להכתיב במכשיר.','Choose a model marked Voice to send a recording, or dictate on this phone.'):copy));
  if(enabled())card.append(btn(t('הכתבה במכשיר','Dictate on device'),'gcPrimary',dictate));
  if(enabled()&&r.k==='codex')card.append(btn(title,'prLink',picker))
 }
 tray.hidden=true;
 return {tray,files,voice,description,clear,
  update(locked){
   const choice=selection();
   modelButton.hidden=!choice;
   modelButton.textContent=choice?.model?(choice.name||choice.model)+' · '+formatEffort(choice.effort):title;
   modelButton.setAttribute('aria-label',title+' · '+modelButton.textContent);
   modelButton.disabled=r.change.disabled=locked||!!items.length||!!cancelVoice;
   tray.hidden=!items.length;
   for(const item of items)item.cancel.disabled=locked;
   r.ui.update(!!items.length,!!r.wait,locked||!!cancelVoice);
   return items.every(i=>i.ready)
  },
  params(){
   const choice=selection(),params={};
   if(choice?.model){params.model=choice.model;params.effort=choice.effort}
   if(items.length)params.media=items.map(item=>item.token);
   return params
  },
  cancel(){if(!cancelVoice)return false;cancelVoice();return true},
  destroy(sending){
   disposed=true;
   cancelVoice?.();clear(!sending)
  }
 }
}
