// Only versioned public files. Never cache chat requests, invitations or recordings.
const shell={
  "index.html": "e1ceaeff72be564aafbc688f894e5fa4c8eff64600e0601539372b65f8a70346",
  "app.html": "3daa852905713f9aa6a5ca27fe4b9cb72df1f391a5d82dc429a5b8449de6d7bd",
  "app.css": "c298606879528384c086f28e0a71db7d651afbc4a4b28016ccf87989ca631af9",
  "app.webmanifest": "e17aa4a4ea63d4d2fdc39fe8d1d824fdf59a393a435ca81434cc44079ba4cf2e",
  "icon-180.png": "f0e1943df7f368cd6b4fe8eec05fda03acd8e2dbe846f44833a5fce053f0a131",
  "icon-192.png": "e4255c7d4edeb2acdd2c6346a130d53a8104b1ca24a461881a71dc86575eed2f",
  "icon-512.png": "0f0d0ed49d0731b224f9f7020547393b5fbe8923d2553afa81f84acd23d2edf1",
  "irohman_web.js": "f16634ca1a76382657c702ddc570a25956dc8ac37de0d728a56333e117a01991",
  "../device/irohman_web_bg.wasm": "36aeefb0a420420bc85c103bfcebc6592286dc5a30d9767eceee61525f7c1cc0"
},optional={
  "wa/worker.js": "49617a27b50633688a52f32d1a9bbef6ac37aefbac549d8fec78ef5b6924b83f",
  "wa/wasm_exec.js": "0c949f4996f9a89698e4b5c586de32249c3b69b7baadb64d220073cc04acba14",
  "wa/engine.wasm.gz": "2ab7107cd092a2f83e7f1a7ab9891ec7f77df5b0f1f79cbcecce71801ba71f58",
  "wa/sqlite3.mjs": "6cf04fec46934442d7d66bb12ee964d8e92bf8213e87325d76b24a732ba55d5b",
  "wa/sqlite3.wasm": "179b9ead9276152427a51ff88a9e670fb35a13ff432713f9fdf0a4788ecdb3b5",
  "telegram.js": "130ac374fbcd596111dcedd29e68f104ee370779579d9a8d5f5c55ece21804f7"
};
const prefix='genie-iphone-',cacheName=prefix+'2ed895a0e5667393b13a';
const here=path=>new URL(path,self.registration.scope).href;
const allow=new Map([...Object.keys(shell),...Object.keys(optional)].map(path=>[here(path),path]));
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
async function prune(active){
 await backup('readwrite',store=>{
  const cursor=store.openKeyCursor();
  cursor.onsuccess=()=>{
   const row=cursor.result;if(!row)return;
   if((row.key[0]===cacheName)!==active)store.delete(row.key);
   row.continue()
  }
 }).catch(()=>{})
}
async function verified(url,expected){
 const response=await fetch(url,{cache:'no-store',credentials:'omit',redirect:'error'});
 if(!response.ok)throw Error('Missing public app file');
 const bytes=await response.arrayBuffer();
 const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 if(sha!==expected)throw Error('Incomplete site deployment');
 return {bytes,type:response.headers.get('Content-Type')||'application/octet-stream'}
}
function restore(file){
 return new Response(file.bytes,{headers:{'Content-Type':file.type}})
}
async function save(cache,url,file){
 try{
  await cache.put(url,restore(file));
  if(await cache.match(url))return
 }catch{}
 await backup('readwrite',store=>store.put(file,[cacheName,url]));
 // Avoid duplicate copies on disk if this cache claims to accept writes.
 await cache.delete(url).catch(()=>{})
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName);
 try{
  for(const [url,path] of allow){
   if(shell[path])await save(cache,url,await verified(url,shell[path]))
  }
 }catch(error){await prune(false);await caches.delete(cacheName);throw error}
 // Let the previous app finish. Never reload an active conversation or recording.
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const n of await caches.keys())if(n!==cacheName&&n.startsWith(prefix))await caches.delete(n);
 await prune(true);
 await self.clients.claim()
})()));
self.addEventListener('fetch',event=>{
 const r=event.request;
 if(r.method!=='GET'||r.headers.has('range'))return;
 const url=new URL(r.url);
 if(url.search)return;
 const key=url.href===here('./')?here('./index.html'):url.href;
 if(!allow.has(key))return;
 event.respondWith((async()=>{
  const cache=await caches.open(cacheName);
  const saved=await cache.match(key).catch(()=>null);
  if(saved)return saved;
  const copy=await backup('readonly',store=>store.get([cacheName,key])).catch(()=>null);
  if(copy)return restore(copy);
  const path=allow.get(key);
  // The companion is an optional download. Cached bytes are public code.
  // In particular no message history or media URLs reach this cache.
  let file;
  try{file=await verified(key,optional[path]||shell[path])}
  catch(error){
   // Only a fixed, public connector asset can get one more network read.
   // Never replay an API call, message, sign-in or WebSocket handshake.
   if(!optional[path]||self.navigator.onLine===false)throw error;
   await new Promise(resolve=>setTimeout(resolve,400));
   try{file=await verified(key,optional[path])}
   catch{return Response.error()}
  }
  try{await save(cache,key,file)}catch{}
  return restore(file)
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
  const ticket=event.notification.data?.waTicket;
  if(client?.url===target&&typeof ticket==='string'&&/^[a-f0-9]{32}$/.test(ticket)&&event.notification.tag==='genie-wa-'+ticket)
   await offerAlert(client,ticket)
 })())
});
