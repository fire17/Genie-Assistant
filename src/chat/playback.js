// Only the host reads the authenticated file. Native controls seek on a
// private same-origin stream, even for notes too large for a bridge reply.
window.waPlayback=(()=>{
 let active;
 function stop(){
  const clip=active;
  if(!clip)return;
  active=null;
  const {token,key,el,ask,parts,label,timer,observer}=clip;
  clearTimeout(timer);observer?.disconnect();
  if(el){
   el.onerror=null;el.pause();el.removeAttribute('src');el.load();
   el.replaceWith(key)
  }
  key.replaceChildren(...parts);key.removeAttribute('aria-busy');key.setAttribute('aria-label',label);
  if(token)ask('closeAudio',{id:token})
 }
 function current(clip){
  if(active!==clip)return false;
  if(document.hidden||!(clip.el||clip.key).isConnected){stop();return false}
  return true
 }
 async function start(key,params,ask,recover){
  const cancel=active?.key===key;stop();
  if(cancel||!key.isConnected||document.hidden)return;
  const clip=active={key,parts:[...key.childNodes],label:key.getAttribute('aria-label'),ask};
  const progress=node('bdi','','…');
  key.setAttribute('aria-label','ביטול הורדת שמע');key.setAttribute('aria-busy','true');
  key.replaceChildren(node('span','','ביטול'),progress);
  clip.observer=new MutationObserver(()=>current(clip));
  clip.observer.observe(by('history'),{childList:true,subtree:true});
  const {token}=await ask('openAudio',params);
  if(!current(clip)){
   if(token)ask('closeAudio',{id:token});
   return
  }
  function fail(status){
   if(!current(clip))return;
   stop();
   if(status==='expired'){recover();notice('הקישור פג. אפשר לבקש את המדיה מחדש')}
   else notice('לא ניתן לנגן כעת. אפשר לנסות שוב או לפתוח ב־WhatsApp')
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
   if(!clip.el){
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
 return {start,stop}
})();
