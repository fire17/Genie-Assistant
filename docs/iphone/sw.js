// Only versioned public files. Never cache chat requests, invitations or recordings.
const shell={
  "index.html": "e1ceaeff72be564aafbc688f894e5fa4c8eff64600e0601539372b65f8a70346",
  "app.html": "9533c71f59b8c28cad591af4cd2733c169ad06a48573b7872ed82cbed31c0d20",
  "app.css": "b9bf4c1f5f0b8f198d461a900792057dc7d0458fdbf7d912a607f6c5362abea3",
  "app.webmanifest": "e17aa4a4ea63d4d2fdc39fe8d1d824fdf59a393a435ca81434cc44079ba4cf2e",
  "icon-180.png": "f0e1943df7f368cd6b4fe8eec05fda03acd8e2dbe846f44833a5fce053f0a131",
  "icon-192.png": "e4255c7d4edeb2acdd2c6346a130d53a8104b1ca24a461881a71dc86575eed2f",
  "icon-512.png": "0f0d0ed49d0731b224f9f7020547393b5fbe8923d2553afa81f84acd23d2edf1",
  "irohman_web.js": "f16634ca1a76382657c702ddc570a25956dc8ac37de0d728a56333e117a01991",
  "../device/irohman_web_bg.wasm": "36aeefb0a420420bc85c103bfcebc6592286dc5a30d9767eceee61525f7c1cc0"
},optional={
  "wa/worker.js": "49617a27b50633688a52f32d1a9bbef6ac37aefbac549d8fec78ef5b6924b83f",
  "wa/wasm_exec.js": "0c949f4996f9a89698e4b5c586de32249c3b69b7baadb64d220073cc04acba14",
  "wa/engine.wasm.gz": "9c231a4226d83be27ff53b1063a92ca53dc8613d9fcf1d1b0f7fb28c7bd806be",
  "wa/sqlite3.mjs": "6cf04fec46934442d7d66bb12ee964d8e92bf8213e87325d76b24a732ba55d5b",
  "wa/sqlite3.wasm": "179b9ead9276152427a51ff88a9e670fb35a13ff432713f9fdf0a4788ecdb3b5"
};
const prefix='genie-iphone-',cacheName=prefix+'5e3bf688d6f628b2d91d';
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
