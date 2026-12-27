// The PWA has its own outgoing-only Iroh identity per Mac and a directory-only
// protocol. No profile, photo, messaging or provider operation is reachable.
;(()=>{
 if(window.genieInstall?.shouldShow()||!window.isSecureContext||!window.indexedDB||!crypto.subtle)return;
 const ALPN='genie/directory/1',encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
 const random=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),b=>b.toString(16).padStart(2,'0')).join('');
 const kind=/iPhone/i.test(navigator.userAgent)?'iphone':'web';
 const valid=id=>typeof id==='string'&&/^[0-9a-f]{32}$/.test(id);
 const fail=()=>{throw Error('directory unavailable')};
 const title=s=>typeof s==='string'&&s.trim()&&s.length<=48&&!/[\p{Cc}\p{Cf}@]/u.test(s);
 const links=new Map();
 let pending,db,opening,working=false;
 function open(){
  return db||=(new Promise((resolve,reject)=>{
   const req=indexedDB.open('genie-device-directory',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('links');
   req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(Error('storage'))
  }))
 }
 async function transaction(op,write=false){
  const database=await open();
  return new Promise((resolve,reject)=>{
   const tx=database.transaction('links',write?'readwrite':'readonly');
   const req=op(tx.objectStore('links'));
   tx.oncomplete=()=>resolve(req?.result);tx.onabort=tx.onerror=()=>reject(Error('storage'))
  })
 }
 async function protect(l){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const {ref,host,seed,label,devices}=l;
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(ref)},l.key,
   encoder.encode(JSON.stringify({host,seed,label,devices})));
  return {iv,ref,data,key:l.key}
 }
 async function save(l,initial=false){
  const item=await protect(l);
  if(initial)return transaction(s=>s.add(item,l.ref),true);
  // Never recreate a record deleted by another tab during an exchange.
  return transaction(s=>{
   const req=s.getKey(l.ref);
   req.onsuccess=()=>{if(req.result&&links.get(l.ref)===l)s.put(item,l.ref)}
  },true)
 }
 function load(){
  return opening||=(async()=>{
   for(const item of (await transaction(s=>s.getAll(null,8)))){
    try{
     const {ref,key,iv,data}=item;
     if(!valid(ref))continue;
     const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:encoder.encode(ref)},key,data);
     const record=JSON.parse(decoder.decode(raw));
     if(![record.seed,record.host].every(s=>/^[a-f0-9]{64}$/.test(s))||!title(record.label))continue;
     links.set(ref,{...record,key,ref})
    }catch{}
   }
  })()
 }
 function close(l){
  const session=l?.session;if(!session)return;
  l.session=null;
  try{session.io?.close()}catch{}
  try{session.ep?.close()}catch{}
 }
 function cancel(){
  if(pending){pending.proof='';clearTimeout(pending.timer);close(pending);pending=null}
 }
 async function connect(l){
  if(l.session?.io)return l.session.io;
  const session={};l.session=session;
  const mod=await import('./irohman_web.js');await mod.default();
  if(l.session!==session)fail();
  const ep=await mod.IrohLink.bind(l.seed,JSON.stringify({publish:false}));
  if(l.session!==session){ep.close();fail()}
  session.ep=ep;
  const io=await ep.connect(l.host,ALPN);
  if(l.session!==session||io.remoteId()!==l.host||io.alpn()!==ALPN){io.close();fail()}
  session.io=io;
  return io
 }
 async function exchange(l,op,body=''){
  if(!['request','confirm-v3','directory','unlink'].includes(op)||l.busy)fail();
  let timer;l.busy=true;
  try{
   return await Promise.race([(async()=>{
    const io=await connect(l),payload=encoder.encode(op+'\n'+body);
    if(payload.length>16400||l.session?.io!==io)fail();
    const frame=new Uint8Array(4+payload.length);
    new DataView(frame.buffer).setUint32(0,payload.length);frame.set(payload,4);
    try{await io.write(frame)}finally{if(op==='confirm-v3'){frame.fill(0);payload.fill(0)}}
    const header=await io.readExact(4),size=new DataView(header.buffer,header.byteOffset,4).getUint32(0);
    if(size<4||size>(op==='directory'?524288:164))fail();
    const reply=decoder.decode(await io.readExact(size));
    if(!/^(200|204|400|403|409|412|503)\n/.test(reply))fail();
    return {status:Number(reply.slice(0,3)),body:reply.slice(4)}
   })(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),24000)})])
  }catch{close(l);fail()}finally{clearTimeout(timer);l.busy=false}
 }
 function services(list){
  if(!Array.isArray(list)||list.length>32)fail();
  const seen=new Set(),safe=[];
  for(const v of list){
   if(!v||!['whatsapp','telegram','sms','gmail','messenger','instagram','github','genie','agents','chatgpt','codex'].includes(v.id)||
      !['active','syncing','offline','dependent','action','paused'].includes(v.state))continue;
   const item={id:v.id,state:v.state};
   if(typeof v.account==='string'&&/^(Personal|Work|Account [1-9][0-9]?)$/.test(v.account))item.account=v.account;
   const key=v.id+':'+(item.account||'');
   if(!seen.has(key)){seen.add(key);safe.push(item)}
  }
  return safe
 }
 function validate(l,body){
  const rows=JSON.parse(body)?.devices,seen=new Set();
  if(!Array.isArray(rows)||rows.length<2||rows.length>64||rows[0].kind!=='mac')fail();
  const clean=[];
  for(const d of rows){
   if(!valid(d.id)||seen.has(d.id)||!title(d.name)||!['android','iphone','mac','web'].includes(d.kind))fail();
   seen.add(d.id);
   if(d.id===l.ref){if(d.kind!==kind||d.primary)fail();continue}
   const now=Date.now(),lastSeen=Number.isSafeInteger(d.lastSeen)&&d.lastSeen>=0&&d.lastSeen<now+60000?Math.min(now,d.lastSeen):0;
   clean.push({id:d.id,name:d.name,kind:d.kind,lastSeen,services:services(d.services)})
  }
  if(!seen.has(l.ref))fail();
  return clean
 }
 async function refresh(l){
  if(l.refreshing){l.again=true;return}
  if(l.busy||Date.now()<l.retry||!window.genieLocalServices)return;
  l.refreshing=true;
  try{
   if(!await transaction(s=>s.getKey(l.ref))){
    close(l);links.delete(l.ref);return
   }
   if(document.hidden||links.get(l.ref)!==l)return;
   const report={id:l.ref,kind,name:l.label,services:services(window.genieLocalServices())};
   const r=await exchange(l,'directory',JSON.stringify(report));
   if(links.get(l.ref)!==l)return;
   if(r.status===403||r.status===412){
    close(l);l.devices=[];await save(l);fail()
   }
   if(r.status!==200)fail();
   l.devices=validate(l,r.body);l.errors=0;l.retry=0;
   if(!l.stored||Date.now()-l.stored>60000){await save(l);l.stored=Date.now()}
  }catch{
   l.errors=Math.min(5,(l.errors||0)+1);
   l.retry=Date.now()+5000*2**l.errors
  }finally{
   l.refreshing=false;
   if(l.again&&links.get(l.ref)===l&&!document.hidden){l.again=false;queueMicrotask(()=>refresh(l))}
  }
 }
 function tick(){
  if(document.hidden||navigator.onLine===false)return;
  for(const l of links.values())refresh(l)
 }
 // The decoder is fetched only if the user starts a scan and native
 // barcode detection is unavailable. Frames never leave this canvas.
 async function localDetector(){
  const {default:decode}=await import('./qr-only.mjs');
  const canvas=document.createElement('canvas'),context=canvas.getContext('2d',{willReadFrequently:true});
  if(!context)fail();
  return {detect(video){
   const w=video.videoWidth,h=video.videoHeight;
   if(!w||!h)return [];
   const scale=Math.min(1,720/Math.max(w,h));
   canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
   context.drawImage(video,0,0,canvas.width,canvas.height);
   const image=context.getImageData(0,0,canvas.width,canvas.height);
   try{
    const hit=decode(image.data,image.width,image.height,{inversionAttempts:'dontInvert'});
    return hit?[{rawValue:hit.data}]:[]
   }finally{image.data.fill(0);context.clearRect(0,0,canvas.width,canvas.height)}
  }}
 }
 async function compare(text){
  // Accept only the browser-specific, non-navigable invitation. Old saved
  // links can reconnect, but a web client cannot claim a native invitation.
  const match=typeof text==='string'&&text.length===142&&text.match(/^GENIE-MAC-V3 ([a-f0-9]{64}) ([a-f0-9]{64})$/);
  if(!match||working||document.hidden)fail();
  cancel();working=true;
  const l={ref:random(16),seed:random(32),host:match[1],proof:match[2],devices:[]};pending=l;
  try{
   await load();
   if(links.size>=8||[...links.values()].some(x=>x.host===l.host))fail();
   l.key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
   if(l!==pending)fail();
   const result=await exchange(l,'request');
   if(l!==pending||result.status!==200||!/^\d{6}$/.test(result.body))fail();
   l.digits=result.body;
   l.until=Date.now()+120000;
   l.timer=setTimeout(()=>{if(l===pending)cancel()},120000);
   return l.digits
  }catch{if(l===pending)cancel();fail()}finally{working=false}
 }
 async function confirm(name){
  const l=pending;
  if(working||!l?.proof||!l.until||l.until<=Date.now()||!title(name)||name.length>40||document.hidden)fail();
  working=true;
  try{
   l.label=name.trim();
   // Consume before writing. A timeout or lost reply requires a fresh
   // code. The 0 flag may only enroll this peer as a directory member.
   const body=l.proof+'\n'+l.digits+'\n0\n'+l.label;
   l.proof='';
   const r=await exchange(l,'confirm-v3',body);
   if(l!==pending||r.status!==200||r.body!=='linked')fail();
   clearTimeout(l.timer);
   delete l.timer;delete l.digits;delete l.proof;delete l.until;
   try{await save(l,true)}
   catch{await exchange(l,'unlink').catch(()=>{});fail()}
   if(l!==pending){await transaction(s=>s.delete(l.ref),true);fail()}
   pending=null;links.set(l.ref,l);refresh(l)
  }catch{if(l===pending)cancel();fail()}finally{working=false}
 }
 async function unlink(ref){
  const l=links.get(ref);if(!l)fail();
  await transaction(s=>s.delete(ref),true);
  links.delete(ref);close(l);
  const one={host:l.host,seed:l.seed};
  exchange(one,'unlink').catch(()=>{}).finally(()=>close(one))
 }
 function state(){
  return {devices:[...links.values()].flatMap(l=>l.devices||[]),
   links:[...links.values()].map(l=>({ref:l.ref,name:l.devices?.[0]?.name||'Mac'})),busy:working}
 }
 function suspend(){cancel();for(const l of links.values())close(l)}
 window.genieWebDirectory=Object.freeze({compare,confirm,cancel,unlink,state,localDetector});
 window.addEventListener('pagehide',suspend);
 window.addEventListener('pageshow',tick);
 window.addEventListener('online',()=>{for(const l of links.values()){if(!l.busy)close(l);l.retry=0}tick()});
 document.addEventListener('visibilitychange',()=>document.hidden?suspend():tick());
 load().then(tick).catch(()=>{});
 setInterval(tick,15000)
})();
