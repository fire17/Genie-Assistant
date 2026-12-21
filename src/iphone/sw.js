// Only versioned public files. Never cache chat requests, invitations or recordings.
const shell=/*FILES*/{},optional=/*WA*/{};
const prefix='genie-iphone-',cacheName=prefix+'/*VERSION*/';
const here=path=>new URL(path,self.registration.scope).href;
const allow=new Map([...Object.keys(shell),...Object.keys(optional)].map(path=>[here(path),path]));
async function verified(url,expected){
 const response=await fetch(url,{cache:'no-store',credentials:'omit',redirect:'error'});
 if(!response.ok)throw Error('Missing public app file');
 const bytes=await response.clone().arrayBuffer();
 const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 if(sha!==expected)throw Error('Incomplete site deployment');
 return response
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName);
 try{
  for(const [url,path] of allow){
   if(shell[path])await cache.put(url,await verified(url,shell[path]))
  }
 }catch(error){await caches.delete(cacheName);throw error}
 // Let the previous app finish. Never reload an active conversation or recording.
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const n of await caches.keys())if(n!==cacheName&&n.startsWith(prefix))await caches.delete(n);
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
  const saved=await cache.match(key);
  if(saved)return saved;
  const path=allow.get(key);
  // The companion is an optional download. Cached bytes are public code.
  // In particular no message history or media URLs reach this cache.
  if(!optional[path])return fetch(r);
  const response=await verified(key,optional[path]);
  try{await cache.put(key,response.clone())}catch{}
  return response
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
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const target=here('app.html'),windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const existing=windows.find(w=>w.url===target);
  if(existing)await existing.focus();
  else await self.clients.openWindow(target)
 })())
});
