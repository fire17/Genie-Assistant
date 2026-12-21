// GitHub is a public directory only. The profile owner deliberately publishes
// a PUBLIC endpoint, never its private seed. Both Genie devices must add the
// other profile. A PM never enters a GitHub request or another chat route.
function githubPM(notify){
 const protocol='genie/github-pm/1',max=4096,encoder=new TextEncoder();
 const hex=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),v=>v.toString(16).padStart(2,'0')).join('');
 const username=input=>String(input).trim().replace(/^https?:\/\/(?:www\.)?github\.com\/([a-z\d-]+)\/?$/i,'$1');
 const handle=s=>/^@?[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(s.trim())?s.trim().replace(/^@/,'').toLowerCase():'';
 const validKey=k=>typeof k==='string'&&/^[0-9a-f]{64}$/.test(k);
 const route=(owner,t)=>[owner.id,owner.key,t.id,t.key].join('.');
 const code=t=>'genie-pm:'+t.id+':'+t.key;
 const fail=reason=>{throw Error(reason)};
 let database,owner,ep,opening,epoch=0,queued=Promise.resolve(),retry,waiting=0;
 const live=new Set(),sending=new Set();
 let retryAt=0;
 // One writer per chat task. Only commit receipts after durable local storage.
 function serial(run){
  const work=queued.then(run);queued=work.catch(()=>{});return work
 }
 function db(){
  if(!database)database=new Promise((resolve,reject)=>{
   const demo=location.pathname.startsWith('/demo/');
   const r=indexedDB.open(demo?'genie-demo-github-pm-v1':'genie-github-pm-v1',1);
   r.onupgradeneeded=()=>{
    r.result.createObjectStore('local');
    const posts=r.result.createObjectStore('posts',{keyPath:['chat','id']});
    posts.createIndex('timeline',['chat','seq'],{unique:true})
   };
   r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error('storage'))
  });
  return database
 }
 async function transact(write,run){
  const d=await db();
  return new Promise((resolve,reject)=>{
   const tx=d.transaction(['local','posts'],write?'readwrite':'readonly');
   tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(Error('storage'));
   let value;
   try{run(tx.objectStore('local'),tx.objectStore('posts'),v=>{value=v})}
   catch{tx.abort()}
  })
 }
 // The desktop bridge changes its local port on every launch. Use the
 // authenticated private store with a separate namespace and fixed-size keys.
 const desktop=window.geniePeerStorage;
 async function item(k,value){
  const bytes=await crypto.subtle.digest('SHA-256',encoder.encode(k));
  const hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  return desktop.item('gh:'+hash,value)
 }
 const get=k=>desktop?item(k):transact(false,(local,posts,done)=>{
  const r=local.get(k);r.onsuccess=()=>done(r.result)
 });
 const put=(k,v)=>desktop?item(k,v):transact(true,local=>local.put(v,k));
 const ready=get('active').then(s=>{owner=s;return true}).catch(()=>false);
 const current=(s,c)=>s&&owner?.id===s.id&&owner.key===s.key&&(!c||owner.contacts.some(t=>route(s,t)===route(s,c)));
 async function profile(input){
  const name=handle(input);if(!name)fail('handle');
  if(retryAt>Date.now())fail('limited');
  const control=new AbortController(),timer=setTimeout(()=>control.abort(),9000);
  try{
   const res=await fetch('https://api.github.com/users/'+name,{
    credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:control.signal
   });
   if(res.status===429||res.status===403){
    const remaining=res.headers.get('X-RateLimit-Remaining');
    const after=Number(res.headers.get('Retry-After'))*1000;
    if(res.status===403&&remaining!=='0'&&!after)fail('network');
    const reset=remaining==='0'?Number(res.headers.get('X-RateLimit-Reset'))*1000:0;
    const now=Date.now();
    retryAt=Math.max(reset>now?reset:0,now+(after>0?after:reset>now?0:60000))+1500;
    fail('limited')
   }
   if(res.status===404)fail('missing');
   if(!res.ok)fail('network');
   const u=await res.json();
   if(u.type!=='User'||!Number.isSafeInteger(u.id)||u.id<1||String(u.login).toLowerCase()!==name)fail('missing');
   const tokens=String(u.bio||'').split(/\s+/).filter(s=>s.startsWith('genie-pm:'));
   const m=tokens.length===1&&/^genie-pm:([1-9]\d*):([a-f0-9]{64})$/.exec(tokens[0]);
   return {id:String(u.id),login:u.login,key:m&&m[1]===String(u.id)?m[2]:''}
  }finally{clearTimeout(timer)}
 }
 function timed(work,ms,dispose=false){
  let timer,expired=false;
  if(dispose)work.then(resource=>{if(expired)resource?.close()},()=>{});
  return Promise.race([work,new Promise((_,reject)=>{
   timer=setTimeout(()=>{expired=true;reject(Error('timeout'))},ms)
  })]).finally(()=>clearTimeout(timer))
 }
 async function endpoint(seed,publish){
  const runtime=await loadChatTransport();
  await runtime.default();
  return timed(runtime.IrohLink.bind(seed,JSON.stringify({alpns:[protocol],publish})),20000,true)
 }
 async function connect(input,stillHere){
  if(!await ready)fail('storage');
  const token=epoch,account=await profile(username(input));
  if(owner||token!==epoch||!stillHere())fail('cancelled');
  let local=await get('identity:'+account.id);
  if(!local){
   const seed=hex(32),identity=await endpoint(seed,false);
   try{local={id:account.id,key:identity.nodeId(),seed}}finally{identity.close()}
   if(!validKey(local.key))fail('identity');
   if(owner||token!==epoch||!stillHere())fail('cancelled');
   await put('identity:'+account.id,local)
  }
  if(account.key!==local.key)return {marker:code(local),login:account.login,replace:!!account.key};
  return serial(async()=>{
   if(owner||token!==epoch||!stillHere())fail('cancelled');
   const next={...account,contacts:[]};
   await put('active',next);owner=next;epoch++;
   notify();return {linked:true}
  })
 }
 async function add(input,stillHere){
  const s=owner,token=epoch;
  if(!s)fail('cancelled');
  const account=await profile(username(input));
  if(!account.key)fail('unlisted');
  if(account.id===s.id||account.key===s.key)fail('self');
  return serial(async()=>{
   if(!current(s)||token!==epoch||!stillHere())fail('cancelled');
   const existing=owner.contacts.find(t=>t.id===account.id||t.key===account.key||handle(t.login)===handle(account.login));
   if(existing&&route(s,existing)!==route(s,account))fail('changed');
   const next={...owner,contacts:[...owner.contacts.filter(t=>t!==existing),{...existing,...account}]};
   await put('active',next);owner=next;notify();wake();return route(s,account)
  })
 }
 function stop(){
  ++epoch;clearTimeout(retry);opening=null;
  for(const io of live)io.close();
  live.clear();const old=ep;ep=null;old?.close()
 }
 function remove(jid){
  return serial(async()=>{
   if(!owner)return;
   const next=jid?{...owner,contacts:owner.contacts.filter(t=>route(owner,t)!==jid)}:null;
   await put('active',next);owner=next;stop();notify();wake()
  })
 }
 async function save(s,c,mine,id,text){
  return serial(async()=>{
   if(!current(s,c))fail('cancelled');
   const chat=route(s,c),at=Date.now();
   if(desktop){
    const last=await get(chat),seq=(last?.seq||0)+1;
    let recent=last?.recent||[];
    const duplicate=recent.find(row=>row.id===id);
    if(duplicate){
     if(duplicate.mine!==mine||duplicate.text!==text)fail('conflict');
     return
    }
    // Copy the full page first. The atomic head replacement commits it.
    if(recent.length===50){await put(chat+'#'+last.seq,recent);recent=[]}
    const post={chat,id,text,mine,at,seq};
    await put(chat,{...post,recent:[...recent,post],unread:(last?.unread||0)+(mine?0:1)});
    return
   }
   await transact(true,(local,posts,done)=>{
    const duplicate=posts.get([chat,id]);
    duplicate.onsuccess=()=>{
     if(duplicate.result){
      if(duplicate.result.text!==text||duplicate.result.mine!==mine)posts.transaction.abort();
      return
     }
     const read=local.get(chat);
     read.onsuccess=()=>{
      const last=read.result,seq=(last?.seq||0)+1;
      const post={chat,id,text,mine,at,seq};
      posts.add(post);
      local.put({...post,unread:(last?.unread||0)+(mine?0:1)},chat)
     }
    }
   })
  })
 }
 async function thread(chat,before){
  if(desktop){
   const messages=(before?await get(chat+'#'+(before-1)):(await get(chat))?.recent)||[];
   return {messages,before:messages[0]?.seq>1?messages[0].seq:undefined}
  }
  return transact(false,(local,posts,done)=>{
   const range=IDBKeyRange.bound([chat,0],[chat,before||Number.MAX_SAFE_INTEGER],false,true);
   const r=posts.index('timeline').openCursor(range,'prev'),messages=[];
   r.onsuccess=()=>{
    const cursor=r.result;
    if(!cursor||messages.length>=50){
     done({messages,before:cursor?messages[0].seq:undefined});return
    }
    messages.unshift(cursor.value);cursor.continue()
   }
  })
 }
 async function read(io){
  const b=await io.readExact(4),size=new DataView(b.buffer,b.byteOffset,4).getUint32(0);
  if(!size||size>32768)fail('frame');
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await io.readExact(size)))
 }
 function write(io,value){
  const data=encoder.encode(JSON.stringify(value)),b=new Uint8Array(4+data.length);
  new DataView(b.buffer).setUint32(0,data.length);b.set(data,4);
  return io.write(b)
 }
 // A copied profile marker cannot redirect text. Check the transport ID,
 // the reciprocal approval and BOTH numeric account IDs before the payload.
 async function receive(io,token){
  const s=owner,c=s?.contacts.find(t=>t.key===io.remoteId());
  if(!c)return;
  const hello=await read(io);
  if(hello?.from!==c.id||hello.to!==s.id||!current(s,c)||token!==epoch)return;
  await write(io,{ready:s.id,for:c.id});
  const msg=await read(io);
  if(token!==epoch||!current(s,c)||typeof msg?.id!=='string'||!/^[a-f0-9]{32}$/.test(msg.id)||
   typeof msg.text!=='string'||!msg.text.trim()||msg.text.length>max)return;
  await save(s,c,false,msg.id,msg.text);
  if(token!==epoch||!current(s,c))return;
  notify();await write(io,{received:msg.id});
  // Wait for the sender to consume the receipt before closing this stream.
  await read(io)
 }
 async function listen(link,token){
  try{
   while(ep===link){
    const io=await link.accept();
    if(!io)break;
    if(ep!==link||waiting>=6){io.close();continue}
    waiting++;live.add(io);
    timed(receive(io,token),14000).catch(()=>{}).finally(()=>{waiting--;if(live.delete(io))io.close()})
   }
  }catch{}finally{
   if(ep===link){stop();retry=setTimeout(wake,4000)}
  }
 }
 function wake(){
  if(ep)return Promise.resolve(ep);
  if(!owner?.contacts.length||document.hidden)return Promise.resolve(null);
  if(opening)return opening;
  const token=epoch,s=owner;
  opening=(async()=>{
   const local=await get('identity:'+s.id);
   if(token!==epoch||local?.key!==s.key)return null;
   const link=await endpoint(local.seed,true);
   if(token!==epoch||link.nodeId()!==s.key){link.close();return null}
   ep=link;listen(link,token);return link
  })().catch(()=>{if(token===epoch)retry=setTimeout(wake,12000);return null})
  .finally(()=>{if(token===epoch)opening=null});
  return opening
 }
 document.addEventListener('visibilitychange',()=>document.hidden?stop():wake());
 window.addEventListener('pagehide',stop);
 window.addEventListener('pageshow',()=>wake());
 window.addEventListener('online',()=>wake());
 async function send(s,c,q){
  const token=epoch,jid=route(s,c),id=hex(16),text=q.text;
  if(q.confirmed!==true||q.address!=='@'+c.login||typeof text!=='string'||!text.trim()||text.length>max||sending.has(jid))return {error:'invalid'};
  sending.add(jid);
  let io,submitted=false;
  try{
   const checked=await profile(c.login);
   if(checked.id!==c.id||checked.key!==c.key)return {error:'changed'};
   const link=await wake();
   if(!link||token!==epoch||!current(s,c))return {error:'offline'};
   io=await timed(link.connect(c.key,protocol),12000,true);
   if(token!==epoch||io.remoteId()!==c.key||!current(s,c))return {error:'cancelled'};
   live.add(io);
   await timed(write(io,{from:s.id,to:c.id}),5000);
   const ready=await timed(read(io),6000);
   if(ready?.ready!==c.id||ready.for!==s.id||!current(s,c)||token!==epoch)return {error:'offline'};
   submitted=true;
   await timed(write(io,{id,text}),6000);
   const ack=await timed(read(io),10000);
   if(ack?.received!==id||token!==epoch||!current(s,c))return {error:'send_unconfirmed'};
   await save(s,c,true,id,text);
   await timed(write(io,{done:id}),1000).catch(()=>{});
   return {sent:true,id}
  }catch(e){return {error:submitted?'send_unconfirmed':e.message==='limited'?'limited':'offline'}}
  finally{sending.delete(jid);if(io){live.delete(io);io.close()}}
 }
 async function request(op,q={}){
  if(!await ready)return {error:'storage'};
  const s=owner;
  if(op==='state'){
   if(s)wake();
   return {enabled:!!s,account:s?.id}
  }
  if(!s)return {error:'cancelled'};
  if(op==='list'){
   const chats=await Promise.all(s.contacts.map(async c=>{
    const jid=route(s,c),last=await get(jid);
    return {jid,address:'@'+c.login,name:'@'+c.login,canSend:true,at:last?.at||0,
     text:last?.text||'GitHub · Genie',mine:last?.mine,unread:last?.unread||0}
   }));
   return owner===s?{chats}:{error:'cancelled'}
  }
  const c=s.contacts.find(t=>route(s,t)===q.jid);
  if(!c)return {error:'cancelled'};
  if(op==='thread')return thread(q.jid,q.before);
  if(op==='read')return serial(async()=>{
   if(!current(s,c))return {error:'cancelled'};
   const last=await get(q.jid);
   if(last?.unread&&last.id===q.id){await put(q.jid,{...last,unread:0});notify()}
   return {ok:true}
  });
  if(op==='send')return send(s,c,q);
  return {error:'invalid'}
 }
 return {ready,request,connect,add,remove,retryAt:()=>retryAt,
  profile:()=>owner&&{login:owner.login,contacts:owner.contacts.map(c=>({login:c.login,jid:route(owner,c)}))}}
}
