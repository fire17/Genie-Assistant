// Only the host reads the authenticated file. Native controls seek on a
// private same-origin stream, even for media too large for a bridge reply.
window.waPlayback=(()=>{
 let active;
 function stop(){
  const clip=active;
  if(!clip)return;
  active=null;
  const {token,key,el,ask,parts,label,timer,observer,visual,badge}=clip;
  clearTimeout(timer);observer?.disconnect();
  if(el){
   el.onerror=null;el.pause();el.removeAttribute('src');el.load();
   el.replaceWith(key)
  }
  if(visual){badge.remove();if(clip.opened)visual.close()}
  else key.replaceChildren(...parts);
  key.removeAttribute('aria-busy');key.setAttribute('aria-label',label);
  if(token)ask('closeAudio',{id:token})
 }
 function current(clip){
  if(active!==clip)return false;
  if(document.hidden||!(clip.el||clip.key).isConnected){stop();return false}
  return true
 }
 async function start(key,params,ask,recover,visual=null){
  const cancel=active?.key===key;stop();
  if(cancel||!key.isConnected||document.hidden)return;
  const clip=active={key,parts:visual?null:[...key.childNodes],label:key.getAttribute('aria-label'),ask,visual};
  const progress=node('bdi','','…');
  key.setAttribute('aria-label',visual?'ביטול הורדת מדיה':'ביטול הורדת שמע');key.setAttribute('aria-busy','true');
  if(visual){
   const badge=clip.badge=node('span','waProgress');
   badge.append(iconEl('x'),progress);key.append(badge)
  }else key.replaceChildren(node('span','','ביטול'),progress);
  clip.observer=new MutationObserver(()=>current(clip));
  clip.observer.observe(by('history'),{childList:true,subtree:true});
  const {token}=await ask(visual?'openVisual':'openAudio',params);
  if(!current(clip)){
   if(token)ask('closeAudio',{id:token});
   return
  }
  function fail(status){
   if(!current(clip))return;
   stop();
   if(status==='expired'){recover();notice('הקישור פג. אפשר לבקש את המדיה מחדש')}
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
   if(visual&&!clip.opened){
    clip.opened=true;clip.badge.remove();
    key.removeAttribute('aria-busy');key.setAttribute('aria-label',clip.label);
    visual.open('/genie-audio/'+token,()=>fail())
   }else if(!visual&&!clip.el){
    const el=clip.el=node('audio','waMedia');
    el.controls=true;el.setAttribute('controlslist','nodownload noremoteplayback');
    el.setAttribute('aria-label','השמעת הודעה קולית');
    el.onclick=e=>e.stopPropagation();el.onerror=()=>fail();
    key.replaceWith(el);el.src='/genie-audio/'+token;
    el.play().catch(()=>{}) // Manual play remains available where autoplay is restricted.
   }
   clip.timer=setTimeout(poll,30000)
  }
  await poll()
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
 window.addEventListener('pagehide',stop);
 return {start,stop,closeViewer(){if(active?.visual&&active.opened)stop()}}
})();
