// BEGIN genieWaCard
// Shared by the page and the push worker. Only pass a locally resolved
// eligible unread revision. Never format untrusted push payloads here.
function genieWaCard(detail,he,plainPreview){
 return genieMessageCard(detail,he,'WhatsApp',plainPreview)
}
function genieMessageCard(detail,he,provider,plainPreview){
 if(!detail||detail.error||typeof detail.group!=='boolean')return null;
 function line(value,limit){
  if(typeof value!=='string'||value.length>4096)return '';
  const clean=value.replace(/[\u0000-\u001f\u007f-\u009f\u200b\u2028-\u202e\u2066-\u2069\ufeff]/g,' ')
   .replace(/\s+/g,' ').trim();
  if(/@(?:s\.whatsapp\.net|g\.us|lid|broadcast|newsletter|hosted|c\.us)\b|GENIE-ASSISTANT|GCF1\.|GD1-[\w-]{16}/i.test(clean))return '';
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
  case 'text':body=caption()||(he?'הודעה חדשה ב־'+provider:'New '+provider+' message');break;
  case 'photo':body='📷 '+(caption()||(he?'תמונה':'Photo'));break;
  case 'video':body='🎥 '+(caption()||(he?'סרטון':'Video'));break;
  case 'file':body='📎 '+(caption()||(he?'מסמך':'Document'));break;
  case 'poll':body='📊 '+(caption()||(he?'סקר':'Poll'));break;
  case 'contact':body=he?'👤 איש קשר':'👤 Contact';break;
  case 'location':body=he?'📍 מיקום':'📍 Location';break;
  case 'sticker':body=he?'מדבקה':'Sticker';break;
  case 'audio':body=detail.fileAudio||text==='🎵 Audio'?(he?'🎵 שמע':'🎵 Audio'):(he?'🎙 הודעה קולית':'🎙 Voice message');break;
  default:return null
 }
 const sender=label(detail.sender),name=label(detail.name);
 const title=name||(!detail.group&&sender)||(detail.group?(he?'קבוצה ב־'+provider:provider+' group'):provider);
 return {title,body:(detail.group&&sender?sender+': ':'')+body}
}
// END genieWaCard

