// Shared by the dedicated WhatsApp push worker and the permissions panel.
// Local display choices and language, receipt flag and a fingerprint of the public
// application server key. No endpoint, sender, time or message.
// Missing storage must never delay presentation or fail a registration.
async function genieWaReceipt(op,value){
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
    const read=['read','previews','bound','locale','lastAlert'].includes(op);
    const tx=db.transaction('flags',read?'readonly':'readwrite');
    const store=tx.objectStore('flags');
    const key=op==='lastAlert'?'lastAlert':op==='locale'?'language':op==='bound'?'provider':
     ['previews','allow','hide'].includes(op)?'previews':'background';
    const get=store.get(key);
    get.onsuccess=()=>{
     if(op==='forget'){store.delete(key);store.delete('provider');store.delete('language')}
     if(['forget','arm','allow','hide'].includes(op))store.delete('lastAlert');
     if(op==='bind'&&/^[a-f0-9]{64}$/.test(value?.key)){
      store.put(value.key,'provider');store.put(value.locale==='he'?'he':'en','language')
     }
     if(op==='allow'||op==='hide')store.put(op==='allow',key);
     if(op==='arm'||op==='resume'&&get.result===undefined)store.put(false,key);
     if(op==='received'&&get.result!==undefined){
      if(get.result===false)store.put(true,key);
      if(['private','preview','unavailable'].includes(value))store.put(value,'lastAlert')
     }
    };
    tx.oncomplete=()=>{
     if(op==='lastAlert')return finish(['private','preview','unavailable'].includes(get.result)?get.result:null);
     if(op==='locale')return finish(['he','en'].includes(get.result)?get.result:null);
     finish(!read||(op==='bound'?!!value&&get.result===value:get.result===true))
    };
    tx.onabort=()=>finish(false)
   }catch{finish(false)}
   finally{db.close()}
  }
 }).catch(()=>false)
}

// Only use provider text on a subscription acknowledged by the linked
// account. The application server key is public. Never copy the endpoint
// or the subscription's encryption material into app storage.
async function genieWaProvider(sub){
 const key=sub?.options?.applicationServerKey;
 if(!key||key.byteLength!==65)return null;
 const digest=await crypto.subtle.digest('SHA-256',key);
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
}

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
async function providerCard(event){
 // A cold start cannot open the dedicated page's live message database.
 // Accept only a proposed notification on the acknowledged subscription.
 // A wake signal or an arbitrary JSON text field is never a preview.
 const sub=await self.registration.pushManager?.getSubscription();
 const key=await genieWaProvider(sub);
 if(!key||!await genieWaReceipt('bound',key))return;
 let notice=event.notification;
 if(!notice){
  let payload;
  try{payload=event.data?.json()}catch{return}
  notice=payload?.notification
 }
 const title=clean(notice?.title,64),body=clean(notice?.body,240);
 if(title&&body&&!/^[\d\s()+.-]+$/.test(title))return {title,body}
}
async function display(event){
 const own=self.registration.scope===self.location.origin+'/iphone/wa-alerts/';
 const locale=own&&await within(genieWaReceipt('locale'),300);
 const he=/^(he|iw)\b/i.test(locale||self.navigator.language);
 const views=await within(self.clients.matchAll({type:'window',includeUncontrolled:true})
  .then(all=>all.filter(v=>inbox(v.url))),500);
 const background=event.isTrusted&&views&&!views.some(v=>v.visibilityState==='visible');
 const options={body:he?'הודעה חדשה ב־WhatsApp':'New WhatsApp message',
  lang:he?'he':'en',dir:he?'rtl':'ltr',icon:'/iphone/icon-192.png',tag:'genie-wa-remote'};
 let card,requested=false;
 if(event.isTrusted&&own){
  card=await within((async()=>{
   if(!await genieWaReceipt('previews'))return;
   requested=true;
   const provider=providerCard(event).catch(()=>null);
   const local=await localCard(views||[]);
   const result=local||await provider;
   if(result&&await genieWaReceipt('previews'))return result
  })(),2150)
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
 if(background)await genieWaReceipt('received',card?'preview':requested?'unavailable':'private')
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
