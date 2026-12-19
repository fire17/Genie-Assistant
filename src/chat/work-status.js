// Join a local message to a phone task without copying chat content into
// the index. The only input is the signed-in account and two stable IDs.
const workStatus=(()=>{
 let account='',frame=0;
 const cache=new Map(),pending=new Set(),encoder=new TextEncoder();
 let digests=new WeakMap();
 function source(jid,id){
  if(!account||!jid||!id||!window.crypto?.subtle)return Promise.resolve(null);
  const data=JSON.stringify([account,jid,id]);
  let key=cache.get(data);
  if(!key){
   key=crypto.subtle.digest('SHA-256',encoder.encode(data)).then(bytes=>
    Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join(''));
   if(cache.size>=512)cache.delete(cache.keys().next().value);
   cache.set(data,key)
  }
  return key
 }
 const label=status=>({
  pending:inboxLabel('טיוטה','Draft'),running:inboxLabel('בעבודה','Working'),
  ready:inboxLabel('מוכן','Ready'),error:inboxLabel('דורש בדיקה','Check task')
 })[status];
 const owner=k=>k==='chatgpt'?'ChatGPT':'Codex';
 function matches(row,p,scope){
  return !!scope&&account===scope&&live&&active?.wa&&active.jid===p.jid&&row.chatPost===p&&
   stream.contains(row)&&window.chatSelection.workAllowed(p)
 }
 function open(row,p,scope,key){
  if(document.hidden||!matches(row,p,scope))return;
  const runs=window.agentPeer.workRuns(key);
  const resume=run=>{
   if(document.hidden||!matches(row,p,scope))return;
   if(!window.agentPeer.resumeWork(key,run.room,returnToThread(attempt,p.jid,scope)))
    notice(inboxLabel('המשימה לא זמינה כעת','Task is no longer available'))
  };
  if(runs.length===1)resume(runs[0]);
  else if(runs.length)popMenu(row.querySelector('.workBadge'),runs.map((run,i)=>[
   'agents',(i+1)+'. '+owner(run.provider)+' · '+label(run.status)+' · '+displayTime(run.at),()=>resume(run)
  ]))
 }
 function paint(row,p,scope,key){
  if(!matches(row,p,scope))return;
  const runs=key?window.agentPeer?.workRuns?.(key):null;
  let button=row.querySelector(':scope > .workBadge');
  if(!runs?.length){button?.remove();return}
  if(!button){
   button=btn('','workBadge',e=>{e.stopPropagation();open(row,p,scope,key)});
   button.append(iconEl('agents'),node('bdi'));
   row.append(button)
  }
  const first=runs[0],status=first.status,extra=runs.length>1?' +'+(runs.length-1):'';
  button.dataset.status=status;
  button.lastChild.textContent=label(status)+extra;
  button.setAttribute('aria-label',inboxLabel('פתיחת עבודה עם סוכן','Open agent work')+' · '+owner(first.provider)+' · '+label(status)+extra)
 }
 async function flush(){
  frame=0;
  const scope=account,jobs=[];
  for(const row of pending){
   pending.delete(row);
   const p=row.chatPost;
   if(p&&matches(row,p,scope)){
    if(!digests.has(p))digests.set(p,source(p.jid,p.id));
    jobs.push({row,p,key:digests.get(p)})
   }
   if(jobs.length===24)break
  }
  if(pending.size)frame=requestAnimationFrame(flush);
  if(!jobs.length)return;
  const keys=await Promise.all(jobs.map(job=>job.key)).catch(()=>null);
  if(!keys||account!==scope)return;
  const pinned=stream.scrollHeight-stream.scrollTop-stream.clientHeight<8;
  jobs.forEach(({row,p},i)=>paint(row,p,scope,keys[i]));
  if(pinned)stream.scrollTop=stream.scrollHeight
 }
 function decorate(row){
  if(!account||!window.agentPeer?.workRuns?.()||!window.chatSelection.workAllowed(row.chatPost))return;
  pending.add(row);
  if(!frame)frame=requestAnimationFrame(flush)
 }
 function refresh(){
  if(!active?.wa)return;
  if(!account||!window.agentPeer?.workRuns?.()){
   stream.querySelectorAll('.workBadge').forEach(button=>button.remove());return
  }
  for(const row of stream.querySelectorAll('.post[data-wa-id]'))decorate(row)
 }
 function bind(id){
  const next=typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)?id:'';
  if(account===next)return;
  account=next;cache.clear();pending.clear();digests=new WeakMap();
  stream.querySelectorAll('.workBadge').forEach(button=>button.remove());
  if(account)refresh()
 }
 window.addEventListener('genie-work-changed',refresh);
 return {source,decorate,bind,get account(){return account}}
})();
