const version='genie-composer-aa64b03deaf6e8951143';
const files=['./','./index.html','./192.png','./512.png','./app.webmanifest'];
self.addEventListener('install',event=>event.waitUntil(caches.open(version).then(cache=>cache.addAll(files))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('genie-composer-')&&k!==version).map(k=>caches.delete(k))))));
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(event.request.method!=='GET'||!files.some(f=>new URL(f,self.registration.scope).href===u.origin+u.pathname))return;
 event.respondWith(caches.open(version).then(cache=>cache.match(event.request,{ignoreSearch:true})).then(r=>r||fetch(event.request)))
});
