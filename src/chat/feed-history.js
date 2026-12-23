// Keep only the recent provider projection. The mounted room owns its DOM,
// draft, optimistic posts, pagination and read boundary. None are replayed.
function createFeedHistory(){
 const hot=new Map(),maxSize=160*1024,lifetime=24*60*60*1000;
 const now=()=>Date.now();
 const identity=t=>JSON.stringify([t.feed,t.account,t.id,t.identityPhone,t.canSend,!!t.group,!!t.broadcast,
  window.waChat?.archiveOwner,stage.dir]);
 const privateVisit=()=>!!window.geniePrivacy?.incognito();
 function remember(id,t,value,at){
  hot.delete(id);
  hot.set(id,{value,at,feed:t.feed,jid:t.sourceID});
  if(hot.size>32)hot.delete(hot.keys().next().value)
 }
 // SMS, peer and mail data remain in their own stores. Telegram's SDK
 // is memory-only. Use a bounded, sealed local copy for direct sessions.
 // The key is non-extractable. No cleartext contact or message keys.
 const durable=t=>t.feed==='telegram'&&t.telegramMedia&&!!t.account&&
  String(t.sourceID).startsWith('tg.'+t.account+'.')&&!!globalThis.crypto?.subtle;
 const encoder=new TextEncoder();
 let queue=Promise.resolve(),epoch=0;
 function run(work){
  // Serialize invalidations with writes. A logout must win over an earlier seal.
  queue=queue.then(work).catch(()=>{})
 }
 async function bucket(mode,work){
  const db=await new Promise((resolve,reject)=>{
   const r=indexedDB.open('genie-recent-telegram-v1',1);
   r.onupgradeneeded=()=>r.result.createObjectStore('recent').createIndex('at','at');
   r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
  });
  try{
   return await new Promise((resolve,reject)=>{
    const tx=db.transaction('recent',mode),req=work(tx.objectStore('recent'));
    tx.oncomplete=()=>resolve(req?.result);tx.onabort=()=>reject(tx.error)
   })
  }finally{db.close()}
 }
 const slot=jid=>crypto.subtle.digest('SHA-256',encoder.encode(jid));
 function seal(id,jid,value,at){
  run(async()=>{
   const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(id)},key,encoder.encode(value));
   const hash=await slot(jid);
   await bucket('readwrite',s=>{
    s.put({at,key,iv,data},hash);
    const scan=s.index('at').openKeyCursor(null,'prev');
    let count=0;
    scan.onsuccess=()=>{
     const row=scan.result;
     if(!row)return;
     if(++count>32||row.key<now()-lifetime)s.delete(row.primaryKey);
     row.continue()
    }
   })
  })
 }
 function restore(t,paint){
  const id=identity(t),entry=hot.get(id);
  if(entry){
   hot.delete(id);
   if(now()-entry.at<=lifetime){
    hot.set(id,entry);paint(JSON.parse(entry.value));return
   }
  }
  if(!durable(t))return;
  const version=epoch,jid=t.sourceID;
  run(async()=>{
   const hash=await slot(jid);
   const row=await bucket('readonly',s=>s.get(hash));
   if(!row||version!==epoch||hot.has(id))return;
   if(now()-row.at>lifetime){await bucket('readwrite',s=>s.delete(hash));return}
   const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:encoder.encode(id)},row.key,row.data);
   if(version!==epoch||hot.has(id)||id!==identity(t))return;
   const value=new TextDecoder().decode(bytes),items=JSON.parse(value);
   if(paint(items)&&!privateVisit())remember(id,t,value,row.at)
  })
 }
 function forget(feed,jid){
  for(const [id,h] of hot)if((!feed||h.feed===feed)&&(!jid||h.jid===jid))hot.delete(id);
  if(feed&&feed!=='telegram')return;
  epoch++;
  run(async()=>{
   const hash=jid&&await slot(jid);
   await bucket('readwrite',s=>hash?s.delete(hash):s.clear())
  })
 }
 function save(t,items,allowed){
  if(privateVisit())return;
  const id=identity(t),previous=hot.get(id);
  // Serialize before rendering. This isolates media handles, any changes
  // to the projected objects and the next room's selection state.
  let tail=items.slice(-40);
  // Omit any quote whose original is outside the retained page.
  if(t.telegramMedia&&tail.some(p=>p.replyTo)){
   const keys=new Set(tail.map(p=>p.key));
   tail=tail.map(p=>p.replyTo&&!keys.has(p.replyTo)?{...p,reply:undefined,replySender:undefined}:p)
  }
  let value='';
  try{
   while(tail.length){
    value=JSON.stringify(tail);
    if(value.length<=maxSize&&encoder.encode(value).length<=maxSize)break;
    tail=tail.slice(Math.ceil(tail.length/2));value=''
   }
  }catch{return}
  if(!value){
   forget(t.feed,t.sourceID);return
  }
  if(previous?.value===value&&now()-previous.at<lifetime/2)return;
  const at=now();
  remember(id,t,value,at);
  if(allowed===true&&durable(t))seal(id,t.sourceID,value,at)
 }
 return {restore,save,forget,privateVisit}
}
