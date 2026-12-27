// Installed app only. The worker is the sole owner of the local session.
// The only UI storage hint is one bit. Pairing codes, addresses and media
// must never be persisted here or passed through a URL.
;(()=>{
 if(window.genieInstall?.shouldShow())return;
 const key='genie.iphone.wa.session.v1';
 let linked=false,worker=null,serial=0,leaving=false,retryAt=0;
 let activeLink=false,remote=null,wake=null,nextRevision=0;
 try{linked=localStorage.getItem(key)==='1'}catch{}
 function remember(value){
  if(linked===value)return;
  linked=value;
  try{if(value)localStorage.setItem(key,'1');else localStorage.removeItem(key)}catch{}
 }
 const pending=new Map();
 // Treat new commands as writes until they are explicitly reviewed.
 const reads=new Set(['state','watchPair','qrImage','list','thread','addressBook','group','calls','channels',
  'channelPosts','findPosts','quoteWindow','around','mentionRoster','pickGroupPeople','reactionPeople',
  'receiptPeople','stickers','avatar','preview','pollAudio','pollDocument','documentText','noteBytes',
  'statusUpdates','friendSignals','browserPushKey','browserAlertPreview']);
 function readyToUpdate(){
  if(upload&&upload.expires>Date.now())return false;
  for(const job of pending.values())if(!job.read)return false;
  return true
 }
 const unsupported=new Set(['dial','dialGroup','reviewConference','describeConference','cancelConference',
  'answer','reject','mute','speaker','hangup','noteBytes','browserAlert','browserAlertPreview','browserPushKey','browserPushRegister']);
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
  if(event.source!==sw.controller&&event.source!==(await sw.ready).active&&
     !await window.genieWaPreview?.owns?.(event.source))return;
  event.ports[0]?.postMessage('received');
  if(alertTap?.ticket===waTicket||delivery&&delivery===lastAlertDelivery)return;
  lastAlertDelivery=delivery;
  clearTap();
  alertTap={ticket:waTicket,until:Date.now()+60000,timer:setTimeout(clearTap,60000)};
  window.dispatchEvent(new Event('geniewaalert'))
 });
 function offline(){
  if(remote){remote=null;window.genieWaPush?.offline?.()}
 }
 function unlinkAlerts(){
  activeLink=false;remote=null;clearWake();clearTap();
  window.geniePush?.whatsapp?.(null);
  window.genieWaPush?.linked?.(null)
 }
 function finish(id,result){
  const job=pending.get(id);
  if(!job)return;
  clearTimeout(job.timer);
  if(job.wake)clearTimeout(job.wake);
  pending.delete(id);
  job.resolve(result)
 }
 function stop(error='cancelled',ended=false){
  const current=worker;worker=null;activeLink=false;clearWake();
  current?.terminate();
  if(current&&!ended){
   window.geniePush?.whatsapp?.(null,false);
   offline()
  }
  clearGrants();
  for(const id of pending.keys())finish(id,{error})
 }
 function launch(){
  const owner=worker=new Worker('/iphone/wa/worker.js',{type:'module'});
  let ready=false,requestedPersistence=false;
  // All local change counters restart with the worker. Give a replacement
  // worker a distinct range, even when its first revision equals the old
  // one. A gap forces a complete privacy, avatar and address book refresh.
  const base=nextRevision;
  function revision(value){
   if(!Number.isSafeInteger(value))return value;
   nextRevision=Math.max(nextRevision,base+value+2);
   return base+value
  }
  function startAlerts(result){
   for(const field of ['rev','privacyRev','contactRev','avatarRev','statusRev']){
    if(field in result)result[field]=revision(result[field])
   }
   if(!activeLink){
    activeLink=true;
    const read=async phase=>worker===owner&&['start','watch','disable'].includes(phase)?
     post({op:'browserAlert',phase}):{unlinked:true};
    read.isOpen=jid=>window.waChat?.reading?.(jid);
    // Only the local alert stream can resolve one exact, still-unread revision.
    read.preview=async(ticket,version)=>{
     if(worker!==owner||!activeLink||window.genieWaPreview?.enabled?.()!==true||
        typeof ticket!=='string'||typeof version!=='string'||!ticketPattern.test(ticket)||!ticketPattern.test(version))return {};
     const detail=await post({op:'browserAlertPreview',ticket,version});
     return worker===owner&&activeLink&&window.genieWaPreview?.enabled?.()===true?detail:{}
    };
    window.geniePush?.whatsapp?.(read)
   }
   if(result.phase!=='online'||!result.account||globalThis.navigator?.onLine===false)return offline();
   const account=result.account;
   if(remote?.account===account)return;
   const scope=remote={account};
   const submit=async request=>{
    if(worker!==owner||scope!==remote||!request)return {error:'unavailable'};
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
   // Do not throttle an explicit Try again on the recovery screen.
   retryAt=window.waChat?.live?Date.now()+5000:0;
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
   if(wake)wake.answered=true;
   if(job.op==='statusUpdates'&&'revision' in result)result.revision=revision(result.revision);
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
     else if(['idle','revoked','expired','error'].includes(result.phase)){
      if((activeLink||linked&&job.op==='state')&&(result.phase==='idle'||result.phase==='revoked'))unlinkAlerts();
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
   const limit=op==='browserAlertPreview'?2500:op==='watchPair'?18000:op==='typing'?3500:
    ['upload','uploadVisualOnce','forwardMedia'].includes(op)?900000:85000;
   const timer=setTimeout(()=>{
    if(!pending.has(id))return;
    finish(id,{error:'timeout'});
    // A local state probe must never cut short a longer send or upload.
    if(pair||op==='state'&&readyToUpdate())stop('connection')
   },limit);
   const read=reads.has(op)||op==='browserAlert'&&request.phase!=='disable';
   const job={resolve,timer,op,read};
   pending.set(id,job);
   guardRead(id,job);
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
 host.readyToUpdate=readyToUpdate;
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
 // Share only a freshly resolved original. A read lease belongs to this
 // worker and message revision, and is never a playback receipt.
 host.shareAttachment=async(p,current,budget)=>{
  const owner=worker,file=p.kind==='file',live=()=>owner&&worker===owner&&!document.hidden&&current();
  if(!live()||!p.wa||!p.thumbRev||!p.jid||!p.id||p.once||p.viewOnce||p.ephemeral||
     !(file?p.canSave:['photo','video','audio','sticker'].includes(p.kind)))throw Error('unavailable');
  const op=file?'document':p.kind==='audio'?'openAudio':'openVisual';
  const {token}=await post({op,jid:p.jid,id:p.id,before:p.thumbRev});
  if(!/^[A-Z2-7]{26,64}$/.test(token))throw Error('unavailable');
  try{
   while(live()){
    const meta=await post({op:file?'pollDocument':'pollAudio',id:token});
    if(!live())break;
    if(meta.status==='ready'){
     if(!Number.isSafeInteger(meta.size)||meta.size<1||p.size&&p.size!==meta.size)throw Error('changed');
     if(meta.size>budget)throw Error('large');
     const blob=await readLease(token,meta.size,live,file);
     return {blob,name:file?meta.filename:''}
    }
    if(meta.status!=='loading')throw Error(meta.status==='expired'?'expired':'unavailable');
    await new Promise(resolve=>setTimeout(resolve,300))
   }
   throw Error('cancelled')
  }finally{
   if(worker===owner)post({op:file?'closeDocument':'closeAudio',id:token})
  }
 };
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
 // WebKit can evict a suspended worker without delivering an error. A
 // foreground state read then used to leave the entire poll waiting 85 s.
 // Only retire an unresponsive established worker waiting on local reads.
 // Never interrupt a pairing handoff or restart a send or other mutation.
 const wakeLimit=8000,wakeReads=new Set(['state','list','thread']);
 function clearWake(){
  if(!wake)return;
  wake=null;
  for(const job of pending.values())if(job.wake)clearTimeout(job.wake)
 }
 // A successful avatar or alert reply proves the worker is alive, but
 // cannot settle a missing timeline reply. Give each resumed local read
 // its own deadline, including reads still waiting when the page froze.
 function guardRead(id,job){
  const guard=wake;
  if(!guard||!wakeReads.has(job.op)||Date.now()>=guard.until)return;
  job.wake=setTimeout(function check(){
   if(guard!==wake||!pending.has(id)||leaving||document.hidden||!activeLink)return;
   if(guard.answered)return finish(id,{error:'timeout'});
   // A slow write may be occupying the worker. Keep its original timeout.
   if(!readyToUpdate()){job.wake=setTimeout(check,wakeLimit);return}
   stop('connection');
   window.waChat?.activity?.wake?.()
  },wakeLimit)
 }
 function suspend(){
  clearWake();clearGrants();
  if(activeLink)for(const [id,job] of pending){
   if(job.op==='state')finish(id,{error:'cancelled'})
  }
 }
 function resume(){
  if(leaving||document.hidden)return;
  retryAt=0;
  if(!linked)return;
  window.waChat?.activity?.wake?.();
  if(!activeLink||wake&&Date.now()<wake.until)return;
  clearWake();
  wake={until:Date.now()+wakeLimit,answered:false};
  for(const [id,job] of pending)guardRead(id,job);
  window.geniePush?.wa?.refresh?.()
 }
 document.addEventListener('visibilitychange',()=>document.hidden?suspend():resume());
 // A frozen page can return immediately after approval in WhatsApp. Keep
 // the worker and its in-flight handshake, never a previous tap grant.
 window.addEventListener('pagehide',event=>{
  leaving=true;
  if(event?.persisted)suspend();
  else stop()
 });
 window.addEventListener('pageshow',()=>{leaving=false;resume()});
 window.addEventListener('offline',offline);
 window.addEventListener('online',resume)
})();
