// Runs privately inside the shared app. The database contains a sealed
// account record and a non-exportable Web Crypto key. The resume flag is
// the only Telegram session data ever written to localStorage.
function browserTelegramVault(){
 const dbName='genie-iphone-telegram-v1',flag='genie.iphone.telegram.v1';
 const supported=()=>isSecureContext&&!!globalThis.indexedDB&&!!crypto?.subtle&&!!navigator.locks;
 let held,acquiring,gesture;
 function paired(){try{return localStorage.getItem(flag)==='1'}catch{return false}}
 // One MTProto session may only be active in one window at a time.
 function acquire(){
  if(!supported())return Promise.resolve(false);
  if(held)return Promise.resolve(true);
  if(!acquiring)acquiring=new Promise(resolve=>{
   navigator.locks.request(dbName,{ifAvailable:true},lock=>{
    if(!lock){resolve(false);return}
    return new Promise(release=>{held=release;resolve(true)})
   }).catch(()=>resolve(false))
  }).finally(()=>{acquiring=null});
  return acquiring
 }
 function release(){held?.();held=null}
 // Close the database after each transaction. In particular, do not await
 // Web Crypto with a live IDB transaction on Safari.
 async function record(mode,operate){
  if(!held)throw Error('Inactive session');
  const db=await new Promise((resolve,reject)=>{
   const req=indexedDB.open(dbName,1);
   req.onupgradeneeded=()=>req.result.createObjectStore('vault');
   req.onerror=()=>reject(req.error);
   req.onsuccess=()=>resolve(req.result)
  });
  try{
   return await new Promise((resolve,reject)=>{
    if(!held)throw Error('Inactive session');
    const tx=db.transaction('vault',mode);
    tx.onabort=()=>reject(tx.error);
    const result=operate(tx.objectStore('vault'));
    tx.oncomplete=()=>resolve(result.result)
   })
  }finally{db.close()}
 }
 async function load(){
  if(!paired()||!held)throw Error('Session unavailable');
  const saved=await record('readonly',s=>s.get('current'));
  if(!saved){localStorage.removeItem(flag);throw Error('Session unavailable')}
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:saved.iv},saved.key,saved.cipher);
  return new TextDecoder().decode(bytes)
 }
 async function save(value,valid){
  if(!held||!valid()||paired()||value.length>8192)return false;
  const {apiId,apiHash,account,session}=JSON.parse(value);
  if(!Number.isSafeInteger(apiId)||apiId<=0||apiId>2147483647||!/^[0-9a-f]{32}$/.test(apiHash)||
     !Number.isSafeInteger(account)||account<=0||typeof session!=='string'||!session)return false;
  const owner=held;
  try{
   const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const data=new TextEncoder().encode(JSON.stringify({apiId,apiHash,account,session}));
   const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,data);
   if(!valid()||owner!==held)return false;
   await record('readwrite',s=>s.put({key,iv,cipher},'current'));
   if(owner!==held)return false;
   if(!valid())throw Error('Cancelled');
   localStorage.setItem(flag,'1');
   try{navigator.storage?.persist?.().catch(()=>{})}catch{}
   return true
  }catch{
   if(owner===held)await clear();
   return false
  }
 }
 async function clear(){
  if(!held)return false;
  try{
   // A failed local deletion must never reconnect a signed-out account.
   localStorage.removeItem(flag);
   await record('readwrite',s=>s.clear());
   return true
  }catch{return false}
 }
 // Only the private feed can submit. A real click, recorder release or
 // Enter press grants one synchronous action and never survives a task.
 function capture(e){
  if(!e.isTrusted||document.hidden||e.type==='keydown'&&(e.key!=='Enter'||e.isComposing||e.shiftKey))return;
  const current=gesture={type:e.type,composer:e.type==='keydown'&&e.target===draft||
   e.type==='click'&&e.composedPath().includes(by('send'))};
  setTimeout(()=>{if(gesture===current)gesture=null},0)
 }
 for(const type of ['click','pointerup','keydown'])window.addEventListener(type,capture,true);
 function approveSend(op,data){
  const event=gesture;gesture=null;
  if(!event||!held||document.hidden)return false;
  // An unrelated gesture cannot authorize a composer send. Media
  // reservations and stickers also check their own exact control/route.
  if(op==='send'&&!data.blob)return event.composer;
  return true
 }
 function registration(){
  if(!document.hidden&&gesture?.type==='click')window.open('https://my.telegram.org/apps','_blank','noopener,noreferrer');
  gesture=null
 }
 window.addEventListener('pagehide',()=>{gesture=null});
 document.addEventListener('visibilitychange',()=>{gesture=null});
 return {supported,paired,load,save,clear,acquire,release,approveSend,registration}
}
