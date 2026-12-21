// Shared by the dedicated WhatsApp push worker and the permissions panel.
// One local boolean per installation. No endpoint, sender, time or message.
// Missing storage must never delay presentation or fail a registration.
async function genieWaReceipt(op){
 if(typeof indexedDB==='undefined')return false;
 return new Promise(resolve=>{
  let done=false;
  const finish=ok=>{clearTimeout(timer);done=true;resolve(ok)};
  const timer=setTimeout(()=>finish(false),1500);
  const open=indexedDB.open('genie.iphone.wa.receipt.v1',1);
  open.onupgradeneeded=()=>open.result.createObjectStore('flags');
  open.onerror=open.onblocked=()=>finish(false);
  open.onsuccess=()=>{
   const db=open.result;
   if(done){db.close();return}
   try{
    const tx=db.transaction('flags',op==='read'?'readonly':'readwrite');
    const store=tx.objectStore('flags'),key='background';
    const get=store.get(key);
    get.onsuccess=()=>{
     if(op==='forget')store.delete(key);
     if(op==='arm'||op==='resume'&&get.result===undefined)store.put(false,key);
     if(op==='received'&&get.result===false)store.put(true,key)
    };
    tx.oncomplete=()=>finish(get.result===true);
    tx.onabort=()=>finish(false)
   }catch{finish(false)}
   finally{db.close()}
  }
 }).catch(()=>false)
}

// Separate subscription scope from the agent sender. Ignore every untrusted
// payload field, including text, links and images, even on malformed pushes.
self.addEventListener('push',event=>{
 const he=/^(he|iw)\b/i.test(self.navigator.language);
 // A registration or local test never proves receipt. Count only a trusted
 // push with no visible Genie window, after the system accepted display.
 const background=event.isTrusted&&self.clients.matchAll({type:'window',includeUncontrolled:true})
  .then(views=>!views.some(v=>v.visibilityState==='visible'&&
   [self.location.origin+'/',self.location.origin+'/iphone/app.html'].includes(v.url))).catch(()=>false);
 event.waitUntil(Promise.all([
  self.registration.showNotification('Genie',{
   body:he?'הודעה חדשה ב־WhatsApp':'New WhatsApp message',
   lang:he?'he':'en',dir:he?'rtl':'ltr',icon:'/iphone/icon-192.png',tag:'genie-wa-remote'
  }).then(async()=>{
   if(await background)await genieWaReceipt('received')
  }),
  self.navigator.setAppBadge?.().catch(()=>{})
 ]))
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const views=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const app=views.find(view=>[self.location.origin+'/',self.location.origin+'/iphone/app.html'].includes(view.url));
  if(app)await app.focus();
  else await self.clients.openWindow('/')
 })())
});
