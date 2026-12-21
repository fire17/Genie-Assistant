// The browser keeps subscription material. A provider only receives its
// own subscription after explicit opt-in using its authenticated server key.
window.genieWaPush=(()=>{
 const scope='/iphone/wa-alerts/',worker='/iphone/wa-push-sw.js',pref='genie.iphone.wa.remote.v1';
 let session=null,queue=Promise.resolve(),generation=0,unconfirmed=false;
 const supported=()=>isSecureContext&&navigator.serviceWorker?.getRegistration&&
  'PushManager' in window&&typeof window.Notification?.requestPermission==='function';
 const serial=task=>{const next=queue.then(task,task);queue=next.catch(()=>{});return next};
 const saved=()=>{try{return localStorage.getItem(pref)}catch{return null}};
 const update=()=>window.dispatchEvent(new Event('geniepushchange'));
 async function own(){
  const registration=await navigator.serviceWorker.getRegistration(scope);
  return registration?.scope===location.origin+scope?registration:null
 }
 async function remove(){
  const reg=await own();
  if(reg){
   const sub=await reg.pushManager.getSubscription();
   if(sub&&!await sub.unsubscribe()&&await reg.pushManager.getSubscription())throw Error('unsubscribe');
   for(const item of await reg.getNotifications?.()||[])item.close();
   await reg.unregister()
  }
  localStorage.removeItem(pref);
  await genieWaReceipt('forget');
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
  return session?'off':'offline'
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
  const valid=()=>epoch===generation&&target===session&&Notification.permission==='granted';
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
   await window.genieWaPreview?.bind?.(sub,target.account);
   if(!valid())throw Error('changed');
   localStorage.setItem(pref,target.account);
   unconfirmed=false;update();return true
  }catch(error){
   if(fresh&&sub)await sub.unsubscribe().catch(()=>{});
   throw error
  }
 }
 function register(target,epoch){
  return serial(()=>subscribe(target,epoch)).catch(error=>{
   // Keep a previous subscription removable, even if a renewal fails.
   if(epoch===generation&&session===target&&saved()===target.account){
    unconfirmed=true;update()
   }
   throw error
  })
 }
 async function enable(){
  const target=session,epoch=++generation;
  if(!target||!supported())throw Error('offline');
  // Must be the first await in the trusted tap handler on iOS.
  if(Notification.permission!=='granted'&&await Notification.requestPermission()!=='granted')throw Error('permission');
  window.geniePush?.wa?.refresh();
  return register(target,epoch)
 }
 function disable(){generation++;return serial(remove)}
 function offer(){
  const inbox=document.querySelector('#contacts'),key='genie.iphone.wa.prompt.v1';
  if(!inbox||document.getElementById('waAlertOffer'))return;
  try{if(localStorage.getItem(key)||localStorage.getItem('genie.iphone.wa.alerts.v1')==='0')return}catch{return}
  const row=document.createElement('div'),button=document.createElement('button'),close=document.createElement('button');
  const he=document.documentElement.lang==='he';
  row.id='waAlertOffer';
  button.type=close.type='button';
  button.textContent=he?'הפעלת התראות WhatsApp':'Set up WhatsApp alerts';
  close.textContent='×';close.setAttribute('aria-label',he?'אחר כך':'Later');
  function hide(){
   row.remove();
   try{localStorage.setItem(key,'1')}catch{}
  }
  button.onclick=e=>{if(e.isTrusted){window.geniePermissions.open();hide()}};
  close.onclick=e=>{if(e.isTrusted)hide()};
  row.append(button,close);inbox.insertBefore(row,document.getElementById('chatRows'))
 }
 function linked(account,post){
  if(!account){
   if(saved()||session)window.genieWaPreview?.reset?.();
   session=null;document.getElementById('waAlertOffer')?.remove();
   if(supported())disable().catch(()=>{});
   return
  }
  if(session?.account===account&&session.post===post)return;
  const target=session={account,post},epoch=++generation;
  update();
  if(supported()&&Notification.permission==='default')offer();
  if(!supported()||!saved())return;
  if(saved()!==account){window.genieWaPreview?.reset?.();disable().catch(()=>{});return}
  // Renew only a previously approved grant. Do not prompt on reconnect.
  if(Notification.permission==='granted')register(target,epoch).catch(()=>{})
 }
 function offline(){if(session){session=null;generation++;update()}}
 return Object.freeze({status,enable,disable,linked,offline,received:()=>genieWaReceipt('read'),lastAlert:()=>genieWaReceipt('lastAlert'),wake:()=>genieWaReceipt('wake')})
})();
