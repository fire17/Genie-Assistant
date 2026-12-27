// The public index is only a hint. Only the scoped worker can offer a verified
// build. Activate at a quiet inbox and check again before replacing a page.
;(()=>{
 const current=releaseNotes[0].version,page='/*WEB_PAGE*/',ui=window.genieReleases;
 const root=document.documentElement.dataset.iphone==='root';
 const lastKey='genie.iphone.release.'+location.pathname;
 let prior=0;
 try{
  prior=Number(localStorage.getItem(lastKey));
  if(!prior){
   const migrated=localStorage.getItem('genie.iphone.welcome.v1')==='1'||localStorage.getItem('genie.iphone.wa.session.v1')==='1';
   if(migrated&&navigator.serviceWorker?.controller)prior=current-1;
   else localStorage.setItem(lastKey,String(current))
  }
 }catch{}
 const state={current,previous:prior,installed:current,whatsNew:0};
 let news=prior>0&&prior<current,autoTimer,quietAfter=0,retryAfter=0;
 const reloadKey=lastKey+'.activating';
 lineArt.updates='M5 6a9 9 0 1 1-2 8M5 2v5H1M12 7v10m-4-4 4 4 4-4';
 const sw=navigator.serviceWorker,tracked=new WeakSet();
 let reg,offer,checking,applying=false,repairing=false,checked=0,timer,revision=0,failed=false;
 let feedback='';
 function change(next){
  Object.assign(state,next);ui.update(state)
 }
 function read(){
  news=false;
  state.whatsNew=0;
  try{localStorage.setItem(lastKey,String(current))}catch{}
 }
 function bounded(promise,ms=12000){
  let timeout;
  return Promise.race([promise,new Promise((_,reject)=>{
   timeout=setTimeout(()=>reject(Error('Update timed out')),ms)
  })]).finally(()=>clearTimeout(timeout))
 }
 function tell(worker,op,build){
  const channel=new MessageChannel();
  const response=new Promise(resolve=>{
   channel.port1.onmessage=event=>resolve(event.data);
   worker.postMessage({op,build},[channel.port2])
  });
  return bounded(response,op==='webVersion'?7500:60000).finally(()=>channel.port1.close())
 }
 function idle(){
  const gate=stage.dataset.waScreen;
  return !document.hidden&&!iphoneDevView.active()&&!voiceNote&&!previewURL&&!active&&!glass.dataset.picking&&
   (!gate||gate==='welcome'||gate==='webRecovery')&&!stage.matches('[data-peer],[data-setup],[data-ringing],[data-ime]')&&
   !document.querySelector('dialog[open],[data-outgoing-state="pending"]')&&
   (chatInfo.hidden||!!by('releaseSheet'))&&window.genieIphone?.readyToUpdate()
 }
 const blocked=()=>notice(inboxLabel('סיימו את הפעולה וחזרו לרשימת השיחות כדי לעדכן','Finish the current task and return to the inbox to update.'));
 function home(){
  const gate=stage.dataset.waScreen;
  return idle()&&chatInfo.hidden&&menu.hidden&&!document.body.hasAttribute('data-web-modal')&&
   !stage.matches('[data-dock-ime],[data-line-surface],[data-call-strip]')&&
   !document.activeElement?.matches('input,textarea,select,[contenteditable=true]')&&
   (gate==='welcome'||!gate&&mode==='inbox'&&tab==='chat'&&!glass.inert&&!by('inbox').inert&&
    !search.value&&by('chatActions').hidden&&by('floatLayer').hidden&&by('gcLayer').hidden)
 }
 function announce(){
  const note=releaseNotes[0],lang=stage.dir==='rtl'?'he':'en';
  const card=node('aside');card.id='webUpdated';card.dir=stage.dir;
  card.setAttribute('role','status');card.setAttribute('aria-atomic','true');
  document.body.append(card);
  card.append(node('strong','',inboxLabel('ג׳יני התעדכנה','Genie updated')+' · Genie Web '+current),
   node('b','',note.title[lang]),node('span','',note.changes[lang][0]));
  read();
  const close=()=>{card.remove();document.removeEventListener('pointerdown',close,true)};
  document.addEventListener('pointerdown',close,true);setTimeout(close,9500)
 }
 // Never reload repeatedly if the browser restored an obsolete cached page.
 function reload(build,auto){
  if(auto){
   try{
    const key=page+'/'+build;
    if(sessionStorage.getItem(reloadKey)===key)return;
    sessionStorage.setItem(reloadKey,key)
   }catch{return}
  }
  location.reload()
 }
 function scheduleAuto(delay=1400){
  clearTimeout(autoTimer);
  if(document.hidden||(!offer&&!news))return;
  autoTimer=setTimeout(()=>{
   if(document.hidden)return;
   if(!home()||checking||repairing||applying||Date.now()<quietAfter)return scheduleAuto(1700);
   if(!offer){if(news)announce();return}
   if(Date.now()<retryAfter)return scheduleAuto(retryAfter-Date.now());
   install(true).catch(()=>change({phase:'error'})).finally(()=>scheduleAuto(5000))
  },delay)
 }
 function interaction(){quietAfter=Date.now()+1800}
 for(const event of ['pointerdown','keydown','input','wheel'])document.addEventListener(event,interaction,{passive:true,capture:true});
 function ready(worker,data){
  if(!Number.isSafeInteger(data?.release)||data.release<current||!data.build)throw Error('Unexpected update');
  offer={worker,build:data.build,release:data.release};
  change({phase:'available',available:data.release,check:'current'});
  scheduleAuto()
 }
 async function observe(index,queried,response){
  if(applying||!reg)return;
  const worker=reg.waiting||reg.active;
  if(!worker||!reg.active||reg.installing)return;
  const ticket=++revision;
  const data=queried===worker&&response||await tell(worker,'webVersion');
  if(ticket!==revision||applying||worker!==(reg.waiting||reg.active))return;
  if(worker===reg.waiting||data.release>current||data.release===current&&data.page&&data.page!==page){
   return ready(worker,data)
  }
  // A partial publish or a failed installation must not look "up to date".
  const behind=index&&index.release>=current&&index.build!==data.build;
  offer=null;
  change({phase:'',available:0,check:failed||behind||!navigator.onLine||data.release!==current?'offline':'current'})
 }
 function watch(){
  const worker=reg.installing;
  if(!worker||tracked.has(worker))return;
  tracked.add(worker);
  worker.addEventListener('statechange',()=>{
   if(worker.state==='redundant'&&!applying&&reg.active!==worker&&!reg.waiting){
    failed=true;change({check:'offline'})
   }
   if(worker.state==='installed'||worker.state==='activated'){
    failed=false;
    setTimeout(()=>observe().catch(()=>change({check:'offline'})),0)
   }
  })
 }
 function bind(registration){
  if(!registration||registration.scope!==new URL('./',location.href).href)throw Error('No app worker');
  if(reg!==registration){
   reg?.removeEventListener('updatefound',watch);reg=registration;
   reg.addEventListener('updatefound',watch)
  }
  watch()
 }
 async function latest(){
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),6500);
  try{
   const result=await fetch('/web-release.json?check='+Date.now(),{
    cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal
   });
   if(!result.ok)return null;
   const index=await result.json(),build=root?index.root:index.iphone;
   if(Number.isSafeInteger(index.release)&&typeof build==='string'&&
      (root?/^genie-root-[a-f0-9]{20}$/:/^genie-iphone-[a-f0-9]{20}$/).test(build))return {release:index.release,build}
  }catch{}finally{clearTimeout(timeout)}
  return null
 }
 async function discover(manual){
  if(!reg)bind(await bounded(window.genieRegisterWeb()));
  // Offer an already verified update immediately, even on a slow or
  // offline launch. An untouched offer must not pin discovery forever.
  if(reg.waiting){
   await observe();
   if(applying||!navigator.onLine)return
  }
  if(!navigator.onLine)throw Error('Offline');
  failed=false;
  const index=await latest();
  if(applying)return;
  if(reg.waiting){
   if(offer?.worker!==reg.waiting)await observe();
   if(applying||reg.installing||!index||!offer||offer.worker!==reg.waiting||index.release<=offer.release)return;
   // Stage the newer release without applying it. Keep the existing
   // offer until its successor finishes the worker integrity checks.
   bind(await bounded(window.genieRegisterWeb(index.build)));
   return observe(index)
  }
  if(!manual&&index&&reg.active&&!reg.installing){
   const active=reg.active;
   const data=await tell(active,'webVersion').catch(()=>null);
   if(data?.build===index.build&&data.release===index.release)return observe(index,active,data)
  }
  if(!reg.installing){
   // Explicitly checking on resume matters when WebKit restores a frozen tab.
   await bounded(reg.update());watch()
  }
  if(index&&index.release>=current&&reg.active&&!reg.waiting&&!reg.installing){
   const active=await tell(reg.active,'webVersion').catch(()=>null);
   // The CDN may still serve an old sw.js at its usual URL. Only ever
   // retry the same local script, keyed by a bounded public build ID.
   if((manual||index.release>current)&&index.build!==active?.build&&!reg.waiting&&!reg.installing){
    bind(await bounded(window.genieRegisterWeb(index.build)))
   }
  }
  await observe(index)
 }
 function check(manual=true){
  if(applying||repairing)return;
  if(checking)return checking;
  clearTimeout(timer);checked=Date.now();feedback='';
  change({check:'checking'});
  checking=discover(manual).catch(()=>{
   if(!applying)change({check:'offline'})
  }).finally(()=>{
   checking=null;change({});schedule()
  });
  return checking
 }
 function schedule(){
  clearTimeout(timer);
  if(!document.hidden&&navigator.onLine){
   timer=setTimeout(()=>check(false),60000)
  }
 }
 function wake(event){
  clearTimeout(timer);
  scheduleAuto();
  if(document.hidden||!checked)return;
  if(event?.type==='online'||event?.persisted||Date.now()-checked>3000)check(false);
  else schedule()
 }
 async function install(auto=false){
  if(applying||repairing||!offer)return;
  const safe=()=>auto?home()&&Date.now()>=quietAfter:idle();
  if(!safe())return auto?undefined:blocked();
  const {worker,build}=offer;
  if(worker===reg.active&&worker.state==='activated'){reload(build,auto);return}
  if(worker!==reg.waiting)return check();
  applying=true;change({phase:'installing'});
  let timeout;
  const finish=()=>{
   clearTimeout(timeout);sw.removeEventListener('controllerchange',onChange);
   worker.removeEventListener('statechange',onChange);
   applying=false
  };
  const onChange=()=>{
   if(!applying||sw.controller!==worker||worker.state!=='activated')return;
   finish();
   if(safe()){reload(build,auto);return}
   change({phase:'available',check:'busy'});
   notice(inboxLabel('העדכון יופיע בפתיחה הבאה','The update will appear next time you open Genie.'))
  };
  sw.addEventListener('controllerchange',onChange);
  worker.addEventListener('statechange',onChange);
  try{
   const result=await tell(worker,'applyWebUpdate',build);
   if(!applying)return;
   if(!result.ok){
    if(result.busy){
     finish();change({phase:'available'});
     if(auto){retryAfter=Date.now()+6000;return}
     return notice(inboxLabel('סגרו חלונות נוספים של ג׳יני ונסו שוב','Close other Genie windows and try again.'))
    }
    throw Error()
   }
   timeout=setTimeout(()=>{finish();change({phase:'error'})},20000);
   onChange()
  }catch{if(applying){finish();retryAfter=Date.now()+30000;change({phase:'error'})}}
 }
 async function repair(){
  if(checking||applying||repairing)return;
  if(!idle())return blocked();
  repairing=true;feedback='';change({check:'checking'});
  try{
   await discover(true);
   if(reg.waiting||offer||reg.installing)return;
   if(state.check!=='current'||!reg.active)throw Error('Not current');
   const owner=reg.active;
   const result=await tell(owner,'repairWebShell');
   if(!result?.ok||owner!==reg.active)throw Error('Unverified');
   if(idle()&&by('releaseSheet'))location.reload();
   else feedback='done'
  }catch{
   feedback='failed'
  }finally{
   repairing=false;change({check:feedback==='failed'?'offline':state.check});schedule()
  }
 }
 function render(control){
  let box=control.nextElementSibling;
  if(!box?.classList.contains('webRepair')){
   box=node('div','webRepair');
   const action=btn('','',event=>{
    if(event.isTrusted&&event.currentTarget.isConnected&&!event.currentTarget.closest('[hidden],[inert]'))repair()
   });
   action.id='webRepairNow';
   const hint=node('small');hint.setAttribute('role','status');
   box.append(action,hint);control.after(box)
  }
  const label=inboxLabel;
  box.hidden=!!offer;
  const action=box.firstChild;
  action.disabled=!!checking||state.check==='checking'||repairing||applying;
  action.textContent=repairing?label('בודקים את קובצי האפליקציה…','Checking app files…'):label('תיקון ופתיחה מחדש','Repair and reopen');
  box.lastChild.textContent=feedback==='failed'?label('התיקון לא הושלם. בדקו את החיבור ונסו שוב. הנתונים נשמרו.','Repair incomplete. Check your connection and try again. Your data is safe.'):
   feedback==='done'?label('התיקון הושלם. אפשר לפתוח את ג׳יני מחדש.','Repair complete. Reopen Genie when ready.'):
   label('אם משהו חסר, נרענן רק את קובצי האפליקציה. השיחות והחיבורים יישמרו.','Missing something? Refresh only app files. Keep your chats and connections.')
 }
 window.genieWebRelease={check,install:()=>install(),read,render};
 ui.mountOffer(by('waGate').querySelector('.waShell'),()=>{});
 change({});
 scheduleAuto(650);
 if(!sw||!window.genieWebRegistration)return change({check:'offline'});
 bounded(window.genieWebRegistration).then(registration=>{
  if(registration)bind(registration);
  check(false)
 }).catch(()=>{checked=Date.now();change({check:'offline'});schedule()});
 window.addEventListener('online',wake);
 window.addEventListener('pageshow',wake);
 window.addEventListener('pagehide',()=>clearTimeout(timer));
 document.addEventListener('visibilitychange',wake)
})();
