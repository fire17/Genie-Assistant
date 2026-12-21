// Only versioned public files. Never cache chat requests, invitations or recordings.
const shell=/*FILES*/{},optional=/*WA*/{};
const prefix='genie-iphone-',cacheName=prefix+'/*VERSION*/';
const release=/*WEB_RELEASE*/0;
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
 const file={bytes:await response.arrayBuffer(),type:response.headers.get('Content-Type')||'application/octet-stream'};
 if(!await matches(file,expected))throw Error('Incomplete site deployment');
 return file
}
async function matches(file,expected){
 const digest=await crypto.subtle.digest('SHA-256',file.bytes);
 return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')===expected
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
// Reuse only public assets with a matching digest. Carry previously loaded
// connectors into the new cache before the old worker and cache go away.
// A partially published update must leave the working installation intact.
async function previous(names,url){
 for(const name of names){
  const cached=await (await caches.open(name)).match(url).catch(()=>null);
  if(cached)return {bytes:await cached.arrayBuffer(),type:cached.headers.get('Content-Type')};
  const stored=await backup('readonly',s=>s.get([name,url])).catch(()=>null);
  if(stored)return stored
 }
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName);
 try{
  const names=(await caches.keys()).filter(k=>k.startsWith(prefix)&&k!==cacheName).reverse();
  const pending=allow.entries();
  async function populate(){
   for(const [url,path] of pending){
    const prior=await previous(names,url);
    if(!prior&&!shell[path])continue;
    const expected=shell[path]||optional[path];
    const file=prior&&await matches(prior,expected)?prior:await verified(url,expected);
    await save(cache,url,file)
   }
  }
  // Keep memory bounded on mobile. Drain both writers before rollback.
  const results=await Promise.allSettled([populate(),populate()]);
  for(const result of results)if(result.status==='rejected')throw result.reason
 }catch(error){await prune(false);await caches.delete(cacheName);throw error}
 // Let the previous app finish. Never reload an active conversation or recording.
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const n of await caches.keys())if(n!==cacheName&&n.startsWith(prefix))await caches.delete(n);
 await prune(true);
 await self.clients.claim()
})()));
// Only an installed shell can activate its own waiting update. Do not
// replace another open copy or interrupt work in a different window.
self.addEventListener('message',event=>{
 const client=event.source,port=event.ports?.[0],op=event.data?.op;
 if(!port||client?.type!=='window'||!['webVersion','applyWebUpdate'].includes(op))return;
 const entry=here('app.html');
 const isEntry=url=>url===entry||url===here('./')||url===here('index.html');
 if(!isEntry(client.url))return;
 if(op==='webVersion'){port.postMessage({build:cacheName,release});return}
 if(event.data.build!==cacheName)return;
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  if(windows.some(w=>w.id!==client.id&&isEntry(w.url))){port.postMessage({busy:true});return}
  await self.skipWaiting();
  port.postMessage({ok:true})
 })().catch(()=>port.postMessage({ok:false})))
});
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
