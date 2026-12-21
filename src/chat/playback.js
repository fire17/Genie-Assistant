// The host verifies and serves the file, including range requests. Keep one
// stream at a time. The audio node lives outside the replaceable message row.
window.waPlayback=(()=>{
 let active,rate=1;
 const positions=new Map(),incoming=new WeakMap();
 // Keep only recent in-memory resume offsets. No audio bytes or duration
 // limit. Finishing a note or returning to the start forgets its offset.
 function rememberPosition(ui){
  if(ui.once)return;
  positions.delete(ui.id);
  if(ui.pos<=0||ui.duration&&ui.pos>=ui.duration)return;
  positions.set(ui.id,ui.pos);
  if(positions.size>128)positions.delete(positions.keys().next().value)
 }
 // Capture only the IDs of consecutive incoming notes at the user's tap.
 // Re-read the adjacent row at each handoff in case it changed or was revoked.
 function following(ui){
  if(!ui.jid)return;
  const row=ui.key.closest('.post')?.nextElementSibling;
  const next=incoming.get(row?.querySelector('.waPlayer'));
  if(next?.jid===ui.jid&&mediaStorage.handoff(next))return next
 }
 function sequence(ui){
  const ids=[];
  for(let next=following(ui);next;next=following(next))ids.push(next.id);
  return ids.reverse()
 }
 function interrupted(key){
  return voiceNote||call||dictate?.on||key.closest('[hidden],[inert],[data-recording]')
 }
 const tr=(en,he)=>stage.dir==='ltr'?en:he;
 const clock=s=>{
  const sec=Math.floor(s),pad=n=>String(n).padStart(2,'0');
  return (sec>=3600?Math.floor(sec/3600)+':'+pad(Math.floor(sec/60)%60):Math.floor(sec/60))+':'+pad(sec%60)
 };
 function wave(data){
  // Use the actual envelope, with a neutral dotted track for files without one.
  let values='';
  try{if(data?.length<=88)values=atob(data)}catch{}
  const peaks=Array.from({length:35},(_,i)=>{
   const from=Math.floor(i*values.length/35),to=Math.ceil((i+1)*values.length/35);
   let peak=0;
   for(let k=from;k<to;k++)peak=Math.max(peak,values.charCodeAt(k));
   return peak
  });
  const max=Math.max(1,...peaks),ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 140 32');svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',peaks.map((v,i)=>{
   const h=(.06+13*v/max).toFixed(1);
   return 'M'+(2+i*4)+' '+(16-h)+'v'+(2*h)
  }).join(''));
  svg.append(path);
  return svg
 }
 function position(ui){
  const end=ui.duration,at=Math.min(end,ui.pos);
  const text=clock(at)+' / '+(end?clock(Math.ceil(end)):'–:––');
  ui.seek.disabled=ui.once||!end;
  ui.seek.max=end||1;ui.seek.value=at;
  ui.track.style.setProperty('--heard',(end?100*at/end:0)+'%');
  const shown=ui.note?(at||ui.playing||ui.dragging?clock(at):end?clock(Math.ceil(end)):'–:––'):text;
  if(ui.time.textContent!==shown)ui.time.textContent=shown;
  if(ui.seek.getAttribute('aria-valuetext')!==text)ui.seek.setAttribute('aria-valuetext',text)
 }
 function display(ui,clip){
  const pending=clip&&!clip.el,playing=clip?.el&&!clip.el.paused;
  ui.key.setAttribute('aria-label',pending?tr('Cancel download','ביטול הורדת שמע'):
   (playing?tr('Pause ','השהיית '):tr('Play ','השמעת '))+ui.label);
  ui.key.classList.toggle('running',!!playing);
  if(ui.note){
   ui.playing=!!playing;
   ui.key.parentElement.toggleAttribute('data-listening',!!clip?.el);
   position(ui)
  }
  if(pending){
   ui.key.setAttribute('aria-busy','true');
   ui.key.replaceChildren(clip.progress)
  }else{
   ui.key.removeAttribute('aria-busy');
   ui.key.replaceChildren(iconEl(playing?'notePause':'notePlay'))
  }
 }
 function render(p,bubble,ask,recover,local=null){
  const once=!!(local&&p.once);
  const id=JSON.stringify([p.jid,p.id,p.thumbRev||p.at]);
  const existing=active?.ui?.id===id?active:null;
  const label=once?tr('one-time voice message','הודעה קולית להאזנה אחת'):p.fileAudio?tr('audio','קובץ שמע'):tr('voice message','הודעה קולית');
  function finished(){
   const mark=node('span','waOncePlayed');
   mark.append(by('hearOnce').querySelector('svg').cloneNode(true),p.mine?tr('Listen once','האזנה אחת'):tr('Played','הושמעה'));
   if(p.seconds)mark.append(node('time','',clock(p.seconds)));
   return mark
  }
  if(once&&!existing&&(p.played||p.mine)){bubble.append(finished());return}
  const row=node('div','waPlayer'),track=node('label','waTrack'),time=node('time','waListenTime');
  const seek=node('input'),svg=wave(p.waveform);
  seek.type='range';seek.min='0';seek.step='any';
  seek.setAttribute('aria-label',tr('Playback position','מיקום בהשמעה'));
  track.append(svg,svg.cloneNode(true),node('i'),seek);
  const key=btn('','waDownload',e=>{
   e.stopPropagation();
   if(once&&(!e.isTrusted||e.detail>1||key.hasAttribute('aria-busy')))return;
   if(active?.ui===ui&&active.el){
    if(active.el.paused)play(active,sequence(ui));else pause();
   }else ui.open(sequence(ui))
  });
  const speed=btn('','waRate',e=>{
   e.stopPropagation();
   rate=rate===1?1.5:rate===1.5?2:1;
   if(active?.el)active.el.playbackRate=rate;
   for(const b of by('history').querySelectorAll('.waRate'))showRate(b)
  });
  function showRate(b){
   b.textContent=rate+'×';
   b.setAttribute('aria-label',tr('Playback speed ','מהירות השמעה ')+rate+'×')
  }
  showRate(speed);
  const note=!!(p.wa||p.telegram||p.direct||p.localNote)&&!once&&p.kind==='audio'&&!p.fileAudio;
  const ui={id,label,key,track,time,seek,local,once,note,pos:existing?.ui.pos??positions.get(id)??0,duration:existing?.ui.duration||Number(p.seconds)||0};
  if(p.telegram)ui.telegram=p.telegram;
  if(note){
   bubble.classList.add('waVoiceNote');
   const group=p.jid?.endsWith('@g.us');
   const jid=p.mine?'self':group?'voice:'+p.jid+':'+p.id:p.jid;
   const face=node('div','face');
   face.setAttribute('aria-hidden','true');
   if(p.telegram||p.direct||p.localNote){
    const name=p.sender||p.telegram?.sender;
    if(p.direct)window.waChat.portrait({jid:p.mine?'self':p.contactJid},face);
    if(name&&!p.mine)face.textContent=Array.from(name)[0];
    const mic=iconEl('voiceMic','waPlayedMic');
    mic.setAttribute('aria-hidden','true');row.append(mic)
   }else if(jid)window.waChat.portrait({jid},face);
   row.append(face)
  }
  if(once){
   key.classList.add('waOncePlay');track.inert=true;
   ui.claim=()=>window.genieFriends.playOnce(p.peer,p.token);
   ui.consumed=()=>{row.replaceWith(finished());bubble.classList.remove('voiceBubble')};
   ui.local=existing?.ui.local||null
  }
  ui.open=queue=>start(key,{jid:p.jid,id:p.id},ask,recover,null,ui,queue);
  if(p.jid&&!p.mine&&!p.fileAudio&&p.kind==='audio'){
   ui.jid=p.jid;incoming.set(row,ui)
   if(p.wa&&!p.direct&&!local)ui.post=p
  }
  const set=target=>{
   ui.pos=Math.max(0,Math.min(ui.duration,target));position(ui);
   rememberPosition(ui);
   if(active?.ui===ui&&active.el?.readyState){
    if(ui.pos===ui.duration)active.queue=[];
    active.el.currentTime=ui.pos
   }
  };
  seek.oninput=()=>{ui.dragging=true;ui.pos=seek.valueAsNumber;position(ui)};
  seek.onchange=()=>{ui.dragging=false;set(seek.valueAsNumber)};
  seek.onpointercancel=()=>{ui.dragging=false;set(active?.ui===ui&&active.el?active.el.currentTime:positions.get(id)||0)};
  seek.onblur=()=>{if(ui.dragging){ui.dragging=false;set(ui.pos)}};
  seek.onkeydown=e=>{
   const delta={ArrowRight:5,ArrowUp:5,ArrowLeft:-5,ArrowDown:-5,Home:-Infinity,End:Infinity}[e.key];
   if(delta===undefined)return;
   e.preventDefault();e.stopPropagation();set(ui.pos+delta)
  };
  track.onclick=e=>e.stopPropagation();
  row.append(key,track,speed,time);bubble.append(row);bubble.classList.add('voiceBubble');
  if(p.wa&&!p.direct)window.waReceipts?.voice?.(p,row);
  if(once){
   const badge=node('span','waOnceBadge');
   badge.append(by('hearOnce').querySelector('svg').cloneNode(true));
   badge.title=tr('Listen once','האזנה אחת');
   speed.replaceWith(badge)
  }
  if(existing)Object.assign(existing,{key,ui,recover});
  position(ui);display(ui,existing)
 }
 // Keep quick resumes instant, but don't keep a decoder and a native
 // transfer alive indefinitely. A one-listen lease cannot be reopened.
 function retirePaused(clip){
  clearTimeout(clip.idle);
  if(clip.ui.once||!clip.el.paused||clip.el.ended)return;
  clip.idle=setTimeout(()=>{
   if(active===clip&&clip.el.paused)stop()
  },60000)
 }
 function play(clip,queue=clip.queue){
  if(!current(clip))return;
  stopNotePlayback();
  clearTimeout(clip.idle);
  clip.queue=queue;
  clip.el.playbackRate=rate;
  clip.el.play().catch(()=>{
   if(current(clip)){retirePaused(clip);display(clip.ui,clip)} // Permit another tap after an autoplay restriction.
  })
 }
 function attach(clip,fail){
  const el=clip.el=node('audio','waMedia');
  el.hidden=true;el.disableRemotePlayback=true;
  el.onerror=()=>fail();
  const duration=()=>{
   if(!current(clip))return;
   if(Number.isFinite(el.duration)&&el.duration>0)clip.ui.duration=el.duration;
   position(clip.ui)
  };
  el.ondurationchange=duration;
  el.onloadedmetadata=()=>{
   if(!current(clip))return;
   duration();
   if(clip.ui.pos>0&&clip.ui.pos<clip.ui.duration)el.currentTime=clip.ui.pos
  };
  el.onplay=el.onpause=()=>{
   if(!current(clip))return;
   retirePaused(clip);
   if(el.paused&&!el.ended)clip.queue=[];
   display(clip.ui,clip)
  };
  // A tap, preload, seek or play() attempt can still fail. Wait for the
  // actual playback event, once per live transfer, including queue handoffs.
  el.onplaying=async()=>{
   const p=clip.ui.post;
   if(!p||p.incomingPlayed||clip.privatePlay||window.geniePrivacy?.protectedMode()||clip.reported||!current(clip)||el.paused||!clip.token)return;
   clip.reported=true;
   const result=await clip.ask('played',{jid:p.jid,id:p.id,transfer:clip.token});
   if(!result.ok||!clip.ui.post)return;
   // A reaction or delivery update may have replaced this exact row.
   const {post,key}=clip.ui;
   post.incomingPlayed=true;
   const row=key.closest('.waPlayer');
   if(row?.isConnected)window.waReceipts?.voice?.(post,row)
  };
  el.ontimeupdate=()=>{
   if(!current(clip)||clip.ui.dragging||!el.readyState)return;
   clip.ui.pos=el.currentTime;position(clip.ui)
  };
  el.onended=()=>{
   if(!current(clip)||!el.ended)return;
   const next=!clip.ui.dragging&&clip.queue.length&&following(clip.ui);
   stop();
   if(next&&next.id===clip.queue.pop())next.open(clip.queue)
  };
  document.body.append(el);el.src=clip.objectURL||clip.ui.local||'/genie-audio/'+clip.token;
  display(clip.ui,clip);play(clip)
 }
 function pause(){
  if(active?.ui){
   if(active.el){active.queue=[];active.el.pause()}
   else stop()
  }
 }
 function clearProgress(clip){
  if(!clip.badge)return;
  clip.badge.remove();clip.badge=null;
  clip.key.removeAttribute('aria-busy');clip.key.setAttribute('aria-label',clip.label)
 }
 function stop(){
  const clip=active;
  if(!clip)return;
  active=null;
  const {token,el,ask,timer,observer,visual,ui}=clip;
  clip.download?.abort();
  clearTimeout(timer);clearTimeout(clip.idle);observer?.disconnect();
  if(el){
   if(el.readyState)ui.pos=el.ended?0:el.currentTime;
   rememberPosition(ui);
   el.onerror=el.ondurationchange=el.onloadedmetadata=el.onplay=el.onpause=el.onplaying=el.ontimeupdate=el.onended=null;
   el.pause();el.removeAttribute('src');el.load();el.remove()
  }
  if(visual){
   clearProgress(clip);if(clip.opened)visual.close()
  }else if(clip.endOnce){
   clip.endOnce();ui.consumed()
  }else if(!clip.claiming){display(ui,null);position(ui)}
  if(token)ask('closeAudio',{id:token});
  if(clip.objectURL)URL.revokeObjectURL(clip.objectURL)
 }
 function current(clip){
  if(active!==clip)return false;
  if(document.hidden||!clip.key.isConnected||clip.ui&&interrupted(clip.key)){stop();return false}
  return true
 }
 async function start(key,params,ask,recover,visual=null,ui=null,queue=[]){
  const cancel=active?.key===key;stop();
  if(cancel||!key.isConnected||document.hidden||ui&&interrupted(key))return;
  const telegram=ui?.telegram||visual?.telegram;
  const progress=node('bdi','','…');
  const clip=active={key,label:key.getAttribute('aria-label'),ask,visual,ui,recover,progress,queue,privatePlay:window.geniePrivacy?.protectedMode()};
  if(ui)display(ui,clip);
  else if(!visual.local){
   key.setAttribute('aria-label',tr('Cancel download','ביטול הורדת מדיה'));key.setAttribute('aria-busy','true');
   const badge=clip.badge=node('span','waProgress');
   badge.append(iconEl('x'),progress);key.append(badge)
  }
  clip.observer=new MutationObserver(()=>current(clip));
  clip.observer.observe(by('history'),{childList:true,subtree:true});
  if(ui)for(const el of [by('room'),glass,stage])clip.observer.observe(el,{attributeFilter:['inert','hidden','data-recording','data-open']});
  // A private voice note never uses its history token for playback. Claim it
  // once on an explicit tap. Leaving the conversation retires the read lease.
  if(ui?.once){
   clip.claiming=true;
   const lease=await ui.claim();
   clip.claiming=false;
   if(!current(clip)){
    lease.end?.();
    // A played receipt may have replaced the row during the claim.
    if(lease.end||lease.error==='played')clip.ui.consumed();
    else display(clip.ui,null);
    return
   }
   if(!lease.src){
    stop();
    if(lease.error==='played')clip.ui.consumed();
    else notice(tr('Voice note unavailable','ההודעה הקולית לא זמינה'));
    return
   }
   clip.endOnce=lease.end;clip.ui.local=lease.src
  }
  if(clip.ui?.local){attach(clip,fail);return}
  // Direct and legacy media share the same viewer owner as streams.
  // Discard a delayed result if another tap or a screen change won.
  function show(src,transfer){
   clip.opened=true;clearProgress(clip);
   visual.open(src,()=>fail(),transfer)
  }
  // The source adapter owns authorization and bytes. Keep just the active
  // transfer here so the usual tap-to-cancel and screen cleanup also apply.
  if(telegram){
   const controller=clip.download=new AbortController();
   const size=telegram.media.size;
   const onProgress=n=>{
    if(active===clip&&n>0&&size>0)progress.textContent=Math.min(99,Math.floor(100*n/size))+'%'
   };
   try{
    const result=await window.chatFeeds.telegramDownload(telegram,{signal:controller.signal,onProgress,
     thumbnail:telegram.media.sourceType==='animated'});
    if(!current(clip))return;
    if(!result?.blob?.size||!window.chatFeeds.telegramEligible(telegram))return fail();
    clip.objectURL=URL.createObjectURL(result.blob);
    if(visual)return show(clip.objectURL,result.blob);
    return attach(clip,fail)
   }catch{return fail()}
  }
  if(visual?.local)return show(visual.local);
  if(visual?.legacy){
   const result=await visual.legacy();
   if(!current(clip))return;
   if(!result)return stop();
   return result.src?show(result.src):fail(result.status)
  }
  const {token}=await ask(visual?'openVisual':'openAudio',params);
  if(!current(clip)){
   if(token)ask('closeAudio',{id:token});
   return
  }
  function fail(status){
   if(!current(clip))return;
   stop();
   if(telegram)notice(tr('Telegram media unavailable. Tap to retry.','המדיה בטלגרם לא זמינה כרגע. אפשר לנסות שוב.'));
   else if(ui?.local)notice(tr('Audio unavailable','השמע לא זמין'));
   else if(visual?.local)notice(tr('Media unavailable','המדיה לא זמינה'));
   else if(status==='expired'){clip.recover();notice('הקישור פג. אפשר לבקש את המדיה מחדש')}
   else notice('לא ניתן לפתוח כעת. אפשר לנסות שוב או לפתוח ב־WhatsApp')
  }
  if(!/^[A-Z2-7]{26,64}$/.test(token))return fail();
  clip.token=token;
  let percent=0;
  async function poll(){
   const meta=await ask('pollAudio',{id:token});
   if(!current(clip))return;
   if(meta.status==='loading'){
    if(meta.size>0&&meta.received>0){
     percent=Math.min(99,Math.max(percent,Math.floor(100*meta.received/meta.size)));
     progress.textContent=percent+'%'
    }
    clip.timer=setTimeout(poll,350);
    return
   }
   if(meta.status!=='ready')return fail(meta.status);
   if(visual&&!clip.opened)show('/genie-audio/'+token,token);
   else if(!visual&&!clip.el)attach(clip,fail);
   if(current(clip))clip.timer=setTimeout(poll,30000)
  }
  await poll()
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
 window.addEventListener('pagehide',stop);
 return {get busy(){return !!active},wave,clock,start,stop,pause,render,privateClip:()=>!!active?.ui?.once,clearAccount(){stop();positions.clear();rate=1},closeViewer(){if(active?.visual&&active.opened)stop()}}
})();
