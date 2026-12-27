// Project the inbox before deriving previews, search terms or unread totals.
// These preferences never change pairing, notification or delivery settings.
const inboxMain=window.inboxSources=(()=>{
 const store='genie.inbox.sources.v1',l=inboxLabel;
 const ids=['whatsapp','sms','telegram','instagram','messenger','gmail','genie','agents'];
 ids.splice(ids.indexOf('telegram')+1,0,'github');
 const source=t=>t.wa?'whatsapp':t.agent?'agents':t.feed||'whatsapp';
 const key=t=>t.feed==='genie'?t.id:inboxArchive.key(t);
 const defaultOn=p=>p!=='sms'&&p!=='telegram';
 const read=()=>{
  const v=localRead(store,null),defaults={};
  for(const id of ids)if(typeof v?.defaults?.[id]==='boolean')defaults[id]=v.defaults[id];
  const entries=Array.isArray(v?.rows)?v.rows.filter(x=>Array.isArray(x)&&typeof x[0]==='string'&&typeof x[1]==='boolean'):[];
  // Earlier versions have no order. Ignore obsolete IDs and append new channels.
  const known=Array.isArray(v?.order)?v.order.filter(id=>ids.includes(id)):[];
  const order=Object.freeze([...new Set([...known,...ids])]);
  // Opt in by source. A newly connected channel never inherits a dot.
  const indicators=Array.isArray(v?.indicators)?['main',...ids].filter(id=>v.indicators.includes(id)):[];
  return {defaults,rows:new Map(entries),order,indicators}
 };
 let settings=read(),session=new Map(),current='main',totals={},hasArchive=false;
 let deliberate=false,firstStandalone=false;
 const enabled=id=>settings.defaults[id]??defaultOn(id);
 const override=t=>(inboxArchive.transient(t)?session:settings.rows).get(key(t));
 const visible=t=>override(t)??enabled(source(t));
 function save(next,temp=session){
  try{localStorage.setItem(store,JSON.stringify({...next,rows:[...next.rows]}))}
  catch{notice(l('לא ניתן לשמור במכשיר','Couldn’t save on this device'));return false}
  settings=next;session=temp;return true
 }
 function moveSource(id,to){
  const next=read(),order=[...next.order],from=order.indexOf(id);
  if(from<0||!Number.isInteger(to)||to<0||to>=order.length||from===to)return false;
  order.splice(from,1);order.splice(to,0,id);
  next.order=Object.freeze(order);
  if(!save(next))return false;
  window.sourceStrip?.render();
  return true
 }
 const indicator=id=>settings.indicators.includes(id);
 function setIndicator(id,on){
  if(typeof on!=='boolean'||(id!=='main'&&!ids.includes(id)&&id!=='all'))return false;
  const next=read();
  const selected=new Set(next.indicators);
  for(const key of id==='all'?['main',...ids]:[id]){
   if(on)selected.add(key);else selected.delete(key)
  }
  next.indicators=[...selected];
  if(!save(next))return false;
  window.sourceStrip?.render();
  return true
 }
 function setDefault(p,on){
  if(!ids.includes(p)||typeof on!=='boolean')return false;
  const next=read();next.defaults[p]=on;
  return save(next)
 }
 function setRows(items,flag){
  if(!items.length||!(flag===undefined||typeof flag==='boolean'))return false;
  const next=read(),temp=new Map(session);
  for(const item of items){
   const target=inboxArchive.transient(item)?temp:next.rows,id=key(item);
   if(flag===undefined)target.delete(id);else target.set(id,flag)
  }
  return save(next,temp)
 }
 function select(p){
  if(p!=='main'&&!ids.includes(p)||active||mode!=='inbox')return;
  deliberate=true;
  hideMenu();if(!chatInfo.hidden)closeChatInfo();
  current=p;kindViews={};
  // The source is a temporary lens. Keep the user's saved audience for Main.
  if(p==='agents')chatKind='agents';
  else if(p==='main')chatKind=preferredKind||'both';
  else if(chatKind==='agents')chatKind='both';
  setMode('inbox');inboxRail.scrollLeft=0;
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
   chatRows.animate?.([{opacity:.52,transform:'translateY(3px)'},{opacity:1,transform:'none'}],{duration:165,easing:'ease-out'})
 }
 function standalone(p){
  if(deliberate||firstStandalone||window.waChat?.live||active||mode!=='inbox'||!window.chatFeeds?.standalone)return;
  if(p!=='telegram'&&p!=='sms'||enabled(p)||search.value.trim())return;
  if(p==='sms'&&window.genieProviders?.telegram?.paired?.())return;
  // Demo agents can be rendered before the first real provider finishes
  // loading. They must not hide a standalone account's first inbox.
  if(![...chatRows.querySelectorAll('[data-contact]')].some(row=>{
   const t=row.chatPerson;
   return t&&(t.wa||t.feed||t.peer)
  })){
   firstStandalone=true;current=p;
   if(chatKind==='agents')chatKind='both'
  }
 }
 function provider(t){return t.providerKey||t.harness||''}
 function extraFilters(rows){
  if(mode!=='inbox')return [];
  if(current==='telegram')return [['channels',l('ערוצים','Channels')],['private',l('פרטי','Private')]];
  if(current!=='agents'&&chatKind!=='agents')return [];
  const found=new Map();
  for(const t of rows){
   const id=provider(t);
   if(t.agent&&id&&!found.has(id))found.set(id,t.providerName||id)
  }
  return [...found].map(([k,v])=>['provider:'+k,v])
 }
 function syncFilters(rows){
  const extras=extraFilters(rows),signature=JSON.stringify(extras);
  const rail=by('inbox').querySelector('.filters');
  if(rail.sourceSignature!==signature||rail.querySelectorAll('.sourceFilter').length!==extras.length){
   rail.querySelectorAll('.sourceFilter').forEach(b=>b.remove());
   const after=rail.querySelector('[data-filter=all]');
   let anchor=after;
   for(const [id,name] of extras){
    const b=btn(name,'sourceFilter',()=>pickInboxFilter(b));b.dataset.filter=id;
    b.setAttribute('aria-pressed',filter===id);anchor.after(b);anchor=b
   }
   rail.sourceSignature=signature
  }
  if((filter==='channels'||filter==='private'||filter.startsWith('provider:'))&&!extras.some(x=>x[0]===filter)){
   filter='all';rail.querySelector('[data-filter=all]').setAttribute('aria-pressed',true)
  }
 }
 function matches(t,f){
  if(f==='channels')return t.feed==='telegram'&&t.broadcast;
  if(f==='private')return t.feed==='telegram'&&!t.group&&!t.broadcast;
  if(f.startsWith('provider:'))return !!t.agent&&provider(t)===f.slice(9);
  return false
 }
 const composeSource=()=>mode==='new'&&current!=='main'?current:null;
 const allows=id=>mode==='archive'||(current==='main'?(mode==='new'||enabled(id)):current===id);
 function lens(all=false){
  const p=all?'all':mode==='new'?composeSource()||'all':mode==='archive'?'archive':current;
  const count={},archived=new Map();
  if(!all)hasArchive=false;
  function includes(t,owner){
   if(p==='all')return true;
   // New chat can reach archived recipients, but only on the chosen service.
   if(mode==='new')return source(t)===p;
   if(!archived.has(t)){
    const hidden=inboxArchive.archived(t.feed==='genie'?owner:t);
    archived.set(t,hidden);
    if(!all&&hidden&&inAudience(t))hasArchive=true;
    if(!hidden){
     const id=source(t),n=Number(t.unread)||0;
     count[id]=(count[id]||0)+n;
     if(visible(t))count.main=(count.main||0)+n
    }
   }
   if(p==='archive')return archived.get(t);
   return !archived.get(t)&&(p==='main'?visible(t):source(t)===p)
  }
  return {p,includes,finish(){if(!all&&mode==='inbox')totals=count}}
 }
 function reset(){session.clear();firstStandalone=false;deliberate=false;current='main';totals={}}
 window.addEventListener('storage',e=>{
  if(e.key!==store&&e.key!==null)return;
  settings=read();
  if(!active)makeList();
  window.chatFeeds?.refreshSources?.()
 });
 function applyMac(data){
  const next=read();
  for(const id of ids)next.defaults[id]=data['main.'+id]==='1';
  next.indicators=['main',...ids].filter(id=>data['dot.'+id]==='1');
  next.order=Object.freeze(data.order.split(','));
  return save(next)
 }
 return {applyMac,get ids(){return settings.order},moveSource,key,source,enabled,indicator,setIndicator,override,visible,setRows,setDefault,select,standalone,lens,syncFilters,matches,reset,
  get active(){return current},get anyArchived(){return hasArchive},counts:()=>totals,
  get composeSource(){return composeSource()},
  searchesWhatsApp:()=>allows('whatsapp'),allows,
  clearTemporary:()=>session.clear()}
})();
