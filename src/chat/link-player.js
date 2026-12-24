// Keep the URL and the provider's original navigation independent. The only
// request made on render is a local storage lookup, never a video resolution.
const videoLinkCard=makeVideoLinkCard(linkedVideo);
function makeVideoLinkCard(api){
 const cards=new WeakMap(),pending=new Set();
 const room=by('room');
 const t=(en,he)=>stage.dir==='ltr'?en:he;
 let player;
 function stop(){player?.stop()}
 function retire(){
  for(const entry of pending)if(!entry.card.isConnected||!glass.classList.contains('thread')||
   !stage.classList.contains('in-chat')||!entry.card.getClientRects().length)entry.stop()
 }
 const retirements=new MutationObserver(retire);
 function track(entry){
  if(!pending.size){
   retirements.observe(stream,{childList:true,subtree:true});
   retirements.observe(glass,{attributes:true,attributeFilter:['class','data-room-channel']});
   retirements.observe(stage,{attributes:true,attributeFilter:['class']})
  }
  pending.add(entry)
 }
 function forget(entry){
  pending.delete(entry);
  if(!pending.size)retirements.disconnect()
 }
 function refresh(url,saved){
  for(const card of stream.querySelectorAll('.videoLinkCard'))cards.get(card)?.refresh(url,saved)
 }
 window.addEventListener('genieLinkedVideoPreference',()=>refresh());
 new MutationObserver(()=>refresh()).observe(stage,{attributes:true,attributeFilter:['dir']});
 window.addEventListener('pagehide',()=>{for(const entry of pending)entry.stop()});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
 document.addEventListener('play',e=>{
  if(player&&e.target!==player.video&&e.target instanceof HTMLMediaElement&&!e.target.muted)stop()
 },true);
 function safeSource(src){
  return typeof src==='string'&&location.origin==='https://appassets.androidplatform.net'&&
   /^https:\/\/appassets\.androidplatform\.net\/genie-video\/[a-f0-9]{32}$/.test(src)&&src
 }
 function cardFor(url,preview,openURL){
  const href=url.href;
  if(!api.supports(href))return;
  const card=node('div','videoLinkCard'),frame=node('div','vlFrame');
  const host=url.hostname.replace(/^(?:www|m)\./,'');
  const brand=host==='instagram.com'?'Instagram':host.endsWith('tiktok.com')?'TikTok':'YouTube';
  const tall=brand!=='YouTube'||url.pathname.startsWith('/shorts/');
  card.dataset.platform=brand;
  card.setAttribute('role','group');
  card.onclick=e=>e.stopPropagation();
  const poster=linkedPoster(preview);
  if(poster){frame.append(poster);if(tall)frame.classList.add('vlPortrait')}
  const source=node('bdi','vlBrand',brand);source.dir='ltr';
  const label=node('span','vlProgress');label.setAttribute('role','status');
  const actions=node('div','vlActions');
  let saved=false,request,problem=null,reason;
  function control(cls,click){
   return btn('','vl'+cls,event=>{
    event.stopPropagation();
    if(!event.isTrusted||!card.isConnected||document.hidden||room.inert||card.closest('[inert]'))return;
    click(event)
   })
  }
  function face(button,icon,name,text){
   button.title=name;button.setAttribute('aria-label',name);
   button.replaceChildren(iconEl(icon));
   if(text)button.append(node('span','',text))
  }
  const primary=control('Primary',e=>{
   if(own())stop();
   else if(problem==='play'||api.preference()!=='original')play();
   else openURL(e)
  });
  const alternate=control('Alternate',e=>{
   if(!own()&&problem!=='play'&&api.preference()==='original')play();
   else openURL(e)
  });
  const storage=control('Storage',()=>{
   if(request&&request.action!=='status'){request.stop();return}
   if(saved){if(own())stop();run('remove')}
   else run('save')
  });
  const close=control('Close',()=>{stop();primary.focus({preventScroll:true})});
  const repair=control('Repair',()=>play('repair'));
  const settings=control('Settings',()=>api.settings());
  frame.append(primary,source,alternate);
  card.append(frame);
  if(preview?.title||preview?.description){
   const info=node('div','waLinkInfo');
   for(const key of ['title','description'])if(preview[key]){
    const line=node('span',key,preview[key]);line.dir='auto';info.append(line)
   }
   card.append(info)
  }
  actions.append(storage,repair,close,settings);card.append(label,actions);
  const own=()=>player?.card===card?player:null;
  function paint(){
   const current=own(),playing=!!current?.video,loading=!!current&&!playing;
   const original=t('Open original','פתיחת המקור'),here=t('Play here','ניגון כאן');
   if(stage.dir!==card.dir){
    card.dir=stage.dir;card.setAttribute('aria-label',brand+' · '+t('Video','סרטון'));
    const update=t('Update & retry','עדכון וניסיון נוסף');
    face(repair,'restore',update,update);
    face(settings,'settings',t('Video link settings','הגדרות קישורי וידאו'));
    face(close,'x',t('Close video','סגירת הסרטון'))
   }
   if(playing)current.video.setAttribute('aria-label',brand+' · '+here);
   const outside=!current&&problem!=='play'&&api.preference()==='original';
   const inline=saved?t('Play saved video','ניגון הסרטון השמור'):here;
   primary.hidden=source.hidden=playing;close.hidden=!playing;
   face(primary,loading?'x':outside?'northeast':problem==='play'?'restore':'notePlay',
    loading?t('Cancel playback','ביטול הניגון'):outside?original:problem==='play'?t('Retry playback','ניסיון ניגון נוסף'):inline);
   primary.classList.toggle('vlWaiting',loading);
   face(alternate,outside?'notePlay':'northeast',outside?inline:original,
    outside?here:t('Original','מקור'));
   repair.hidden=problem!=='play'||!['update','unavailable'].includes(reason)||!!request;
   storage.hidden=!repair.hidden;
   const busy=request&&request.action!=='status';
   const text=busy?t('Cancel','ביטול'):problem==='save'||problem==='remove'?t('Retry','ניסיון נוסף'):
    saved?t('Remove copy','הסרת העותק'):t('Save to device','שמירה במכשיר');
   face(storage,busy?'x':saved?'trash':'waSaveVisual',text,text);
   storage.disabled=request?.action==='remove';
   const status=problem&&reason==='offline'?t('No connection. Try again when online.','אין חיבור. נסו שוב כשתהיו מחוברים.'):
    problem&&reason==='busy'?t('Player busy. Try again shortly.','הנגן עסוק. נסו שוב בעוד רגע.'):
    problem==='play'&&reason==='update'?t('The player needs an update','נדרש עדכון לנגן'):
    problem==='play'?t('Video unavailable. Retry or open the original.','הסרטון לא זמין. נסו שוב או פתחו את המקור.'):
    problem==='save'?t('Could not save the video','שמירת הסרטון נכשלה'):
    problem==='remove'?t('Could not remove the copy','הסרת העותק נכשלה'):
    request?.action==='save'&&request.progress?t('Saving','שמירה')+' · '+request.progress:
    request?.action==='save'?t('Saving…','שמירה…'):
    request?.action==='remove'?t('Removing…','הסרה…'):
    loading&&current.action==='repair'?t('Updating player…','עדכון הנגן…'):
    loading?t('Opening video…','פתיחת הסרטון…'):saved?t('Saved on this device','שמור במכשיר'):'';
   label.hidden=!status;label.textContent=status;
   card.classList.toggle('vlError',!!problem);
   card.classList.toggle('vlSaved',saved)
  }
  function play(action='play'){
   stop();stopNotePlayback();run(action)
  }
  function attach(entry,src){
   if(entry.video)return;
   const video=entry.video=node('video');
   video.controls=true;video.playsInline=true;video.disableRemotePlayback=true;
   video.setAttribute('controlslist','nodownload noremoteplayback');
   video.disablePictureInPicture=true;
   video.onerror=()=>{if(player===entry){problem='play';reason='media';entry.stop()}};
   if(tall)frame.classList.add('vlPortrait');
   frame.prepend(video);video.src=src;paint();
   // Native controls remain usable when the host requires a second gesture.
   video.play().catch(err=>{if(err.name!=='NotAllowedError')video.onerror?.()})
  }
  function run(action){
   const playback=action==='play'||action==='repair';
   if(!playback)request?.stop();
   if(problem===(playback?'play':action))problem=null;
   let cancel;
   const entry={card,action,stop(){
    if(!pending.has(entry))return;
    forget(entry);
    if(playback){
     player=null;
     if(entry.video){
      const v=entry.video;v.onerror=null;v.pause();v.removeAttribute('src');v.load();v.remove();
      if(!poster)frame.classList.remove('vlPortrait')
     }
    }else request=null;
    entry.stopped=true;cancel?.();paint()
   }};
   track(entry);
   if(playback)player=entry;else request=entry;
   if(action!=='status')paint();
   function result(data){
    if(!pending.has(entry))return;
    if(!card.isConnected||!glass.classList.contains('thread'))return entry.stop();
    const {state,percent,src,error}=data||{};
    if(error==='cancelled')return entry.stop();
    if(state==='error')reason=error;
    if(state==='loading'||state==='downloading'){
     if(action==='save'&&Number.isFinite(percent)){
      entry.progress=Math.round(Math.min(100,Math.max(0,percent)))+'%';
      label.textContent=t('Saving','שמירה')+' · '+entry.progress
     }
     return
    }
    if(playback){
     const media=(state==='playing'||state==='saved')&&safeSource(src);
     if(media)return attach(entry,media);
     problem='play';return entry.stop()
    }
    forget(entry);request=null;
    if(state==='saved'||state==='idle'){
     saved=state==='saved';
     if(action!=='status')refresh(href,saved)
    }else if(action!=='status')problem=action;
    paint()
   }
   try{cancel=api.run(href,action,result);if(entry.stopped)cancel?.()}catch{result({state:'error'})}
  }
  cards.set(card,{refresh(url,value){
   if(url&&url!==href)return;
   if(url){if(request?.action==='status')request.stop();saved=value}
   paint()
  }});
  paint();
  queueMicrotask(()=>{if(card.isConnected&&stream.contains(card)&&!request)run('status')});
  return card
 }
 return cardFor
}
