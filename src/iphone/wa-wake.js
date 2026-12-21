// This module is included only in the provider's push service worker.
// A WebKit worker can use the original SQLite pool directly when the
// installed browser exposes synchronous OPFS here. Never export the DB,
// emulate a second device, or relay messages through an application server.
import {database, name as storeName, sqliteInit, wakeGate} from './wa/worker.js'

const wakeAssets=/*WA_WAKE_ASSETS*/{};

async function storedModule(prefix,name,url){
 const response=await caches.match(url,{cacheName:name}).catch(()=>null);
 if(response)return response.arrayBuffer();
 // Match the installed app's WebKit CacheStorage fallback (public bytes only).
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open(prefix+'offline-shell',1);
  open.onupgradeneeded=()=>open.transaction.abort();
  open.onerror=open.onblocked=()=>reject();
  open.onsuccess=()=>{
   const db=open.result;
   try{
    const tx=db.transaction('files','readonly');
    const get=tx.objectStore('files').get([name,url]);
    tx.oncomplete=()=>resolve(get.result?.bytes);
    tx.onabort=()=>reject()
   }catch{reject()}finally{db.close()}
  }
 })
}

async function wakeModule(file,signal){
 const digest=wakeAssets[file];
 const url=new URL('/iphone/wa/'+file,self.location.origin).href;
 let bytes;
 for(const prefix of ['genie-root-','genie-iphone-']){
  const path=(prefix==='genie-root-'?'iphone/':'')+'wa/'+file;
  bytes=await storedModule(prefix,'modules-'+prefix+path+':'+digest,url).catch(()=>null);
  if(bytes)break
 }
 if(signal.aborted)throw Error('expired');
 if(!bytes){
  // Storage eviction must not allow mixed releases. Only accept this
  // service worker build's two fixed, digest-pinned public binaries.
  const response=await fetch(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal});
  if(!response.ok)throw Error('asset');
  bytes=await response.arrayBuffer()
 }
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 if(signal.aborted||Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')!==digest)throw Error('asset');
 if(!file.endsWith('.gz'))return WebAssembly.compile(bytes);
 const stream=new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
 return WebAssembly.compileStreaming(new Response(stream,{headers:{'Content-Type':'application/wasm'}}))
}

let sqlite, pool, engineModule, waking;
async function prepareWake(signal){
 if(!sqlite){
  self.sqlite3ApiConfig={disable:{vfs:{opfs:true,'opfs-vfs':true,'opfs-wl':true}}};
  const module=await wakeModule('sqlite3.wasm',signal);
  sqlite=await sqliteInit({instantiateWasm(imports,done){
   done(new WebAssembly.Instance(module,imports),module)
  }})
 }
}

async function runWake(binding,until,signal){
 let phase='assets';
 try{
  await Promise.all([prepareWake(signal),engineModule||wakeModule('engine.wasm.gz',signal).then(m=>engineModule=m)]);
  if(signal.aborted||Date.now()>=until)return {status:'timeout'};
  phase='storage';
  // The outer lock lets the foreground wait for this short operation
  // only. Acquire the original lock too, including against older clients.
  return await navigator.locks.request(wakeGate,{ifAvailable:true},gate=>{
   if(!gate)return {status:'busy'};
   return navigator.locks.request(storeName,{ifAvailable:true},async lock=>{
    if(!lock)return {status:'busy'};
    if(signal.aborted||Date.now()>=until)return {status:'timeout'};
    const root=await navigator.storage.getDirectory();
    await root.getDirectoryHandle(storeName);
    if(!pool)pool=await sqlite.installOpfsSAHPoolVfs({name:storeName,directory:'/'+storeName,initialCapacity:6});
    else await pool.unpauseVfs();
    let go,wake;
    const cancel=()=>wake?.cancel?.();
    try{
     if(!pool.getFileNames().includes('/chat.db')||!await wakeAllowed(binding))return {status:'unlinked'};
     if(signal.aborted||Date.now()>=until)return {status:'timeout'};
     go=new Go();
     const instance=await WebAssembly.instantiate(engineModule,go.importObject);
     const budget=until-Date.now();
     if(signal.aborted||budget<150)return {status:'timeout'};
     self.genieStore=database(sqlite,pool);
     self.genieWake=wake={binding,budget};
     signal.addEventListener('abort',cancel,{once:true});
     phase='offline';
     await go.run(instance);
     return signal.aborted?{status:'timeout'}:JSON.parse(wake.result)
    }finally{
     signal.removeEventListener('abort',cancel);
     // The one-shot Go main has returned, unlike the page's worker.
     // Release pending Go runtime timers before the next push.
     for(const timer of go?._scheduledTimeouts?.values()||[])clearTimeout(timer);
     go?._scheduledTimeouts?.clear();
     delete self.genieWake;
     try{self.genieStore?.close()}finally{delete self.genieStore;pool.pauseVfs()}
    }
   })
  })
 }catch{return {status:signal.aborted?'timeout':phase}}
}
async function wakeAllowed(binding){
 return await genieWaReceipt('previews')&&await genieWaReceipt('account')===binding
}
async function coldCard(binding,he,deadline,state){
 if(!self.FileSystemFileHandle?.prototype?.createSyncAccessHandle||!navigator.storage?.getDirectory||
    !navigator.locks||!self.WebSocket||!self.DecompressionStream||!self.WebAssembly?.compileStreaming){
  state.wake='unsupported';return
 }
 if(!waking){
  const abort=new AbortController();
  const timer=setTimeout(()=>abort.abort(),Math.max(0,deadline-Date.now()-150));
  const work=runWake(binding,deadline-250,abort.signal).finally(()=>{clearTimeout(timer);waking=null});
  waking={work,binding}
 }
 if(waking.binding!==binding)return;
 const result=await waking.work;
 if(genieWakeStates.includes(result?.status))state.wake=result.status;
 if(!validTicket(result?.ticket))return;
 const card=genieWaCard(result.detail,he);
 if(!card||!await wakeAllowed(binding))return;
 state.wake='synced';
 return {...card,ticket:result.ticket}
}
