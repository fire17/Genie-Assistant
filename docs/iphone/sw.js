// Only versioned public files. Never cache chat requests, invitations or recordings.
const shell={
  "index.html": "73ee2eb95c0b03296f345b661b87ba640f76691edc1d939e770e34a4bf8da224",
  "app.html": "99fb71bff47486eaa6d9db644f9689f0bc0cda12e563c340485ea2dd4d62c0e4",
  "app.css": "80e98aef0b9f9850550d968741a018b8d62e98b637b9f95343f4c13b8cddd854",
  "app.webmanifest": "e17aa4a4ea63d4d2fdc39fe8d1d824fdf59a393a435ca81434cc44079ba4cf2e",
  "icon-180.png": "f0e1943df7f368cd6b4fe8eec05fda03acd8e2dbe846f44833a5fce053f0a131",
  "icon-192.png": "e4255c7d4edeb2acdd2c6346a130d53a8104b1ca24a461881a71dc86575eed2f",
  "icon-512.png": "0f0d0ed49d0731b224f9f7020547393b5fbe8923d2553afa81f84acd23d2edf1",
  "irohman_web.js": "f16634ca1a76382657c702ddc570a25956dc8ac37de0d728a56333e117a01991",
  "../device/irohman_web_bg.wasm": "36aeefb0a420420bc85c103bfcebc6592286dc5a30d9767eceee61525f7c1cc0"
},optional={
  "wa/worker.js": "64d560e0f7a3540500b050dede769dead45a9049ddf97dd043ba23b83dea5211",
  "wa/wasm_exec.js": "0c949f4996f9a89698e4b5c586de32249c3b69b7baadb64d220073cc04acba14",
  "wa/engine.wasm.gz": "b376605cd25d197984ce41fbc3e9e5b2f0e7fba597e3ca65ae4a4b4638b124c7",
  "wa/sqlite3.mjs": "6cf04fec46934442d7d66bb12ee964d8e92bf8213e87325d76b24a732ba55d5b",
  "wa/sqlite3.wasm": "179b9ead9276152427a51ff88a9e670fb35a13ff432713f9fdf0a4788ecdb3b5",
  "telegram.js": "130ac374fbcd596111dcedd29e68f104ee370779579d9a8d5f5c55ece21804f7"
};
const prefix='genie-iphone-',cacheName=prefix+'61e74a49720640fb7d87';
const release=15;
const page='b0d975995f75ae36d871';
const here=path=>new URL(path,self.registration.scope).href;
const allow=new Map([...Object.keys(shell),...Object.keys(optional)].map(path=>[here(path),path]));
// Keep large public connectors in their own content-addressed caches. A
// first download by the old app while an update is waiting belongs to both
// versions when (and only when) the bytes match. Never duplicate a 10 MB
// binary just because the inbox HTML changed.
const modules='modules-'+prefix;
const family=path=>modules+path+':';
const bucket=path=>optional[path]?family(path)+optional[path]:cacheName;
const shellName=name=>name.startsWith(prefix)&&/^[a-f0-9]{20}$/.test(name.slice(prefix.length));
const moduleName=name=>name.startsWith(modules)&&/^[-./\w]+:[a-f0-9]{64}$/.test(name.slice(modules.length));
// BEGIN publicFiles
function publicFiles(prefix){
 // Some persistent WebKit profiles accept Cache.put and subsequently
 // return a miss. Only in that case, store verified public bytes in
 // IndexedDB. Keep this distinct from all chat and pairing databases.
 async function backup(mode,run){
  const db=await new Promise((resolve,reject)=>{
   const open=indexedDB.open(prefix+'offline-shell',1);
   open.onupgradeneeded=()=>open.result.createObjectStore('files');
   open.onerror=()=>reject(open.error);
   open.onsuccess=()=>resolve(open.result)
  });
  try{
   return await new Promise((resolve,reject)=>{
    const tx=db.transaction('files',mode);
    tx.onabort=()=>reject(tx.error);
    const request=run(tx.objectStore('files'));
    tx.oncomplete=()=>resolve(request?.result)
   })
  }finally{db.close()}
 }
 async function matches(file,expected){
  const digest=await crypto.subtle.digest('SHA-256',file.bytes);
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')===expected
 }
 function restore(file){
  return new Response(file.bytes,{headers:{'Content-Type':file.type}})
 }
 async function save(name,url,file,replacing=false){
  let cache;
  try{
   cache=await caches.open(name);
   await cache.put(url,restore(file));
   if(await cache.match(url)){
    // Never let a stale fallback undo a repair after cache eviction.
    if(replacing)await backup('readwrite',s=>s.delete([name,url])).catch(()=>{});
    return
   }
  }catch{}
  await backup('readwrite',store=>store.put(file,[name,url]));
  // Avoid duplicate copies on disk if this cache claims to accept writes.
  if(cache)await cache.delete(url).catch(()=>{})
 }
 async function read(name,url){
  const saved=await caches.match(url,{cacheName:name}).catch(()=>null);
  if(saved)return saved;
  const copy=await backup('readonly',store=>store.get([name,url])).catch(()=>null);
  if(copy)return restore(copy)
 }
 return {backup,save,read,matches,restore}
}
// END publicFiles
const {backup,save,read,matches,restore}=publicFiles(prefix);
async function versions(){
 const names=new Set(await caches.keys());
 // WebKit may have discarded the empty Cache entry while our copy survives.
 const keys=await backup('readonly',s=>s.getAllKeys()).catch(()=>[]);
 for(const key of keys)if(Array.isArray(key)&&typeof key[0]==='string')names.add(key[0]);
 return [...names].reverse()
}
async function prune(names){
 if(!names.size)return;
 for(const name of names)await caches.delete(name).catch(()=>{});
 await backup('readwrite',store=>{
  const cursor=store.openKeyCursor();
  cursor.onsuccess=()=>{
   const row=cursor.result;if(!row)return;
   if(names.has(row.key[0]))store.delete(row.key);
   row.continue()
  }
 }).catch(()=>{})
}
async function download(url){
 const response=await fetch(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
 if(!response.ok)throw Error('Missing public app file');
 return {bytes:await response.arrayBuffer(),type:response.headers.get('Content-Type')||'application/octet-stream'}
}
async function verified(url,expected){
 let file=await download(url);
 if(await matches(file,expected))return file;
 // During a Pages rollout an edge may still hold the last release. Give
 // only a digest mismatch one distinct URL, never a credential or user URL.
 try{
  file=await download(url+'?genie_asset='+expected);
  if(await matches(file,expected))return file
 }catch{}
 throw Object.assign(Error('Incomplete site deployment'),{mismatch:true})
}
// Verify even apparently complete entries during an update or repair. Only
// the fixed shell and previously downloaded optional assets are eligible.
async function prepare(names,mode){
 const pending=allow.entries();
 async function populate(){
  for(const [url,path] of pending){
   const name=bucket(path),expected=shell[path]||optional[path];
   // A waiting update may outlive cached files. Before a tap replaces the
   // current app, validate the staged bytes again and fill any holes. During
   // automatic activation do only the local, late-connector import.
   if(mode==='activate'&&(!optional[path]||names.includes(name)))continue;
   const known=mode==='repair'?[name]:names.filter(n=>n!==name&&(shellName(n)||
    optional[path]&&moduleName(n)&&n.startsWith(family(path))));
   if(mode!=='repair'&&names.includes(name))known.unshift(name);
   let present=false,valid=false;
   for(const n of known){
    const response=await read(n,url);
    if(!response)continue;
    present=true;
    const bytes=await response.arrayBuffer().catch(()=>null);
    if(!bytes||!await matches({bytes},expected))continue;
    if(n!==name)await save(name,url,{bytes,type:response.headers.get('Content-Type')},names.includes(name));
    valid=true;break
   }
   if(valid||mode==='activate'||optional[path]&&!present)continue;
   await save(name,url,await verified(url,expected),present)
  }
 }
 // Keep memory bounded on mobile. Drain both writers before rollback.
 const results=await Promise.allSettled([populate(),populate()]);
 for(const result of results)if(result.status==='rejected')throw result.reason
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const names=await versions();
 try{await prepare(names,'install')}
 catch(error){
  // A manual registration with a new script URL can reinstall the same
  // build. Never roll back by deleting a working or waiting app's files.
  if(!names.includes(cacheName))await prune(new Set([cacheName]));
  throw error
 }
 // Let the previous app finish. Never reload an active conversation or recording.
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 try{
  const names=await versions();
  // The last per-build worker may have downloaded a connector AFTER
  // installation. Import matching late arrivals without blocking on network.
  await prepare(names,'activate');
  const keep=new Set([cacheName,...Object.keys(optional).map(bucket)]);
  await prune(new Set(names.filter(n=>!keep.has(n)&&(shellName(n)||moduleName(n)))))
 }catch{} // On storage trouble keep previous copies for the next upgrade.
 await self.clients.claim()
})()));
let repairing;
function repair(){
 if(!repairing)repairing=prepare([],'repair').finally(()=>{repairing=null});
 return repairing
}
// Only an installed shell can activate its own waiting update. Do not
// replace another open copy or interrupt work in a different window.
self.addEventListener('message',event=>{
 const client=event.source,port=event.ports?.[0],op=event.data?.op;
 if(!port||client?.type!=='window'||!['webVersion','applyWebUpdate','repairWebShell'].includes(op))return;
 const entry=here('app.html');
 const isEntry=value=>{
  try{
   const url=new URL(value);
   url.search=url.hash='';
   return [entry,here('./'),here('index.html')].includes(url.href)
  }catch{return false}
 };
 if(!isEntry(client.url))return;
 if(op==='webVersion'){port.postMessage({build:cacheName,release,page});return}
 if(op==='repairWebShell'){
  if(event.data.build&&event.data.build!==cacheName){port.postMessage({ok:false});return}
  event.waitUntil(repair().then(()=>port.postMessage({ok:true}),()=>port.postMessage({ok:false})));
  return
 }
 if(event.data.build!==cacheName)return;
 event.waitUntil((async()=>{
  const busy=async()=>{
   const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
   return windows.some(w=>isEntry(w.url)&&(w.id!==client.id||w.visibilityState==='hidden'))
  };
  if(await busy()){port.postMessage({busy:true});return}
  // A newly used module might have changed in this release. Fetch only
  // that gap before switching. Never activate late after a slow download
  // or displace a second app that opened during preparation.
  const start=Date.now();
  await prepare(await versions(),'apply');
  if(Date.now()-start>5000){port.postMessage({ok:false});return}
  if(await busy()){port.postMessage({busy:true});return}
  await self.skipWaiting();
  port.postMessage({ok:true})
 })().catch(()=>port.postMessage({ok:false})))
});
// Cold tabs and simultaneous module imports can miss the same cache entry.
// Share only the public bytes until the write finishes. Each caller needs
// a fresh response body and a later retry must never inherit a failed fetch.
const downloads=new Map();
async function loadPublic(key,path,name){
 let file;
 try{file=await verified(key,optional[path]||shell[path])}
 catch(error){
  // Never replay an API call, message, sign-in or WebSocket handshake.
  if(!optional[path]||error.mismatch||self.navigator.onLine===false)throw error;
  await new Promise(resolve=>setTimeout(resolve,400));
  try{file=await verified(key,optional[path])}
  catch{return null}
 }
 try{await save(name,key,file)}catch{}
 return file
}
self.addEventListener('fetch',event=>{
 const r=event.request;
 if(r.method!=='GET'||r.headers.has('range'))return;
 const url=new URL(r.url);
 if(url.search)return;
 const key=url.href===here('./')?here('./index.html'):url.href;
 if(!allow.has(key))return;
 event.respondWith((async()=>{
  const path=allow.get(key),name=bucket(path);
  const saved=await read(name,key);
  if(saved)return saved;
  if(!downloads.has(key))downloads.set(key,loadPublic(key,path,name).finally(()=>downloads.delete(key)));
  const file=await downloads.get(key);
  return file?restore(file):Response.error()
 })())
});
self.addEventListener('push',event=>{
 // No sender-supplied text, link or asset can be shown on the lock screen.
 const he=/^(he|iw)\b/i.test(self.navigator.language);
 let test=false;
 try{test=event.data.json().type==='test'}catch{}
 const body=test?(he?'ההתראות פעילות':'Notifications are on'):(he?'הודעה חדשה בג׳יני':'New message in Genie');
 event.waitUntil(Promise.all([
  self.registration.showNotification('Genie',{body,lang:he?'he':'en',dir:he?'rtl':'ltr',icon:here('icon-192.png'),tag:test?'genie-check':'genie-message'}),
  !test&&self.navigator.setAppBadge?.().catch(()=>{})
 ]))
});
// A cold app may still be loading when clients.openWindow resolves.
// Keep the hand-off in this click's lifetime, out of storage and URLs.
async function offerAlert(client,ticket){
 const delivery=Date.now();
 for(let attempt=0;attempt<8;attempt++){
  const received=await new Promise(resolve=>{
   const channel=new MessageChannel();
   const finish=ok=>{clearTimeout(timer);channel.port1.close();resolve(ok)};
   const timer=setTimeout(()=>finish(false),400);
   channel.port1.onmessage=event=>finish(event.data==='received');
   try{client.postMessage({kind:'genie-wa-open',waTicket:ticket,delivery},[channel.port2])}
   catch{finish(false)}
  });
  if(received)return
 }
}
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const target=here('app.html'),windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const existing=windows.find(w=>w.url===target);
  const client=existing?await existing.focus().catch(()=>existing):await self.clients.openWindow(target);
  // Only the live window has the in-memory tag mapping. On a cold
  // launch the safe destination is the inbox, never a guessed contact.
  const tag=event.notification.tag;
  if(existing&&client?.url===target&&/^genie-local-[a-f0-9]{32}$/.test(tag)){
   client.postMessage({kind:'genie-local-open',tag});return
  }
  const ticket=event.notification.data?.waTicket;
  if(client?.url===target&&typeof ticket==='string'&&/^[a-f0-9]{32}$/.test(ticket)&&event.notification.tag==='genie-wa-'+ticket)
   await offerAlert(client,ticket)
 })())
});
