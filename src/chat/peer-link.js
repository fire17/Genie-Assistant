// Chat transport has no access to Genie Link credentials, device controls or
// any inbox. Only the pairing window can authorize a new endpoint and scope.
function loadChatTransport(){
 const platform=location.hostname==='appassets.androidplatform.net';
 return import(platform?'./irohman_web.js':'./device/irohman_web.js')
}
function createChatLink(events){
 // Android renders setup and assistant windows at the same origin. Only
 // the dedicated chat task may use the shared identity and write its outbox.
 const host=globalThis.GenieHost,ownsChat=!host||host.chatTask?.()===true;
 const ALPN='genie/chat/1',MAX=2*1024*1024,peers=new Map(),sessions=new Map(),requests=new Map();
 const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
 const hex=b=>Array.from(b,n=>n.toString(16).padStart(2,'0')).join('');
 const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
 // Keep argument counts small even for full-size upload frames on WebView.
 function base64(bytes){
  let data='';
  for(let i=0;i<bytes.length;i+=8192)data+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(data)
 }
 const canQueueVoice=()=>!globalThis.geniePeerStorage&&typeof Blob==='function'&&typeof indexedDB!=='undefined';
 const id=()=>random(16);
 const valid=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
 const publicKey=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
 const scopes=['agent','telegram','gmail','assistants'];
 const receiver=ownsChat&&host&&['agentAllow','agentNext','agentConfirm','agentRevoke'].every(k=>typeof host[k]==='function');
 const inboxes=new WeakMap();
 const field=(s,n)=>typeof s==='string'?s.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n):'';
 const proof=(scope)=>[...peers.values()].find(p=>p.scope===scope);
 const packet=async(io,m)=>{
  const data=m instanceof Uint8Array?m:enc.encode(JSON.stringify(m));
  if(data.length>MAX)throw Error('size');
  const b=new Uint8Array(4+data.length);new DataView(b.buffer).setUint32(0,data.length);b.set(data,4);
  await io.write(b)
 };
 let generation=0,database,boot,binding,endpoint,invite,waiting=0,serial=0,suspended=false,retry;
 const deadline=(promise,ms)=>{
  let timer;
  return Promise.race([promise,new Promise((_,fail)=>timer=setTimeout(()=>fail(Error('timeout')),ms))]).finally(()=>clearTimeout(timer))
 };
 async function opening(promise,ms){
  try{return await deadline(promise,ms)}
  catch(e){
   // WASM may resolve after a timeout. Do not leave an orphan stream or
   // a second endpoint advertising the same node identity.
   promise.then(late=>late.close()).catch(()=>{});throw e
  }
 }
 async function read(io,stream=false){
  const b=await io.readExact(4);
  const n=new DataView(b.buffer,b.byteOffset,4).getUint32(0);
  if(!n||n>MAX)throw Error('frame');
  const data=await io.readExact(n);
  if(stream&&data[0]===0)return globalThis.GenieAgentFiles.unpack(data);
  const m=JSON.parse(dec.decode(data));
  if(!m||typeof m.kind!=='string')throw Error('format');
  return m
 }
 function db(){
  return database??=new Promise((resolve,reject)=>{
   const request=indexedDB.open('genie-private-peers-v1',1);
   request.onupgradeneeded=()=>request.result.createObjectStore('items');
   request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)
  })
 }
 async function item(key,value){
  if(globalThis.geniePeerStorage)return globalThis.geniePeerStorage.item(key,value);
  const store=await db();
  return new Promise((resolve,reject)=>{
   const tx=store.transaction('items',value===undefined?'readonly':'readwrite'),table=tx.objectStore('items');
   const r=value===undefined?table.get(key):value===null?table.delete(key):table.put(value,key);
   tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error)
  })
 }
 const save=p=>peers.get(p.key)===p?item('p:'+p.key,p):Promise.reject(Error('revoked'));
 function load(){
  return boot??=(async()=>{
   const index=await item('contacts')??[];
   if(!Array.isArray(index))throw Error('contacts');
   for(const key of index){
    if(!publicKey(key))continue;
    const p=await item('p:'+key);
    if(p?.key!==key||!Array.isArray(p.posts))continue;
    // Queued files and recordings reuse their original stored Blob.
    if(p.outbox)p.outbox=p.outbox.filter(x=>x.kind!=='media'||canQueueVoice()&&
     p.posts.some(m=>m.id===x.id&&m.mine&&m.attachment instanceof Blob&&m.attachment.size));
    if(p.outbox)p.outbox=p.outbox.filter(x=>x.kind!=='voice'||canQueueVoice()&&
     p.posts.some(m=>m.id===x.id&&m.mine&&m.voice&&m.audio instanceof Blob&&m.audio.size));
    for(const m of p.posts)if(m.status==='sending'&&!p.outbox?.some(x=>x.id===m.id))m.status='unknown';
    peers.set(key,p)
   }
   if(receiver){
    const agents=[...peers.values()].filter(p=>p.scope==='agent'&&!p.browserContact);
    try{host.agentKeep?.(JSON.stringify(agents.map(p=>p.key)))}catch{}
    for(const p of agents)register(p)
   }
   if(peers.size)events.changed()
  })()
 }
 // The native endpoint has its own identity. Only contacts whose record
 // and contact index have committed may be registered or drained.
 function register(p){
  if(!receiver||p.browserContact||p.scope!=='agent'||!publicKey(p.key)||peers.get(p.key)!==p)return;
  inboxes.set(p,{});
  allow(p);drain(p)
 }
 function allow(p,delay=500){
  const box=inboxes.get(p);
  if(!box||suspended)return;
  clearTimeout(box.bind);
  let address;
  try{address=host.agentAllow(p.key)}catch{}
  if(!publicKey(address)){
   box.address='';
   box.bind=setTimeout(()=>allow(p,Math.min(30000,delay*2)),delay);
   return
  }
  box.address=address;
  const c=sessions.get(p.key);
  if(!c?.ready||!c.inbox||c.address===address)return;
  c.address=address;
  c.write({kind:'inbox',address}).catch(()=>{c.io.close();release(p,c)})
 }
 async function drain(p){
  const box=inboxes.get(p);
  if(!box||suspended||box.busy)return;
  clearTimeout(box.retry);box.busy=true;
  try{
   while(!suspended&&inboxes.get(p)===box){
    const raw=host.agentNext(p.key);
    if(!raw)return;
    if(typeof raw!=='string'||raw.length>MAX)throw Error('size');
    const m=JSON.parse(raw);
    if(!valid(m?.id)||!['text','reaction','receipt'].includes(m.kind))throw Error('frame');
    if(m.kind==='receipt'&&(!valid(m.token)||!levels.includes(m.status)||m.status==='sending'))throw Error('receipt');
    const token=m.kind==='receipt'?m.token:m.id;
    await edit(p,()=>incoming(p,m));
    if(inboxes.get(p)!==box)return;
    if(!host.agentConfirm(p.key,token))throw Error('confirm');
    box.delay=0
   }
  }catch{
   if(!suspended&&inboxes.get(p)===box){
    box.delay=Math.min(30000,box.delay*2||1000);
    box.retry=setTimeout(()=>drain(p),box.delay)
   }
  }finally{box.busy=false}
 }
 function cleanProfile(input){
  const {name,harness,model,about,avatar,scope,via,device,user,session}=input;
  if(!scopes.includes(scope)||scope==='assistants'&&via!=='provider')throw Error('scope');
  const image=typeof avatar==='string'&&avatar.length<66000&&/^data:image\/(?:png|jpeg);base64,[0-9a-zA-Z+/]+=*$/.test(avatar)?avatar:'';
  return {name:field(name,64)||'Agent',harness:field(harness,50),model:field(model,60),about:field(about,320),avatar:image,
    device:field(device,60),user:field(user,48),session:field(session,64),
    scope,via:['codex','monitor','peer','provider'].includes(via)?via:'monitor'}
 }
 function cancel(){
  generation++;if(invite)clearTimeout(invite.timer);
  invite=null;
  if(!peers.size)shutdown()
 }
 async function create(scope){
  if(!ownsChat)throw Error('chat task');
  if(!scopes.includes(scope))throw Error('scope');
  const ticket=++generation;
  await load();
  if(ticket!==generation)throw Error('cancelled');
  if(scope!=='agent'&&proof(scope))throw Error('paired');
  if(invite)clearTimeout(invite.timer);
  const current=invite={scope,claim:id(),expires:Date.now()+300000};
  current.timer=setTimeout(()=>{if(current===invite){cancel();events.expired()}},300000);
  await bind();
  const end=Date.now()+18000;
  while(current===invite&&endpoint&&typeof endpoint.homeRelay==='function'&&(!endpoint.homeRelay()||!endpoint.isPublishing())){
   if(Date.now()>end)throw Error('relay');
   await new Promise(resolve=>setTimeout(resolve,120))
  }
  if(current!==invite||!endpoint||Date.now()>=current.expires)throw Error('cancelled');
  const bytes=Uint8Array.from((endpoint.nodeId()+current.claim).match(/../g),s=>parseInt(s,16));
  const code='GC1-'+base64(bytes).replace(/\+/g,'-').replace(/\//g,'_');
  return scope==='assistants'?code:'Connect via https://assistant.akeyo.io/agent.txt '+code
 }
 // Public routing data only. This contact address lets a browser introduce
 // itself to a new, isolated conversation while the offer is open. It never
 // contains a claim, authenticates a helper or selects an existing peer.
 function browserAddress(){
  if(!invite||invite.scope!=='agent'||!endpoint||Date.now()>=invite.expires)return '';
  invite.publicContact=String(invite.expires);
  return 'https://assistant.akeyo.io/agent/index.html#chat='+endpoint.nodeId()+'.'+invite.publicContact
 }
 function release(peer,conn){
  if(sessions.get(peer.key)!==conn)return;
  sessions.delete(peer.key);clearTimeout(conn.resend);clearTimeout(conn.probe);
  let dirty=false;
  for(const [mid,timer] of conn.pending){
   clearTimeout(timer);
   const row=peer.posts.find(x=>x.id===mid);
   if(row?.status==='sending'){row.status='unknown';dirty=true}
  }
  conn.pending.clear();
  if(conn.file){conn.file=null;events.changed(peer,'incomingFile')}
  if(dirty)edit(peer,()=>save(peer)).catch(()=>{});
  for(const [key,r] of requests)if(r.conn===conn){requests.delete(key);r.reject(Error('offline'))}
  events.changed(peer,'offline');reconnect(peer,2000)
 }
 function shutdown(){
  serial++;clearTimeout(retry);binding=null;
  for(const p of attempts.keys())cancelDial(p);
  if(endpoint){endpoint.close();endpoint=null}
  for(const [key,conn] of sessions){conn.io.close();release(peers.get(key),conn)}
 }
 async function listen(ep){
  let failures=0;
  while(endpoint===ep){
   let io;
   try{io=await ep.accept();failures=0}
   catch{
    // A remote stream can lose a simultaneous reconnect before its first
    // frame. Only an empty accept means the whole endpoint has closed.
    if(endpoint!==ep)return;
    if(++failures>1)await new Promise(resolve=>setTimeout(resolve,Math.min(2000,50*failures)));
    continue
   }
   if(!io)throw Error('closed');
   if(endpoint!==ep||waiting>=5){io.close();continue}
   serve(io,ep).catch(()=>{}).finally(()=>io.close())
  }
 }
 function bind(){
  if(endpoint)return Promise.resolve();
  if(binding)return binding;
  clearTimeout(retry);
  const epoch=++serial;
  return binding=(async()=>{
   let key=await item('identity');
   if(!key){key=random(32);await item('identity',key)}
   const mod=await loadChatTransport();
   await mod.default();
   const ep=await opening(mod.IrohLink.bind(key,JSON.stringify({alpns:[ALPN],publish:true})),30000);
   if(serial!==epoch){ep.close();throw Error('closed')}
   endpoint=ep;
   // On reload the old QUIC path can take a while to time out. A known
   // endpoint can accept a fresh stream directly, even during backoff.
   for(const p of peers.values())reconnect(p);
   listen(ep).catch(()=>{
    if(endpoint===ep){shutdown();if(peers.size||invite)retry=setTimeout(wake,2000)}
   })
  })().finally(()=>{if(epoch===serial)binding=null})
 }
 const attempts=new Map();
 function cancelDial(p){
  clearTimeout(attempts.get(p)?.timer);attempts.delete(p)
 }
 function reconnect(p,delay=0){
  const ep=endpoint;
  if(!ep?.connect||peers.get(p.key)!==p||sessions.has(p.key)||attempts.has(p))return;
  const attempt={};
  attempts.set(p,attempt);
  attempt.timer=setTimeout(async()=>{
   delete attempt.timer;
   let io;
   try{
    if(endpoint!==ep||peers.get(p.key)!==p||sessions.has(p.key))return;
    io=await opening(ep.connect(p.key,'genie/chat/resume/1'),15000);
    if(io.remoteId()!==p.key||endpoint!==ep||peers.get(p.key)!==p||sessions.has(p.key))return;
    await deadline(packet(io,{kind:'resume',v:1}),5000);
    await serve(io,ep)
   }catch{}finally{
    io?.close();
    if(attempts.get(p)===attempt){
     attempts.delete(p);
     reconnect(p,Math.min(30000,delay*2||2000))
    }
   }
  },delay)
 }
 function wake(){
  if(ownsChat&&!suspended&&glass.isConnected)load().then(()=>{
   if(!suspended&&(peers.size||invite))return bind()
  }).catch(()=>{if((peers.size||invite)&&!suspended){clearTimeout(retry);retry=setTimeout(wake,invite?2500:15000)}})
 }
 // Keep the event ID and target in the same local record as the bubble.
 // Never evict a payload or reaction target while it still needs a receipt.
 const locked=p=>new Set((p.outbox||[]).map(m=>m.target||m.id));
 async function publish(p,m){
  const before=p.posts,keep=locked(p);
  // At the window limit allow one incoming reply to coexist with a full
  // outbox. Refusing that reply could block the stream carrying its ACKs.
  const weight=msg=>msg.bytes??=enc.encode(JSON.stringify(msg.text||'')).length;
  let total=weight(m);
  for(const prev of before)total+=weight(prev);
  const posts=before.slice();
  while(posts.length>=250||total>6*1024*1024){
   const i=posts.findIndex(row=>row.status!=='sending'&&!keep.has(row.id));
   if(i<0){
    if(!m.mine)break;
    throw Error('storage')
   }
   total-=weight(posts.splice(i,1)[0])
  }
  p.posts=posts;
  const unseen=!m.mine&&!events.reading(p);
  p.posts.push(m);
  if(unseen)p.unread++;
  try{await save(p)}catch(e){
   p.posts=before;
   if(unseen)p.unread=Math.max(0,p.unread-1);
   throw e
  }
 }
 // Paired senders provide an Ogg Opus stream without a duration. Inspect
 // its header and at most one maximum-size terminal page on receipt. No
 // decoding or subsequent reads of audio are needed to draw the inbox.
 async function opusSeconds(audio){
  try{
   const head=new DataView(await audio.slice(0,40).arrayBuffer());
   if(head.byteLength<40||head.getUint8(26)!==1)return;
   const serial=head.getUint32(14,true),skip=head.getUint16(38,true);
   const tail=new DataView(await audio.slice(-65307).arrayBuffer());
   for(let i=tail.byteLength-28;i>=0;i--){
    if(tail.getUint32(i)!==0x4f676753||tail.getUint8(i+4)!==0||
       !(tail.getUint8(i+5)&4)||tail.getUint32(i+14,true)!==serial)continue;
    const segments=tail.getUint8(i+26);
    let end=i+27+segments;
    if(!segments||end>tail.byteLength)continue;
    for(let j=0;j<segments;j++)end+=tail.getUint8(i+27+j);
    if(end!==tail.byteLength)continue;
    const samples=tail.getUint32(i+6,true)+tail.getUint32(i+10,true)*4294967296-skip;
    if(Number.isSafeInteger(samples)&&samples>0)return Math.ceil(samples/48000)
   }
  }catch{} // The player can still recover duration when the user opens it.
 }
 // Voice travels only on the paired stream. Never put bytes into a push
 // notification or ask a remote URL to serve an attachment.
 async function voiceFrame(peer,conn,m){
  const current=conn.note;
  if(m.kind==='voiceStart'){
   if(current||!Number.isSafeInteger(m.size)||m.size<36)throw Error('voice size');
   const duplicate=peer.posts.some(row=>row.id===m.id);
   if(!duplicate&&globalThis.navigator?.storage?.estimate){
    const {quota,usage}=await navigator.storage.estimate().catch(()=>({}));
    if(quota>0&&Number.isFinite(usage)&&m.size>quota-usage)throw Error('storage')
   }
   conn.note={id:m.id,text:field(m.text,160)||'Voice note',size:m.size,received:0,parts:[],duplicate};
   return
  }
  if(!current||current.id!==m.id)throw Error('voice id');
  if(m.kind==='voicePart'){
   if(typeof m.data!=='string'||m.data.length>65536)throw Error('voice part');
   const s=atob(m.data);
   if(!s.length||current.received+s.length>current.size)throw Error('voice length');
   if(!current.received&&(s.slice(0,5)!=='OggS\x00'||s.slice(28,36)!=='OpusHead'))throw Error('voice format');
   current.received+=s.length;
   if(!current.duplicate){
    const bytes=new Uint8Array(s.length);
    for(let i=0;i<s.length;i++)bytes[i]=s.charCodeAt(i);
    current.parts.push(new Blob([bytes]));
    if(current.parts.length>=128)current.parts=[new Blob(current.parts)]
   }
   return
  }
  if(m.kind!=='voiceEnd'||current.received!==current.size)throw Error('incomplete');
  conn.note=null;
  if(!current.duplicate){
   const audio=new Blob(current.parts,{type:'audio/ogg'});
   const seconds=await opusSeconds(audio);
   await edit(peer,async()=>{
    if(sessions.get(peer.key)!==conn)throw Error('offline');
    if(!peer.posts.some(row=>row.id===m.id))await publish(peer,{id:m.id,at:Date.now(),text:current.text,audio,voice:true,seconds})
   });
   events.changed(peer,'voice')
  }
  await conn.write({kind:'received',id:m.id})
 }
 // Files arrive only over the negotiated agent stream. Never execute or
 // retrieve a remote URL. The final receipt follows the IndexedDB commit.
 async function attachmentFrame(peer,conn,m){
  const api=globalThis.GenieAgentFiles;
  if(m.kind==='begin'){
   if(conn.file)throw Error('overlap');
   if(peer.posts.some(row=>row.id===m.id))return conn.write({kind:'received',id:m.id});
   const file=api.begin(m);
   if(!file)return conn.write({kind:'declined',id:m.id});
   if(conn.stream&&typeof m.preview==='string'&&m.preview.length===12288)file.preview=m.preview;
   conn.file=file;events.changed(peer,'incomingFile');
   return conn.write({kind:'ready',id:m.id})
  }
  if(m.kind==='part'){
   api.append(conn.file,m);events.changed(peer,'incomingFile');return
  }
  const file=conn.file,blob=api.finish(file,m);
  await edit(peer,async()=>{
   if(sessions.get(peer.key)!==conn)throw Error('offline');
   if(peer.posts.some(row=>row.id===m.id))return;
   const row={id:m.id,at:Date.now(),text:file.title};
   if(file.voice){row.voice=true;row.audio=blob}
   else row.attachment=blob;
   await publish(peer,row)
  });
  conn.file=null;events.changed(peer,'incomingFile');
  events.changed(peer,file.voice?'voice':'media');
  await conn.write({kind:'received',id:m.id})
 }
 const prMonitor=(p,m)=>p.scope==='agent'&&p.via==='monitor'&&m.presence===true;
 async function serve(io,ep){
  const key=io.remoteId();
  let peer=peers.get(key),greeting,first=false;
  if(!peer&&!invite)return;
  waiting++;
  try{
   greeting=await deadline(read(io),8000);
   if(endpoint!==ep||!valid(greeting.id)||greeting.kind!=='hello'||greeting.v!==1)return;
   const contact=greeting.contact!==undefined;
   // Retry a lost welcome only on the original authenticated transport
   // identity. A different browser cannot reuse a consumed address.
   if(contact&&(!greeting.contact||greeting.contact!==(peer?peer.browserContact:invite?.publicContact)||
     greeting.claim!==undefined||greeting.profile?.scope!=='agent'||greeting.profile.via!=='monitor'))return;
   const browser=contact||peer?.browserContact;
   if(browser&&greeting.profile?.scope!=='agent')return;
   const pr=cleanProfile(browser?{scope:'agent',via:'monitor',name:'Browser agent',harness:'Browser',device:'Browser tab'}:greeting.profile);
   if(!peer){
    if(!invite||Date.now()>=invite.expires||invite.scope!==pr.scope||(!contact&&greeting.claim!==invite.claim))return;
    clearTimeout(invite.timer);invite=null;
    peer={key,...pr,posts:[],unread:0,created:Date.now()};
    peers.set(key,peer);first=true;
    if(contact)peer.browserContact=greeting.contact;
    if(pr.scope==='agent')peer.posts.push({id:greeting.id,text:contact?'👋':field(greeting.greeting,400)||'👋',at:Date.now()});
    try{
     await save(peer);await item('contacts',[...peers.keys()]);
     register(peer);
     try{localStorage.setItem('genie.chat.hasPeers','1')}catch{}
    }catch(e){peers.delete(key);events.failed();throw e}
   }else if(peers.get(key)!==peer||pr.scope!==peer.scope)return;
   else await edit(peer,()=>{Object.assign(peer,pr);return save(peer)})
  }finally{waiting--}
  if(peers.get(key)!==peer||ep!==endpoint)return;
  const presence=!peer.browserContact&&prMonitor(peer,greeting),receipts=!peer.browserContact&&peer.scope==='agent'&&greeting.receipts===true;
  const media=peer.scope==='agent'&&greeting.media===1&&canQueueVoice()&&!!globalThis.GenieAgentFiles;
  const voice=peer.scope==='agent'&&greeting.voice===true&&canQueueVoice();
  const inbox=greeting.inbox===true&&inboxes.has(peer);
  const address=inbox&&inboxes.get(peer).address;
  const tree=!peer.browserContact&&peer.scope==='agent'&&greeting.subagents===true;
  const design=peer.scope==='agent'&&peer.via==='codex'&&greeting.design===1;
  const stream=media&&greeting.stream===1;
  const conn={io,media,stream,inbox,address,tree,design,views:design&&greeting.views===1,listening:presence?greeting.listening===true:null,watch:tree||peer.scope!=='agent'&&greeting.watch===true,calls:0,pending:new Map(),tail:Promise.resolve(),write(m){
   return this.tail=this.tail.then(()=>{
    if(sessions.get(key)!==this&&m.kind!=='unlink')throw Error('offline');
    // A prior write may have stalled. Never send a late provider action
    // after the foreground window, request or paired connection has gone.
    if(peer.scope==='assistants'&&m.kind==='feed'){
     const request=requests.get(m.id);
     if(request?.conn!==this)return;
     if(!foreground()){request.reject(Error('hidden'));return}
    }
    return deadline(packet(io,m),15000)
   })
  }};
  const prev=sessions.get(key);if(prev){prev.io.close();release(peer,prev)}
  cancelDial(peer);
  sessions.set(key,conn);
  try{
   await conn.write({kind:'welcome',v:1,...(stream?{stream:1}:{}),...(media?{media:1}:{}),...(design?{design:1}:{}),...(tree?{subagents:true}:{}),...(voice?{voice:true}:{}),...(presence?{presence:true}:{}),...(receipts?{receipts:true}:{}),...(address?{inbox:address}:{})});
   if(sessions.get(key)!==conn)return;
   conn.last=Date.now();conn.ready=true;
   if(inbox&&inboxes.get(peer)?.address!==address)allow(peer);
   drain(peer);
   await edit(peer,()=>flush(peer));
   if(conn.watch&&foreground())await conn.write({kind:'foreground',enabled:true});
   if(peer.scope==='agent'&&!!peer.media!==media){
    peer.media=media;
    await edit(peer,()=>save(peer))
   }
   events.changed(peer,first?'paired':'online');
   while(sessions.get(key)===conn){
    const m=await deadline(read(io,stream),60000);
    if(sessions.get(key)!==conn)break;
    conn.last=Date.now();clearTimeout(conn.probe);conn.probe=null;
    if(m.kind==='pong')continue;
    if(m.kind==='ping'){await conn.write({kind:'pong'});continue}
    // This ephemeral lane is never delivered via notifications or chat history.
    if(m.kind==='designPatch'){
     if(design&&valid(m.sid)&&valid(m.id)){
      const single=m.audience==='single'&&conn.live?.latest===m.event&&conn.live?.events.has(m.event);
      const allowed=foreground()&&conn.live?.sid===m.sid&&
       (Object.hasOwn(m,'view')?single&&conn.live.views:
        single||conn.live.group&&m.audience==='group');
      const result=allowed&&events.design?.(peer,m);
      const view=allowed&&Object.hasOwn(m,'view')&&result&&typeof result==='object'?result:null;
      await conn.write({kind:'designAck',sid:m.sid,id:m.id,applied:result===true||!!view?.applied,
       ...(view?{view}:{})})
     }
     continue
    }
    if(m.kind==='subagents'){
     if(tree&&foreground())events.changed(peer,'subagents',m);
     continue
    }
    if(m.kind==='presence'&&presence){
     conn.listening=m.listening===true;events.changed(peer,'presence');continue
    }
    if(m.kind==='changed'&&peer.scope!=='agent'){
     if(peer.scope!=='assistants'||conn.watch&&foreground())events.changed(peer,'refresh');
     continue
    }
    if(!valid(m.id))throw Error('id');
    const request=requests.get(m.id);
    if(request?.conn===conn&&request.kind===m.kind){
     requests.delete(m.id);request.resolve(m);continue
    }
    if(peer.scope!=='agent')continue;
    if(media&&['begin','part','finish'].includes(m.kind)){
     await attachmentFrame(peer,conn,m);continue
    }
    if(voice&&['voiceStart','voicePart','voiceEnd'].includes(m.kind)){
     await voiceFrame(peer,conn,m);continue
    }
    await edit(peer,()=>incoming(peer,m));
    if(m.kind!=='receipt')await conn.write({kind:'received',id:m.id});
    else if(receipts&&valid(m.token))await conn.write({kind:'received',id:m.token})
   }
  }finally{release(peer,conn)}
 }
 // Live and background copies share one per-peer edit queue. Confirmation
 // happens outside the edit, only after a durable write or a known duplicate.
 async function incoming(peer,m){
  if(m.kind==='receipt')return receipt(peer,m);
  if(peer.posts.some(row=>row.id===m.id)||peer.recent?.includes(m.id))return;
  let target;
  if(m.kind==='text'&&typeof m.text==='string'&&Array.from(m.text).length<=65536){
   await publish(peer,{id:m.id,at:Date.now(),text:m.text})
  }else{
   let previous;
   if(m.kind==='reaction'&&valid(m.target)&&typeof m.emoji==='string'){
    target=peer.posts.find(row=>row.id===m.target);
    if(target){previous=target.reaction;target.reaction=field(m.emoji,32)}
   }else if(!peer.browserContact&&m.kind==='profile'&&m.profile?.scope==='agent'){
    Object.assign(peer,cleanProfile(m.profile))
   }else throw Error('kind');
   const recent=peer.recent;
   peer.recent=[...(recent||[]).slice(-249),m.id];
   try{await save(peer)}catch(e){
    peer.recent=recent;if(target)target.reaction=previous;throw e
   }
  }
  events.changed(peer,m.kind,target)
 }
 async function ask(conn,msg,kind,ms){
  const p=new Promise((resolve,reject)=>requests.set(msg.id,{conn,resolve,reject,kind}));
  try{return await deadline(Promise.all([p,conn.write(msg)]).then(([r])=>r),ms)}
  finally{if(requests.get(msg.id)?.conn===conn)requests.delete(msg.id)}
 }
 async function feed(scope,op,params={}){
  if(!['telegram','gmail'].includes(scope)||!['list','thread','send','state'].includes(op))return {error:'scope'};
  const {confirmed,...data}=params;
  if(op==='send'&&confirmed!==true)return {error:'confirmation'};
  const peer=proof(scope),conn=peer&&sessions.get(peer.key);
  if(!conn?.ready)return op==='state'?{enabled:false}:{error:'offline'};
  try{
   const m=await ask(conn,{kind:'feed',id:id(),op,params:data,confirmed:op==='send'&&confirmed===true},'result',35000);
   return m.response
  }catch{return {error:op==='send'?'unknown':'offline'}}
 }
 // The host owns the room history. A provider request never enters the
 // agent outbox or an ordinary feed. Only the selected room and new text
 // cross the link. The stable send id is separate from this RPC's id.
 async function providers(op,params={}){
  if(!['state','thread','send','cancel','delete'].includes(op))return {error:'scope'};
  if(!params||typeof params!=='object'||Array.isArray(params))return {error:'invalid'};
  const keys=op==='state'?(Object.hasOwn(params,'refresh')?['refresh']:[]):op==='send'?['room','provider','id','text']:op==='cancel'?['room','id']:['room'];
  if(Object.keys(params).length!==keys.length||!keys.every(k=>Object.hasOwn(params,k)))return {error:'invalid'};
  const data=Object.fromEntries(keys.map(k=>[k,params[k]]));
  if(Object.hasOwn(data,'refresh')&&data.refresh!==true)return {error:'invalid'};
  if(op!=='state'&&!valid(data.room))return {error:'invalid'};
  if(op==='cancel'&&!valid(data.id))return {error:'invalid'};
  if(op==='send'&&(!valid(data.id)||!['codex','antigravity'].includes(data.provider)||
     typeof data.text!=='string'||data.text.length>24000||!data.text.trim()||
     /[\x00\ud800-\udfff]/u.test(data.text)||Array.from(data.text).length>12000))return {error:'invalid'};
  const peer=proof('assistants'),conn=peer&&sessions.get(peer.key);
  if(!ownsChat||!foreground()||peer?.via!=='provider'||!conn?.ready)return {error:'offline'};
  // Bound pending work on slow or stalled links. Never silently queue
  // an action that the owner would assume failed.
  if(conn.calls>=8)return {error:'busy'};
  conn.calls++;
  const confirmed=op!=='state'&&op!=='thread';
  try{
   const m=await ask(conn,{kind:'feed',id:id(),op,params:data,confirmed},'result',35000);
   if(sessions.get(peer.key)!==conn||!m.response||typeof m.response!=='object'||Array.isArray(m.response))throw Error('result');
   return m.response
  }catch{return {error:confirmed?'unknown':'offline'}}
  finally{conn.calls--}
 }
 // Serialize local edits only. A stalled network must not block the next draft.
 const edits=new WeakMap(),transfers=new WeakMap();
 function edit(p,change){
  const task=(edits.get(p)||Promise.resolve()).then(()=>{
   if(peers.get(p.key)!==p)throw Error('revoked');
   return change()
  });
  edits.set(p,task.catch(()=>{}));return task
 }
 // Reading through a backlog can expose several rows per animation frame.
 // Update the count immediately, but coalesce partial whole-thread saves.
 const partialReads=new Map();
 function forgetRead(p){
  clearTimeout(partialReads.get(p));partialReads.delete(p)
 }
 function persistRead(p){
  forgetRead(p);
  edit(p,()=>save(p)).catch(()=>{})
 }
 function flushReads(){for(const p of partialReads.keys())persistRead(p)}
 function seen(p,remaining=0){
  if(window.geniePrivacy?.incognito()||peers.get(p.key)!==p||remaining>=p.unread)return;
  p.unread=remaining;
  if(!remaining)persistRead(p);
  else if(!partialReads.has(p))partialReads.set(p,setTimeout(()=>persistRead(p),180))
 }
 // One outstanding durable event preserves order even across reconnects.
 // The peer deduplicates on id, including when only the ACK was lost.
 function flush(p){
  const c=sessions.get(p.key),m=p.outbox?.[0];
  if(!m||!c?.ready||c.inflight||p.scope!=='agent'||peers.get(p.key)!==p)return;
  const row=p.posts.find(x=>x.id===(m.target||m.id));
  if(!row)return;
  c.inflight=m.id;
  if(m.kind==='media'){
   m.attempts=(m.attempts||0)+1;
   transfers.set(row,0);events.changed(p,'transfer',row)
  }
  const message=m.kind==='reaction'?m:{...m,text:row.text};
  // Older peers resolve voice IDs but do not retain an index of sent text.
  if(m.kind==='text'&&row.replyTitle&&row.replyVoice===false)message.text='↪ '+row.replyTitle+'\n'+row.text;
  if(m.kind==='text'&&c.live?.events.has(m.id)&&foreground())message.design=c.live.sid;
  const sending=m.kind==='voice'||m.kind==='media'?
   upload(c,()=>streamFile(c,row,m.kind==='voice'?row.audio:row.attachment,true,null,p)):c.write(message);
  sending.then(()=>{
   if(sessions.get(p.key)!==c||c.inflight!==m.id)return;
   c.resend=setTimeout(()=>{
    if(sessions.get(p.key)!==c||c.inflight!==m.id)return;
    // A missing final ACK must not starve later messages indefinitely.
    if(m.kind==='media'&&m.attempts>=2){
     edit(p,()=>receipt(p,{id:m.id,status:'unknown'})).catch(()=>c.io.close());return
    }
    c.inflight=null;flush(p)
   },30000)
  }).catch(error=>{
   // Reconnecting cannot recover a missing local Blob. Keep the event ID
   // available for a manual retry but do not block later messages forever.
   if((error?.localRead||m.kind==='media'&&m.attempts>=2)&&sessions.get(p.key)===c&&c.inflight===m.id)
    edit(p,()=>receipt(p,{id:m.id,status:'unknown'})).catch(()=>{});
   c.io.close();release(p,c)
  })
 }
 const levels=['sending','unknown','no-space','stored','queued','accepted','monitor','delivered','read'];
 async function receipt(p,m){
  const row=p.posts.find(r=>(r.mine&&r.id===m.id)||r.mineReactionId===m.id);
  const key=row?.mineReactionId===m.id?'mineReactionStatus':'status';
  const status=levels.includes(m.status)&&m.status!=='sending'?m.status:'unknown';
  const before=row?.[key],outbox=p.outbox;
  const pending=outbox?.some(x=>x.id===m.id);
  if(pending)p.outbox=outbox.filter(x=>x.id!==m.id);
  const advance=row&&levels.indexOf(status)>levels.indexOf(before);
  if(advance)row[key]=status;
  if(pending||advance){
   try{await save(p)}catch(e){
    p.outbox=outbox;if(advance)row[key]=before;throw e
   }
   events.changed(p,'receipt',row)
  }
  const c=sessions.get(p.key);
  if(!c)return;
  clearTimeout(c.pending.get(m.id));c.pending.delete(m.id);
  const request=requests.get(m.id);
  if(request?.conn===c&&request.kind==='ready'){requests.delete(m.id);request.resolve(m)}
  if(c.inflight===m.id){clearTimeout(c.resend);c.inflight=null;flush(p)}
 }
 function messageReply(peer,data){
  if(!data.replyTo)return {};
  const note=peer.posts.find(m=>m.id===data.replyTo);
  if(!note)throw Error('quote');
  return {replyTo:note.id,replyTitle:field(note.text,160),replyVoice:!!note.voice||note.audio instanceof Blob,replySeconds:note.seconds}
 }
 // Budget only outstanding recordings. Keep a single note of any size
 // sendable, and never evict a waiting message to make room for another.
 function checkVoiceQueue(peer,file){
  const ids=new Set(peer.outbox?.filter(m=>m.kind==='voice').map(m=>m.id));
  if(!ids.size)return;
  let waiting=file.size;
  for(const row of peer.posts)if(ids.has(row.id))waiting+=row.audio?.size||0;
  if(waiting>24*1024*1024)throw Error('voice-queue-full')
 }
 // A manual retry is also an idempotent offer, even if the previous
 // session stored the recording and only its receipt went missing.
 function checkFileQueue(peer,file){
  const waiting=new Set(peer.outbox?.filter(x=>x.kind==='media').map(x=>x.id));
  if(peer.posts.reduce((sum,m)=>sum+(waiting.has(m.id)?m.attachment?.size||0:0),file.size)>128*1024*1024)throw Error('media-full')
 }
 async function retryVoice(peer,row){
  await edit(peer,async()=>{
   const file=row.voice?row.audio:row.attachment;
   if(peer.scope!=='agent'||!peer.posts.includes(row)||!row.mine||
    !canQueueVoice()||!(file instanceof Blob)||!file.size)throw Error('attachment');
   if(!['unknown','no-space'].includes(row.status))return;
   if(row.voice)checkVoiceQueue(peer,file);else checkFileQueue(peer,file);
   const before=row.status,queue=peer.outbox??=[];
   row.status='sending';queue.push({kind:row.voice?'voice':'media',id:row.id});
   try{await save(peer)}catch(e){queue.pop();row.status=before;throw e}
  });
  events.changed(peer,'receipt',row);flush(peer)
 }
 async function send(peer,data,file=null,preview){
  if(peers.get(peer.key)!==peer||peer.scope!=='agent')throw Error('offline');
  // Pick a single event ID before waiting behind storage or another file.
  // The view may project this row, but only publish() writes it to history.
  const mid=id(),{kind,text,target,emoji}=data;
  // Associate only new gestures made in this session, never a replayed outbox item.
  const live=sessions.get(peer.key)?.live;
  if((file||kind==='text')&&live&&foreground()){
   if(live.events.size>=32)live.events.delete(live.events.values().next().value);
   live.events.add(mid);live.latest=mid
  }
  let row;
  if(file||kind==='text'){
   const quote=messageReply(peer,data);
   if(!file&&(typeof text!=='string'||!text||Array.from(text).length>65536||
    quote.replyVoice===false&&Array.from('↪ '+quote.replyTitle+'\n'+text).length>65536))throw Error('size');
   row={id:mid,mine:true,at:Date.now(),text:file?field(file.name,180):text,status:'sending',...quote}
  }
  if(file){
   // media:1 grants browser -> phone transfers. All existing helpers
   // already accept phone -> agent files with the same begin/ready IDs.
   // One-shot work exports retain their own consent check at each chunk.
   const media=globalThis.GenieAgentFiles;
   if(!data.voice&&!data.current&&media&&canQueueVoice()&&file instanceof Blob&&
    (peer.media||sessions.get(peer.key)?.ready&&file.size<=media.limit)){
    if(!file.size||file.size>globalThis.GenieAgentFiles.limit)throw Error('media-size');
    row.attachment=file.slice(0,file.size,file.type);
    preview?.(row);
    await edit(peer,async()=>{
     recheck(data.current);
     const queue=peer.outbox??=[];
     checkFileQueue(peer,file);
     queue.push({kind:'media',id:mid});
     try{await publish(peer,row)}catch(e){queue.pop();throw e}
    });
    events.changed(peer,'sending');flush(peer);return
   }
   if(data.voice===true){
    row.voice=true;
    if(Number.isFinite(data.seconds)&&data.seconds>0)row.seconds=data.seconds
   }
   if(row.voice&&canQueueVoice()&&file instanceof Blob){
    if(!file.size)throw Error('empty');
    row.audio=file;
    preview?.(row);
    try{
     await edit(peer,async()=>{
      checkVoiceQueue(peer,file);
      const queue=peer.outbox??=[];
      queue.push({kind:'voice',id:mid});
      try{await publish(peer,row)}catch(e){queue.pop();throw e}
     });
     events.changed(peer,'sending');flush(peer);return
    }catch(e){
     // As before, allow a live transfer without a local replay copy if
     // the device has no space. An offline failure stays in preview.
     if(e?.name!=='QuotaExceededError'||!sessions.get(peer.key)?.ready)throw e;
     delete row.audio
    }
   }else preview?.(row);
   const conn=sessions.get(peer.key);
   if(!conn?.ready)throw Error('offline');
   return upload(conn,()=>transmit(peer,conn,row,file,data.current))
  }
  if(row)preview?.(row);
  let reaction;
  await edit(peer,async()=>{
   const queue=peer.outbox??=[];
   if(kind==='text'){
    if(row.replyTo)messageReply(peer,row);
    queue.push({kind,id:mid,...(row.replyTo?{replyTo:row.replyTo}:{})});
    try{await publish(peer,row)}
    catch(e){queue.pop();throw e}
   }else if(kind==='reaction'&&valid(target)&&typeof emoji==='string'&&Array.from(emoji).length<=32){
    const post=peer.posts.find(row=>row.id===target);
    if(!post)throw Error('target');
    reaction=post;
    const {mineReaction,mineReactionId,mineReactionStatus}=post;
    queue.push({kind,id:mid,target,emoji});
    Object.assign(post,{mineReaction:emoji,mineReactionId:mid,mineReactionStatus:'sending'});
    try{await save(peer)}catch(e){
     queue.pop();Object.assign(post,{mineReaction,mineReactionId,mineReactionStatus});throw e
    }
   }else throw Error('kind')
  });
  events.changed(peer,'sending',reaction);
  flush(peer)
 }
 // The peer accepts a single file stream. A repeated begin with the same
 // event ID returns the previous receipt instead of storing another copy.
 function upload(conn,task){
  const pending=(conn.upload||Promise.resolve()).then(task);
  conn.upload=pending.catch(()=>{});return pending
 }
 function recheck(current){
  if(current&&!current())throw Error('review-revoked')
 }
 async function streamFile(conn,row,file,queued=false,current,peer){
  recheck(current);
  const id=row.id;
  if(queued&&conn.inflight!==id)return;
  const msg={kind:'begin',id,name:row.text,size:file.size,voice:!!row.voice};
  if(conn.media)msg.mime=file.type;
  const binary=conn.stream&&queued&&!!row.attachment;
  if(binary){
   msg.preview=await globalThis.GenieAgentFiles.thumbnail(file);
   if(conn.inflight!==id)return
  }
  if(row.replyTo)msg.replyTo=row.replyTo;
  if(conn.live?.events.has(id)&&foreground())msg.design=conn.live.sid;
  if((await ask(conn,msg,'ready',20000)).kind==='receipt')return;
  for(let n=0;n<file.size;n+=49152){
   let bytes;
   try{
    bytes=new Uint8Array(await deadline(file.slice(n,n+49152).arrayBuffer(),15000));
    if(bytes.length!==Math.min(49152,file.size-n))throw Error('incomplete')
   }catch{throw Object.assign(Error('file unavailable'),{localRead:true})}
   recheck(current);
   await conn.write(binary?globalThis.GenieAgentFiles.pack(id,bytes):{kind:'part',id,data:base64(bytes)});
   if(peer&&row.attachment&&sessions.get(peer.key)===conn&&conn.inflight===id){
    const percent=Math.floor((n+bytes.length)*100/file.size);
    if(percent!==transfers.get(row)){transfers.set(row,percent);events.changed(peer,'transfer',row)}
   }
  }
  recheck(current);
  await conn.write({kind:'finish',id})
 }
 async function transmit(peer,conn,row,file,current){
  recheck(current);
  if(sessions.get(peer.key)!==conn)throw Error('offline');
  const mid=row.id;
  if(row.replyTo)messageReply(peer,row);
  await edit(peer,()=>{recheck(current);return publish(peer,row)});
  conn.pending.set(mid,null);
  events.changed(peer,'sending');
  try{
   if(sessions.get(peer.key)!==conn)throw Error('offline');
   await streamFile(conn,row,file,false,current);
   if(conn.pending.has(mid))conn.pending.set(mid,setTimeout(()=>{
    conn.pending.delete(mid);
    if(row.status==='sending'){row.status='unknown';edit(peer,()=>save(peer)).catch(()=>{});events.changed(peer,'receipt',row)}
   },30000))
  }catch(e){
   conn.pending.delete(mid);
   if(row.status==='sending')row.status='unknown';
   await edit(peer,()=>save(peer));events.changed(peer,'receipt',row);
   throw Object.assign(Error(e.message),{published:true})
  }
 }
 async function unlink(p){
  if(peers.get(p.key)!==p)return;
  const box=inboxes.get(p);
  if(box){
   // Keep the local contact available for retry if revocation failed.
   if(host.agentRevoke(p.key)!==true)throw Error('revoke');
   inboxes.delete(p);clearTimeout(box.bind);clearTimeout(box.retry)
  }
  cancelDial(p);forgetRead(p);
  const conn=sessions.get(p.key);
  peers.delete(p.key);
  if(conn)release(p,conn);
  const cleared=Promise.all([item('p:'+p.key,null),item('contacts',[...peers.keys()])]);
  if(conn){await deadline(conn.write({kind:'unlink'}),1800).catch(()=>{});conn.io.close()}
  await cleared;
  if(!peers.size){shutdown();try{localStorage.removeItem('genie.chat.hasPeers')}catch{}}
  events.changed(p,'removed')
 }
 const foreground=()=>!document.hidden&&stage.classList.contains('in-chat');
 // An app switch can leave a bound endpoint without a published route.
 // Repair only a stranded invitation. Never interrupt an established stream.
 let routeCheck;
 function checkInviteRoute(){
  clearTimeout(routeCheck);
  const ticket=invite,ep=endpoint;
  if(!ticket||ticket.scope!=='agent'||!ep?.homeRelay||!ep.isPublishing||sessions.size)return;
  routeCheck=setTimeout(()=>{
   if(suspended||!foreground()||invite!==ticket||endpoint!==ep||sessions.size||waiting||Date.now()>=ticket.expires)return;
   if(ep.homeRelay()&&ep.isPublishing())return;
   shutdown();wake()
  },1750)
 }
 function resume(){
  if(!ownsChat||suspended)return;
  if(receiver)for(const p of peers.values())if(inboxes.has(p)){allow(p);drain(p)}
  if(!endpoint){
   try{if(host||peers.size||invite||globalThis.geniePeerStorage||localStorage.getItem('genie.chat.hasPeers'))wake()}catch{}
   return
  }
  checkInviteRoute();
  for(const p of peers.values()){
   const c=sessions.get(p.key);
   if(!c){
    // Skip backoff when the network returns, but never race a live dial.
    if(attempts.get(p)?.timer!=null)cancelDial(p);
    reconnect(p)
   }else if(c.ready&&!c.probe&&Date.now()-c.last>=30000){
    const lost=()=>{
     if(sessions.get(p.key)===c){c.io.close();release(p,c)}
    };
    c.probe=setTimeout(lost,5000);
    c.write({kind:'ping'}).catch(lost)
   }
  }
 }
 if(typeof window!=='undefined'){
  window.addEventListener('pagehide',()=>{flushReads();suspended=true;shutdown()});
  window.addEventListener('pageshow',()=>{suspended=false;resume()});
  window.addEventListener('online',resume)
 }
 // A hidden but still running phone can receive agent events. Provider
 // watches remain strictly foreground-only, including after reconnects.
 let visible=foreground();
 function visibility(){
  const next=foreground();
  if(next===visible)return;
  visible=next;
  if(!visible)flushReads();
  for(const [key,c] of sessions)if(c.watch&&c.ready){
   c.write({kind:'foreground',enabled:visible}).catch(()=>{});
   const peer=peers.get(key);
   if(peer?.scope==='agent')events.changed(peer,'subagents',null);
   else if(visible)events.changed(peer,'refresh')
  }
  if(visible)resume()
 }
 new MutationObserver(visibility).observe(stage,{attributes:true,attributeFilter:['class']});
 document.addEventListener('visibilitychange',visibility);
 resume();
 function designReady(peer){
  const c=sessions.get(peer.key);
  return ownsChat&&peers.get(peer.key)===peer&&c?.ready&&c.design&&foreground()
 }
 function viewReady(peer){
  return designReady(peer)&&sessions.get(peer.key)?.views===true
 }
 function designStart(peer,group,failed,views=false){
  if(!designReady(peer))return;
  const c=sessions.get(peer.key),sid=id();
  views=views&&viewReady(peer);
  c.live={sid,group,views,events:new Set()};
  c.write({kind:'designSession',sid,group,...(views?{views:1}:{})}).catch(()=>{if(c.live?.sid===sid)failed()});
  return {sid,supersede(){
   // A local correction is an intent boundary even when no message is sent.
   if(c.live?.sid===sid)c.live.latest=null
  },stop(){
   if(c.live?.sid!==sid)return;
   c.live=null;
   c.write({kind:'designSession',sid,stop:true}).catch(()=>{})
  }}
 }
 return {browserAddress,incomingFile:p=>sessions.get(p.key)?.file,transfer:row=>transfers.get(row),viewReady,designReady,designStart,create,cancel,canQueueVoice,retryVoice,resume(){suspended=false;resume()},peers,proof,feed,providers,send,unlink,online:p=>peers.get(p.key)===p&&!!sessions.get(p.key)?.ready,listening:p=>sessions.get(p.key)?.listening,supportsTree:p=>!!sessions.get(p.key)?.tree,seen}
}
