// One explicit sender per installation. Only the approved Iroh peer gets the
// subscription. The service worker never receives the agent's identity.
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
  const old=saved();
  if(old?.peer!==row.peer||old.key!==row.key||Notification.permission!=='granted')return;
  row.conn.write({kind:'webPush',op:'visibility',hidden:document.hidden}).catch(()=>{})
 }
 document.addEventListener('visibilitychange',()=>{peers.forEach(visibility);wa.refresh()});
 function frame(peer,conn,m){
  if(m.kind==='webPushKey'){
   if(peer.scope==='agent'&&supported()&&typeof m.key==='string'&&/^B[\w-]{86}$/.test(m.key)&&bytes(m.key)[0]===4){
    const row={peer:peer.key,conn,key:m.key,name:peer.name};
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
  async function dismiss(job){
   try{
    const registration=await ready();
    if(!registration.getNotifications)return;
    const all=await registration.getNotifications();
    if(job!==session)return;
    for(const n of all){
     const ticket=n.data?.waTicket;
     if(!ticket||n.tag!=='genie-wa-'+ticket)continue;
     const jid=job?.active.get(ticket);
     if(!jid||reading(job,jid))n.close()
    }
   }catch{}
  }
  function stop(disable){
   const old=session;
   session=null;
   if(old){
    clearTimeout(old.timer);
    if(disable)old.read('disable').catch(()=>{})
   }
  }
  async function display(job,row){
   const registration=await ready();
   if(!current(job)||reading(job,row.jid))return;
   await registration.showNotification('Genie',options(row.ticket));
   if(!current(job)||reading(job,row.jid))dismiss(session);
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
    const active=new Map(),fresh=[];
    for(const row of result.alerts){
     if(typeof row?.ticket!=='string'||typeof row.event!=='string'||!opaque.test(row.ticket)||!opaque.test(row.event)||
        !(row.count>0)||typeof row.jid!=='string'||!row.jid)continue;
     active.set(row.ticket,row.jid);
     if(job.seen.has(row.event))continue;
     job.seen.add(row.event);
     if(job.seen.size>256)job.seen.delete(job.seen.values().next().value);
     if(job.started&&!reading(job,row.jid))fresh.push(row)
    }
    const changed=!job.started||[...job.active.keys()].some(t=>!active.has(t));
    job.active=active;
    if(changed)dismiss(job);
    job.started=true;job.retry=0;
    for(const row of fresh){
     if(!current(job))return;
     try{await display(job,row)}catch{job.seen.delete(row.event)}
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
   }else if(!document.hidden)dismiss(session)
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
   save(true);refresh();return true
  }
  async function disable(){
   save(false);stop(true);await dismiss(null);return true
  }
  async function test(){
   const registration=await ready();
   if(status()!=='enabled')throw Error('permission');
   await registration.showNotification('Genie',options(null));return true
  }
  window.addEventListener?.('storage',e=>{if(e.key===pref){off=e.newValue==='0';refresh()}});
  return {connect,refresh,status,enable,disable,test}
 })();
 return {supported,frame,disconnect,unlink,senderName:()=>saved()?.name||offered?.name,status,enable,disable,test,
  wa,whatsapp:wa.connect}
})();
