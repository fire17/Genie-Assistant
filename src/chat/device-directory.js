// Read the already loaded adapters. Opening the directory must not start
// a connection, request credentials or load any messages.
const directoryLabels={...labels,chatgpt:'ChatGPT',codex:'Codex'};
const directoryKinds=['android','iphone','mac','web'];
const directoryStates=['active','syncing','action','paused','offline','dependent'];
function directoryService(s){
 if(!s||typeof s.id!=='string'||!Object.hasOwn(directoryLabels,s.id)||!directoryStates.includes(s.state))return;
 const item={id:s.id,state:s.state};
 // Do not derive human labels from raw service account identifiers.
 if(typeof s.account==='string'&&/^(Personal|Work|Account [1-9][0-9]?|אישי|עבודה|חשבון [1-9][0-9]?)$/.test(s.account))item.account=s.account;
 return item
}
window.genieLocalServices=()=>{
 const result=[];
 function add(id,state,account){
  const item=directoryService({id,state:navigator.onLine===false&&state==='active'&&id!=='sms'?'offline':state,account});
  if(item)result.push(item)
 }
 if(window.waChat?.live){
  const phase=glass.dataset.wa;
  add('whatsapp',phase==='online'?'active':phase==='offline'?'offline':'syncing')
 }
 for(const id of [...ids,'genie']){
  const adapter=driver(id);
  if(!adapter)continue;
  const entry=providers.get(id);
  if(isMeta(id)){
   const phase=meta.phase(id);
   if(phase==='login'||phase==='challenge'||phase==='auth'){add(id,'action');continue}
   if(phase==='connecting'){add(id,'syncing');continue}
   if(phase==='offline'||phase==='failed'){add(id,'offline');continue}
  }
  if(id==='sms'&&smsProblem){add(id,'action');continue}
  if(entry?.disconnected){add(id,'offline');continue}
  if(entry?.loaded){
   if(id==='genie'&&!entry.rows.length)continue;
   add(id,entry.viaComputer?'dependent':'active',entry.alias)
  }else if(adapter.paired?.())add(id,entry?'syncing':'offline')
 }
 add('agents',window.agentPeer?.connectionState?.());
 for(const s of window.genieLocalAI?.()||[])if(s.id==='chatgpt'||s.id==='codex')add(s.id,s.state);
 return result
};
lineArt.directoryDevices='M3 16V5a1 1 0 0 1 1-1h13a1 1 0 0 1 1 1v2M1 18h11m-8 2h7M15 10h6a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Zm3 8.5h.01';
lineArt.directoryPhone='M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM10 5h4m-3 14h2';
lineArt.directoryMac='M3 17V5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v12H3ZM1 19h22M10 17h4';
function directoryTitle(){return l('החיבורים שלי','My connections')}
function directoryEntry(){
 const key=btn(null,'directoryEntry',()=>openDirectory());
 key.append(iconEl('directoryDevices'),node('span','',directoryTitle()),iconEl('next'));
 return key
}
function directorySnapshot(){
 let data;
 try{data=window.GenieHost?.deviceDirectory?JSON.parse(window.GenieHost.deviceDirectory()):window.genieWebDirectory?.state()}catch{}
 const valid=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
 const localKind=window.GenieHost?.deviceDirectory?'android':/iPhone/i.test(navigator.userAgent)?'iphone':'web';
 const kinds={android:'Android',iphone:'iPhone',mac:'Mac',web:l('דפדפן','Browser')};
 const devices=[{kind:localKind,name:kinds[localKind],here:true,services:window.genieLocalServices()}];
 if(!Array.isArray(data?.devices))return devices;
 const seen=new Set(valid(data.id)?[data.id]:[]);
 for(const d of data.devices.slice(0,64)){
  if(!valid(d?.id)||seen.has(d.id)||!directoryKinds.includes(d.kind))continue;
  seen.add(d.id);
  const name=typeof d.name==='string'&&!d.name.includes('@')?d.name.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,48):'';
  const lastSeen=Number.isSafeInteger(d.lastSeen)&&d.lastSeen>0&&d.lastSeen<=Date.now()+5000?d.lastSeen:0;
  const services=Array.isArray(d.services)?d.services.slice(0,48).map(directoryService).filter(Boolean):[];
  devices.push({kind:d.kind,name:name||kinds[d.kind],lastSeen,services,stale:Date.now()-lastSeen>30000})
 }
 const count=new Map();
 for(const d of devices){
  if(d.here)continue;
  const n=(count.get(d.name)||0)+1;count.set(d.name,n);
  if(n>1)d.name+=' · '+n
 }
 return devices
}
function openDirectory(){
 const body=panel(directoryTitle(),()=>{sources();chatInfo.querySelector('.directoryEntry')?.focus()});
 body.classList.add('deviceDirectory');
 const tabs=node('div','directoryTabs'),grid=node('div','directoryGrid');
 const device=btn(l('לפי מכשיר','Devices'),'',()=>select(false));
 const service=btn(l('לפי שירות','Services'),'',()=>select(true));
 tabs.append(device,service);body.append(tabs,grid);
 const footer=node('div','directoryActions');
 if(typeof window.GenieHost?.manageMac==='function'){
  const pair=btn(l('צימוד וניהול מק','Link or manage a Mac'),'',e=>{if(e.isTrusted&&body.isConnected)window.GenieHost.manageMac()});
  pair.prepend(iconEl('directoryDevices'));footer.append(pair)
 }
 if(!window.GenieHost?.deviceDirectory&&window.genieWebDirectory){
  const web=window.genieWebDirectory;
  const link=btn(l('צימוד וניהול מק','Link or manage a Mac'),'directoryEntry',e=>{
   if(e.isTrusted&&body.isConnected&&!web.state().busy)webLinkPanel(web)
  });
  link.prepend(iconEl('directoryDevices'));body.insertBefore(link,grid)
 }
 const manage=btn(l('ניהול שירותים','Manage services'),'',()=>sources());
 footer.append(manage);body.append(footer);
 const labels={
  active:l('פעיל','Active'),syncing:l('מסתנכרן','Syncing'),action:l('נדרשת פעולה','Needs action'),
  offline:l('לא מקוון','Offline'),paused:l('מושהה','Paused'),dependent:l('תלוי בטלפון','Needs phone')
 };
 function when(d){
  if(d.here)return l('המכשיר הזה','This device');
  if(!d.lastSeen)return l('אין דיווח עדכני','No recent report');
  const date=new Date(d.lastSeen),short=date.toLocaleTimeString(l('he','en-GB'),{hour:'2-digit',minute:'2-digit'});
  const day=date.toDateString()===new Date().toDateString()?'':date.toLocaleDateString(l('he','en-GB'))+' · ';
  return (d.stale?l('דיווח אחרון','Last report'):l('דווח','Reported'))+' · '+day+short
 }
 function mark(group){
  if(group.kind)return iconEl(['android','iphone'].includes(group.kind)?'directoryPhone':'directoryMac');
  return icon(['chatgpt','codex'].includes(group.id)?'agents':group.id)
 }
 function route(e,id){
  if(!e.isTrusted||!body.isConnected)return;
  if(id==='chatgpt'||id==='codex')id='agents';
  sources(id);
  const key=chatInfo.querySelector('.feedItem[data-provider="'+id+'"]');
  // Continue the original gesture into the existing settings handler.
  if(key&&!key.disabled)key.onclick(e)
 }
 let byService=false,last;
 function card(group,rows){
  const box=node('section','directoryCard'),head=node('div','directoryHead'),name=node('div');
  if(group.here)box.classList.add('directoryHere');
  const title=group.kind?group.name:directoryLabels[group.id];
  name.append(node('bdi','',title),node('span','',group.kind?when(group):l('מכשירים','Devices')+' · '+new Set(rows.map(r=>r.d)).size));
  head.append(mark(group),name);box.append(head);
  for(const {s,d} of rows){
   const manage=d.here&&['action','offline','paused'].includes(s.state);
   const row=manage?btn(null,'directoryLine',e=>route(e,s.id)):node('div','directoryLine');
   const who=node('span','directoryName'),what=node('span','directoryState');
   who.append(node('bdi','',byService?d.name:directoryLabels[s.id]));
   if(s.account)who.append(node('bdi','',s.account==='Work'?l('עבודה','Work'):s.account==='Personal'?l('אישי','Personal'):s.account.replace('Account ',l('חשבון ','Account '))));
   if(byService)who.append(node('span','',when(d)));
   if(!d.here&&s.id==='sms')who.append(node('span','',l('דורש SIM בטלפון','Requires phone SIM')));
   const caption=s.state==='dependent'&&s.id!=='sms'?l('דרך מחשב','Via computer'):labels[s.state];
   what.textContent=d.stale?l('דווח בעבר','Last known')+' · '+caption:caption;
   what.dataset.state=d.stale?'stale':s.state;
   if(manage)what.append(iconEl('next'));
   row.append(mark(byService?d:s),who,what);box.append(row)
  }
  if(!rows.length)box.append(node('p','',group.here?l('אין כרגע שירותים פעילים במכשיר הזה.','No services are active on this device.'):l('קיים קישור, אין דיווח על שירותים.','Linked. No services reported.')));
  return box
 }
 function render(){
  if(document.hidden)return;
  const devices=directorySnapshot();
  const frame=JSON.stringify(devices.map(d=>[d.name,d.kind,d.stale,when(d),d.services]));
  if(frame===last)return;
  last=frame;
  const cards=[];
  if(byService){
   const groups=new Map();
   for(const d of devices)for(const s of d.services){
    if(!groups.has(s.id))groups.set(s.id,[]);
    groups.get(s.id).push({s,d})
   }
   for(const [id,rows] of groups)cards.push(card({id},rows));
   if(!cards.length)cards.push(node('p','',l('אין דיווח על שירותים.','No services reported.')))
  }else for(const d of devices)cards.push(card(d,d.services.map(s=>({s,d}))));
  grid.replaceChildren(...cards);
  if(devices.length===1&&!window.GenieHost?.deviceDirectory&&!window.genieWebDirectory)
   grid.append(node('p','',l('תצוגה מקומית. אין סנכרון מכשירים בגרסה הזו.','Local view. Device sync is unavailable on this client.')))
 }
 function select(mode){
  byService=mode;
  device.setAttribute('aria-pressed',String(!mode));service.setAttribute('aria-pressed',String(mode));
  last=null;render();body.scrollTop=0
 }
 select(false);
 // Only re-read the in-process cache while this screen is visible.
 const timer=setInterval(()=>{if(!body.isConnected||chatInfo.hidden)clearInterval(timer);else render()},3000)
}

