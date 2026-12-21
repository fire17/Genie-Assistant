// Only versioned public files. Never cache chat requests, invitations or recordings.
const shell={
  "index.html": "e930afc9e0269a0d0556fe50158e8143ae80ca23b01b006579b3b2e571fe604a",
  "app.html": "2762f4bc467f97be659c8fc393c73b0fac9bcaff0973b85ed36ede9dddbefb24",
  "app.css": "57dbd28aacb7c050000c645b21d2208ce165a2a85c0ec1a1de901a761ac139b5",
  "app.webmanifest": "e17aa4a4ea63d4d2fdc39fe8d1d824fdf59a393a435ca81434cc44079ba4cf2e",
  "icon-180.png": "f0e1943df7f368cd6b4fe8eec05fda03acd8e2dbe846f44833a5fce053f0a131",
  "icon-192.png": "e4255c7d4edeb2acdd2c6346a130d53a8104b1ca24a461881a71dc86575eed2f",
  "icon-512.png": "0f0d0ed49d0731b224f9f7020547393b5fbe8923d2553afa81f84acd23d2edf1",
  "irohman_web.js": "f16634ca1a76382657c702ddc570a25956dc8ac37de0d728a56333e117a01991",
  "../device/irohman_web_bg.wasm": "36aeefb0a420420bc85c103bfcebc6592286dc5a30d9767eceee61525f7c1cc0"
};
const prefix='genie-iphone-',cacheName=prefix+'17eb957c4cf19b943887';
const here=path=>new URL(path,self.registration.scope).href;
const allow=new Map(Object.keys(shell).map(path=>[here(path),path]));
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName);
 try{
  for(const [url,path] of allow){
   const response=await fetch(url,{cache:'no-store',credentials:'omit',redirect:'error'});
   if(!response.ok)throw Error('Missing public app file');
   const bytes=await response.clone().arrayBuffer();
   const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
   if(sha!==shell[path])throw Error('Incomplete site deployment');
   await cache.put(url,response)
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
  const saved=await (await caches.open(cacheName)).match(key);
  return saved||fetch(r)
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
