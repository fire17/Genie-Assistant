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
