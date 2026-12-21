// SuperLists operate on the visible Main roster only. A local label never
// grants Lab access, changes a source, or requires inspecting a message.
const superListRules=(()=>{
 const store='genie.inbox.superlists.v1',labels=['kids','senior','beta'];
 const valid=values=>Array.isArray(values)&&values.every(v=>labels.includes(v));
 function read(){
  const value=localStorage.getItem(store);
  let data;
  try{data=JSON.parse(value)}catch{return new Map()}
  return new Map(Array.isArray(data)?data.filter(entry=>Array.isArray(entry)&&typeof entry[0]==='string'&&valid(entry[1])):[])
 }
 let saved;
 function refresh(){
  try{saved=read()}catch{saved=new Map()}
 }
 refresh();
 window.addEventListener('storage',e=>{
  if(e.key!==store&&e.key!==null)return;
  refresh();superLists.refresh?.()
 });

 const routes=t=>t.mainMembers||t.archiveMembers||[t.root||t];
 const agent=t=>t.agent||t.peer||t.providerRoom;
 const group=t=>t.group||t.wa&&t.jid?.endsWith('@g.us');
 // SMS uses device thread IDs. Gmail's thread IDs are bound to its grant.
 // For the other transports an account is required. A Direct pairing has
 // its own ID including the peer key, separate from the WhatsApp route.
 function eligible(t){
  if(!t||t.broadcast||group(t)||t.lab)return false;
  if(t.providerRoom)return !!t.archiveOwner;
  if(t.peer)return !!t.key;
  if(t.agent)return false;
  if(t.wa)return !!(t.archiveOwner&&t.jid);
  if(t.feed)return !!(t.sourceID&&(t.account||t.feed==='sms'||t.feed==='gmail')&&
   (t.feed!=='genie'||t.address&&t.id));
  return !!t.id
 }
 const canAssign=t=>eligible(t)&&routes(t).length>0&&routes(t).every(eligible);
 function labelsFor(t,data){
  if(!data.size||!canAssign(t))return [];
  const assigned=routes(t).map(r=>data.get(inboxMain.key(r)));
  return labels.filter(label=>assigned.some(set=>set?.includes(label)))
 }
 const roles=t=>labelsFor(t,saved);
 function tester(t){
  if(!t.wa&&t.feed!=='genie')return false;
  const link=window.genieProviders?.genie?.lookup?.(t.wa?t.jid:t.sourceID);
  if(!link?.address||link.account!==(t.wa?t.archiveOwner:t.account)||!t.wa&&link.address!==t.address)return false;
  return window.genieLab?.isTester?.(link.account,link.address)===true
 }
 const autoRoles=t=>canAssign(t)&&routes(t).some(tester)?['beta']:[];
 function assign(changes){
  try{
   const next=read();
   for(const [t,values] of changes){
    if(!canAssign(t)||!valid(values))return false;
    // Add only newly chosen labels to the visible routes. Editing a
    // unified chat must not copy its existing labels to newly linked peers.
    const before=labelsFor(t,next);
    for(const route of routes(t)){
     const key=inboxMain.key(route),current=next.get(key)||[];
     const after=labels.filter(v=>values.includes(v)&&(!before.includes(v)||current.includes(v)));
     if(after.length)next.set(key,after);
     else next.delete(key)
    }
   }
   if(next.size)localStorage.setItem(store,JSON.stringify([...next]));
   else localStorage.removeItem(store);
   saved=next;
   return true
  }catch{return false}
 }
 function lists(rows){
  const result=new Map(['family','kids','senior','beta','groups'].map(id=>[id,[]]));
  const providers=new Map(),channels=[],agents=[],unread=[],favorites=[];
  for(const t of rows){
   if(inboxArchive.archived(t))continue;
   const membership=roles(t);
   if(membership.includes('kids')||membership.includes('senior'))result.get('family').push(t);
   if(membership.includes('kids'))result.get('kids').push(t);
   if(membership.includes('senior'))result.get('senior').push(t);
   if(membership.includes('beta')||autoRoles(t).includes('beta'))result.get('beta').push(t);
   if(t.broadcast)channels.push(t);
   else if(group(t)){
    result.get('groups').push(t);
    const p=inboxMain.source(t);
    if(!providers.has(p))providers.set(p,[]);
    providers.get(p).push(t)
   }
   if(agent(t))agents.push(t);
   if(t.unread>0)unread.push(t);
   if(t.fav)favorites.push(t)
  }
  for(const p of inboxMain.ids)if(providers.has(p))result.set('groups:'+p,providers.get(p));
  result.set('channels',channels);result.set('agents',agents);
  result.set('unread',unread);result.set('favorites',favorites);
  return [...result].map(([id,items])=>({id,items}))
 }
 function clear(){saved.clear();try{localStorage.removeItem(store)}catch{}}
 return {canAssign,roles,autoRoles,assign,lists,clear}
})();
