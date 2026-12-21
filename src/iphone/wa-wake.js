// This module is included only in the provider's push service worker.
// A WebKit worker can use the original SQLite pool directly when the
// installed browser exposes synchronous OPFS here. Never export the DB,
// emulate a second device, or relay messages through an application server.
import {database, name as storeName, sqliteInit, wakeGate} from './wa/worker.js'

const wakeAssets=/*WA_WAKE_ASSETS*/{};

// Use the same digest-addressed cache as the app. A cold worker may
// outlive a cache eviction, so retain only verified public bytes for the
// next launch. A blocked cache write must not prevent the current wake.
const wakeCaches=[false,true].map(legacy=>{
 const prefix=legacy?'genie-iphone-':'genie-root-';
 return {...publicFiles(prefix),key:(file,digest)=>
  'modules-'+prefix+(legacy?'':'iphone/')+'wa/'+file+':'+digest}
});

async function wakeModule(file,signal,legacy){
 const digest=wakeAssets[file];
 const url=new URL('/iphone/wa/'+file,self.location.origin).href;
 let bytes,repair=false;
 const target=wakeCaches[legacy?1:0];
 for(const cache of [target,wakeCaches[legacy?0:1]]){
  if(signal.aborted)throw Error('expired');
  const stored=await cache.read(cache.key(file,digest),url).catch(()=>null);
  if(!stored)continue;
  const candidate=await stored.arrayBuffer().catch(()=>null);
  if(candidate&&await cache.matches({bytes:candidate},digest)){
   bytes=candidate;break
  }
  if(cache===target)repair=true
 }
 if(signal.aborted)throw Error('expired');
 let saved;
 if(!bytes){
  const response=await fetch(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal});
  if(!response.ok)throw Error('asset');
  bytes=await response.arrayBuffer();
  if(!await target.matches({bytes},digest)||signal.aborted)throw Error('asset');
  const type=file.endsWith('.gz')?'application/gzip':'application/wasm';
  saved=within(target.save(target.key(file,digest),url,{bytes,type},repair),500)
 }
 if(signal.aborted)throw Error('expired');
 const wasm=file.endsWith('.gz')?
  WebAssembly.compileStreaming(new Response(new Response(bytes).body.pipeThrough(new DecompressionStream('gzip')),
   {headers:{'Content-Type':'application/wasm'}})):
  WebAssembly.compile(bytes);
 const [compiled]=await Promise.all([wasm,saved]);
 return compiled
}

let sqlite, pool, engineModule, waking;
async function prepareWake(signal,legacy){
 if(!sqlite){
  self.sqlite3ApiConfig={disable:{vfs:{opfs:true,'opfs-vfs':true,'opfs-wl':true}}};
  const module=await wakeModule('sqlite3.wasm',signal,legacy);
  sqlite=await sqliteInit({instantiateWasm(imports,done){
   done(new WebAssembly.Instance(module,imports),module)
  }})
 }
}

async function runWake(binding,until,signal,legacy){
 let phase='assets';
 try{
  // A suspended inbox can still hold the database. Avoid tens of MB of
  // compilation and downloads when it cannot be opened. The real exclusive
  // lock is acquired separately so foreground startup never waits for I/O.
  if(!engineModule&&!await navigator.locks.request(storeName,{ifAvailable:true},lock=>!!lock))return {status:'busy'};
  await Promise.all([prepareWake(signal,legacy),engineModule||wakeModule('engine.wasm.gz',signal,legacy).then(m=>engineModule=m)]);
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
 const config=await genieWaReceipt('config');
 return config?.previews&&config.account===binding
}
async function coldCard(binding,he,deadline,state,legacy=false){
 if(!self.FileSystemFileHandle?.prototype?.createSyncAccessHandle||!navigator.storage?.getDirectory||
    !navigator.locks||!self.WebSocket||!self.DecompressionStream||!self.WebAssembly?.compileStreaming){
  state.wake='unsupported';return
 }
 if(!waking){
  const abort=new AbortController();
  const timer=setTimeout(()=>abort.abort(),Math.max(0,deadline-Date.now()-150));
  const work=runWake(binding,deadline-250,abort.signal,legacy).finally(()=>{clearTimeout(timer);waking=null});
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
