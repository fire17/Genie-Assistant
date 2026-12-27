// Called from the foreground Android document only after both devices opted in.
// This adapter has no method for granting access, networking or reading chats.
window.genieMacSettings=(()=>{
 const checkpoint='genie.mac.sources.v1';
 const allowed=['whatsapp','sms','telegram','github','instagram','messenger','gmail','genie','agents'];
 const ready=()=>!document.hidden&&!active&&mode==='inbox'&&!window.geniePrivacy?.incognito()&&window.chatFeeds;
 const flag=x=>x?'1':'0';
 const validOrder=order=>order.length===allowed.length&&allowed.every(x=>order.includes(x));
 function values(){
  const order=[...inboxMain.ids];
  if(!validOrder(order))return;
  const data={order:order.join(','),unified:flag(window.chatFeeds.unified),'dot.main':flag(inboxMain.indicator('main'))};
  for(const id of order){
   data['main.'+id]=flag(inboxMain.enabled(id));
   data['dot.'+id]=flag(inboxMain.indicator(id))
  }
  return data
 }
 // Only local archive and Main decisions for the two connected service
 // accounts. No contact book, titles, drafts, send routes or message content.
 const archiveKey='genie.inbox.archive.v1',sourcesKey='genie.inbox.sources.v1';
 const rowPattern=/^row:(archive|main):(?:(wa):([0-9a-f]{64}):([0-9]{1,24}(?:-[0-9]{1,20})?@(?:lid|s\.whatsapp\.net|g\.us))|(telegram):([1-9][0-9]{0,18}):(tg\.([1-9][0-9]{0,18})\.-?[0-9]{1,20}))$/;
 function row(key){
  const m=rowPattern.exec(key);
  if(!m||m[6]!==m[8])return;
  const id=m[2]||m[5],owner=m[3]||m[6];
  if(owner!==(id==='wa'?window.waChat?.archiveOwner:window.chatFeeds.telegramOwner))return;
  return [m[1],JSON.stringify([id,owner,m[4]||m[7]])]
 }
 function localRows(){
  const data={};
  for(const [kind,entries] of [['main',localRead(sourcesKey,null)?.rows],['archive',localRead(archiveKey,null)]]){
   if(!Array.isArray(entries))continue;
   for(const item of entries){
    if(!Array.isArray(item)||typeof item[1]!=='boolean')continue;
    try{
     const tuple=JSON.parse(item[0]);
     if(!Array.isArray(tuple)||tuple.length!==3)continue;
     const key='row:'+kind+':'+tuple.join(':');
     if(row(key)?.[1]===item[0])data[key]=flag(item[1])
    }catch{}
   }
  }
  return data
 }
 function applyRows(fields,sent){
  const now=localRows(),sources=localRead(sourcesKey,{});
  const archive=new Map(localRead(archiveKey,[])),main=new Map(sources.rows||[]);
  let a=false,b=false;
  for(const [key,v] of Object.entries(fields)){
   const target=row(key);
   if(!target)continue;
   const [kind,id]=target;
   if(!['0','1','-'].includes(v))throw Error();
   if((now[key]??'-')!==(sent[key]??'-')||(now[key]??'-')===v)continue;
   const store=kind==='archive'?archive:main;
   if(v==='-')store.delete(id);else store.set(id,v==='1');
   if(kind==='archive')a=true;else b=true
  }
  if(a)localStorage.setItem(archiveKey,JSON.stringify([...archive]));
  if(b)localStorage.setItem(sourcesKey,JSON.stringify({...sources,rows:[...main]}));
  if(a)window.dispatchEvent(new StorageEvent('storage',{key:archiveKey}));
  if(b)window.dispatchEvent(new StorageEvent('storage',{key:sourcesKey}))
 }
 function owners(){
  const wa=window.waChat?.archiveOwner,tg=window.chatFeeds.telegramOwner;
  return [/^[a-f0-9]{64}$/.test(wa)?wa:'',/^[1-9][0-9]{0,18}$/.test(tg)?tg:''].join('|')
 }
 let current='',sharing=false,accounts='';
 function request(scope,organize=false){
  if(!ready()||typeof scope!=='string'||!/^[0-9a-f-]{36}$/.test(scope))return null;
  current=scope;sharing=organize===true;accounts=sharing?owners():'';
  const sent=values(),saved=localRead(checkpoint,null);
  if(!sent)return null;
  const prior=saved?.scope===scope&&(saved.accounts||'')===accounts&&!!saved.organize===sharing&&Number.isSafeInteger(saved.revision)&&saved.revision>0?saved:null;
  if(sharing){
   Object.assign(sent,localRows());
   for(const k of Object.keys(prior?.fields||{}))if(row(k)&&!Object.hasOwn(sent,k))sent[k]='-'
  }
  const set=Object.fromEntries(Object.entries(sent).filter(([k,v])=>prior?.fields?.[k]!==v));
  return {base:prior?.revision||0,set,sent,...(sharing?{owners:accounts}:{})}
 }
 function apply(encoded){
  if(!ready())return false;
  try{
   const {scope,fields,revision,sent,conflicts}=JSON.parse(atob(encoded));
   if(sharing&&accounts!==owners())return false;
   const now=values(),prior=localRead(checkpoint,null);
   if(!current||scope!==current||!Number.isSafeInteger(revision)||revision<1||
      (prior?.scope===scope&&prior.revision>revision)||!now)return false;
   // A local change made while a reply was in flight stays dirty for the next round.
   const next={...now};
   for(const key in now){
    if(!Object.hasOwn(fields,key)||!Object.hasOwn(sent,key))return false;
    const v=fields[key];
    if(key==='order'?typeof v!=='string'||!validOrder(v.split(',')):v!=='0'&&v!=='1')return false;
    if(now[key]===sent[key])next[key]=v
   }
   if(Object.keys(now).some(k=>next[k]!==now[k])){
    if(!inboxMain.applyMac(next))return false;
    if(next.unified!==now.unified)window.chatFeeds.setUnified(next.unified==='1');
    makeList();window.sourceStrip?.render()
   }
   const approved=Object.fromEntries(Object.keys(now).map(k=>[k,fields[k]]));
   if(sharing){
    applyRows(fields,sent);
    for(const [k,v] of Object.entries(fields))if(row(k))approved[k]=v
   }
   localStorage.setItem(checkpoint,JSON.stringify({scope,accounts,organize:sharing,fields:approved,revision}));
   if(conflicts)notice(inboxLabel('שינוי מקביל נשמר במק. אפשר לערוך שוב כאן.','A Mac edit overlapped. You can change it again here.'));
   return true
  }catch{return false}
 }
 return Object.freeze({request,apply})
})();
