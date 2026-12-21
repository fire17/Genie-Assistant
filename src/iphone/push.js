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
 document.addEventListener('visibilitychange',()=>peers.forEach(visibility));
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
 return {supported,frame,disconnect,unlink,senderName:()=>saved()?.name||offered?.name,status,enable,disable,test}
})();
