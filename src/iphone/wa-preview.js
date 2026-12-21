// A saved privacy choice takes precedence over the default on this installation.
// An unavailable database never grants permission to show content.
window.genieWaPreview=(()=>{
 const scope='/iphone/wa-alerts/',script='/iphone/wa-push-sw.js';
 let enabled=false,revision=0,changing=false;
 const changes=typeof BroadcastChannel==='function'?new BroadcastChannel('genie.wa.preview.v1'):null;
 const sync=()=>{
  for(const toggle of document.querySelectorAll('.waPreviewToggle')){
   toggle.setAttribute('aria-checked',String(enabled));toggle.disabled=changing
  }
 };
 async function refresh(){
  if(changing)return;
  const epoch=++revision;
  const on=await genieWaReceipt('choice');
  if(epoch!==revision)return;
  const previous=enabled;
  enabled=on;sync();
  if(previous&&!enabled){window.geniePush?.wa?.refresh?.();clear()}
 }
 async function registration(){
  try{
   if(!localStorage.getItem('genie.iphone.wa.remote.v1'))return null;
   const reg=await navigator.serviceWorker.getRegistration(scope);
   if(reg?.scope===location.origin+scope&&reg.active?.scriptURL===location.origin+script)return reg
  }catch{}
  return null
 }
 async function owns(worker){
  return !!worker&&worker.scriptURL===location.origin+script&&(await registration())?.active===worker
 }
 async function bind(sub,account){
  try{
   const key=await genieWaProvider(sub);
   const digest=await genieWaAccount(account);
   if(!key)return false;
   const ok=await genieWaReceipt('bind',{key,locale:document.documentElement.lang,account:digest,legacy:location.pathname==='/iphone/app.html'});
   if(ok)await refresh();
   return !!(ok&&digest)
  }catch{return false}
 }
 async function clear(){
  try{
   const regs=await navigator.serviceWorker.getRegistrations();
   for(const reg of regs){
    if(!['/','/iphone/',scope].includes(new URL(reg.scope).pathname))continue;
    for(const item of await reg.getNotifications?.()||[]){
     if(/^genie-wa-(?:[a-f0-9]{32}|remote)$/.test(item.tag))item.close()
    }
   }
  }catch{}
 }
 async function save(value){
  const epoch=++revision;
  changing=true;
  if(!value){enabled=false;window.geniePush?.wa?.refresh?.()}
  sync();
  const ok=await genieWaReceipt(value?'allow':'hide');
  if(epoch!==revision)return false;
  changing=false;enabled=value&&ok;sync();
  if(ok){
   changes?.postMessage('refresh');
   window.dispatchEvent(new Event('geniepushchange'));
   if(value)registration().then(reg=>reg?.update()).catch(()=>{})
  }
  if(!value)await clear();
  return ok
 }
 function control(parent){
  const he=document.documentElement.lang==='he';
  const box=document.createElement('div'),label=document.createElement('strong'),hint=document.createElement('span');
  box.className='waPreviewControl';
  const title=he?'תצוגה מקדימה ב־WhatsApp':'WhatsApp previews';
  label.textContent=title;
  hint.textContent=he?'הצגת השם וההודעה גם במסך הנעילה. כשג׳יני סגורה המכשיר ינסה לסנכרן ישירות מול WhatsApp.':'Show names and messages on the Lock Screen. When Genie is closed, this device will try to sync directly with WhatsApp.';
  const toggle=document.createElement('button');
  toggle.type='button';toggle.className='waPreviewToggle';
  toggle.setAttribute('role','switch');toggle.setAttribute('aria-label',title);
  hint.setAttribute('role','status');
  toggle.addEventListener('click',async event=>{
   if(!event.isTrusted||changing||!toggle.isConnected||toggle.closest('[hidden],[inert]'))return;
   if(!await save(!enabled))hint.textContent=he?'שמירת ההגדרה נכשלה. נסו שוב.':'Couldn’t save this choice. Try again.'
  });
  box.append(label,hint,toggle);
  const notes=parent.querySelector('.releaseChanges');
  if(notes)notes.before(box);else parent.append(box);
  toggle.setAttribute('aria-checked',String(enabled));toggle.disabled=changing
 }
 navigator.serviceWorker?.addEventListener?.('message',async event=>{
  const reply=event.ports?.[0];
  if(!event.isTrusted||event.data?.kind!=='genie-wa-preview'||!reply||
     !await owns(event.source))return;
  try{
   const card=enabled&&await window.geniePush?.wa?.previewForPush?.();
   reply.postMessage(enabled&&card||null)
  }catch{}finally{reply.close()}
 });
 if(changes)changes.onmessage=refresh;
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
 refresh();
 return Object.freeze({enabled:()=>enabled,control,owns,registration,bind,reset:clear})
})();
