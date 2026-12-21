// Installed app only. The worker is the sole owner of the local session.
// The only UI storage hint is one bit. Pairing codes, addresses and media
// must never be persisted here or passed through a URL.
;(()=>{
 if(window.genieInstall?.shouldShow())return;
 const key='genie.iphone.wa.session.v1';
 let linked=false,worker=null,serial=0,leaving=false,retryAt=0;
 try{linked=localStorage.getItem(key)==='1'}catch{}
 function remember(value){
  if(linked===value)return;
  linked=value;
  try{if(value)localStorage.setItem(key,'1');else localStorage.removeItem(key)}catch{}
 }
 const pending=new Map();
 const unsupported=new Set(['dial','dialGroup','reviewConference','describeConference','cancelConference',
  'answer','reject','mute','speaker','hangup','noteBytes','browserAlert','browserPushKey','browserPushRegister']);
 const ticketPattern=/^[a-f0-9]{32}$/;
 let alertTap=null,lastAlertDelivery=0;
 function clearTap(){
  clearTimeout(alertTap?.timer);alertTap=null
 }
 // Notification clicks carry only an expiring opaque ticket, never a URL,
 // contact or message. A cold start can resolve it once the worker is ready.
 globalThis.navigator?.serviceWorker?.addEventListener?.('message',async event=>{
  const {kind,waTicket,delivery}=event.data||{};
  if(!event.isTrusted||!event.source||kind!=='genie-wa-open'||typeof waTicket!=='string'||!ticketPattern.test(waTicket))return;
  const sw=navigator.serviceWorker;
  if(event.source!==sw.controller&&event.source!==(await sw.ready).active)return;
  event.ports[0]?.postMessage('received');
  if(alertTap?.ticket===waTicket||delivery&&delivery===lastAlertDelivery)return;
  lastAlertDelivery=delivery;
  clearTap();
  alertTap={ticket:waTicket,until:Date.now()+60000,timer:setTimeout(clearTap,60000)};
  window.dispatchEvent(new Event('geniewaalert'))
 });
 function unlinkAlerts(){
  clearTap();
  window.geniePush?.whatsapp?.(null);
  window.genieWaPush?.linked?.(null)
 }
 function finish(id,result){
  const job=pending.get(id);
  if(!job)return;
  clearTimeout(job.timer);pending.delete(id);
  job.resolve(result)
 }
 function stop(error='cancelled',ended=false){
  const current=worker;worker=null;
  current?.terminate();
  if(current&&!ended){
   window.geniePush?.whatsapp?.(null,false);
   window.genieWaPush?.offline?.()
  }
  clearGrants();
  for(const id of pending.keys())finish(id,{error})
 }
 function launch(){
  const owner=worker=new Worker('/iphone/wa/worker.js',{type:'module'});
  let ready=false,requestedPersistence=false,watching=false,onlineAccount='';
  function startAlerts(result){
   if(!watching){
    watching=true;
    const read=async phase=>worker===owner&&['start','watch','disable'].includes(phase)?
     post({op:'browserAlert',phase}):{unlinked:true};
    read.isOpen=jid=>window.waChat?.reading?.(jid);
    window.geniePush?.whatsapp?.(read)
   }
   if(result.phase!=='online'||!result.account){
    if(onlineAccount){onlineAccount='';window.genieWaPush?.offline?.()}
    return
   }
   const account=result.account;
   if(onlineAccount===account)return;
   onlineAccount=account;
   const submit=async request=>{
    if(worker!==owner||onlineAccount!==account||!request)return {error:'unavailable'};
    // Copy only JSON data, rejecting case-insensitive aliases before Go decoding.
    const payload=JSON.parse(JSON.stringify(request));
    if(!['browserPushKey','browserPushRegister'].includes(payload?.op)||
       Object.keys(payload).some(k=>['op','account'].includes(k.toLowerCase())&&k!==k.toLowerCase()))return {error:'invalid'};
    return post({...payload,account})
   };
   window.genieWaPush?.linked?.(account,submit)
  }
  function fail(error){
   if(owner!==worker)return;
   retryAt=Date.now()+5000;
   stop(error)
  }
  owner.onerror=owner.onmessageerror=()=>fail('connection');
  owner.onmessage=({data})=>{
   if(owner!==worker)return;
   if(data?.error&&!data.id){
    return fail(['busy','unsupported','storage','unavailable'].includes(data.error)?data.error:'connection')
   }
   const job=pending.get(data?.id);
   if(!job)return;
   let result;
   try{
    result=JSON.parse(data.response);
    if(!result||Array.isArray(result)||typeof result!=='object')throw Error()
   }catch{return fail('connection')}
   if(!ready&&['busy','unsupported','storage','unavailable'].includes(result.error))return fail(result.error);
   ready=true;
   const ended=!result.error&&(job.op==='logout'||job.op==='cancel'&&!result.linked);
   if(!result.error){
    if(result.linked&&!requestedPersistence){
     requestedPersistence=true;
     // Best effort only. The browser controls eviction and user settings.
     try{globalThis.navigator?.storage?.persist?.().catch(()=>{})}catch{}
    }
    if(ended){remember(false);unlinkAlerts()}
    else if(['state','watchPair','pair','pairQR','cancel'].includes(job.op)){
     if(result.linked||['pairing','code','qr'].includes(result.phase))remember(true);
     else if(['idle','expired','error'].includes(result.phase)){
      if((watching||linked&&job.op==='state')&&result.phase==='idle'){watching=false;onlineAccount='';unlinkAlerts()}
      remember(false)
     }
     if(result.linked)startAlerts(result)
    }
   }
   finish(data.id,result);
   if(ended)stop('cancelled',true)
  }
 }
 // Requests use independent IDs. A pending watchPair must never prevent
 // cancellation, and failed writes are never replayed on a reconnect.
 function post(request){
  const op=request.op,pair=op==='pair'||op==='pairQR';
  if(leaving)return Promise.resolve({error:'cancelled'});
  if(!worker){
   if(!linked&&(op==='state'||op==='cancel'))return Promise.resolve({phase:'idle',linked:false});
   if(!pair&&(!linked||op!=='state'&&op!=='watchPair'&&op!=='cancel'))return Promise.resolve({error:'unavailable'});
   if(!pair&&Date.now()<retryAt)return Promise.resolve({error:'connection'});
   if(typeof Worker!=='function')return Promise.resolve({error:'unsupported'});
   try{launch()}catch{return Promise.resolve({error:'unavailable'})}
  }
  return new Promise(resolve=>{
   const id=++serial;
   const limit=op==='watchPair'?18000:op==='typing'?3500:
    ['upload','uploadVisualOnce','forwardMedia'].includes(op)?900000:85000;
   const timer=setTimeout(()=>{
    if(!pending.has(id))return;
    finish(id,{error:'timeout'});
    if(op==='state'||pair)stop('connection')
   },limit);
   pending.set(id,{resolve,timer,op});
   try{worker.postMessage({id,request:JSON.stringify(request)})}catch{stop('connection')}
  })
 }

 /* DESKTOP AUTHORIZATION */

 // Streams cross the worker boundary one verified block at a time. Check
 // ownership again after every await, including the final write.
 async function readLease(token,size,valid,file){
  const owner=worker,check=()=>{
   if(!owner||worker!==owner||document.hidden||!valid())throw Error('Expired media')
  };
  check();
  if(!/^[A-Z2-7]{26,64}$/.test(token)||!Number.isSafeInteger(size)||size<=0)throw Error('Invalid media');
  const read=(offset,count)=>post({op:'noteBytes',token,document:file,offset,count});
  const meta=await read(0,0);
  check();
  if(meta.status!=='ready'||meta.size!==size)throw Error('Unavailable media');
  const type=file?'application/octet-stream':meta.mime;
  if(!file&&!/^(audio\/[a-z0-9.+-]+|image\/(?:jpeg|png|webp|gif)|video\/(?:mp4|webm))$/i.test(type))throw Error('Invalid media type');
  let offset=0;
  const stream=new ReadableStream({
   async pull(controller){
    check();
    const count=Math.min(131072,size-offset);
    const block=await read(offset,count);
    check();
    if(typeof block.data!=='string'||block.data.length!==4*Math.ceil(count/3))throw Error('Incomplete media');
    const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(block.data):
     Uint8Array.from(atob(block.data),c=>c.charCodeAt(0));
    if(bytes.length!==count)throw Error('Incomplete media');
    controller.enqueue(bytes);offset+=count;
    if(offset===size)controller.close()
   }
  });
  const blob=await new Response(stream,{headers:{'Content-Type':type}}).blob();
  check();
  if(blob.size!==size)throw Error('Incomplete media');
  return blob
 }
 const host=window.GenieWhatsApp;
 host.hasSession=()=>linked;
 host.takeAlert=async()=>{
  const owner=worker,tap=alertTap;
  if(!tap||tap.busy||!owner||!linked||document.hidden||leaving||Date.now()>=tap.until)return null;
  tap.busy=true;
  const result=await post({op:'browserAlert',phase:tap.ticket});
  tap.busy=false;
  if(alertTap!==tap||worker!==owner||document.hidden||leaving||Date.now()>=tap.until||result.error||result.retry)return null;
  clearTap();
  if(!result.jid)return null;
  return {jid:result.jid,name:result.name,group:!!result.group}
 };
 host.mediaBlob=(token,size,current)=>readLease(token,size,current,false);
 host.saveVisual=async(filename,token,size,current)=>{
  const blob=await readLease(token,size,current,true);
  if(!current()||document.hidden)return false;
  const a=document.createElement('a'),url=URL.createObjectURL(blob);
  try{
   a.hidden=true;a.rel='noopener';a.href=url;a.download=filename;
   document.body.append(a);a.click()
  }finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
  return true
 };
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clearGrants()});
 // A frozen page can return immediately after approval in WhatsApp. Keep
 // the worker and its in-flight handshake, never a previous tap grant.
 window.addEventListener('pagehide',event=>{
  leaving=true;
  if(event?.persisted)clearGrants();
  else stop()
 });
 window.addEventListener('pageshow',()=>{leaving=false;retryAt=0});
 window.addEventListener('online',()=>{retryAt=0})
})();
