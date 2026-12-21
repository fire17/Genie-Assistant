// Installed web releases share the inbox banner and release sheet with
// Android. The service worker verifies the complete update before offering it.
;(()=>{
 const current=releaseNotes[0].version,ui=window.genieReleases;
 const lastKey='genie.iphone.release.'+location.pathname;
 let prior=0;
 try{
  prior=Number(localStorage.getItem(lastKey));
  if(!prior)localStorage.setItem(lastKey,String(current))
 }catch{}
 const state={current,installed:current,whatsNew:prior&&prior<current?current:0};
 let reg,waiting,build,applying=false,checked=0;
 function change(next){
  Object.assign(state,next);
  ui.update(state)
 }
 function tell(worker,op){
  return new Promise((resolve,reject)=>{
   const channel=new MessageChannel();
   const finish=result=>{
    clearTimeout(timer);channel.port1.close();
    if(result)resolve(result);else reject(Error('No update response'))
   };
   const timer=setTimeout(()=>finish(null),6500);
   channel.port1.onmessage=event=>finish(event.data);
   try{worker.postMessage({op,build},[channel.port2])}catch{finish(null)}
  })
 }
 function idle(){
  return !document.hidden&&!voiceNote&&!previewURL&&!active&&!glass.dataset.picking&&
   !stage.matches('[data-wa-screen],[data-peer],[data-setup],[data-ringing],[data-ime]')&&
   !document.querySelector('dialog[open],[data-outgoing-state="pending"]')&&
   (chatInfo.hidden||!!by('releaseSheet'))&&window.genieIphone?.readyToUpdate()
 }
 async function observe(){
  if(applying||!reg)return;
  const worker=reg.waiting;
  if(!worker||!reg.active){
   if(!reg.installing){
    waiting=null;build=null;
    change({phase:'',available:0,check:navigator.onLine?'current':'offline'})
   }
   return
  }
  try{
   const data=await tell(worker,'webVersion');
   if(applying||worker!==reg.waiting)return;
   if(!Number.isSafeInteger(data.release)||data.release<current||!data.build)throw Error();
   waiting=worker;build=data.build;
   change({phase:'available',available:data.release,check:'current'})
  }catch{if(worker===reg.waiting)change({check:'offline'})}
 }
 const tracked=new WeakSet();
 function watch(){
  const worker=reg.installing;
  if(!worker||tracked.has(worker))return;
  tracked.add(worker);
  worker.addEventListener('statechange',()=>{
   if(worker.state==='redundant'&&!applying&&!reg.waiting)change({check:'offline'});
   if(worker.state==='installed'||worker.state==='activated')setTimeout(observe,0)
  })
 }
 async function check(){
  if(!reg||!navigator.onLine)return change({check:'offline'});
  if(applying||state.check==='checking')return;
  if(reg.waiting)return observe();
  change({check:'checking'});checked=Date.now();
  try{
   await reg.update();watch();await observe()
  }catch{change({check:'offline'})}
 }
 function read(){
  state.whatsNew=0;
  try{localStorage.setItem(lastKey,String(current))}catch{}
 }
 async function install(){
  if(applying||!waiting||waiting!==reg.waiting)return;
  const blocked=()=>notice(inboxLabel('סיימו את הפעולה וחזרו לרשימת השיחות כדי לעדכן','Finish the current task and return to the inbox to update.'));
  if(!idle())return blocked();
  applying=true;change({phase:'installing'});
  const candidate=waiting;
  let timer;
  const finish=()=>{
   clearTimeout(timer);
   navigator.serviceWorker.removeEventListener('controllerchange',onChange);
   applying=false
  };
  const onChange=()=>{
   if(navigator.serviceWorker.controller!==candidate)return;
   finish();
   if(idle()){location.reload();return}
   change({phase:'',available:0,check:'busy'});
   notice(inboxLabel('העדכון יופיע בפתיחה הבאה','The update will appear next time you open Genie.'))
  };
  navigator.serviceWorker.addEventListener('controllerchange',onChange);
  try{
   const result=await tell(candidate,'applyWebUpdate');
   if(!applying)return;
   if(!result.ok){
    if(result.busy){
     finish();change({phase:'available'});
     return notice(inboxLabel('סגרו חלונות נוספים של ג׳יני ונסו שוב','Close other Genie windows and try again.'))
    }
    throw Error()
   }
   timer=setTimeout(()=>{finish();change({phase:'error'});observe()},12000);
   onChange()
  }catch{if(applying){finish();change({phase:'error'})}}
 }
 window.genieWebRelease={check,install,read};
 change({});
 if(!window.genieWebRegistration)return change({check:'offline'});
 window.genieWebRegistration.then(registration=>{
  if(!registration)return change({check:'offline'});
  reg=registration;checked=Date.now();
  reg.addEventListener('updatefound',watch);
  watch();if(reg.waiting)observe();
  function resume(){
   if(document.hidden||applying)return;
   if(reg.waiting)observe();
   else if(Date.now()-checked>60000)check()
  }
  window.addEventListener('online',resume);
  window.addEventListener('pageshow',resume);
  document.addEventListener('visibilitychange',resume)
 })
})();