// One explicit sender per installation. Only the approved Iroh peer gets
// the subscription. A push never carries the sender's name or message.
window.geniePush=(()=>{
 const peers=new Map(),pending=new Map(),pref='genie.iphone.sender';
 let offered=null;
 const supported=()=>isSecureContext&&'serviceWorker' in navigator&&'PushManager' in window&&
  'Notification' in window&&typeof Notification.requestPermission==='function';
 const saved=()=>{try{return JSON.parse(localStorage.getItem(pref))}catch{return null}};
 const bytes=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
 const matches=(sub,row)=>{
  if(!sub||!row)return false;
  const key=sub.options?.applicationServerKey;
  return !key||new Uint8Array(key).join()===bytes(row.key).join()
 };
 function ready(){
  let timer;
  return Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(Error('worker')),15000)
  })]).finally(()=>clearTimeout(timer))
 }
 function ask(row,op,sub){
  const id=crypto.randomUUID().replaceAll('-','');
  return new Promise((resolve,reject)=>{
   if(peers.get(row.peer)!==row)return reject(Error('offline'));
   const finish=ok=>{
    clearTimeout(timer);pending.delete(id);
    if(ok)resolve(true);else reject(Error('push'))
   };
   const timer=setTimeout(()=>finish(false),14500);
   pending.set(id,{row,finish});
   row.conn.write({kind:'webPush',id,op,...(sub?{key:row.key,value:sub.toJSON()}:{})}).catch(()=>finish(false))
  })
 }
 function visibility(row){
  if(!document.hidden)delete row.recent;
  const old=saved();
  if(old?.peer!==row.peer||old.key!==row.key||Notification.permission!=='granted')return;
  row.conn.write({kind:'webPush',op:'visibility',hidden:document.hidden}).catch(()=>{})
 }
 document.addEventListener('visibilitychange',()=>{peers.forEach(visibility);wa.refresh()});
 function frame(peer,conn,m){
  if(m.kind==='webPushKey'){
   if(peer.scope==='agent'&&supported()&&typeof m.key==='string'&&/^B[\w-]{86}$/.test(m.key)&&bytes(m.key)[0]===4){
    const row={peer:peer.key,profile:peer,conn,key:m.key,name:peer.name};
    peers.set(peer.key,row);
    const old=saved();
    if(old?.peer===peer.key&&old.key===m.key&&Notification.permission==='granted'){
     ready().then(reg=>reg.pushManager.getSubscription()).then(sub=>{
      if(matches(sub,row)&&saved()?.peer===row.peer)return ask(row,'subscribe',sub).then(()=>visibility(row))
     }).catch(()=>{})
    }
    window.dispatchEvent(new Event('geniepushchange'))
   }
   return true
  }
  if(m.kind==='webPushResult'){
   const job=pending.get(m.id);
   if(job&&job.row.conn===conn)job.finish(m.ok===true);
   return true
  }
  return false
 }
 function disconnect(peer,conn){
  if(peers.get(peer.key)?.conn!==conn)return;
  peers.delete(peer.key);
  for(const job of pending.values())if(job.row.conn===conn)job.finish(false);
  window.dispatchEvent(new Event('geniepushchange'))
 }
 // A content-free wake can borrow the latest local unread from the
 // subscribed peer. Remember only an ID on the live connection, never
 // store another copy, and consume the candidate at most once.
 function agentUnread(peer,post){
  const row=peers.get(peer.key);
  if(row&&document.hidden&&window.genieMessagePreviews?.enabled())row.recent=post.id
 }
 async function agentCard(){
  const old=saved(),row=peers.get(old?.peer);
  if(!row?.recent||row.key!==old?.key||!document.hidden||Notification.permission!=='granted')return;
  const sub=await (await ready()).pushManager.getSubscription();
  if(!sub?.options?.applicationServerKey||!matches(sub,row)||!await window.genieMessagePreviews.allowed())return;
  const current=saved();
  if(!document.hidden||peers.get(old.peer)!==row||current?.peer!==old.peer||current.key!==row.key||
     Notification.permission!=='granted'||!row.profile.unread)return;
  const post=row.profile.posts.at(-1);
  if(!post||post.mine||post.id!==row.recent||Date.now()-post.at>10000||Date.now()<post.at)return;
  delete row.recent;
  const he=document.documentElement.lang==='he';
  return genieMessageCard({group:false,name:old.name,text:post.text,kind:post.voice?'audio':'text'},he,'Genie')
 }
 navigator.serviceWorker?.addEventListener?.('message',event=>{
  const port=event.ports?.[0];
  if(!event.isTrusted||!event.source||event.source!==navigator.serviceWorker.controller||
     event.data?.kind!=='genie-agent-preview'||!port)return;
  agentCard().catch(()=>null).then(card=>port.postMessage(card||null)).finally(()=>port.close())
 });
 async function status(){
  if(!supported())return 'unavailable';
  if(Notification.permission==='denied')return 'denied';
  const old=saved();
  if(old){
   const row=peers.get(old.peer),sub=await (await ready()).pushManager.getSubscription();
   if(matches(sub,old))return row&&row.key===old.key?'enabled':'offline';
   localStorage.removeItem(pref)
  }
  offered=peers.values().next().value;
  return offered?'off':'pair'
 }
 async function enable(){
  const row=offered;
  if(!row||peers.get(row.peer)!==row||saved())throw Error('pair');
  // No async work before the native permission request on Safari.
  if(await Notification.requestPermission()!=='granted')return false;
  const pm=(await ready()).pushManager;
  const existing=await pm.getSubscription();
  if(existing&&!matches(existing,row))await existing.unsubscribe();
  const sub=matches(existing,row)?existing:await pm.subscribe({userVisibleOnly:true,applicationServerKey:bytes(row.key)});
  try{
   await ask(row,'subscribe',sub);
   if(peers.get(row.peer)!==row)throw Error('offline');
   localStorage.setItem(pref,JSON.stringify({peer:row.peer,key:row.key,name:row.name}));
   visibility(row);
   return true
  }catch(err){
   await sub.unsubscribe().catch(()=>{});
   ask(row,'unsubscribe').catch(()=>{});
   throw err
  }
 }
 async function disable(){
  const row=peers.get(saved()?.peer);
  if(row)delete row.recent;
  if(row)ask(row,'unsubscribe').catch(()=>{});
  const sub=await (await ready()).pushManager.getSubscription();
  if(sub&&!(await sub.unsubscribe()))throw Error('unsubscribe');
  localStorage.removeItem(pref);
  return true
 }
 function unlink(p){
  if(saved()?.peer===p.key)disable().catch(()=>{})
 }
 function test(){
  const old=saved(),row=peers.get(old?.peer);
  if(!row||row.key!==old.key)throw Error('offline');
  return ask(row,'test')
 }
 // WhatsApp belongs to the local linked worker. Never share an alert,
 // conversation identifier or subscription with a peer or a push server.
 const wa=(()=>{
  const pref='genie.iphone.wa.alerts.v1',opaque=/^[a-f0-9]{32}$/;
  let source=null,session=null,off=false;
  try{off=localStorage.getItem(pref)==='0'}catch{}
  function status(){
   if(!isSecureContext||!navigator.serviceWorker||typeof window.Notification?.requestPermission!=='function')return 'unavailable';
   if(Notification.permission==='denied')return 'denied';
   return !off&&Notification.permission==='granted'?'enabled':'off'
  }
  function save(value){
   off=!value;
   try{localStorage.setItem(pref,value?'1':'0')}catch{}
   window.dispatchEvent(new Event('geniepushchange'))
  }
  function current(job){return session===job&&status()==='enabled'}
  const reading=(job,jid)=>!document.hidden&&!!job.read.isOpen?.(jid);
  function options(ticket){
   const he=/^(he|iw)\b/i.test(document.documentElement.lang);
   const body=ticket?(he?'הודעה חדשה ב־WhatsApp':'New WhatsApp message'):
    (he?'התראות WhatsApp פעילות':'WhatsApp alerts are on');
   return {body,lang:he?'he':'en',dir:he?'rtl':'ltr',icon:'/iphone/icon-192.png',
    tag:ticket?'genie-wa-'+ticket:'genie-wa-test',...(ticket?{data:{waTicket:ticket}}:{})}
  }
  const previews=()=>window.genieWaPreview?.enabled?.()===true;
  async function background(){
   try{return await window.genieWaPreview?.registration?.()}catch{return null}
  }
  // The only source of display text is a local read of this exact revision.
  // Never interpolate push payloads, raw addresses, media URLs or alert metadata.
  async function preview(job,row){
   if(!previews()||!job.read.preview||typeof row.version!=='string'||!opaque.test(row.version))return;
   const detail=await job.read.preview(row.ticket,row.version);
   if(!previews()||detail?.error||window.genieMessagePreviews&&!await window.genieMessagePreviews.allowed())return;
   // The engine returns {} for a stale, deleted, hidden or muted message.
   const opts=options(row.ticket);
   const card=genieWaCard(detail,opts.lang==='he',window.genieIphone?.plainPreview);
   if(!card)return null;
   opts.body=card.body;
   opts.dir='auto';
   if(Number.isSafeInteger(detail.time)&&detail.time>0)opts.timestamp=detail.time;
   return {title:card.title,options:opts}
  }
  // A background wake can race live sync. Keep only one short-lived ticket,
  // never the message text. Resolve again before handing it to the push worker.
  function forget(job){
   clearTimeout(job.expiry);job.recent=null
  }
  function remember(job,row){
   const recent={row,until:Date.now()+5000};
   forget(job);job.recent=recent;
   job.expiry=setTimeout(()=>forget(job),5000);
   job.waiting?.(recent)
  }
  async function previewForPush(){
   const job=session;
   if(!job||!current(job)||!previews()||job.waiting||!job.started)return null;
   const recent=job.recent||await new Promise(resolve=>{
    const timer=setTimeout(()=>job.waiting?.(null),1200);
    job.waiting=value=>{clearTimeout(timer);job.waiting=null;resolve(value)}
   });
   if(!recent||job.recent!==recent)return null;
   forget(job);
   const {row,until}=recent;
   const valid=()=>current(job)&&previews()&&Date.now()<until&&!reading(job,row.jid)&&
    job.active.get(row.ticket)?.version===row.version;
   if(!valid())return null;
   const result=await preview(job,row).catch(()=>null);
   return result&&valid()?result:null
  }
  function dismiss(job,edited){
   // A stalled Home Screen registration must not delay clearing a read
   // message from the separate WhatsApp notification registration.
   const close=reg=>dismissFrom(reg,job,edited);
   return Promise.all([ready().then(close).catch(()=>{}),background().then(close)])
  }
  async function dismissFrom(registration,job,edited){
   try{
    if(!registration?.getNotifications)return;
    const all=await registration.getNotifications();
    if(job!==session)return;
    for(const n of all){
     const ticket=n.data?.waTicket;
     if(!ticket||n.tag!=='genie-wa-'+ticket)continue;
     const row=job?.active.get(ticket);
     const rich=n.title&&(n.title!=='Genie'||n.body!==options(ticket).body);
     if(!row||reading(job,row.jid)||rich&&(!previews()||edited?.get(ticket)===row))n.close()
    }
   }catch{}
  }
  function stop(disable){
   const old=session;
   session=null;
   if(old){
    forget(old);old.waiting?.(null);
    clearTimeout(old.timer);
    if(disable)old.read('disable').catch(()=>{})
   }
  }
  async function display(job,row,share){
   const remote=previews()&&await background();
   const registration=remote||await ready();
   if(!current(job)||reading(job,row.jid))return;
   const rich=await preview(job,row);
   if(rich===null||!current(job)||reading(job,row.jid))return;
   if(rich&&previews()){
    if(share)remember(job,row);
    await registration.showNotification(rich.title,rich.options)
   }else{
    const local=remote?await ready():registration;
    if(!current(job)||reading(job,row.jid))return;
    await local.showNotification('Genie',options(row.ticket))
   }
   if(!current(job)||reading(job,row.jid)||rich&&!previews())dismiss(session);
   else if(document.hidden)navigator.setAppBadge?.().catch(()=>{})
  }
  // Each watch blocks for a committed change (or a 25 s heartbeat).
  // Start is a snapshot, never permission to replay old unread messages.
  async function watch(job){
   if(!current(job))return;
   try{
    const result=await job.read(job.started?'watch':'start');
    if(!current(job))return;
    if(result?.unlinked){stop(false);dismiss(null);return}
    if(!Array.isArray(result?.alerts))throw Error('connection');
    const active=new Map(),fresh=[],edited=new Map();
    let arrivals=0;
    for(const entry of result.alerts){
     const {ticket,event,jid,version,count}=entry||{};
     if(typeof ticket!=='string'||typeof event!=='string'||!opaque.test(ticket)||!opaque.test(event)||
        !(count>0)||typeof jid!=='string'||!jid)continue;
     const row={ticket,event,jid,version};
     active.set(ticket,row);
     const prior=job.active.get(ticket);
     if(prior?.event===event&&prior.version!==version)edited.set(ticket,row);
     if(job.seen.has(row.event))continue;
     job.seen.add(row.event);
     if(job.seen.size>256)job.seen.delete(job.seen.values().next().value);
     if(job.started){
      arrivals++;
      if(!reading(job,row.jid))fresh.push(row)
     }
    }
    const changed=!job.started||[...job.active.keys()].some(t=>!active.has(t));
    job.active=active;
    if(changed||edited.size)dismiss(job,edited);
    const last=job.recent?.row;
    if(last&&(arrivals||active.get(last.ticket)?.version!==last.version))forget(job);
    // A push has no trusted chat ID. Never pick between simultaneous arrivals.
    if(arrivals>1||arrivals&&last&&last.jid!==fresh[0]?.jid)job.ambiguousUntil=Date.now()+5000;
    job.started=true;job.retry=0;
    for(const row of fresh){
     if(!current(job))return;
     try{await display(job,row,!(job.ambiguousUntil>Date.now()))}catch{job.seen.delete(row.event)}
    }
   }catch{job.retry=Math.min(30000,(job.retry||750)*2)}
   if(current(job))job.timer=setTimeout(()=>watch(job),job.retry||20)
  }
  function refresh(){
   if(!source||status()!=='enabled'){
    if(session){stop(true);dismiss(null)}
   }else if(!session){
    session={read:source,active:new Map(),seen:new Set(),started:false};
    watch(session)
   }else{
    if(!previews()){forget(session);session.waiting?.(null)}
    if(!document.hidden||!previews())dismiss(session)
   }
  }
  function connect(fn,clear=true){
   if(fn!==source){stop(false);source=fn}
   if(!fn){if(clear)dismiss(null)}
   else refresh()
  }
  async function enable(){
   if(status()==='unavailable')return false;
   if(Notification.permission!=='granted'&&await Notification.requestPermission()!=='granted')return false;
   const reg=await ready();
   if(typeof reg.showNotification!=='function')throw Error('worker');
   save(true);refresh();window.genieWaPush?.repair?.();return true
  }
  async function disable(){
   save(false);stop(true);await dismiss(null);return true
  }
  async function test(){
   const registration=await ready();
   if(status()!=='enabled')throw Error('permission');
   const sample=options(null);
   if(previews()){
    sample.body=sample.lang==='he'?'כך תיראה תצוגה מקדימה של הודעה.':'This is a sample message preview.';
    await registration.showNotification(sample.lang==='he'?'בדיקה · WhatsApp':'Test · WhatsApp',sample)
   }else await registration.showNotification('Genie',sample);
   return true
  }
  window.addEventListener?.('storage',e=>{if(e.key===pref){off=e.newValue==='0';refresh()}});
  return {connect,refresh,status,enable,disable,test,previewForPush}
 })();
 // Telegram and Genie Direct have a live client, not a remote push sender.
 // Respect the system grant and keep an explicit local off choice. The
 // randomly generated tags never reveal a chat or contact.
 const inbox=(()=>{
  const pref='genie.iphone.inbox.alerts.v1',prefix='genie-local-';
  const seen=new Set(),active=new Map();
  function status(){
   if(!isSecureContext||!navigator.serviceWorker||typeof window.Notification?.requestPermission!=='function')return 'unavailable';
   if(Notification.permission==='denied')return 'denied';
   try{
    const setting=localStorage.getItem(pref);
    return Notification.permission==='granted'&&(setting==null||setting==='1')?'enabled':'off'
   }catch{return 'unavailable'}
  }
  function save(on){
   localStorage.setItem(pref,on?'1':'0');
   window.dispatchEvent(new Event('geniepushchange'))
  }
  function options(kind,tag){
   const he=/^(he|iw)\b/i.test(document.documentElement.lang);
   const body=kind==='telegram'?(he?'הודעה חדשה בטלגרם':'New message on Telegram'):
    kind==='direct'?(he?'הודעה חדשה בג׳יני':'New message in Genie'):
     (he?'התראות השיחות פעילות':'Chat alerts are on');
   return {body,lang:he?'he':'en',dir:he?'rtl':'ltr',icon:'/iphone/icon-192.png',tag}
  }
  async function close(tags){
   try{
    const reg=await ready();
    for(const alert of await reg.getNotifications?.()||[]){
     if(tags?tags.has(alert.tag):alert.tag?.startsWith(prefix))alert.close()
    }
   }catch{}
  }
  function clear(kind,jid){
   const tags=new Set();
   for(const [key,slot] of active){
    if(slot.kind===kind&&(jid===undefined||slot.jid===jid)){
     tags.add(slot.tag);active.delete(key)
    }
   }
   if(tags.size)return close(tags)
  }
  async function notify(kind,jid,id,stillUnread,preview){
   if(!['telegram','direct'].includes(kind)||status()!=='enabled'||!jid||!id||typeof stillUnread!=='function')return;
   const key=JSON.stringify([kind,jid]),event=JSON.stringify([key,id]);
   if(seen.has(event))return;
   seen.add(event);if(seen.size>320)seen.delete(seen.values().next().value);
   try{
    if(!stillUnread())return;
    const tag=active.get(key)?.tag||prefix+Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
    const slot={tag,kind,jid};
    active.delete(key);active.set(key,slot);
    if(active.size>64){
     const oldest=active.values().next().value;
     clear(oldest.kind,oldest.jid)
    }
    const reg=await ready();
    const valid=()=>status()==='enabled'&&active.get(key)===slot&&stillUnread();
    if(!valid())return;
    const show=typeof preview==='function'&&await window.genieMessagePreviews?.allowed();
    if(!valid())return;
    const opts=options(kind,tag),he=opts.lang==='he';
    let card;
    if(show&&window.genieMessagePreviews.enabled()){
     try{card=genieMessageCard(preview(),he,kind==='telegram'?(he?'טלגרם':'Telegram'):(he?'ג׳יני':'Genie'))}catch{}
    }
    if(card){opts.body=card.body;opts.dir='auto'}
    await reg.showNotification(card?.title||'Genie',opts);
    if(!valid()||card&&!window.genieMessagePreviews.enabled()){
     if(active.get(key)?.tag!==tag||active.get(key)===slot)await close(new Set([tag]))
    }else if(document.hidden)navigator.setAppBadge?.().catch(()=>{})
   }catch{seen.delete(event)}
  }
  async function enable(){
   if(status()==='unavailable'||Notification.permission!=='granted'&&await Notification.requestPermission()!=='granted')return false;
   if(typeof (await ready()).showNotification!=='function')return false;
   save(true);return true
  }
  let deferred=null;
  function reveal(){
   if(document.hidden||!deferred)return;
   const {tag,expires}=deferred;
   deferred=null;
   if(Date.now()>=expires||status()!=='enabled')return;
   for(const [key,slot] of active){
    if(slot.tag!==tag)continue;
    active.delete(key);
    window.genieIphone?.openAlert(slot.kind,slot.jid);
    break
   }
  }
  navigator.serviceWorker?.addEventListener?.('message',event=>{
   if(!event.isTrusted||!event.source||event.source!==navigator.serviceWorker.controller||
    event.data?.kind!=='genie-local-open'||!/^genie-local-[a-f0-9]{32}$/.test(event.data.tag))return;
   deferred={tag:event.data.tag,expires:Date.now()+5000};
   reveal()
  });
  document.addEventListener('visibilitychange',reveal);
  async function disable(){save(false);active.clear();deferred=null;await close();return true}
  async function test(){
   const reg=await ready();
   if(status()!=='enabled')return false;
   await reg.showNotification('Genie',options('test',prefix+'test'));return true
  }
  return Object.freeze({status,enable,disable,test,notify,clear})
 })();
 return {inbox,supported,frame,agentUnread,disconnect,unlink,senderName:()=>saved()?.name||offered?.name,status,enable,disable,test,
  wa,whatsapp:wa.connect}
})();
