// Shared by the dedicated WhatsApp push worker and the permissions panel.
// Local display choices and language, receipt flag and a fingerprint of the public
// application server key and a digest of the opaque linked account.
// No endpoint, pairing secrets, sender, time or message.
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
    const read=['read','choice','previews','bound','locale','lastAlert','account','wake'].includes(op);
    const tx=db.transaction('flags',read?'readonly':'readwrite');
    const store=tx.objectStore('flags');
    const key=op==='account'?'account':op==='wake'?'wake':op==='lastAlert'?'lastAlert':op==='locale'?'language':op==='bound'?'provider':
     ['choice','previews','allow','hide','bind'].includes(op)?'previews':'background';
    const get=store.get(key);
    get.onsuccess=()=>{
     if(op==='forget'){store.delete(key);store.delete('provider');store.delete('language');store.delete('account')}
     if(['forget','arm','allow','hide'].includes(op)){store.delete('lastAlert');store.delete('wake')}
     if(op==='bind'&&/^[a-f0-9]{64}$/.test(value?.key)){
      // Apply the default once, in the same transaction as the verified
      // binding. A stored false always wins, including across re-linking.
      if(/^[a-f0-9]{64}$/.test(value.account)){
       store.put(value.account,'account');
       if(get.result===undefined)store.put(true,'previews')
      }
      else store.delete('account');
      store.put(value.key,'provider');store.put(value.locale==='he'?'he':'en','language')
     }
     if(op==='allow'||op==='hide')store.put(op==='allow',key);
     if(op==='arm'||op==='resume'&&get.result===undefined)store.put(false,key);
     if(op==='received'&&get.result!==undefined){
      if(get.result===false)store.put(true,key);
      const kind=value?.kind||value;
      if(['private','preview','unavailable'].includes(kind))store.put(kind,'lastAlert');
      if(genieWakeStates.includes(value?.wake))store.put(value.wake,'wake');else store.delete('wake')
     }
    };
    tx.oncomplete=()=>{
     // Only the settings UI and live client have a default. A cold worker
     // requires the explicit persisted flag and a matching subscription.
     if(op==='choice')return finish(get.result===undefined||get.result===true);
     if(op==='account')return finish(/^[a-f0-9]{64}$/.test(get.result)?get.result:null);
     if(op==='wake')return finish(genieWakeStates.includes(get.result)?get.result:null);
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

const genieWakeStates=['synced','busy','unsupported','storage','assets','timeout','empty','offline','unlinked'];
async function genieWaAccount(account){
 if(typeof account!=='string'||!/^[a-f0-9]{64}$/.test(account))return null;
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(account));
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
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

// BEGIN genieWaCard
// Shared by the page and the push worker. Only pass the engine's response
// for an exact eligible unread revision. Never format the raw push here.
function genieWaCard(detail,he,plainPreview){
 if(!detail||detail.error||typeof detail.group!=='boolean')return null;
 function line(value,limit){
  if(typeof value!=='string'||value.length>4096)return '';
  const clean=value.replace(/[\u0000-\u001f\u007f-\u009f\u200b\u2028-\u202e\u2066-\u2069\ufeff]/g,' ')
   .replace(/\s+/g,' ').trim();
  if(/@(?:s\.whatsapp\.net|g\.us|lid|broadcast|newsletter|hosted|c\.us)\b|GENIE-ASSISTANT|GCF1\./i.test(clean))return '';
  if(clean.length<=limit)return clean;
  const chars=Array.from(clean);
  return chars.length<=limit?clean:chars.slice(0,limit-1).join('').trimEnd()+'…'
 }
 function label(value){
  const name=line(value,64);
  return /^[\d\s()+.\-…]+$/.test(name)?'':name
 }
 const text=typeof detail.text==='string'?detail.text.slice(0,1280):'';
 function caption(){
  // The worker has no DOM. Strip only simple, paired markup at word
  // boundaries, preserving URL paths, file_names and literal punctuation.
  const readable=plainPreview?.(text)??text.replace(/(^|\s)([*_~`])([^\s*_~`](?:[^*_~`\r\n]*?[^\s*_~`])?)\2(?=$|[\s.!?,:;…])/gu,'$1$3');
  return line(readable,200)
 }
 let body;
 switch(detail.kind){
  case 'text':body=caption()||(he?'הודעה חדשה ב־WhatsApp':'New WhatsApp message');break;
  case 'photo':body='📷 '+(caption()||(he?'תמונה':'Photo'));break;
  case 'video':body='🎥 '+(caption()||(he?'סרטון':'Video'));break;
  case 'file':body='📎 '+(caption()||(he?'מסמך':'Document'));break;
  case 'poll':body='📊 '+(caption()||(he?'סקר':'Poll'));break;
  case 'contact':body=he?'👤 איש קשר':'👤 Contact';break;
  case 'location':body=he?'📍 מיקום':'📍 Location';break;
  case 'sticker':body=he?'מדבקה':'Sticker';break;
  case 'audio':body=text==='🎵 Audio'?(he?'🎵 שמע':'🎵 Audio'):(he?'🎙 הודעה קולית':'🎙 Voice message');break;
  default:return null
 }
 const sender=label(detail.sender),name=label(detail.name);
 const title=name||(!detail.group&&sender)||(detail.group?(he?'קבוצה ב־WhatsApp':'WhatsApp group'):'WhatsApp');
 return {title,body:(detail.group&&sender?sender+': ':'')+body}
}
// END genieWaCard
// This module is included only in the provider's push service worker.
// A WebKit worker can use the original SQLite pool directly when the
// installed browser exposes synchronous OPFS here. Never export the DB,
// emulate a second device, or relay messages through an application server.
import {database, name as storeName, sqliteInit, wakeGate} from './wa/worker.js'

const wakeAssets={"engine.wasm.gz":"b376605cd25d197984ce41fbc3e9e5b2f0e7fba597e3ca65ae4a4b4638b124c7","sqlite3.wasm":"179b9ead9276152427a51ff88a9e670fb35a13ff432713f9fdf0a4788ecdb3b5"};

async function storedModule(prefix,name,url){
 const response=await caches.match(url,{cacheName:name}).catch(()=>null);
 if(response)return response.arrayBuffer();
 // Match the installed app's WebKit CacheStorage fallback (public bytes only).
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open(prefix+'offline-shell',1);
  open.onupgradeneeded=()=>open.transaction.abort();
  open.onerror=open.onblocked=()=>reject();
  open.onsuccess=()=>{
   const db=open.result;
   try{
    const tx=db.transaction('files','readonly');
    const get=tx.objectStore('files').get([name,url]);
    tx.oncomplete=()=>resolve(get.result?.bytes);
    tx.onabort=()=>reject()
   }catch{reject()}finally{db.close()}
  }
 })
}

