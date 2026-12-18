// The editor, its styles and its engine are inline. Replacing the worker
// changes future requests only. Never navigate an open editor or touch drafts.
const scoped=file=>new URL(file,self.registration.scope).href;
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(version);
 // Bypass stale browser cache entries and reject a mixed release atomically.
 await cache.addAll(Object.entries(files).map(([file,integrity])=>
  new Request(scoped(file),{cache:'reload',integrity,redirect:'error'})));
 await self.skipWaiting()
})()));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>
 Promise.all(keys.filter(k=>k.startsWith('genie-composer-')&&k!==version).map(k=>caches.delete(k))))));
async function visit(file){
 const fallback=caches.match(scoped(file),{cacheName:version});
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),3500);
 try{
  // An already-running worker may predate the new release. Go online for
  // navigations without forwarding arbitrary query parameters or persisting
  // a new document in an older version's offline cache.
  const response=await fetch(scoped(file),{cache:'no-store',redirect:'error',signal:controller.signal});
  if(response.status===200&&/^text\/html\b/i.test(response.headers.get('content-type')||'')){
   const html=await response.clone().text();
   if(html.includes('<meta name="genie-editor"')&&html.trimEnd().endsWith('</html>'))return response
  }
 }catch{}finally{clearTimeout(timeout)}
 return fallback
}
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(event.request.method!=='GET')return;
 const file=Object.keys(files).find(f=>scoped(f)===u.origin+u.pathname);
 if(!file)return;
 if(event.request.mode==='navigate'&&(file==='./'||file==='./index.html')){
  event.respondWith(visit(file));return
 }
 event.respondWith(caches.match(scoped(file),{cacheName:version}).then(r=>r||fetch(event.request)))
});
