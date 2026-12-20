// The list and header share downloads. Never retain a session's portraits
// outside this page, and never resolve a URL supplied by a Telegram peer.
window.telegramPortrait=(()=>{
 const visible=new Map(),cache=new Map(),jobs=new Map();
 let rows=new WeakMap(),scheduled=false;
 const observer=new IntersectionObserver(entries=>{
  for(const {target:a,isIntersecting} of entries){
   const row=rows.get(a);
   if(!row||!a.isConnected){release(a);continue}
   if(!isIntersecting){visible.delete(a);continue}
   visible.set(a,row)
  }
  schedule()
 });
 function release(a){visible.delete(a);observer.unobserve(a)}
 function paint(a,row,source){
  const img=new Image(),upgrade=source instanceof Blob;
  img.alt='';img.className='tgFace';img.decoding='async';
  img.src=upgrade?URL.createObjectURL(source):source;
  img.decode().then(()=>{
   if(rows.get(a)!==row||!a.isConnected||!upgrade&&row.done)return;
   const old=a.querySelector('img.tgFace');
   if(upgrade)row.done=true;
   a.append(img);
   if(old&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    img.animate([{opacity:0},{opacity:1}],{duration:420}).finished.then(()=>old.remove(),()=>old.remove())
   }else old?.remove()
  }).catch(()=>{}).finally(()=>{if(upgrade)URL.revokeObjectURL(img.src)})
 }
 function schedule(){
  if(scheduled)return;
  scheduled=true;
  if(window.requestIdleCallback)requestIdleCallback(pump,{timeout:300});else setTimeout(pump,80)
 }
 async function fetchOne(row){
  const {key,t}=row,controller=new AbortController();
  jobs.set(key,controller);
  let blob;
  try{
   const result=await window.chatFeeds.telegramAvatar(t,controller.signal);
   const b=result?.blob;
   if(b instanceof Blob&&b.type==='image/jpeg'&&b.size&&b.size<=65536)blob=b
  }catch{}
  if(jobs.get(key)!==controller)return;
  jobs.delete(key);
  if(!controller.signal.aborted){
   cache.set(key,{blob,expires:Date.now()+45000});
   if(cache.size>48)cache.delete(cache.keys().next().value)
  }
  schedule()
 }
 function pump(){
  scheduled=false;
  const pending=new Map();
  for(const [a,row] of visible){
   if(!a.isConnected){release(a);continue}
   if(document.hidden)continue;
   const hit=cache.get(row.key);
   if(hit&&(hit.blob||hit.expires>Date.now())){
    cache.delete(row.key);cache.set(row.key,hit);
    if(hit.blob)paint(a,row,hit.blob);
    release(a);continue
   }
   pending.set(row.key,row)
  }
  for(const [key,controller] of jobs)if(!pending.has(key))controller.abort();
  for(const row of [...pending.values()].sort((a,b)=>a.defer-b.defer)){
   if(jobs.size>=2)break;
   if(!jobs.has(row.key))fetchOne(row)
  }
 }
 function portrait(t,a,deferDetail=false){
  const {rev,preview}=t.portrait||{};
  if(!/^-?[1-9]\d{0,19}$/.test(rev)||!/^tg\.[1-9]\d*\.-?\d+$/.test(t.sourceID)||
     t.sourceID.split('.')[1]!==String(t.account))return;
  // Snapshot identity only. A recycled header must not retarget an older
  // queued download or keep an entire conversation alive.
  const source={sourceID:t.sourceID,account:t.account,portrait:{rev}};
  const row={key:t.sourceID+':'+rev,t:source,defer:Number(deferDetail)};
  rows.set(a,row);
  if(typeof preview==='string'&&/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]{1,11000}$/.test(preview))paint(a,row,preview);
  observer.observe(a)
 }
 portrait.clear=()=>{
  observer.disconnect();rows=new WeakMap();visible.clear();cache.clear();
  for(const controller of jobs.values())controller.abort();
  jobs.clear();document.querySelectorAll('img.tgFace').forEach(img=>img.remove())
 };
 document.addEventListener('visibilitychange',schedule);
 window.addEventListener('pagehide',e=>{if(!e.persisted)portrait.clear()});
 return portrait
})();