async function wakeModule(file,signal){
 const digest=wakeAssets[file];
 const url=new URL('/iphone/wa/'+file,self.location.origin).href;
 let bytes;
 for(const prefix of ['genie-root-','genie-iphone-']){
  const path=(prefix==='genie-root-'?'iphone/':'')+'wa/'+file;
  bytes=await storedModule(prefix,'modules-'+prefix+path+':'+digest,url).catch(()=>null);
  if(bytes)break
 }
 if(signal.aborted)throw Error('expired');
 if(!bytes){
  // Storage eviction must not allow mixed releases. Only accept this
  // service worker build's two fixed, digest-pinned public binaries.
  const response=await fetch(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal});
  if(!response.ok)throw Error('asset');
  bytes=await response.arrayBuffer()
 }
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 if(signal.aborted||Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')!==digest)throw Error('asset');
 if(!file.endsWith('.gz'))return WebAssembly.compile(bytes);
 const stream=new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
 return WebAssembly.compileStreaming(new Response(stream,{headers:{'Content-Type':'application/wasm'}}))
}

let sqlite, pool, engineModule, waking;
async function prepareWake(signal){
 if(!sqlite){
  self.sqlite3ApiConfig={disable:{vfs:{opfs:true,'opfs-vfs':true,'opfs-wl':true}}};
  const module=await wakeModule('sqlite3.wasm',signal);
  sqlite=await sqliteInit({instantiateWasm(imports,done){
   done(new WebAssembly.Instance(module,imports),module)
  }})
 }
}

