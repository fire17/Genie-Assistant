// Keep one local timeline per dictated draft, even when the mic is closed
// between revisions. An ordinary typed chat without a voice turn has no trace.
const composeTrace=(()=>{
 const queueKey='genie.compose.pending.v1';
 let queue=[],posting=false,warned=false;
 try{queue=JSON.parse(sessionStorage.getItem(queueKey)||'[]');if(!Array.isArray(queue))queue=[]}catch{}
 const persist=()=>{try{sessionStorage.setItem(queueKey,JSON.stringify(queue))}catch{warn()}};
 function warn(){if(!warned){warned=true;phoneToast('חלק משלבי הכתיבה עדיין לא נשמרו במחשב')}}
 async function drain(){
  if(posting||!queue.length)return;
  posting=true;
  try{
   while(queue.length){
    const body=JSON.stringify(queue[0]);
    const r=await fetch('/compose/event',{method:'POST',headers:{'Content-Type':'application/json','X-Compose':'1'},body,keepalive:new Blob([body]).size<60000});
    if(!r.ok&&r.status!==410&&r.status!==409)throw Error();
    if(r.status===409)warn();
    queue.shift();persist()
   }
  }catch{warn();setTimeout(drain,5000)}
  finally{posting=false}
 }
 const timers=new WeakMap();
 function append(t,kind,after,extra={}){
  const link=t.compose;
  if(!link)return;
  const before=link.last;
  queue.push({id:link.id,n:++link.n,at:Date.now(),kind,before,after,...extra});
  link.last=after;
  persist();drain()
 }
 function flush(t,now){
  if(!t?.compose)return;
  clearTimeout(timers.get(t));timers.delete(t);
  if(t.compose.last!==now)append(t,'manual',now)
 }
 function manual(t){
  if(!t?.compose)return;
  clearTimeout(timers.get(t));
  timers.set(t,setTimeout(()=>{flush(t,t.draft||'');saveChat()},650));
 }
 // Store a bounded sequence of actual UI preview states. Omit the body
 // of the chat, recipient, surrounding screen, and future revisions.
 function preview(job,done){
  if(!geniePrefs.streaming()||dictate?.streamUnavailable||!job.caption)return;
  const frames=job.frames??=[],ms=Math.max(0,Math.round(performance.now()-job.began));
  const parts=previewParts(job.caption),raw=JSON.stringify(parts);
  if(raw.length>1700||parts.length>32)return;
  if(frames.length&&ms-frames.at(-1).ms<80&&!done&&frames.at(-1).parts.at(-1)?.kind===parts.at(-1)?.kind)return;
  if(frames.length===12)frames.splice(1,1);
  frames.push({ms,parts})
 }
 function voice(t,job,m,status,after,question){
  const s=call;
  if(!s?.archive||s.archiveError)return;
  if(!t.compose)t.compose={id:crypto.randomUUID(),n:0,last:job.draft};
  // If the very first turn races a keystroke, the voice event itself
  // records the conflict. Never queue a manual event before the first turn.
  if(t.compose.n)flush(t,status==='manual'?after:job.draft);
  const live=geniePrefs.streaming()&&!dictate.streamUnavailable;
  const caption=job.caption||'';
  const reading=dictate?.reading;
  append(t,'voice',after,{session:dictate.key,archive:s.archive,item:job.item,
   model:s.model,sourceHash:s.composeBuild,spoken:caption,selection:job.selection,action:m.action,status,question,
   ...(question&&m.options?.length?{options:m.options}:{}),
   read:reading?.text||'',wasReading:job.wasReading,scope:m.scope||'',streaming:live,
   frames:live?(job.frames||[]):[],preview:live?previewParts(caption).slice(0,100):[],
   language:dictate.language,latency:Math.round(performance.now()-job.started)});
  job.setCaptureStep?.({id:t.compose.id,n:t.compose.n});
  saveChat()
 }
 function travel(t,before,after,kind){
  if(!t?.compose)return;
  flush(t,before);append(t,kind,after);saveChat()
 }
 function sent(t,text){
  if(!t?.compose)return;
  flush(t,draft.value);
  append(t,'sent',text);
  delete t.compose
 }
 window.addEventListener('pagehide',()=>{if(active?.compose){flush(active,draft.value);saveChat()}});
 window.addEventListener('online',drain);
 if(queue.length)queueMicrotask(drain);
 return {preview,voice,manual,sent,travel,flush}
})();
