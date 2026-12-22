// The inbox, peer cursors and pending transmissions commit together. Use
// a separate store for each Direct account, including the local-only pilot.
function betaStore(){
 let db;
 return (account,value)=>{
  db??=new Promise((resolve,reject)=>{
   const r=indexedDB.open('genie-beta-v1',1);
   r.onupgradeneeded=()=>r.result.createObjectStore('programs');
   r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
  });
  return db.then(d=>new Promise((resolve,reject)=>{
   const tx=d.transaction('programs',value?'readwrite':'readonly'),store=tx.objectStore('programs');
   const op=value?store.put(value,account):store.get(account);
   tx.oncomplete=()=>resolve(op.result);tx.onabort=()=>reject(tx.error||Error('storage'))
  }))
 }
}

function betaTransport(api,{store,contacts,request,changed,fail,paused}){
 let scope,timer,chain=Promise.resolve();
 const current=a=>a===scope;
 function refresh(delay=240){
  if(!scope?.data||paused())return;
  if(scope.busy){scope.again=true;return}
  clearTimeout(timer);
  timer=setTimeout(()=>pump(scope),delay);timer.unref?.()
 }
 function account(key){
  if(scope?.key===key)return;
  clearTimeout(timer);
  const a=scope={key};changed(true);
  chain=chain.then(async()=>{
   if(!current(a))return;
   a.data=await store(key)||api.fresh();
   if(current(a)){changed();refresh()}
  }).catch(()=>{if(current(a))fail()})
 }
 function commit(fn,a=scope){
  const work=chain.then(async()=>{
   if(!current(a)||!a.data)return false;
   const next=structuredClone(a.data);
   if(fn(next)===false)return false;
   await store(a.key,next);
   if(!current(a))return false;
   a.data=next;changed();return true
  });
  chain=work.catch(()=>{if(current(a))fail()});
  return work.catch(()=>false)
 }
 const linked=key=>contacts().some(p=>p.key===key);
 async function exchange(a,key){
  const valid=()=>current(a)&&!paused()&&linked(key);
  if(!valid())return;
  const after=a.data.cursors[key]||0;
  if(api.user(a.data,key)?.state!=='left'&&api.user(a.data,key)?.state!=='removed'){
   const r=await request(a.key,key,{after});
   if(!valid())return;
   if(r?.reports?.length){
    const read=await commit(s=>{
     if(!valid()||!api.user(s,key)||(s.cursors[key]||0)!==after)return false;
     api.ingest(s,key,r.reports);return s.cursors[key]>after
    },a);
    if(!read)return;
    if(r.reports.length===16){a.again=true;return}
   }
  }
  // Do not let one disconnected peer hold up everyone else. Within a
  // single peer, preserve order across reconnects and lost acknowledgments.
  for(let i=0;i<8&&valid();i++){
   const item=a.data.out.find(o=>o.peer===key);
   if(!item)break;
   const authorized=()=>{
    const pending=a.data.out.find(o=>o.id===item.id);
    return valid()&&pending&&api.allowed(a.data,pending)
   };
   if(!authorized()){
    if(valid()&&['join','invite'].includes(item.k))await commit(s=>{
     const o=s.out.find(v=>v.id===item.id);
     if(!o||api.allowed(s,o))return false;
     s.out=s.out.filter(v=>v!==o)
    },a);
    break
   }
   const r=await request(a.key,key,{text:item.text,id:item.id,current:authorized});
   if(!current(a)||!(r?.ok===true||r?.id===item.id))break;
   if(!await commit(s=>{
    const j=s.out.findIndex(o=>o.id===item.id);
    if(j<0)return false;
    s.out.splice(j,1)
   },a))break;
   if(i===7)a.again=true
  }
 }
 async function pump(a){
  if(!current(a)||!a?.data||a.busy||paused())return;
  const keys=a.data.members.filter(p=>!['removed','left'].includes(p.state)||a.data.out.some(o=>o.peer===p.key)).map(p=>p.key);
  if(!keys.length)return;
  a.busy=true;a.again=false;a.failed=false;
  try{
   let pos=0;
   async function worker(){
    while(pos<keys.length&&current(a)&&!paused()){
     try{await exchange(a,keys[pos++])}catch{if(current(a))a.failed=true}
    }
   }
   await Promise.all(Array.from({length:Math.min(3,keys.length)},worker))
  }finally{
   a.busy=false;
   if(current(a)&&!paused()){
    if(a.again)refresh();
    else if(a.failed||a.data.out.length||['joining','scan'].includes(a.data.role))refresh(30000)
   }
  }
 }
 return {get data(){return scope?.data},account,refresh,pump:()=>pump(scope),settled:()=>chain,
  async change(fn){const a=scope,ok=await commit(fn,a);if(ok&&current(a)&&a.data.out.length)refresh();return !!ok&&current(a)}}
}
