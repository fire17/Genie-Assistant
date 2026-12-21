// Only this registration is subscribed directly to WhatsApp. Never use
// a push-supplied navigation target, action, ticket, tag, URL or icon.
const inbox=url=>url===self.location.origin+'/'||url===self.location.origin+'/iphone/app.html';
const validTicket=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
function within(promise,ms){
 let timer;
 return Promise.race([promise,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),ms)})])
  .catch(()=>null).finally(()=>clearTimeout(timer))
}
function ask(view,kind,fields,ms){
 const channel=new MessageChannel();
 return within(new Promise(resolve=>{
  channel.port1.onmessage=e=>resolve(e.data);
  view.postMessage({kind,...fields},[channel.port2])
 }),ms).finally(()=>channel.port1.close())
}
function clean(text,limit){
 if(typeof text!=='string'||text.length>4096||
    /@(?:s\.whatsapp\.net|g\.us|lid|broadcast|newsletter|hosted|c\.us)\b|GENIE-ASSISTANT|GCF1\./i.test(text))return '';
 const chars=Array.from(text.replace(/[\u0000-\u001f\u007f-\u009f\u200b\u2028-\u202e\u2066-\u2069\ufeff]/g,' ').replace(/\s+/g,' ').trim());
 return chars.length>limit?chars.slice(0,limit-1).join('').trimEnd()+'…':chars.join('')
}
async function localCard(views){
 // Only the window owning the linked worker can offer an eligible unread
 // alert. Multiple tabs with no active session must not slow that reply.
 const results=await Promise.all(views.filter(v=>typeof v.postMessage==='function')
  .map(view=>ask(view,'genie-wa-preview',{},1550)));
 const cards=results.filter(card=>validTicket(card?.options?.data?.waTicket));
 if(cards.length!==1)return;
 const card=cards[0],ticket=card.options.data.waTicket;
 if(card.options.tag!=='genie-wa-'+ticket)return;
 const title=clean(card.title,64),body=clean(card.options.body,270);
 if(title&&body)return {title,body,ticket}
}
async function providerCard(event,canWake,he,deadline,state,config){
 // No window required. A push may offer a complete notification or
 // simply wake the on-device client. Never accept arbitrary text or IDs.
 state.wake='unlinked';
 const sub=await self.registration.pushManager?.getSubscription();
 const key=await genieWaProvider(sub);
 if(!key||key!==config.provider)return;
 delete state.wake;
 let notice=event.notification;
 if(!notice){
  let payload;
  try{payload=event.data?.json()}catch{}
  notice=payload?.notification
 }
 const title=clean(notice?.title,64),body=clean(notice?.body,240);
 // A generic provider banner is also a wake. It must not bypass sync.
 if(title&&body&&!/^(?:[\d\s()+.-]+|WhatsApp(?: Web)?|Genie(?: Chat)?)$/i.test(title)&&
    !/^(?:new (?:whatsapp )?message|הודעה חדשה(?: ב־WhatsApp)?)[.!]?$/i.test(body))return {title,body}
 if(!canWake)return;
 const binding=config.account;
 if(!binding){state.wake='unlinked';return}
 state.wake='timeout';
 return coldCard(binding,he,deadline,state,config.legacy)
}
async function display(event){
 const deadline=Date.now()+5800,state={};
 const own=self.registration.scope===self.location.origin+'/iphone/wa-alerts/';
 // Take one consistent snapshot while the browser locates app windows.
 const [config,views]=await Promise.all([
  own&&within(genieWaReceipt('config'),1300),
  within(self.clients.matchAll({type:'window',includeUncontrolled:true})
   .then(all=>all.filter(v=>inbox(v.url))),500)
 ]);
 const he=/^(he|iw)\b/i.test(config?.locale||self.navigator.language);
 const background=event.isTrusted&&views&&!views.some(v=>v.visibilityState==='visible');
 const options={body:he?'הודעה חדשה ב־WhatsApp':'New WhatsApp message',
  lang:he?'he':'en',dir:he?'rtl':'ltr',icon:'/iphone/icon-192.png',tag:'genie-wa-remote'};
 let card,requested=false;
 if(event.isTrusted&&own){
  card=await within((async()=>{
   if(!config?.previews)return;
   requested=true;
   const local=await localCard(views||[]);
   const result=local||await providerCard(event,background,he,deadline,state,config);
   if(!result)return;
   // Discard both local and provider details after a pending unsubscribe,
   // account change or privacy switch, even if the sync itself succeeded.
   const current=await genieWaReceipt('config');
   if(current?.previews&&current.provider===config.provider&&current.account===config.account)return result;
   delete state.wake
  })(),Math.max(0,deadline-Date.now()))
 }
 if(card){
  options.dir='auto';options.body=card.body;
  // A simultaneous live alert uses this same registration and tag.
  // Replacement does not re-alert. Resolve the ticket locally on a tap.
  if(card.ticket){
   options.tag='genie-wa-'+card.ticket;options.data={waTicket:card.ticket}
  }
 }
 await self.registration.showNotification(card?.title||'Genie',options);
 if(background)await genieWaReceipt('received',{
  kind:card?'preview':requested?'unavailable':'private',wake:state.wake
 })
}
self.addEventListener('push',event=>{
 event.waitUntil(Promise.all([display(event),self.navigator.setAppBadge?.().catch(()=>{})]))
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const views=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const app=views.find(view=>inbox(view.url));
  const view=app?await app.focus().catch(()=>app):await self.clients.openWindow('/');
  const waTicket=event.notification.data?.waTicket;
  if(!view||!inbox(view.url)||!validTicket(waTicket)||event.notification.tag!=='genie-wa-'+waTicket)return;
  const delivery=Date.now();
  for(let n=0;n<8;n++){
   if(await ask(view,'genie-wa-open',{waTicket,delivery},400)==='received')break
  }
 })())
});