// The web host owns all transport and grants. The UI never puts the QR in
// history, a URL, logs, or storage. Only Compare sends a request.
function webLinkPanel(web){
 let revision=0,stream,scan,expiry,video,detector,closed=false,stop,scanned='';
 const body=panel(l('צימוד מק','Link a Mac'),()=>{close();openDirectory()});
 body.classList.add('directoryPair');
 const alive=()=>body.isConnected&&!chatInfo.hidden&&!document.hidden&&!closed;
 const valid=s=>typeof s==='string'&&s.length===142&&/^GENIE-MAC-V3 [a-f0-9]{64} [a-f0-9]{64}$/.test(s);
 function stopCamera(){
  clearTimeout(scan);detector=null;if(stop)stop.hidden=true;
  stream?.getTracks().forEach(t=>t.stop());stream=null;
  if(video){video.srcObject=null;video.remove();video=null}
 }
 function reset(){
  revision++;scanned='';stopCamera();clearTimeout(expiry);web.cancel()
 }
 function close(){
  if(closed)return;
  closed=true;reset();observer.disconnect();clearInterval(timer);
  document.removeEventListener('visibilitychange',watch);
  window.removeEventListener('pagehide',watch);
  body.replaceChildren()
 }
 function watch(event){
  if(body.isConnected&&!chatInfo.hidden&&(document.hidden||event?.type==='pagehide')){close();closeChatInfo()}
  else if(!alive())close()
 }
 const observer=new MutationObserver(watch);
 observer.observe(chatInfo,{childList:true,attributes:true,attributeFilter:['hidden']});
 document.addEventListener('visibilitychange',watch);
 window.addEventListener('pagehide',watch);
 const timer=setInterval(watch,1000);
 function key(text,fn,cls=''){
  const key=btn(text,cls,e=>{if(e.isTrusted&&alive()&&key.isConnected&&!key.disabled)fn(key)});
  return key
 }
 const status=node('p','directoryStatus');status.setAttribute('role','status');
 const hint=l('במק שלכם פתחו את ״מכשירים וחשבונות״ ובחרו צימוד לאייפון או לדפדפן.','On your own Mac, open Devices & accounts and choose iPhone or browser.');
 const privacy=l('הצימוד ישתף את כינוי המכשיר ואת זמינות השירותים עם המכשירים המקושרים. תמונות וחשבונות לא יועברו. שרת ממסר עשוי לראות כתובות רשת.',
  'Linked devices will see your device name and service availability. No photos or accounts are transferred. A relay may see network addresses.');
 const retry=l('בדקו את החיבור והציגו קוד חדש במק.','Check the connection and get a new code on the Mac.');
 const mismatch=l('בחרו במק קוד חדש לאייפון או לדפדפן.','Choose a new iPhone or browser code on your Mac.');
 function input(placeholder){
  const el=node('input');
  el.placeholder=placeholder;el.setAttribute('aria-label',placeholder);
  el.spellcheck=false;el.autocomplete='off';el.autocapitalize='none';el.setAttribute('autocorrect','off');
  return el
 }
 function entry(message=''){
  const field=input(l('הדבקת קוד מהמק','Paste the Mac code'));
  field.dir='ltr';field.type='password';
  const prompt=field.placeholder;
  const compare=key(l('השוואת קודים','Compare codes'),async button=>{
   if(!valid(scanned))return;
   stopCamera();clearTimeout(expiry);button.disabled=true;field.disabled=true;camera.disabled=true;
   const attempt=++revision;
   status.textContent=l('ממתינים למק…','Waiting for Mac…');
   expiry=setTimeout(()=>{if(alive()&&revision===attempt){reset();entry(retry)}},120000);
   try{
    const pending=web.compare(scanned);scanned='';
    const digits=await pending;
    if(!alive()||revision!==attempt)return;
    if(typeof digits!=='string'||!/^\d{6}$/.test(digits))throw Error();
    verify(digits)
   }catch{if(alive()&&revision===attempt){reset();entry(retry)}}
  },'directoryCompare');
  compare.disabled=true;
  function change(value){
   if(!stop.hidden)stopScan();
   clearTimeout(expiry);scanned=valid(value)?value:'';
   compare.disabled=!scanned;status.textContent=value&&!scanned?mismatch:'';
   field.placeholder=scanned?l('הקוד מוכן להשוואה','Code ready to compare'):prompt;
   if(scanned){
    field.value='';
    expiry=setTimeout(()=>{if(alive()){reset();entry(retry)}},120000)
   }
  }
  function stopScan(){revision++;stopCamera();camera.hidden=false;status.textContent=''}
  field.oninput=()=>change(field.value);
  field.onpaste=e=>{e.preventDefault();field.value='';change(e.clipboardData?.getData('text/plain')||'')};
  field.onkeydown=e=>{if(scanned&&['Delete','Backspace'].includes(e.key))change('')};
  stop=key(l('עצירת הסריקה','Stop scan'),stopScan);
  stop.hidden=true;
  const camera=key(l('סריקת קוד','Scan QR code'),async button=>{
   field.value='';change('');
   const attempt=++revision;
   button.hidden=true;stop.hidden=false;status.textContent='';
   const fallback=()=>{stopCamera();button.hidden=false;status.textContent=l('לא ניתן לסרוק. אפשר להדביק את הקוד.','Camera unavailable. Paste the code instead.')};
   try{
    const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    if(!alive()||revision!==attempt){media.getTracks().forEach(t=>t.stop());return}
    stream=media;
    video=node('video');video.muted=true;video.playsInline=true;video.srcObject=stream;
    field.before(video);await video.play();
    const active=()=>alive()&&revision===attempt&&stream;
    if(!active())return;
    let native=false;
    try{detector=new BarcodeDetector({formats:['qr_code']});native=true}catch{}
    async function local(){
     const decoder=await web.localDetector();
     if(active()){detector=decoder;native=false}
    }
    if(!native)await local();
    async function check(){
     if(!alive()||revision!==attempt||!stream)return;
     try{
      let hits;
      try{hits=await detector.detect(video)}
      catch(e){
       if(!native||!web.localDetector||!active())throw e;
       await local();if(!active())return;
       hits=await detector.detect(video)
      }
      if(!alive()||revision!==attempt||!stream)return;
      const found=hits.find(hit=>valid(hit.rawValue));
      if(found){
       change(found.rawValue);compare.focus();return
      }
      if(hits.length)status.textContent=mismatch;
      scan=setTimeout(check,250)
     }catch{if(revision===attempt)fallback()}
    }
    check()
   }catch{if(revision===attempt)fallback()}
  },'directoryScan');
  status.textContent=message;
  body.replaceChildren(node('p','',hint),field);
  if((typeof window.BarcodeDetector==='function'||web.localDetector)&&navigator.mediaDevices?.getUserMedia){
   body.append(camera,stop);
   if(!web.localDetector&&BarcodeDetector.getSupportedFormats){
    camera.hidden=true;
    BarcodeDetector.getSupportedFormats().then(list=>{if(!stream&&list.includes('qr_code'))camera.hidden=false}).catch(()=>{})
   }
  }
  body.append(node('p','',privacy),compare,status);
  for(const link of web.state()?.links||[]){
   if(!/^[a-f0-9]{32}$/.test(link.ref))continue;
   const name=typeof link.name==='string'&&!/[@\p{Cc}\p{Cf}]/u.test(link.name)?link.name.slice(0,48):'Mac';
   const unlink=key(l('ניתוק','Unlink')+' · '+name,async button=>{
    if(!button.dataset.sure){
     button.dataset.sure='yes';
     button.textContent=l('הפסקת השיתוף עם ','Stop sharing with ')+name+'?';return
    }
    reset();button.disabled=true;
    const attempt=revision;
    try{
     await web.unlink(link.ref);
     if(alive()&&revision===attempt)entry(l('השיתוף הופסק כאן.','Sharing stopped here.'))
    }catch{if(alive()&&revision===attempt)entry(l('לא ניתן לנתק. נסו שוב.','Could not unlink. Try again.'))}
   },'directoryUnlink');
   body.append(unlink)
  }
 }
 function verify(digits){
  const code=node('strong','directoryDigits',digits);code.dir='ltr';
  const label=input(l('שם המכשיר הזה','This device’s name'));
  label.dir='auto';label.value=/iPhone/i.test(navigator.userAgent)?'iPhone':l('דפדפן','Web browser');
  const confirm=key(l('הספרות זהות · צימוד','Digits match · Link'),async button=>{
   const name=label.value.trim();
   if(!name||name.length>40||/[@\p{Cc}\p{Cf}]/u.test(label.value))return;
   const attempt=revision;
   button.disabled=label.disabled=true;
   status.textContent=l('מצמדים…','Linking…');
   try{
    await web.confirm(name);
    if(alive()&&revision===attempt){close();openDirectory()}
   }catch{
    if(!alive()||revision!==attempt)return;
    reset();entry(retry)
   }
  },'directoryConfirm');
  label.oninput=()=>{confirm.disabled=!label.value.trim()||label.value.trim().length>40||/[@\p{Cc}\p{Cf}]/u.test(label.value)};
  label.oninput();status.textContent='';
  body.replaceChildren(node('p','',l('השוו את שש הספרות במק. אם הן זהות, אשרו כאן.','Compare all six digits on your Mac. If they match, confirm here.')),code,label,node('p','',privacy),confirm,status)
 }
 entry()
}
