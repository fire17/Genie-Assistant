// Source keys are opaque, account-scoped digests from the source surface.
// Drafts live only as long as their existing room draft. Native storage owns
// accepted links and filters them by the original provider account on refresh.
function createWorkLinks(){
 const drafts=new Map(),stored=new Map(),bySource=new Map();
 const valid=keys=>Array.isArray(keys)&&keys.length<=256&&keys.every(key=>typeof key==='string'&&/^[a-f0-9]{64}$/.test(key));
 let queued=false;
 function changed(){
  if(queued)return;
  queued=true;queueMicrotask(()=>{queued=false;window.dispatchEvent(new Event('genie-work-changed'))})
 }
 function index(){
  bySource.clear();
  for(const table of [drafts,stored])for(const row of table.values())for(const key of row.sources){
   if(!bySource.has(key))bySource.set(key,[]);
   bySource.get(key).push(row)
  }
  changed()
 }
 function runs(key){
  if(!arguments.length)return bySource.size>0;
  return (bySource.get(key)||[]).map(({room,provider,status,at})=>({room,provider,status,at})).sort((a,b)=>b.at-a.at)
 }
 function draft(room,provider,sources){
  if(!sources.length)return;
  drafts.set(room,{room,provider,sources:[...new Set(sources)],at:Date.now(),status:'pending'});
  index()
 }
 function params(room,k){
  const row=drafts.get(room);
  return row?.provider===k&&!row.accepted?{workSources:row.sources}:{}
 }
 function outcome(room,k,accepted){
  const row=drafts.get(room);
  if(row?.provider!==k)return;
  row.status=accepted?'running':'error';row.accepted=accepted;row.at=Date.now();changed()
 }
 function forget(room,all=false){
  const removed=all&&stored.delete(room);
  if((all||!drafts.get(room)?.accepted)&&drafts.delete(room)||removed)index()
 }
 function clear(){
  if(!bySource.size)return;
  stored.clear();drafts.clear();index()
 }
 function known(){
  return stored.size?{workKnown:[...stored.keys()]}:{}
 }
 function sync(links,rooms){
  if(!Array.isArray(links))return;
  const seen=new Set(),roomIds=new Set(rooms.map(r=>r.id));
  let dirty=false;
  for(const row of links.slice(0,256)){
   if(!roomIds.has(row?.room)||!['chatgpt','codex'].includes(row.provider)||!Number.isSafeInteger(row.at))continue;
   const {room,provider,at}=row,old=stored.get(room);
   const sources=row.sources??(old?.provider===provider?old.sources:null);
   if(!sources?.length||sources!==old?.sources&&!valid(sources))continue;
   const status=row.status==='pending'?'running':row.status==='done'?'ready':'error';
   seen.add(room);drafts.delete(room);
   if(old&&old.provider===provider&&old.status===status&&old.at===at&&sources===old.sources)continue;
   stored.set(room,{room,provider,at,status,sources});dirty=true
  }
  for(const room of stored.keys())if(!seen.has(room)){stored.delete(room);dirty=true}
  for(const [room,row] of drafts)if(row.accepted&&roomIds.has(room)){drafts.delete(room);dirty=true}
  if(dirty)index()
 }
 return {valid,runs,draft,params,outcome,forget,clear,known,sync}
}
