// Only an authenticated local WhatsApp session can register with WhatsApp.
// Reuse an existing browser grant. Never request permission on a timer,
// during reconnection, or in response to an untrusted synthetic click.
window.genieWaPush=(()=>{
 const scope='/iphone/wa-alerts/',worker='/iphone/wa-push-sw.js',pref='genie.iphone.wa.remote.v1';
 const choice='genie.iphone.wa.background.v1',later='genie.iphone.wa.prompt.v1';
 let retryTimer=0,active=null;
 let session=null,queue=Promise.resolve(),generation=0,unconfirmed=false;
 const supported=()=>isSecureContext&&navigator.serviceWorker?.getRegistration&&
  'PushManager' in window&&typeof window.Notification?.requestPermission==='function';
 const serial=task=>{const next=queue.then(task,task);queue=next.catch(()=>{});return next};
 const saved=()=>{try{return localStorage.getItem(pref)}catch{return null}};
 function automatic(){
  try{
   const prefValue=localStorage.getItem(choice);
   if(prefValue==='0')return false;
   if(saved()||prefValue==='1')return true;
   return !localStorage.getItem(later)&&localStorage.getItem('genie.iphone.wa.alerts.v1')!=='0'
  }catch{return false}
 }
 const update=()=>window.dispatchEvent(new Event('geniepushchange'));
 async function own(){
  const registration=await navigator.serviceWorker.getRegistration(scope);
  return registration?.scope===location.origin+scope?registration:null
 }
 async function remove(){
  await genieWaReceipt('forget');
  const reg=await own();
  if(reg){
   const sub=await reg.pushManager.getSubscription();
   if(sub&&!await sub.unsubscribe()&&await reg.pushManager.getSubscription())throw Error('unsubscribe');
   for(const item of await reg.getNotifications?.()||[])item.close();
   await reg.unregister()
  }
  localStorage.removeItem(pref);
  unconfirmed=false;update()
 }
 async function status(){
  if(!supported())return 'unavailable';
  const linked=saved();
  if(Notification.permission==='denied')return linked?'paused':'denied';
  if(linked){
   if(Notification.permission!=='granted')return 'paused';
   const sub=await (await own())?.pushManager.getSubscription();
   if(sub&&!unconfirmed&&(!session||session.account===linked))return 'enabled';
   return session?'unconfirmed':'paused'
  }
  return session?unconfirmed?'unconfirmed':'off':'offline'
 }
 async function activate(){
  const reg=await navigator.serviceWorker.register(worker,{scope,type:'module',updateViaCache:'none'});
  const sw=reg.installing||reg.waiting||reg.active;
  if(!sw||sw.scriptURL!==location.origin+worker||reg.scope!==location.origin+scope)throw Error('worker');
  if(sw.state!=='activated')await new Promise((resolve,reject)=>{
   const finish=ok=>{clearTimeout(timer);sw.removeEventListener('statechange',check);ok?resolve():reject(Error('worker'))};
   const check=()=>{if(sw.state==='activated')finish(true);else if(sw.state==='redundant')finish(false)};
   const timer=setTimeout(()=>finish(false),12000);
   sw.addEventListener('statechange',check);check()
  });
  return reg
 }
 async function subscribe(target,epoch){
  const valid=()=>epoch===generation&&target===session&&Notification.permission==='granted'&&automatic();
  if(!valid())throw Error('changed');
  if(saved()&&saved()!==target.account)await remove();
  const {key}=await target.post({op:'browserPushKey'});
  if(!valid()||!/^B[\w-]{86}$/.test(key))throw Error('key');
  const bytes=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
  const reg=await activate();
  let sub=await reg.pushManager.getSubscription();
  if(!valid())throw Error('changed');
  if(sub&&new Uint8Array(sub.options?.applicationServerKey).join()!==bytes.join()){
   if(!await sub.unsubscribe())throw Error('changed');
   sub=null
  }
  const fresh=!sub||saved()!==target.account;
  try{
   if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
   if(!valid())throw Error('changed');
   const result=await target.post({op:'browserPushRegister',key,value:sub.toJSON()});
   if(!valid()||result?.ok!==true)throw Error('unconfirmed');
   await genieWaReceipt(fresh?'arm':'resume');
   const bound=await window.genieWaPreview?.bind?.(sub,target.account);
   if(!valid())throw Error('changed');
   localStorage.setItem(pref,target.account);
   localStorage.setItem(choice,'1');
   // A failed local binding must leave an otherwise working private
   // subscription in place. Repair it on the next eligible connection.
   target.repair=bound===false;
   unconfirmed=target.repair;update();return true
  }catch(error){
   if(fresh&&sub){
    await genieWaReceipt('forget');
    await sub.unsubscribe().catch(()=>{})
   }
   throw error
  }
 }
 function cancelRetry(){clearTimeout(retryTimer);retryTimer=0}
 function retry(target,epoch){
  if(epoch!==generation||target!==session||document.hidden||navigator.onLine===false||
     Notification.permission!=='granted'||!automatic()||target.attempt>=3)return;
  cancelRetry();
  retryTimer=setTimeout(()=>{
   retryTimer=0;
   if(epoch===generation&&target===session)repair()
  },[5000,30000,120000][target.attempt++])
 }
 function register(target,epoch){
  if(active?.epoch===epoch)return active.work;
  cancelRetry();
  const valid=()=>epoch===generation&&target===session;
  const work=serial(()=>subscribe(target,epoch)).then(ok=>{
   if(valid()){
    if(target.repair)retry(target,epoch);
    else{
     target.attempt=0;target.checked=Date.now();
     document.getElementById('waAlertOffer')?.remove()
    }
   }
   return ok
  },error=>{
   if(valid()&&Notification.permission==='granted'&&automatic()){
    unconfirmed=true;update();retry(target,epoch)
   }
   throw error
  }).finally(()=>{if(active?.work===work)active=null});
  active={epoch,work};
  return work
 }
 async function enable(){
  const target=session;
  if(!target||!supported())throw Error('offline');
  if(target.requesting)return target.requesting;
  if(active?.epoch===generation)return active.work;
  const epoch=++generation;
  cancelRetry();
  const request=(async()=>{
   // Keep this prompt in the original trusted gesture, before any I/O.
   if(Notification.permission==='denied'||Notification.permission!=='granted'&&await Notification.requestPermission()!=='granted')throw Error('permission');
   if(epoch!==generation||session!==target)throw Error('changed');
   localStorage.setItem(choice,'1');
   localStorage.removeItem(later);
   window.geniePush?.wa?.refresh();
   return register(target,epoch)
  })();
  target.requesting=request;
  try{return await request}finally{target.requesting=null}
 }
 function disable(){
  localStorage.setItem(choice,'0');
  generation++;cancelRetry();
  document.getElementById('waAlertOffer')?.remove();
  return serial(remove)
 }
 function offer(){
  const inbox=document.querySelector('#contacts');
  if(!inbox||document.getElementById('waAlertOffer'))return;
  try{if(localStorage.getItem(later)||!automatic())return}catch{return}
  const row=document.createElement('div'),button=document.createElement('button'),close=document.createElement('button');
  const he=document.documentElement.lang==='he';
  row.id='waAlertOffer';
  button.type=close.type='button';
  button.textContent=he?'הפעלת התראות WhatsApp':'Enable WhatsApp alerts';
  const hint=document.createElement('span');
  hint.textContent=window.genieWaPreview?.enabled?.()===false?
   (he?'גם כשג׳יני סגורה':'Even when Genie is closed'):
   (he?'כולל שם והודעה במסך הנעילה':'Include names and messages on the Lock Screen');
  button.append(hint);
  close.textContent='×';close.setAttribute('aria-label',he?'אחר כך':'Later');
  function hide(){
   row.remove();
   try{localStorage.setItem(later,'1')}catch{}
  }
  button.onclick=async e=>{
   if(!e.isTrusted||button.disabled||!row.isConnected)return;
   button.disabled=close.disabled=true;
   try{await enable();row.remove()}catch{
    if(Notification.permission==='denied'||Notification.permission==='default')hide();
    else{
     hint.textContent=he?'לא הצלחנו להתחבר. לחצו כדי לנסות שוב':'Couldn’t connect. Tap to try again';
     button.disabled=close.disabled=false
    }
   }
  };
  close.onclick=e=>{if(e.isTrusted)hide()};
  row.append(button,close);inbox.insertBefore(row,document.getElementById('chatRows'))
 }
 // Permission can change outside Genie. Recheck on return, never by polling.
 function repair(){
  const target=session;
  if(!target||target.requesting||!supported()||!automatic())return;
  if(Notification.permission!=='granted'){
   target.checked=0;cancelRetry();
   if(Notification.permission==='default')offer();
   else document.getElementById('waAlertOffer')?.remove();
   return
  }
  if(document.hidden||navigator.onLine===false||active?.epoch===generation||retryTimer)return;
  if(target.checked&&Date.now()-target.checked<20*60*1000&&!unconfirmed)return;
  register(target,generation).catch(()=>{})
 }
 function linked(account,post){
  if(!account){
   if(saved()||session)window.genieWaPreview?.reset?.();
   session=null;generation++;cancelRetry();
   document.getElementById('waAlertOffer')?.remove();
   if(supported())serial(remove).catch(()=>{});
   return
  }
  if(session?.account===account&&session.post===post)return;
  cancelRetry();generation++;
  session={account,post,attempt:0};
  unconfirmed=false;update();
  if(!supported())return;
  if(saved()&&saved()!==account){
   window.genieWaPreview?.reset?.();
   const epoch=generation;
   serial(remove).then(()=>{if(epoch===generation)repair()}).catch(()=>{});
   return
  }
  repair()
 }
 function offline(){
  if(session){
   session=null;generation++;cancelRetry();
   document.getElementById('waAlertOffer')?.remove();update()
  }
 }
 window.addEventListener?.('storage',event=>{
  if(event.key!==choice)return;
  if(event.newValue==='0'){
   generation++;cancelRetry();
   document.getElementById('waAlertOffer')?.remove()
  }else if(session){session.checked=0;repair()}
  update()
 });
 window.addEventListener?.('online',repair);
 window.addEventListener?.('pageshow',repair);
 window.addEventListener?.('focus',repair);
 document.addEventListener?.('visibilitychange',()=>{if(document.hidden)cancelRetry();else repair()});
 return Object.freeze({status,enable,disable,linked,offline,repair,received:()=>genieWaReceipt('read'),lastAlert:()=>genieWaReceipt('lastAlert'),wake:()=>genieWaReceipt('wake')})
})();