async function runWake(binding,until,signal){
 let phase='assets';
 try{
  await Promise.all([prepareWake(signal),engineModule||wakeModule('engine.wasm.gz',signal).then(m=>engineModule=m)]);
  if(signal.aborted||Date.now()>=until)return {status:'timeout'};
  phase='storage';
  // The outer lock lets the foreground wait for this short operation
  // only. Acquire the original lock too, including against older clients.
  return await navigator.locks.request(wakeGate,{ifAvailable:true},gate=>{
   if(!gate)return {status:'busy'};
   return navigator.locks.request(storeName,{ifAvailable:true},async lock=>{
    if(!lock)return {status:'busy'};
    if(signal.aborted||Date.now()>=until)return {status:'timeout'};
    const root=await navigator.storage.getDirectory();
    await root.getDirectoryHandle(storeName);
    if(!pool)pool=await sqlite.installOpfsSAHPoolVfs({name:storeName,directory:'/'+storeName,initialCapacity:6});
    else await pool.unpauseVfs();
    let go,wake;
    const cancel=()=>wake?.cancel?.();
    try{
     if(!pool.getFileNames().includes('/chat.db')||!await wakeAllowed(binding))return {status:'unlinked'};
     if(signal.aborted||Date.now()>=until)return {status:'timeout'};
     go=new Go();
     const instance=await WebAssembly.instantiate(engineModule,go.importObject);
     const budget=until-Date.now();
     if(signal.aborted||budget<150)return {status:'timeout'};
     self.genieStore=database(sqlite,pool);
     self.genieWake=wake={binding,budget};
     signal.addEventListener('abort',cancel,{once:true});
     phase='offline';
     await go.run(instance);
     return signal.aborted?{status:'timeout'}:JSON.parse(wake.result)
    }finally{
     signal.removeEventListener('abort',cancel);
     // The one-shot Go main has returned, unlike the page's worker.
     // Release pending Go runtime timers before the next push.
     for(const timer of go?._scheduledTimeouts?.values()||[])clearTimeout(timer);
     go?._scheduledTimeouts?.clear();
     delete self.genieWake;
     try{self.genieStore?.close()}finally{delete self.genieStore;pool.pauseVfs()}
    }
   })
  })
 }catch{return {status:signal.aborted?'timeout':phase}}
}
async function wakeAllowed(binding){
 return await genieWaReceipt('previews')&&await genieWaReceipt('account')===binding
}
async function coldCard(binding,he,deadline,state){
 if(!self.FileSystemFileHandle?.prototype?.createSyncAccessHandle||!navigator.storage?.getDirectory||
    !navigator.locks||!self.WebSocket||!self.DecompressionStream||!self.WebAssembly?.compileStreaming){
  state.wake='unsupported';return
 }
 if(!waking){
  const abort=new AbortController();
  const timer=setTimeout(()=>abort.abort(),Math.max(0,deadline-Date.now()-150));
  const work=runWake(binding,deadline-250,abort.signal).finally(()=>{clearTimeout(timer);waking=null});
  waking={work,binding}
 }
 if(waking.binding!==binding)return;
 const result=await waking.work;
 if(genieWakeStates.includes(result?.status))state.wake=result.status;
 if(!validTicket(result?.ticket))return;
 const card=genieWaCard(result.detail,he);
 if(!card||!await wakeAllowed(binding))return;
 state.wake='synced';
 return {...card,ticket:result.ticket}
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
async function providerCard(event,canWake,he,deadline,state){
 // No window required. A push may offer a complete notification or
 // simply wake the on-device client. Never accept arbitrary text or IDs.
 const sub=await self.registration.pushManager?.getSubscription();
 const key=await genieWaProvider(sub);
 if(!key||!await genieWaReceipt('bound',key))return;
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
 const binding=await genieWaReceipt('account');
 if(!binding)return;
 state.wake='timeout';
 return coldCard(binding,he,deadline,state)
}
async function display(event){
 const deadline=Date.now()+5800,state={};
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
   const local=await localCard(views||[]);
   const result=local||await providerCard(event,background,he,deadline,state);
   if(result&&await genieWaReceipt('previews'))return result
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
