// Chat transport has no access to Genie Link credentials, device controls or
// any inbox. Only the pairing window can authorize a new endpoint and scope.
function createChatLink(events){
 const ALPN='genie/chat/1',MAX=2*1024*1024,peers=new Map(),sessions=new Map(),requests=new Map();
 const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
 const hex=b=>Array.from(b,n=>n.toString(16).padStart(2,'0')).join('');
 const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
 const base64=b=>btoa(String.fromCharCode(...b));
 const id=()=>random(16);
 const valid=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
 const field=(s,n)=>typeof s==='string'?s.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n):'';
 const proof=(scope)=>[...peers.values()].find(p=>p.scope===scope);
 const packet=async(io,m)=>{
  const data=enc.encode(JSON.stringify(m));
  if(data.length>MAX)throw Error('size');
  const b=new Uint8Array(4+data.length);new DataView(b.buffer).setUint32(0,data.length);b.set(data,4);
  await io.write(b)
 };
 let generation=0,database,boot,binding,endpoint,invite,waiting=0,serial=0,sleep,retry;
 const deadline=(promise,ms)=>{
  let timer;
  return Promise.race([promise,new Promise((_,fail)=>timer=setTimeout(()=>fail(Error('timeout')),ms))]).finally(()=>clearTimeout(timer))
 };
 async function read(io){
  const b=await io.readExact(4);
  const n=new DataView(b.buffer,b.byteOffset,4).getUint32(0);
  if(!n||n>MAX)throw Error('frame');
  const m=JSON.parse(dec.decode(await io.readExact(n)));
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
   const index=await item('contacts')||[];
   for(const key of index){
    const p=await item('p:'+key);
    if(!p)continue;
    for(const m of p.posts)if(m.status==='sending')m.status='unknown';
    peers.set(key,p)
   }
   if(peers.size)events.changed()
  })()
 }
 function cleanProfile(input){
  const {name,harness,model,about,avatar,scope,via}=input;
  if(!['agent','telegram','gmail'].includes(scope))throw Error('scope');
  const image=typeof avatar==='string'&&avatar.length<66000&&/^data:image\/(?:png|jpeg);base64,[0-9a-zA-Z+/]+=*$/.test(avatar)?avatar:'';
  return {name:field(name,64)||'Agent',harness:field(harness,50),model:field(model,60),about:field(about,320),avatar:image,
    scope,via:['codex','monitor','peer','provider'].includes(via)?via:'monitor'}
 }
 function cancel(){
  generation++;if(invite)clearTimeout(invite.timer);
  invite=null;
  if(!peers.size)shutdown()
 }
 async function create(scope){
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
  return 'Connect via https://assistant.akeyo.io/agent.txt GC1-'+base64(bytes).replace(/\+/g,'-').replace(/\//g,'_')
 }
 function release(peer,conn){
  if(sessions.get(peer.key)!==conn)return;
  sessions.delete(peer.key);
  let dirty=false;
  for(const [mid,timer] of conn.pending){
   clearTimeout(timer);
   const row=peer.posts.find(x=>x.id===mid);
   if(row?.status==='sending'){row.status='unknown';dirty=true}
  }
  conn.pending.clear();
  if(dirty)save(peer).catch(()=>{});
  for(const [key,r] of requests)if(r.conn===conn){requests.delete(key);r.reject(Error('offline'))}
  events.changed(peer,'offline')
 }
 function shutdown(){
  serial++;clearTimeout(retry);binding=null;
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
   const platform=location.hostname==='appassets.androidplatform.net';
   const mod=await import(platform?'./irohman_web.js':'./device/irohman_web.js');
   await mod.default();
   const ep=await deadline(mod.IrohLink.bind(key,JSON.stringify({alpns:[ALPN],publish:true})),30000);
   if(serial!==epoch){ep.close();throw Error('closed')}
   endpoint=ep;
   // On reload the old QUIC path can take a while to time out. A known
   // endpoint can accept a fresh stream directly, even during backoff.
   if(ep.connect)for(const p of peers.values())resumePeer(ep,p).catch(()=>{});
   listen(ep).catch(()=>{
    if(endpoint===ep){shutdown();if(!document.hidden&&(peers.size||invite))retry=setTimeout(wake,2000)}
   })
  })().finally(()=>{if(epoch===serial)binding=null})
 }
 async function resumePeer(ep,p){
  const io=await ep.connect(p.key,'genie/chat/resume/1');
  try{
   if(io.remoteId()!==p.key||peers.get(p.key)!==p||endpoint!==ep||sessions.has(p.key))return;
   await deadline(packet(io,{kind:'resume',v:1}),5000);
   await serve(io,ep)
  }finally{io.close()}
 }
 function wake(){
  clearTimeout(sleep);
  if(!document.hidden&&glass.isConnected&&stage.classList.contains('in-chat'))load().then(()=>{
   if(peers.size||invite)return bind()
  }).catch(()=>{if(peers.size&&!document.hidden){clearTimeout(retry);retry=setTimeout(wake,15000)}})
 }
 async function publish(p,m){
  const excess=[];
  // Retain a bounded recent window even for very long model replies.
  const weight=msg=>msg.bytes??=enc.encode(JSON.stringify(msg.text||'')).length;
  let total=weight(m);
  for(const prev of p.posts)total+=weight(prev);
  while(p.posts.length&&(p.posts.length>=250||total>6*1024*1024)){
   total-=weight(p.posts[0]);excess.push(p.posts.shift())
  }
  const unseen=!m.mine&&!events.reading(p);
  p.posts.push(m);
  if(unseen)p.unread++;
  try{await save(p)}catch(e){
   p.posts=p.posts.filter(row=>row!==m);
   p.posts.unshift(...excess);
   if(unseen)p.unread=Math.max(0,p.unread-1);
   throw e
  }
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
   const pr=cleanProfile(greeting.profile);
   if(!peer){
    if(!invite||Date.now()>=invite.expires||invite.scope!==pr.scope||greeting.claim!==invite.claim)return;
    clearTimeout(invite.timer);invite=null;
    peer={key,...pr,posts:[],unread:0,created:Date.now()};
    peers.set(key,peer);first=true;
    if(pr.scope==='agent')peer.posts.push({id:greeting.id,text:field(greeting.greeting,400)||'👋',at:Date.now()});
    try{
     await save(peer);await item('contacts',[...peers.keys()]);
     try{localStorage.setItem('genie.chat.hasPeers','1')}catch{}
    }catch(e){peers.delete(key);events.failed();throw e}
   }else if(peers.get(key)!==peer||pr.scope!==peer.scope)return;
   else{Object.assign(peer,pr);await save(peer)}
  }finally{waiting--}
  if(peers.get(key)!==peer||ep!==endpoint)return;
  const presence=prMonitor(peer,greeting);
  const conn={io,listening:presence?greeting.listening===true:null,watch:peer.scope!=='agent'&&greeting.watch===true,pending:new Map(),tail:Promise.resolve(),write(m){
   return this.tail=this.tail.then(()=>deadline(packet(io,m),15000))
  }};
  const prev=sessions.get(key);if(prev){prev.io.close();release(peer,prev)}
  sessions.set(key,conn);
  try{
   await conn.write({kind:'welcome',v:1,...(presence?{presence:true}:{})});
   if(conn.watch&&!document.hidden)await conn.write({kind:'foreground',enabled:true});
   events.changed(peer,first?'paired':'online');
   while(sessions.get(key)===conn){
    const m=await deadline(read(io),60000);
    if(sessions.get(key)!==conn)break;
    if(m.kind==='ping'){await conn.write({kind:'pong'});continue}
    if(m.kind==='presence'&&presence){
     conn.listening=m.listening===true;events.changed(peer,'presence');continue
    }
    if(m.kind==='changed'&&peer.scope!=='agent'){events.changed(peer,'refresh');continue}
    if(!valid(m.id))throw Error('id');
    const request=requests.get(m.id);
    if(request?.conn===conn&&request.kind===m.kind){
     requests.delete(m.id);request.resolve(m);continue
    }
    if(peer.scope!=='agent')continue;
    const old=peer.posts.find(row=>row.id===m.id);
    if(m.kind==='receipt'){
     clearTimeout(conn.pending.get(m.id));conn.pending.delete(m.id);
     if(request?.conn===conn&&request.kind==='ready'){requests.delete(m.id);request.resolve(m)}
     if(old?.mine){
      old.status=['queued','accepted','monitor','stored','no-space'].includes(m.status)?m.status:'unknown';
      await save(peer);events.changed(peer,'receipt')
     }
     continue
    }
    if(!old){
     if(m.kind==='text'&&typeof m.text==='string'&&Array.from(m.text).length<=65536){
      await publish(peer,{id:m.id,at:Date.now(),text:m.text})
     }else if(m.kind==='reaction'&&valid(m.target)){
      const target=peer.posts.find(row=>row.id===m.target);
      if(target)target.reaction=field(m.emoji,32);
      await save(peer)
     }else if(m.kind==='profile'&&m.profile?.scope==='agent'){
      Object.assign(peer,cleanProfile(m.profile));await save(peer)
     }else throw Error('kind');
     events.changed(peer,m.kind)
    }
    await conn.write({kind:'received',id:m.id})
   }
  }finally{release(peer,conn)}
 }
 async function ask(conn,msg,kind,ms){
  const p=new Promise((resolve,reject)=>requests.set(msg.id,{conn,resolve,reject,kind}));
  try{return await deadline(Promise.all([p,conn.write(msg)]).then(([r])=>r),ms)}
  finally{requests.delete(msg.id)}
 }
 async function feed(scope,op,params={}){
  if(!['telegram','gmail'].includes(scope)||!['list','thread','send','state'].includes(op))return {error:'scope'};
  const {confirmed,...data}=params;
  if(op==='send'&&confirmed!==true)return {error:'confirmation'};
  const peer=proof(scope),conn=peer&&sessions.get(peer.key);
  if(!conn)return op==='state'?{enabled:false}:{error:'offline'};
  try{
   const m=await ask(conn,{kind:'feed',id:id(),op,params:data,confirmed:op==='send'&&confirmed===true},'result',35000);
   return m.response
  }catch{return {error:op==='send'?'unknown':'offline'}}
 }
 async function send(peer,data,file=null){
  const conn=sessions.get(peer.key);
  if(!conn||peer.scope!=='agent')throw Error('offline');
  if(!file&&data.kind==='text'&&Array.from(data.text).length>65536)throw Error('size');
  if(file){
   const pending=(conn.upload||Promise.resolve()).then(()=>transmit(peer,conn,data,file));
   conn.upload=pending.catch(()=>{});return pending
  }
  return transmit(peer,conn,data,null)
 }
 async function transmit(peer,conn,data,file){
  if(sessions.get(peer.key)!==conn)throw Error('offline');
  const mid=id(),msg={...data,id:mid};
  if(file)Object.assign(msg,{kind:'begin',name:field(file.name,180),size:file.size});
  const row={id:mid,mine:true,at:Date.now(),text:msg.text||msg.name||msg.emoji,status:'sending'};
  if(msg.kind==='reaction'){
   const target=peer.posts.find(post=>post.id===msg.target);
   if(target){target.mineReaction=msg.emoji;await save(peer)}
  }else await publish(peer,row);
  if(msg.kind!=='reaction')conn.pending.set(mid,null);
  events.changed(peer,'sending');
  try{
   if(sessions.get(peer.key)!==conn)throw Error('offline');
   if(file){
    if((await ask(conn,msg,'ready',20000)).kind==='receipt')return;
    for(let n=0;n<file.size;n+=49152){
     const bytes=new Uint8Array(await file.slice(n,n+49152).arrayBuffer());
     await conn.write({kind:'part',id:mid,data:base64(bytes)})
    }
    await conn.write({kind:'finish',id:mid})
   }else await conn.write(msg)
   if(conn.pending.has(mid))conn.pending.set(mid,setTimeout(()=>{
    conn.pending.delete(mid);
    if(row.status==='sending'){row.status='unknown';save(peer).catch(()=>{});events.changed(peer,'receipt')}
   },30000))
  }catch(e){
   conn.pending.delete(mid);
   if(row.status==='sending')row.status='unknown';
   await save(peer);events.changed(peer,'receipt');throw e
  }
 }
 async function unlink(p){
  const conn=sessions.get(p.key);
  peers.delete(p.key);
  if(conn)release(p,conn);
  const cleared=Promise.all([item('p:'+p.key,null),item('contacts',[...peers.keys()])]);
  if(conn){await deadline(conn.write({kind:'unlink'}),1800).catch(()=>{});conn.io.close()}
  await cleared;
  if(!peers.size){shutdown();try{localStorage.removeItem('genie.chat.hasPeers')}catch{}}
  events.changed(p,'removed')
 }
 if(typeof window!=='undefined'){window.addEventListener('pagehide',shutdown);window.addEventListener('pageshow',wake)}
 const resume=()=>{try{if(globalThis.geniePeerStorage||localStorage.getItem('genie.chat.hasPeers'))wake()}catch{}};
 new MutationObserver(()=>{if(stage.classList.contains('in-chat'))resume();else if(endpoint&&!invite)shutdown()}).observe(stage,{attributes:true,attributeFilter:['class']});
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){for(const [key,c] of sessions)if(c.watch)c.write({kind:'foreground',enabled:false}).catch(()=>{});clearTimeout(sleep);sleep=setTimeout(()=>{if(document.hidden&&!invite)shutdown()},60000)}
  else{
   for(const [key,c] of sessions)if(c.watch){
    c.write({kind:'foreground',enabled:true}).catch(()=>{});events.changed(peers.get(key),'refresh')
   }
   if(invite)wake();else resume()
  }
 });
 resume();
 return {create,cancel,peers,proof,feed,send,unlink,online:p=>sessions.has(p.key),listening:p=>sessions.get(p.key)?.listening,seen(p){p.unread=0;save(p).catch(()=>{})}}
}
