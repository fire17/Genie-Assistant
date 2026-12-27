// Direct is a separate Iroh protocol and identity. No agent, provider,
// command or inbox capability is registered on this endpoint.
;(()=>{
 if(window.genieInstall?.shouldShow())return;
 const ALPN='genie/private-text/1',MAX_PEERS=16,MAX_MESSAGES=100,MAX_PENDING=20,MAX_TEXT=2000;
 const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
 const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
 const random=(n=16)=>hex(crypto.getRandomValues(new Uint8Array(n)));
 const validKey=k=>typeof k==='string'&&/^[a-f0-9]{64}$/.test(k);
 const fingerprint=k=>k.slice(0,6)+' · '+k.slice(-6);
 const l=(en,he)=>/^he\b/i.test(document.documentElement.lang)?he:en;
 const MiB=1024*1024,MAX_FILE=16*MiB,MAX_HISTORY=64*MiB,CHUNK=64*1024;
 const allowed={
  image:['image/jpeg','image/png','image/gif','image/webp','image/avif'],
  video:['video/mp4','video/quicktime','video/webm'],
  audio:['audio/mp4','audio/mpeg','audio/webm','audio/ogg','audio/wav','audio/aac','audio/x-m4a']
 };
 function mediaInfo(file,seconds){
  if(!Number.isSafeInteger(file?.size)||file.size<1||file.size>MAX_FILE)throw Error('size');
  const type=String(file.mime||file.type||'').split(';')[0].toLowerCase();
  let kind=Object.keys(allowed).find(k=>allowed[k].includes(type))||'file';
  const name=String(file.name||'').replace(/[\x00-\x1f\x7f/\\\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,120)||'file';
  if(kind==='audio'&&Number.isInteger(seconds)&&seconds>0&&seconds<=3600)kind='voice';
  return {kind,name,size:file.size,mime:kind==='file'?'application/octet-stream':type,seconds:kind==='voice'?seconds:0}
 }
 const duration=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
 const mediaTitle=m=>({image:l('Photo','תמונה'),video:l('Video','סרטון'),audio:l('Audio','שמע'),
  voice:l('Voice message','הודעה קולית')+' ('+duration(m.seconds)+')',file:m.name})[m.kind];
 const preview=post=>post?.text||(post?.media?mediaTitle(post.media):'');
 const mediaBytes=(c,p)=>transaction(store=>store.get([c.key,p.id]),'readonly');
 let leaveRoom;
 const sleep=ms=>new Promise(done=>setTimeout(done,ms));
 async function deadline(task,ms,lateClose=false){
  let timer;
  try{return await Promise.race([task,new Promise((_,fail)=>timer=setTimeout(()=>fail(Error('timeout')),ms))])}
  catch(error){if(lateClose)task.then(x=>x.close()).catch(()=>{});throw error}
  finally{clearTimeout(timer)}
 }
 const contacts=new Map(),sessions=new Map(),attempts=new Set(),queues=new Map();
 // Drafts belong only to this tab and this contact, never to the transport.
 const drafts=new WeakMap(),pending=new WeakMap();
 const hasFailure=c=>pending.has(c)&&Array.from(pending.get(c).values()).some(p=>p.failed);
 let db,loaded,endpoint,binding,epoch=0,opening=0,invitation,joining,dialog,view,active,renderChat,reconnect;
 function transaction(run,mode='readwrite'){
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('records',mode),store=tx.objectStore('records');
   tx.onabort=()=>reject(tx.error);
   let request;
   try{request=run(store)}catch(error){tx.abort();reject(error);return}
   tx.oncomplete=()=>resolve(request?.result)
  })
 }
 async function initialize(){
  db=await new Promise((resolve,reject)=>{
   const open=indexedDB.open('genie-direct-text-v1',1);
   open.onupgradeneeded=()=>open.result.createObjectStore('records');
   open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(open.error)
  });
  // Old identities and contacts use string keys. Binary bodies use compound
  // keys and are only read for an explicit preview or a pending send.
  const all=await transaction(store=>store.getAll(IDBKeyRange.bound('0','g')),'readonly');
  for(const c of all){
   if(!validKey(c?.key)||!Array.isArray(c.posts)||contacts.size>=MAX_PEERS)continue;
   contacts.set(c.key,c)
  }
  if(contacts.size)changed()
 }
 const rows=()=>Array.from(contacts.values(),c=>{
  const last=c.posts.at(-1);
  const receipt=last?.mine?{status:last.delivered?3:last.queued?1:2}:undefined;
  return {id:c.id,name:c.name,unread:c.unread,posts:last?[{text:preview(last),at:last.at,mine:last.mine,receipt}]:[]}
 });
 function monitor(){
  if(contacts.size||invitation)reconnect??=setInterval(resume,15000);
  else{clearInterval(reconnect);reconnect=null}
 }
 function changed(){
  monitor();
  window.dispatchEvent(new Event('geniedirectchange'));
  if(view==='list')showList()
 }
 // A receipt means the other installation committed the entire post to IndexedDB.
 // Keep at most 100 messages per person. Never report delivery on socket send.
 function edit(c,mutate,bytes){
  const task=(queues.get(c)||Promise.resolve()).catch(()=>{}).then(async()=>{
   if(contacts.get(c.key)!==c)throw Error('removed');
   const next={...c,posts:c.posts.slice()};
   if(!mutate(next))return;
   const removed=[],last=next.posts.at(-1);
   let size=next.posts.reduce((n,p)=>n+(p.media?.size||0),0);
   while(next.posts.length>MAX_MESSAGES||size>MAX_HISTORY){
    const i=next.posts.findIndex(p=>p!==last&&!p.queued&&(size<=MAX_HISTORY||p.media));
    if(i<0)throw Error('full');
    const [old]=next.posts.splice(i,1);
    if(old.media){size-=old.media.size;removed.push(old.id)}
   }
   await transaction(store=>{
    if(bytes){
     if(bytes.byteLength!==last.media.size)throw Error('incomplete');
     store.add(bytes,[c.key,last.id])
    }
    for(const id of removed)store.delete([c.key,id]);
    store.put(next,c.key)
   });
   Object.assign(c,next);
   if(active===c)renderChat();
   changed()
  });
  queues.set(c,task);
  return task
 }
 async function remember(key,label){
  if(contacts.has(key)||contacts.size>=MAX_PEERS)throw Error('limit');
  const c={key,id:'direct-'+random(),name:label.trim().slice(0,48)||'Genie · '+key.slice(0,6),posts:[],unread:0};
  await transaction(store=>store.add(c,key));
  contacts.set(key,c);changed();
  return c
 }
 async function write(io,m){
  const bytes=enc.encode(JSON.stringify(m));
  if(bytes.length>16384)throw Error('size');
  const data=new Uint8Array(bytes.length+4);
  new DataView(data.buffer).setUint32(0,bytes.length);
  data.set(bytes,4);await deadline(io.write(data),12000)
 }
 async function read(io){
  const head=await io.readExact(4),size=new DataView(head.buffer,head.byteOffset,4).getUint32(0);
  if(!size||size>16384)throw Error('size');
  return JSON.parse(dec.decode(await io.readExact(size)))
 }
 function close(c){
  const s=sessions.get(c);
  if(!s)return;
  sessions.delete(c);clearInterval(s.timer);clearTimeout(s.wait);s.io.close();
  if(active===c)renderChat()
 }
 // Persist a user-initiated send before transport. Resume one message at
 // a time with the original ID so a lost ACK does not create a second row.
 const full=(c,reserved=0)=>reserved+c.posts.filter(p=>p.queued).length>=MAX_PENDING;
 function flush(c){
  const s=sessions.get(c);
  if(!s||s.inflight||contacts.get(c.key)!==c)return;
  const post=c.posts.find(p=>p.queued&&p.mine&&(!p.media||s.media));
  if(!post)return;
  s.inflight=post.id;
  const reset=()=>{if(sessions.get(c)===s&&s.inflight===post.id)close(c)};
  s.wait=setTimeout(reset,post.media?180000:30000);
  s.send({type:post.media?'media':'text',text:post.text,id:post.id,media:post.media}).catch(reset)
 }
 async function pump(c,io,media){
  if(contacts.get(c.key)!==c||io.remoteId()!==c.key||sessions.has(c))throw Error('untrusted');
  // Both sides explicitly advertise binary support. One writer serializes
  // headers and bodies so a ping or an ACK can never split a file.
  const s={io,media,tail:Promise.resolve(),send(m){
   return this.tail=this.tail.then(async()=>{
    if(sessions.get(c)!==this)throw Error('closed');
    if(!m.media)return write(io,m);
    const bytes=await mediaBytes(c,m);
    if(!media||bytes?.byteLength!==m.media.size||sessions.get(c)!==this)throw Error('missing');
    await write(io,m);
    for(let i=0;i<bytes.byteLength;i+=CHUNK){
     if(sessions.get(c)!==this)throw Error('closed');
     await deadline(io.write(new Uint8Array(bytes,i,Math.min(CHUNK,bytes.byteLength-i))),15000)
    }
   })
  }};
  sessions.set(c,s);flush(c);
  s.timer=setInterval(()=>s.send({type:'ping'}).catch(()=>io.close()),20000);
  if(active===c)renderChat();
  try{
   if(!!c.media!==media)await edit(c,next=>{next.media=media;return true});
   while(sessions.get(c)===s){
    const m=await deadline(read(io),55000);
    if(sessions.get(c)!==s)return;
    if(m?.type==='ping')continue;
    if(typeof m?.id!=='string'||!/^[a-f0-9]{32}$/.test(m.id))throw Error('id');
    if(m.type==='ack'){
     if(m.id!==s.inflight)continue;
     await edit(c,next=>{
      const i=next.posts.findIndex(p=>p.mine&&p.id===m.id&&!p.delivered);
      if(i<0)return false;
      next.posts[i]={...next.posts[i],queued:false,delivered:true};return true
     });
     clearTimeout(s.wait);s.inflight=null;flush(c)
    }else if(typeof m.text==='string'&&m.text.length<=MAX_TEXT&&
     (m.type==='text'&&m.text.trim()||m.type==='media'&&media)){
     let info,bytes;
     if(m.type==='media'){
      info=mediaInfo(m.media,m.media?.seconds);
      const data=new Uint8Array(info.size);
      const until=Date.now()+180000;
      for(let i=0;i<data.length;i+=CHUNK){
       const n=Math.min(CHUNK,data.length-i);
       const chunk=await deadline(io.readExact(n),15000);
       if(sessions.get(c)!==s||Date.now()>until||chunk.byteLength!==n)throw Error('incomplete');
       data.set(chunk,i)
      }
      bytes=data.buffer
     }
     let unread=false;
     await edit(c,next=>{
      const duplicate=next.posts.find(p=>p.id===m.id);
      if(duplicate?.mine)throw Error('collision');
      if(duplicate)return false;
      next.posts.push({id:m.id,text:m.text,at:Date.now(),mine:false,media:info});
      unread=active!==c||document.hidden;
      if(unread)next.unread=Math.min(MAX_MESSAGES,next.unread+1);
      return true
     },bytes);
     if(unread){
      const post=c.posts.find(p=>p.id===m.id);
      window.geniePush?.inbox?.notify('direct',c.id,m.id,
       ()=>contacts.get(c.key)===c&&c.unread>0&&c.posts.includes(post)&&(active!==c||document.hidden),
       ()=>({group:false,name:c.name==='Genie · '+c.key.slice(0,6)?'Genie':c.name,text:post.text||(info?.kind==='file'?info.name:''),
        kind:info?({image:'photo',voice:'audio'})[info.kind]||info.kind:'text',fileAudio:info?.kind==='audio'}))
     }
     await s.send({type:'ack',id:m.id})
    }else throw Error('format')
   }
  }finally{if(sessions.get(c)===s)close(c)}
 }
 async function receive(io,ep){
  const key=io.remoteId();
  if(!validKey(key)||key===ep.nodeId())return;
  const known=contacts.get(key);
  if(!known&&!invitation||!known&&opening>=4+sessions.size)return;
  const hello=await deadline(read(io),9000);
  if(ep!==endpoint)return;
  let c=known;
  if(known){
   if(hello?.type!=='resume'||sessions.has(known)||ep.nodeId()<key)return
  }else{
   const ticket=invitation;
   if(!ticket||hello?.type!=='join'||hello.token!==ticket.token||Date.now()>=ticket.until)return;
   // Consume before presenting the request. Local approval is bound to this
   // exact authenticated remote endpoint, never a name provided by a peer.
   invitation=null;clearTimeout(ticket.timer);monitor();
   const label=await approve(key);
   if(label===null||ep!==endpoint)return;
   try{c=await remember(key,label)}catch{if(view==='approve')failure();return}
   if(view==='approve')room(c)
  }
  if(contacts.get(key)!==c||ep!==endpoint)return;
  await write(io,{type:'ready',media:1});
  await pump(c,io,hello.media===1)
 }
 async function listen(ep){
  while(ep===endpoint){
   let io;
   try{io=await ep.accept()}catch{await sleep(500);continue}
   if(!io){if(ep===endpoint)stop();return}
   if(ep!==endpoint||opening>=4+MAX_PEERS){io.close();continue}
   opening++;
   receive(io,ep).catch(()=>{}).finally(()=>{opening--;io.close()})
  }
 }
 async function bind(){
  if(endpoint)return endpoint;
  if(binding)return binding;
  const serial=++epoch;
  return binding=(async()=>{
   const mod=await import('./irohman_web.js');
   await mod.default();
   const key=await transaction(store=>{
    const get=store.get('identity');
    get.onsuccess=()=>{if(!get.result)store.put(random(32),'identity')};
    return get
   })||await transaction(store=>store.get('identity'),'readonly');
   const ep=await deadline(mod.IrohLink.bind(key,JSON.stringify({alpns:[ALPN],publish:true})),25000,true);
   if(serial!==epoch){ep.close();throw Error('closed')}
   endpoint=ep;listen(ep);
   return ep
  })().finally(()=>{if(serial===epoch)binding=null})
 }
 function stop(){
  epoch++;binding=null;
  const ep=endpoint;endpoint=null;
  for(const c of sessions.keys())close(c);
  ep?.close()
 }
 async function dial(ep,c,ticket){
  const key=c?.key||ticket.key;
  if(key===ep.nodeId()||attempts.has(key))throw Error('duplicate');
  attempts.add(key);
  let io;
  try{
   io=await deadline(ep.connect(key,ALPN),18000,true);
   if(ep!==endpoint||io.remoteId()!==key||ticket&&joining!==ticket)return;
   if(ticket)ticket.io=io;
   await write(io,ticket?{type:'join',token:ticket.token,media:1}:{type:'resume',media:1});
   const result=await deadline(read(io),ticket?65000:10000);
   if(result?.type!=='ready'||ep!==endpoint)throw Error('not ready');
   if(ticket){
    if(joining!==ticket)return;
    c=await remember(key,ticket.name);joining=null;
    if(view==='waiting')room(c)
   }
   await pump(c,io,result.media===1)
  }finally{attempts.delete(key);io?.close()}
 }
 async function resume(){
  // The first invitation has no contacts yet. Returning from sharing
  // its code must resume that same short-lived listener after a page
  // freeze or network loss. Never renew the invitation on resume.
  if(document.hidden||!navigator.onLine)return;
  if(!contacts.size&&(!invitation||Date.now()>=invitation.until))return;
  try{
   const ep=await bind();
   for(const c of contacts.values()){
    // One side dials on reconnect. Avoid racing two simultaneous streams.
    if(ep.nodeId()<c.key&&!sessions.has(c)&&!attempts.has(c.key))dial(ep,c).catch(()=>{})
   }
  }catch{}
 }
 function clearUnread(c){
  if(!document.hidden&&c?.unread)edit(c,next=>{next.unread=0;return true}).then(()=>{
   if(!c.unread)window.geniePush?.inbox?.clear('direct',c.id)
  }).catch(()=>{})
 }
 loaded=initialize().then(()=>{resume();return true},()=>false);
 window.addEventListener('online',resume);
 window.addEventListener('pageshow',resume);
 window.addEventListener('offline',stop);
 window.addEventListener('pagehide',stop);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){clearUnread(active);resume()}});

 // The invitation is a short-lived bearer secret. It never goes in a URL,
 // notification, navigation state or local contact record.
 let approval,inviteVersion=0;
 function cancel(){
  inviteVersion++;
  if(invitation)clearTimeout(invitation.timer);
  invitation=null;monitor();
  if(approval)approval(null);
  joining?.io?.close();joining=null;
  if(!contacts.size)stop()
 }
 function add(parent,element,text,cls){
  const node=document.createElement(element);
  if(text!==null)node.textContent=text;
  if(cls)node.className=cls;
  parent.append(node);return node
 }
 function button(parent,text,click,cls=''){
  const b=add(parent,'button',text,cls);
  b.type='button';b.addEventListener('click',click);
  return b
 }
 function icon(parent,path,mirror=false){
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),line=document.createElementNS(ns,'path');
  svg.setAttribute('aria-hidden','true');svg.setAttribute('viewBox','0 0 24 24');
  if(mirror&&dialog.dir==='rtl')line.setAttribute('transform','translate(24 0) scale(-1 1)');
  line.setAttribute('d',path);svg.append(line);parent.prepend(svg)
 }
 function iconButton(parent,label,path,click,cls='gdRound',mirror=false){
  const b=button(parent,'',click,cls);
  b.setAttribute('aria-label',label);b.title=label;icon(b,path,mirror);
  return b
 }
 const desktop=()=>matchMedia('(hover:hover) and (pointer:fine)').matches;
 const segmenter=typeof Intl.Segmenter==='function'&&new Intl.Segmenter();
 const initial=name=>segmenter?segmenter.segment(name)[Symbol.iterator]().next().value?.segment:Array.from(name)[0];
 const timeFormat=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit'});
 function stamp(line,post,saving){
  const meta=add(line,'small',timeFormat.format(post.at));
  if(!post.mine)return;
  const text=saving?l('Saving','בשמירה'):post.delivered?l('Delivered','נמסר'):post.queued?l('Queued','ממתין לשליחה'):l('Unconfirmed','ללא אישור מסירה');
  meta.title=text;
  add(meta,'bdi',' · '+text);
  const mark=add(meta,'i',null,'gdMark');
  icon(mark,post.delivered?'M1 13l5 5L17 6M9 15l3 3L23 6':post.queued?'M12 6v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0':'M4 13l5 5L20 6')
 }
 function keepDraft(){
  if(!active)return;
  const text=dialog.querySelector('textarea')?.value;
  if(text)drafts.set(active,text);else drafts.delete(active)
 }
 function selectPane(stage,id){
  if(!stage)return;
  if(id)stage.dataset.directChat=id;
  else delete stage.dataset.directChat;
  window.genieWide?.sync?.()
 }
 // Move the same conversation between a nonmodal pane and a phone dialog.
 // Keep the text field and stream nodes, including selection and scroll.
 function syncLayout(){
  if(!dialog||!dialog.open)return;
  const stage=document.getElementById('stage');
  const host=active&&window.genieWide?.enabled()&&stage?.classList.contains('in-chat')&&stage.querySelector('#glass');
  const pane=!!host;
  if(pane!==dialog.hasAttribute('data-pane')){
   const focused=dialog.contains(document.activeElement)?document.activeElement:null;
   const stream=dialog.querySelector('.gdStream'),top=stream?.scrollTop;
   const pinned=stream&&stream.scrollHeight-stream.clientHeight-top<45;
   const status=dialog.querySelector('.gdStatus');
   dialog.close();
   dialog.toggleAttribute('data-pane',pane);
   (host||document.body).append(dialog);
   if(status){
    if(pane)dialog.querySelector('.gdIdentity').append(status);
    else dialog.querySelector('.gdContent').prepend(status)
   }
   if(pane)dialog.show();else dialog.showModal();
   if(focused&&focused.getClientRects().length)focused.focus({preventScroll:true});
   if(stream)stream.scrollTop=pinned?stream.scrollHeight:top;
   selectPane(stage,pane?active.id:null)
  }else if(pane&&stage.dataset.directChat!==active.id){
   dialog.querySelector('.gdIdentity').append(dialog.querySelector('.gdStatus'));
   selectPane(stage,active.id)
  }
 }
 function closePane(){
  if(!dialog?.hasAttribute('data-pane'))return;
  dialog.close();dispose()
 }
 function screen(name,title){
  keepDraft();leaveRoom?.();leaveRoom=null;
  view=name;active=null;renderChat=null;
  dialog.replaceChildren();
  const top=add(dialog,'div',null,'gdHead');
  if(name!=='list'){
   iconButton(top,l('Back','חזרה'),'M15 4l-8 8 8 8',()=>{cancel();showList()},'gdRound',true)
  }else icon(add(top,'span',null,'gdBadge'),'M3 20l1.5-5a9 8 0 1 1 4 3.2z M8 11h.1M12 11h.1M16 11h.1');
  if(name==='room')add(top,'span',initial(title),'gdAvatar').setAttribute('aria-hidden','true');
  const identity=add(top,'div',null,'gdIdentity');
  const heading=add(identity,'h2',title);heading.id='gdHeading';heading.dir='auto';heading.title=title;
  const done=iconButton(top,l('Close','סגירה'),'M6 6l12 12M6 18 18 6',()=>dialog.hasAttribute('data-pane')?closePane():dialog.close());
  dialog.dataset.view=name;
  const content=add(dialog,'div',null,'gdContent');
  if(name!=='room'&&dialog.hasAttribute('data-pane'))syncLayout();
  if(dialog.open)done.focus({preventScroll:true});
  return content
 }
 function note(parent,text){
  const p=add(parent,'p',text);p.setAttribute('role','status');return p
 }
 function field(parent,title,max){
  const label=add(parent,'label',title,'gdLabel'),input=add(label,'input');
  input.dir='auto';input.autocapitalize='off';input.spellcheck=false;input.maxLength=max;input.autocomplete='off';
  return input
 }
 function showList(){
  // Incoming messages refresh previews. Keep the keyboard user on the same row.
  const previous=view==='list'?dialog.querySelector('.gdContent'):null;
  const scroll=previous?.scrollTop,focus=previous?.contains(document.activeElement)&&document.activeElement.dataset.focus;
  const body=screen('list',l('Genie to Genie','מג׳יני לג׳יני'));
  note(body,l('Messages travel privately through Iroh relays when both apps are open. This device keeps up to 100 messages and 64 MB of attachments per chat. Older delivered items are removed first.',
   'הודעות נמסרות דרך שרתי הממסר של Iroh כששתי האפליקציות פתוחות. במכשיר נשמרות עד 100 הודעות ועד 64 מ״ב קבצים בכל שיחה. הודעות ישנות שנמסרו יוסרו קודם.'));
  if(contacts.size<MAX_PEERS){
   const actions=add(body,'div',null,'gdActions');
   const invite=button(actions,l('Create invitation','יצירת הזמנה'),startInvite,'gdPrimary');
   invite.dataset.focus='create';icon(invite,'M4 20a6 6 0 0 1 12 0M10 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8M17 9h6M20 6v6');
   const join=button(actions,l('Enter a code','הזנת קוד'),joinForm,'gdSecondary');
   join.dataset.focus='join';icon(join,'M3 9V5h4M17 5h4v4M21 15v4h-4M7 19H3v-4M8 12h.1M12 12h.1M16 12h.1')
  }
  if(contacts.size){
   const list=add(body,'div',null,'gdPeople');
   for(const c of contacts.values()){
    const line=button(list,'',()=>room(c),'gdPerson'),last=c.posts.at(-1);
    line.dataset.focus=c.id;
    add(line,'span',initial(c.name),'gdAvatar').setAttribute('aria-hidden','true');
    const label=add(line,'span',null,'gdLabel');
    add(label,'bdi',c.name);
    if(hasFailure(c))add(label,'small',l('Message not sent','הודעה לא נשלחה'),'gdAttention');
    else if(drafts.get(c)?.trim())add(label,'small',l('Draft','טיוטה'),'gdDraft');
    else{
     const snippet=add(label,'small',preview(last)||l('Start a conversation','התחלת שיחה'));
     snippet.dir='auto';
     if(last?.text)window.genieIphone?.formatLinkedPreview(snippet,last.text)
    }
    if(c.unread)add(line,'span',String(c.unread),'gdPill').setAttribute('aria-label',l(c.unread+' unread',c.unread+' לא נקראו'));
    icon(add(line,'span',null,'gdArrow'),'M9 5l7 7-7 7',true)
   }
  }
  if(previous){
   body.scrollTop=scroll;
   if(focus)Array.from(body.querySelectorAll('button')).find(b=>b.dataset.focus===focus)?.focus({preventScroll:true})
  }
 }
 function failure(){
  cancel();showList();
  note(dialog.querySelector('.gdContent'),l('Connection failed. Keep both apps open and try a new invitation.','החיבור נכשל. יש להשאיר את שתי האפליקציות פתוחות ולנסות הזמנה חדשה.'))
 }
 async function startInvite(){
  const n=++inviteVersion;
  const body=screen('invite',l('Invite a person','הזמנה לשיחה'));
  const status=note(body,l('Preparing a private code…','מכינים קוד פרטי…'));
  try{
   const ep=await bind();
   for(let i=0;i<100&&ep===endpoint&&n===inviteVersion&&(!ep.homeRelay()||!ep.isPublishing());i++)await sleep(180);
   if(n!==inviteVersion)return;
   if(ep!==endpoint||!ep.homeRelay()||!ep.isPublishing())throw Error();
   const token=random(),span=300000;
   const bytes=(ep.nodeId()+token).match(/../g).map(x=>parseInt(x,16));
   const code='GD1-'+btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_');
   status.textContent=l('Share this one-time code privately. Return here to approve the connection within five minutes.',
    'את הקוד החד־פעמי יש לשתף בפרטיות ולחזור לכאן כדי לאשר את החיבור תוך חמש דקות.');
   const box=add(body,'code',code,'gdCode');box.dir='ltr';box.tabIndex=0;
   const copy=button(body,l('Copy code','העתקת הקוד'),async()=>{
    try{await navigator.clipboard.writeText(code);copy.textContent=l('Copied','הועתק')}
    catch{status.textContent=l('Touch and hold the code to copy it.','לחיצה ממושכת על הקוד מאפשרת להעתיק אותו.')}
   },'gdPrimary');
   invitation={token,until:Date.now()+span,timer:setTimeout(()=>{
    if(n!==inviteVersion)return;
    cancel();body.replaceChildren();note(body,l('This code expired.','תוקף הקוד פג.'));
    button(body,l('New invitation','הזמנה חדשה'),startInvite,'gdPrimary')
   },span)};
   monitor()
  }catch{if(n===inviteVersion)failure()}
 }
 const nameTitle=()=>l('Local nickname (optional)','כינוי במכשיר הזה (לא חובה)');
 function approve(key){
  const body=screen('approve',l('Check the connection','בדיקת החיבור'));
  note(body,l('Compare this ID with the other person. Approve only if it matches.','השוו את המזהה עם הצד השני. יש לאשר רק אם הוא זהה.'));
  add(body,'code',fingerprint(key),'gdCode').dir='ltr';
  const name=field(body,nameTitle(),48);
  return new Promise(resolve=>{
   const timer=setTimeout(()=>{cancel();showList()},50000);
   approval=label=>{approval=null;clearTimeout(timer);resolve(label)};
   button(body,l('Approve chat','אישור שיחה'),()=>{approval?.(name.value)},'gdPrimary');
   button(body,l('Decline','דחייה'),()=>{cancel();showList()},'gdSecondary')
  })
 }
 function joinForm(){
  const body=screen('join',l('Enter invitation','הזנת הזמנה'));
  const code=field(body,l('Private code','קוד פרטי'),90);code.dir='ltr';
  const name=field(body,nameTitle(),48);
  const status=note(body,l('Accept codes only from people you trust.','יש לקבל קודים רק מאנשים שסומכים עליהם.'));
  if(desktop())code.focus();
  const connect=button(body,l('Connect','חיבור'),async()=>{
   const match=/^GD1-([a-zA-Z0-9_-]{64})$/.exec(code.value.trim());
   if(!match){
    status.textContent=l('Check the invitation code.','יש לבדוק את קוד ההזמנה.');
    code.setAttribute('aria-invalid','true');code.focus();return
   }
   const raw=hex(Uint8Array.from(atob(match[1].replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0)));
   const key=raw.slice(0,64);
   if(contacts.has(key)){room(contacts.get(key));return}
   const ticket=joining={key,token:raw.slice(64),name:name.value};
   const wait=screen('waiting',l('Waiting for approval','בהמתנה לאישור'));
   note(wait,l('Keep the app open. Ask the other person to verify this ID before approving.','יש להשאיר את האפליקציה פתוחה ולבקש מהצד השני להשוות את המזהה לפני האישור.'));
   try{
    const ep=await bind();if(joining!==ticket)return;
    add(wait,'code',fingerprint(ep.nodeId()),'gdCode').dir='ltr';
    await dial(ep,null,ticket)
   }catch{if(joining===ticket)failure()}
  },'gdPrimary');
  code.addEventListener('input',()=>code.removeAttribute('aria-invalid'));
  for(const field of [code,name])field.addEventListener('keydown',e=>{
   if(e.key==='Enter'&&!e.isComposing&&!e.repeat){e.preventDefault();connect.click()}
  })
 }
 const outgoing=text=>({id:random(),mine:true,at:Date.now(),text,queued:true});
 function enqueue(c,text,message=outgoing(text),bytes){
  return edit(c,next=>{
   if(full(next)||!text&&!bytes||text.length>MAX_TEXT)throw Error('full');
   next.posts.push(message);return true
  },bytes)
 }
 const clipPath='M20 11L11 20a6 6 0 0 1-8-8L14 2a4 4 0 0 1 6 6L9 18a2 2 0 0 1-3-3L16 5';
 const micPath='M9 5a3 3 0 1 1 6 0v7a3 3 0 0 1-6 0zM5 11v1a7 7 0 0 0 14 0v-1M12 19v3';
 const sendPath='M3 3l19 9-19 9 3-9zM6 12h15';
 const closePath='M6 6l12 12M6 18 18 6';
 const mediaSize=m=>m.size<MiB?Math.ceil(m.size/1024)+' KB':(m.size/MiB).toFixed(1)+' MB';
 const mediaIcon=m=>m.kind==='voice'?micPath:m.kind==='file'?clipPath:
  m.kind==='image'?'M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M16 8h.1':'M6 3l14 9-14 9z';
 // Keep at most one decoded item open. Files stay inert until a download
 // gesture. Never navigate to a peer URL or treat a file name as markup.
 function mediaViewer(c,stream){
  let selected;
  // Keep object URLs only for visible previews. A file opened on demand
  // has its own separate lifetime and cannot keep the rest of history alive.
  const thumbs=new Map(),observed=new Set();
  function retire(img){
   const entry=thumbs.get(img);
   if(entry?.url)URL.revokeObjectURL(entry.url);
   if(entry)img.removeAttribute('src');
   thumbs.delete(img)
  }
  const visible=typeof IntersectionObserver!=='undefined'&&new IntersectionObserver(records=>{
   for(const {target:img,isIntersecting} of records){
    if(!isIntersecting||!img.isConnected){retire(img);continue}
    if(thumbs.has(img))continue;
    const post=img.post,entry={};thumbs.set(img,entry);
    mediaBytes(c,post).then(bytes=>{
     if(bytes?.byteLength!==post.media.size||!img.isConnected||entry!==thumbs.get(img))return;
     img.src=entry.url=URL.createObjectURL(new Blob([bytes],{type:post.media.mime}))
    }).catch(()=>retire(img))
   }
  },{root:stream});
  function clear(){
   if(!selected)return;
   const {node,url,control}=selected;
   node.querySelector('audio,video')?.pause();node.remove();control.hidden=false;
   if(url)URL.revokeObjectURL(url);
   selected=null
  }
  function mount(line,post){
   const m=post.media,wrapper=add(line,'div',null,'gdAttachment');
   if(m.kind==='voice'&&window.waPlayback){
    window.waPlayback.render({kind:'audio',localNote:true,id:post.id,jid:c.id,at:post.at,
     sender:c.name,mine:post.mine,seconds:m.seconds},wrapper,null,null,async()=>{
     clear();
     const bytes=await mediaBytes(c,post);
     if(bytes?.byteLength!==m.size)throw Error('missing');
     return new Blob([bytes],{type:m.mime})
    });
    return
   }
   const control=iconButton(wrapper,mediaTitle(m),mediaIcon(m),async()=>{
    clear();window.waPlayback?.stopWithin(stream);
    const node=add(wrapper,'div',null,'gdPlayer'),item=selected={node,control};
    control.hidden=true;
    const state=add(node,'span',l('Opening…','בפתיחה…'));
    iconButton(node,l('Close preview','סגירת תצוגה'),closePath,clear);
    try{
     const bytes=await mediaBytes(c,post);
     if(selected!==item||!node.isConnected)return;
     if(bytes?.byteLength!==m.size)throw Error('missing');
     const url=item.url=URL.createObjectURL(new Blob([bytes],{type:m.mime}));
     const download=()=>{
      const a=document.createElement('a');
      a.download=m.name;a.href=url;a.textContent=l('Save file','שמירת קובץ');state.replaceChildren(a)
     };
     if(m.kind==='file')download();
     else{
      const media=document.createElement(m.kind==='image'?'img':m.kind==='video'?'video':'audio');
      if(m.kind==='image')media.alt=mediaTitle(m);
      else{media.controls=true;media.playsInline=true;media.preload='metadata'}
      media.onerror=download;media.src=url;state.replaceChildren(media)
     }
     if(stream.getBoundingClientRect().bottom<node.getBoundingClientRect().bottom)
      stream.scrollTop+=node.getBoundingClientRect().bottom-stream.getBoundingClientRect().bottom
    }catch{state.textContent=l('File unavailable','הקובץ אינו זמין')}
   },'gdOpenMedia');
   if(visible&&m.kind==='image'){
    const img=add(control,'img',null,'gdThumb');img.alt='';img.post=post;
    img.decoding='async';img.onerror=()=>retire(img);visible.observe(img);observed.add(img)
   }
   add(control,'bdi',mediaTitle(m));add(control,'bdi',mediaSize(m)).dir='ltr'
  }
  return {mount,clear,prune(){
   if(selected&&!selected.node.isConnected)clear();
   for(const img of observed)if(!img.isConnected){visible.unobserve(img);retire(img);observed.delete(img)}
  },dispose(){
   if(visible)visible.disconnect();
   observed.clear();
   for(const img of thumbs.keys())retire(img);
   clear()
  }}
 }
 function voiceCapture(onStatus,onFile){
  let current;
  const supported=!!(navigator.mediaDevices?.getUserMedia&&window.MediaRecorder);
  function release(item){
   clearInterval(item.timer);
   item.source?.getTracks().forEach(t=>t.stop())
  }
  function cancel(error){
   const item=current;
   if(!item)return;
   current=null;
   if(item.recorder?.state==='recording')item.recorder.stop();
   release(item);onStatus(error)
  }
  async function start(){
   if(!supported||current)return;
   const item=current={};
   onStatus(l('Allow microphone access…','יש לאפשר גישה למיקרופון…'));
   try{
    item.source=await navigator.mediaDevices.getUserMedia({audio:true});
    if(current!==item){release(item);return}
    const mimeType=['audio/mp4','audio/webm','audio/ogg'].find(t=>MediaRecorder.isTypeSupported(t));
    const recorder=item.recorder=new MediaRecorder(item.source,mimeType?{mimeType}:undefined);
    const parts=[];let size=0;
    recorder.ondataavailable=e=>{
     if(current!==item||!e.data.size)return;
     size+=e.data.size;
     if(size>MAX_FILE){cancel(l('Recording exceeds 16 MB','ההקלטה חורגת מ־16 מ״ב'));return}
     parts.push(e.data)
    };
    recorder.onerror=()=>{if(current===item)cancel(l('Recording interrupted','ההקלטה נקטעה'))};
    recorder.onstop=()=>{
     if(current!==item)return;
     const seconds=elapsed();
     current=null;release(item);
     if(!size){onStatus(l('No audio recorded','לא הוקלט שמע'));return}
     const type=recorder.mimeType||parts[0].type;
     const ext=type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':'webm';
     onFile(new File(parts,['voice.'+ext],{type}),Math.max(1,seconds))
    };
    const start=performance.now(),elapsed=()=>Math.floor((performance.now()-start)/1000);
    const tick=()=>{
     if(current!==item)return;
     onStatus(duration(elapsed()));
     if(elapsed()>=3600)finish()
    };
    recorder.start(1000);item.timer=setInterval(tick,1000);tick()
   }catch{if(current===item)cancel(l('Check microphone access and try again.','יש לבדוק את הרשאת המיקרופון ולנסות שוב.'))}
  }
  function finish(){
   if(current?.recorder?.state==='recording'){
    clearInterval(current.timer);current.recorder.stop()
   }
  }
  return {supported,start,finish,cancel,get active(){return !!current},get ready(){return current?.recorder?.state==='recording'}}
 }
 function messageSearch(body,stream,options){
  const bar=add(body,'div',null,'gdFind');bar.hidden=true;body.insertBefore(bar,stream);
  const query=add(bar,'input');query.type='search';query.dir='auto';
  query.placeholder=l('Search this chat','חיפוש בשיחה');query.setAttribute('aria-label',query.placeholder);
  const result=add(bar,'bdi');result.dir='ltr';result.setAttribute('role','status');
  let selected=null;
  const prev=iconButton(bar,l('Previous','הקודם'),'M5 15l7-7 7 7',()=>find(-1));
  const next=iconButton(bar,l('Next','הבא'),'M5 9l7 7 7-7',()=>find(1));
  const dismiss=()=>{
   bar.hidden=true;query.value='';find();body.querySelector('textarea').focus({preventScroll:true})
  };
  iconButton(bar,l('Close search','סגירת החיפוש'),closePath,dismiss);
  function find(step=0){
   const term=query.value.trim().toLocaleLowerCase();
   const list=term?[...stream.children].filter(el=>el.dataset.find?.includes(term)):[];
   let i=list.findIndex(el=>el.dataset.post===selected);
   if(i<0)i=list.length-1;
   else i=(i+step+list.length)%list.length;
   const hit=list[i];selected=hit?.dataset.post;
   stream.querySelector('.gdHit')?.classList.remove('gdHit');
   result.textContent=term?(i+1)+'/'+list.length:'';
   prev.disabled=next.disabled=list.length<2;
   if(!hit)return;
   hit.classList.add('gdHit');
   const box=stream.getBoundingClientRect(),row=hit.getBoundingClientRect();
   stream.scrollTop+=row.top-box.top-Math.max(0,(box.height-row.height)/2)
  }
  const open=()=>{
   options.open=false;bar.hidden=false;query.focus({preventScroll:true});query.select();find()
  };
  button(options,query.placeholder,open,'gdFindAction');
  query.oninput=()=>{selected=null;find()};
  body.addEventListener('keydown',e=>{
   if(e.isComposing)return;
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();open()}
   if(bar.hidden)return;
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss()}
   if(e.key==='Enter'&&e.target===query){e.preventDefault();find(e.shiftKey?1:-1)}
  });
  return ()=>{if(!bar.hidden)find()}
 }
 function room(c){
  const body=screen('room',c.name);
  active=c;
  const status=note(body,'');status.className='gdStatus';
  const stream=add(body,'div',null,'gdStream');stream.setAttribute('role','log');
  stream.tabIndex=0;stream.setAttribute('aria-label',l('Conversation','שיחה'));
  // In-flight and failed writes survive switching rooms in this tab.
  // Only committed entries can reach the transport or the shared inbox.
  const saving=pending.get(c)||new Map(),bubbles=new WeakMap();
  pending.set(c,saving);
  const viewer=mediaViewer(c,stream);
  const tray=add(body,'div',null,'gdTray'),stage=add(body,'div',null,'gdStage');
  tray.hidden=stage.hidden=true;
  const compose=add(body,'div',null,'gdCompose');
  const input=add(compose,'textarea');
  input.dir='auto';input.rows=1;input.maxLength=MAX_TEXT;
  input.value=drafts.get(c)||'';
  let selection,stageURL,savingFile=false,atLimit=false;
  const capable=()=>sessions.get(c)?.media??c.media;
  const error=text=>{status.textContent=text;status.title=text};
  const recording=voiceCapture(showStage,selectFile);
  const send=iconButton(compose,l('Send','שליחה'),sendPath,()=>{
   const text=input.value.trim(),file=selection;
   if(send.disabled||active!==c||contacts.get(c.key)!==c)return;
   if(recording.active){recording.finish();return}
   if(!text&&!file){viewer.clear();window.waPlayback?.stop();recording.start();return}
   const message=outgoing(text);
   if(file){message.media=file.info;savingFile=true;selection=null;showStage()}
   input.value='';drafts.delete(c);send.disabled=true;resize();
   save(message,false,file)
  },'gdPrimary',true);
  async function save(message,retry=false,file){
   saving.set(message.id,message);
   renderChat(message);
   try{
    await enqueue(c,message.text,message,file?await file.blob.arrayBuffer():undefined)
   }catch{
    if(!c.posts.some(p=>p.mine&&p.id===message.id)){
     // A newer draft belongs to the sender. Never replace it, retry
     // silently, or write to a different chat after navigation.
     if(!retry&&saving.size===1&&active===c&&input.isConnected&&!input.value&&!recording.active&&!selection){
      if(file){selection=file;showStage()}
      saving.delete(message.id);
      input.value=message.text;resize();renderChat();
      status.className='gdStatus gdAttention';
      status.title=status.textContent=l('Not sent. Draft restored.','ההודעה לא נשלחה. הטיוטה שוחזרה.')
     }else{
      const failed={...message,queued:false,failed:true,file};
      saving.set(message.id,failed);
      if(active===c)renderChat(failed);
      else if(view==='list')showList()
     }
     return
    }
   }finally{if(file){savingFile=false;if(input.isConnected)updateSend()}}
   // renderChat reconciles these synchronously when this room is open.
   saving.delete(message.id);
   flush(c)
  }
  function recovery(line,post){
   line.classList.add('gdUnsent');
   note(line,l('Not sent. Kept here until reload.','לא נשלחה. תישמר כאן עד לרענון.'));
   const actions=add(line,'div',null,'gdRecovery');
   const valid=()=>active===c&&line.isConnected&&contacts.get(c.key)===c&&saving.get(post.id)===post;
   button(actions,l('Discard','מחיקה'),()=>{
    if(!valid())return;
    saving.delete(post.id);renderChat()
   });
   button(actions,l('Retry','ניסיון חוזר'),()=>{
    if(!valid())return;
    if(post.file){
     if(savingFile||!capable())return;
     savingFile=true
    }
    save({id:post.id,text:post.text,at:Date.now(),mine:true,queued:true,media:post.media},true,post.file)
   },'gdRetry')
  }
  // Keep the existing editing session through touch and compatibility
  // mouse presses, without reopening the keyboard after the write.
  const keepEditing=event=>{
   if(event.button===0&&document.activeElement===input)event.preventDefault()
  };
  send.addEventListener('pointerdown',keepEditing);
  send.addEventListener('mousedown',keepEditing);
  const attach=iconButton(compose,l('Attach','צירוף'),clipPath,()=>toggleTray(tray.hidden),'gdAttach');
  function toggleTray(open){
   tray.hidden=!open;attach.setAttribute('aria-expanded',String(open));
   if(open)input.blur()
  }
  function picker(label,path,accept,capture){
   const field=add(tray,'input');field.type='file';field.hidden=true;field.accept=accept;
   if(capture)field.setAttribute('capture','environment');
   const pick=iconButton(tray,label,path,()=>{toggleTray(false);field.click()},'gdPick');
   add(pick,'span',label);
   field.onchange=()=>{
    const file=field.files[0];field.value='';
    if(input.isConnected&&file&&!recording.active&&!savingFile)selectFile(file)
   }
  }
  picker(l('Camera','מצלמה'),'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0','image/*,video/*',true);
  picker(l('Photos','תמונות'),mediaIcon({kind:'image'}),'image/*,video/*');
  picker(l('File','קובץ'),clipPath,'');
  function selectFile(blob,seconds){
   try{selection={blob,info:mediaInfo(blob,seconds)}}catch{
    showStage(l('Choose a nonempty file up to 16 MB.','יש לבחור קובץ שאינו ריק עד 16 מ״ב.'));return
   }
   showStage()
  }
  function showStage(text){
   toggleTray(false);
   window.waPlayback?.stopWithin(stage);
   if(stageURL){URL.revokeObjectURL(stageURL);stageURL=null}
   if(recording.active&&stage.querySelector('.gdTimer')){
    stage.querySelector('.gdTimer').textContent=text;updateSend();return
   }
   stage.replaceChildren();stage.hidden=!recording.active&&!selection;
   if(recording.active)add(stage,'bdi',text,'gdTimer');
   else if(selection){
    const m=selection.info;
    if(m.kind==='voice'&&window.waPlayback){
     stageURL=URL.createObjectURL(selection.blob);
     window.waPlayback.render({kind:'audio',localNote:true,id:random(),mine:true,
      seconds:m.seconds},add(stage,'div',null,'gdAttachment'),null,null,stageURL)
    }else if(m.kind==='image'||m.kind==='voice'){
     const node=add(stage,m.kind==='image'?'img':'audio');
     node.src=stageURL=URL.createObjectURL(selection.blob);
     if(m.kind==='image')node.alt=mediaTitle(m);
     else{node.controls=true;node.preload='metadata'}
    }else icon(stage,mediaIcon(m));
    if(m.kind!=='voice')add(stage,'bdi',m.name+' · '+mediaSize(m))
   }else if(text)error(text);
   if(!stage.hidden)iconButton(stage,l('Discard','ביטול'),closePath,()=>{
    if(recording.active)recording.cancel();
    else{selection=null;showStage()}
   });
   updateSend()
  }
  function updateSend(){
   const enabled=capable(),mic=!selection&&!input.value.trim()&&enabled&&recording.supported;
   attach.disabled=!enabled||atLimit||savingFile||recording.active;
   if(attach.disabled&&!tray.hidden)toggleTray(false);
   input.readOnly=recording.active;
   input.placeholder=selection?l('Add a caption','הוספת כיתוב'):l('Message','הודעה');
   input.setAttribute('aria-label',input.placeholder);
   send.disabled=atLimit||savingFile||(recording.active?!recording.ready:selection?!enabled:!mic&&!input.value.trim());
   const mode=recording.active?'stop':mic?'mic':'send';
   if(send.dataset.mode===mode)return;
   send.dataset.mode=mode;send.replaceChildren();
   icon(send,mode==='stop'?'M5 5h14v14H5z':mic?micPath:sendPath,mode==='send');
   send.title=mode==='stop'?l('Stop recording','עצירת ההקלטה'):mic?l('Record voice message','הקלטת הודעה קולית'):l('Send','שליחה');
   send.setAttribute('aria-label',send.title)
  }
  const cancelMic=()=>recording.cancel();
  const suspend=()=>{if(document.hidden){cancelMic();viewer.clear()}};
  document.addEventListener('visibilitychange',suspend);
  window.addEventListener('pagehide',cancelMic);
  leaveRoom=()=>{
   document.removeEventListener('visibilitychange',suspend);
   window.removeEventListener('pagehide',cancelMic);
   cancelMic();viewer.dispose();window.waPlayback?.stopWithin(body);
   if(stageURL)URL.revokeObjectURL(stageURL)
  };
  input.addEventListener('focus',()=>toggleTray(false));
  input.addEventListener('paste',event=>{
   const file=event.clipboardData?.files?.[0];
   if(file&&!attach.disabled){event.preventDefault();selectFile(file)}
  });
  function resize(){
   const anchored=stream.scrollHeight-stream.scrollTop-stream.clientHeight<45;
   input.style.height='auto';input.style.height=(input.scrollHeight+2)+'px';
   if(anchored)stream.scrollTop=stream.scrollHeight
  }
  input.addEventListener('input',()=>{updateSend();resize()});
  input.addEventListener('keydown',event=>{
   if(event.key!=='Enter'||event.isComposing||event.keyCode===229||event.shiftKey||event.altKey)return;
   if(!event.ctrlKey&&!event.metaKey&&!desktop())return;
   event.preventDefault();
   if(!event.repeat&&!recording.active&&(selection||input.value.trim()))send.click()
  });
  const options=add(body,'details',null,'gdOptions');
  add(options,'summary',l('Chat details','פרטי השיחה'));
  const head=dialog.querySelector('.gdHead');
  const more=iconButton(head,l('Chat details','פרטי השיחה'),'M5 12h.1 M12 12h.1 M19 12h.1',()=>{
   options.open=!options.open
  },'gdRound gdMore');
  head.insertBefore(more,more.previousElementSibling);
  options.id='gdChatDetails';
  more.setAttribute('aria-controls',options.id);
  more.setAttribute('aria-expanded','false');
  options.ontoggle=()=>more.setAttribute('aria-expanded',String(options.open));
  const refreshSearch=messageSearch(body,stream,options);
  add(options,'code',fingerprint(c.key),'gdCode').dir='ltr';
  note(options,l('Disconnecting clears this conversation on this device.','ניתוק ימחק את השיחה במכשיר הזה.'));
  button(options,l('Disconnect and clear','ניתוק ומחיקה'),async e=>{
   const button=e.currentTarget;button.disabled=true;
   close(c);contacts.delete(c.key);
   try{
    await queues.get(c)?.catch(()=>{});
    await transaction(store=>{
     store.delete(c.key);
     store.delete(IDBKeyRange.bound([c.key],[c.key,[]]))
    });
    queues.delete(c);
    window.geniePush?.inbox?.clear('direct',c.id);
    if(!contacts.size)stop();
    if(active===c)showList();
    drafts.delete(c);pending.delete(c);
    changed()
   }catch{
    contacts.set(c.key,c);button.disabled=false;
    status.textContent=l('Couldn’t clear this chat.','מחיקת השיחה נכשלה.')
   }
  },'gdSecondary');
  let previous=[],pendingCount=0,previousLast;
  renderChat=change=>{
   if(c.posts!==previous&&saving.size)for(const post of c.posts)if(post.mine&&saving.delete(post.id)){
    const line=bubbles.get(post);
    if(line&&post.media)bubbles.delete(post);
    else if(line){line.querySelector('small').remove();stamp(line,post)}
   }
   const online=sessions.has(c),failed=hasFailure(c);
   atLimit=full(c,saving.size);
   status.className='gdStatus '+(online?'gdOnline':'gdAway')+(failed?' gdAttention':'');
   status.textContent=failed?l('Couldn’t save a message.','הודעה לא נשמרה.'):
    atLimit?l('20 messages waiting. Open both apps to deliver them.','20 הודעות ממתינות. יש לפתוח את שתי האפליקציות למסירה.'):
    online?(capable()?l('Connected','מחובר'):l('Update both apps to send files','כדי לשלוח קבצים יש לעדכן בשני המכשירים')):l('Messages will send when both apps are open.','ההודעות יישלחו כששתי האפליקציות יהיו פתוחות.');
   status.title=status.textContent;
   updateSend();
   if(!change&&c.posts===previous&&pendingCount===saving.size)return;
   pendingCount=saving.size;
   const posts=pendingCount?[...c.posts,...saving.values()]:c.posts;
   const last=posts.at(-1),follow=stream.scrollHeight-stream.scrollTop-stream.clientHeight<45||last?.mine&&last.id!==previousLast;
   previousLast=last?.id;
   const oldTop=stream.scrollTop;
   previous=c.posts;
   // The store replaces the post object on ACK. Reuse unchanged rows,
   // including a pending bubble as it moves to the committed list.
   while(stream.childElementCount>posts.length)stream.lastElementChild.remove();
   if(!posts.length)note(stream,l('Send the first message to start your chat.','שלחו הודעה ראשונה כדי להתחיל בשיחה.')).className='gdEmpty';
   for(const [index,post] of posts.entries()){
    let line=bubbles.get(post);
    if(!line){
     line=document.createElement('div');line.className=post.mine?'gdMine':'gdTheirs';
     line.dataset.post=post.id;
     line.dataset.find=[post.text,post.media?.name,post.media&&mediaTitle(post.media)].join(' ').toLocaleLowerCase();
     if(saving.has(post.id)&&post.media)add(line,'bdi',mediaTitle(post.media));
     else if(post.media)viewer.mount(line,post);
     const text=add(line,'span',post.text);text.dir='auto';
     if(post.text&&window.genieIphone?.formatLinkedPreview(text,post.text))text.classList.remove('waFormatPreview');
     if(post.failed)recovery(line,post);
     else stamp(line,post,saving.has(post.id));
     shareKey(c,line,post);
     if(post===change&&!post.failed)line.classList.add('gdEntering');
     bubbles.set(post,line)
    }
    const prior=stream.children[index];
    if(!prior)stream.append(line);
    else if(prior!==line)prior.replaceWith(line)
   }
   viewer.prune();
   stream.scrollTop=follow?stream.scrollHeight:oldTop;refreshSearch()
  };
  syncLayout();renderChat();resize();clearUnread(c);resume();
  if(desktop())input.focus({preventScroll:true})
 }
 // Direct runs in its own top-layer dialog. Only committed records are
 // eligible. A forward is a new outgoing message, never a reused receipt.
 function shareKey(c,line,post){
  if(post.failed||!post.media&&!/(?:https?:\/\/|www\.)/i.test(post.text))return;
  const links=window.genieIphone?.messageLinks(post.text)||[];
  if(!post.media&&!links.length)return;
  const label=l('Forward and share','העברה ושיתוף');
  const arrow='M14 5l7 7-7 7v-5q-7-1-11 5 1-11 11-10z';
  iconButton(line,label,arrow,e=>{
   const valid=()=>active===c&&contacts.get(c.key)===c&&line.isConnected&&c.posts.includes(post);
   if(!e.isTrusted||!valid()||dialog.querySelector('.gdShareMenu'))return;
   const pane=add(dialog,'dialog',null,'gdShareMenu');
   pane.setAttribute('aria-label',label);
   pane.addEventListener('keydown',e=>e.stopPropagation());
   pane.addEventListener('cancel',e=>e.stopPropagation());
   pane.addEventListener('close',()=>pane.remove(),{once:true});
   pane.onclick=ev=>{if(ev.target===pane&&ev.clientY<pane.getBoundingClientRect().top)pane.close()};
   const done=button(pane,l('Close','סגירה'),()=>pane.close(),'gdShareClose');
   const title=add(pane,'strong',label),detail=add(pane,'bdi',post.media?mediaTitle(post.media):post.text);
   const actions=add(pane,'div',null,'gdShareActions');
   const fail=()=>{detail.textContent=l('Couldn’t complete this action. Try again.','הפעולה נכשלה. נסו שוב.')};
   const addAction=(name,fn)=>{
    const control=button(actions,name,async event=>{
     if(!event.isTrusted||control.disabled||!pane.open)return;
     if(!valid())return pane.close();
     control.disabled=true;
     try{await fn()}catch(err){if(err?.name!=='AbortError')fail()}
     finally{control.disabled=false}
    },'gdSecondary');
    return control
   };
   const attachment=post.media?mediaBytes(c,post).catch(()=>null):null;
   const allowed=target=>contacts.get(target.key)===target&&!full(target)&&
    (!post.media||(sessions.get(target)?.media??target.media));
   addAction(l('Forward','העברה'),()=>{
    title.textContent=l('Send to','העברה אל');actions.replaceChildren();
    const query=add(actions,'input',null);query.type='search';query.dir='auto';
    query.placeholder=l('Search chats','חיפוש שיחה');query.setAttribute('aria-label',query.placeholder);
    for(const target of contacts.values()){
     const choice=addAction(target.name,()=>{
      actions.replaceChildren();title.textContent=l('Forward to ','העברה אל ')+target.name;
      addAction(l('Forward','העברה'),async()=>{
       const bytes=await attachment;
       if(!pane.open||!valid()||!allowed(target)||post.media&&bytes?.byteLength!==post.media.size)return fail();
       const message=outgoing(post.text);
       if(post.media)message.media={...post.media};
       await enqueue(target,post.text,message,bytes||undefined);
       flush(target);pane.close()
      })
     });
     choice.disabled=!allowed(target)
    }
    query.oninput=()=>{for(const item of actions.querySelectorAll('button'))
     item.hidden=!item.textContent.toLowerCase().includes(query.value.trim().toLowerCase())}
   });
   const urlData=value=>({url:/^www\./i.test(value)?'https://'+value:value});
   const urlOnly=!attachment&&links.find(url=>url===post.text.trim());
   if(navigator.share){
    const payload=urlOnly?urlData(urlOnly):post.text?{text:post.text}:{};
    const share=addAction(l('Share…','שיתוף…'),async()=>{await navigator.share(payload);pane.close()});
    if(attachment){
     share.disabled=true;
     attachment.then(bytes=>{
      if(!pane.open||!share.isConnected||!valid())return;
      if(bytes?.byteLength!==post.media.size)return fail();
      payload.files=[new File([bytes],post.media.name,{type:post.media.mime})];
      share.disabled=!!navigator.canShare&&!navigator.canShare(payload);
      if(share.disabled)share.textContent=l('File sharing unavailable','שיתוף הקובץ לא זמין')
     }).catch(fail)
    }
   }
   for(const url of links){
    const suffix=links.length>1?' · '+url:'';
    if(!urlOnly&&navigator.share)addAction(l('Share link','שיתוף קישור')+suffix,async()=>{
     await navigator.share(urlData(url));pane.close()
    });
    addAction(l('Copy link','העתקת קישור')+suffix,async()=>{
     await navigator.clipboard.writeText(url);pane.close()
    })
   }
   pane.showModal();done.focus({preventScroll:true})
  },'gdShareKey',true)
 }
 let dispose;
 async function open(id){
  const contact=()=>Array.from(contacts.values()).find(c=>c.id===id);
  if(dialog?.open){
   if(dialog.hasAttribute('data-pane')){
    const c=contact();
    if(!c)showList();
    else if(c===active)dialog.querySelector('textarea').focus({preventScroll:true});
    else room(c)
   }
   return dialog
  }
  dispose?.();
  dialog=add(document.body,'dialog');
  dialog.id='genieDirect';dialog.dir=l('ltr','rtl');dialog.setAttribute('aria-labelledby','gdHeading');
  dialog.addEventListener('keydown',e=>{
   if(dialog.hasAttribute('data-pane')){
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k')return;
    if(e.key==='Escape'&&!e.isComposing){
     const options=dialog.querySelector('.gdOptions');
     if(options?.open){options.open=false;dialog.querySelector('.gdMore').focus()}
     else closePane()
    }
   }
   e.stopPropagation()
  });
  dialog.addEventListener('pointerdown',e=>{
   if(!e.target.closest('.gdOptions,.gdMore')){
    const options=dialog.querySelector('.gdOptions[open]');
    if(options)options.open=false
   }
  });
  dialog.addEventListener('cancel',e=>{
   const options=dialog.querySelector('.gdOptions[open]');
   if(options){e.preventDefault();options.open=false;dialog.querySelector('.gdMore').focus()}
  });
  // Keep the composer above Safari’s visual keyboard, including when
  // focusing an input pans the visual viewport instead of resizing layout.
  const current=dialog,viewport=window.visualViewport,shell=document.getElementById('stage');
  const fit=()=>{
    const layout=shell?.deviceLayout,box=layout?.viewport;
    const typing=layout?.typing??(viewport.scale===1&&innerHeight-viewport.height>65);
    const height=box?.height??viewport.height;
    const stream=current.querySelector('.gdStream');
    const anchored=stream&&stream.scrollHeight-stream.scrollTop-stream.clientHeight<45;
    current.toggleAttribute('data-ime',typing);
    current.toggleAttribute('data-compact-ime',typing&&height<240);
    current.style.setProperty('--gdY',box||typing?(box?.y??viewport.offsetTop)+'px':'0px');
    current.style.setProperty('--gdH',box||typing?height+'px':'100dvh');
    if(box)for(const side of ['Top','Right','Bottom','Left'])
     current.style.setProperty('--gd'+side,box[side.toLowerCase()]+'px');
    if(anchored)stream.scrollTop=stream.scrollHeight
  };
  if(shell?.deviceLayout){
   shell.addEventListener('deviceviewport',fit);fit()
  }else if(viewport){
   viewport.addEventListener('resize',fit);
   viewport.addEventListener('scroll',fit);
   fit()
  }
  dispose=()=>{
   shell?.removeEventListener('deviceviewport',fit);
   viewport?.removeEventListener('resize',fit);viewport?.removeEventListener('scroll',fit);
   keepDraft();leaveRoom?.();leaveRoom=null;
   current.remove();
   if(current.hasAttribute('data-pane'))selectPane(document.getElementById('stage'),null);
   cancel();view=active=renderChat=dialog=dispose=null
  };
  // Changing presentation queues a close event, but the same dialog is
  // already open again by the time it fires. Only tear down a real close.
  current.addEventListener('close',()=>{if(dialog===current&&!current.open)dispose()});
  const existing=contact();
  if(existing){
   if(window.genieWide?.enabled()&&document.querySelector('#stage.in-chat #glass'))dialog.show();
   else dialog.showModal();
   room(existing);return current
  }
  screen('loading',l('Genie to Genie','מג׳יני לג׳יני'));dialog.showModal();
  const ready=await loaded;
  if(dialog!==current||!dialog.open)return;
  if(ready===false)note(dialog.querySelector('.gdContent'),l('Allow device storage and try again.','יש לאפשר אחסון במכשיר ולנסות שוב.'));
  else{
   const c=contact();
   if(c)room(c);else showList()
  }
  return current
 }
 // The bundled chat takes this private binder at startup. A single
 // recipient queue commit does not mean the remote peer has received it.
 window.genieDirect={open,rows,syncLayout,closePane,takeBroadcast(){
  delete this.takeBroadcast;
  return (event,items)=>{
   const control=event.currentTarget,expires=Date.now()+120000;
   if(!event.isTrusted||event.type!=='click'||!event.eventPhase||!control?.isConnected||control.disabled||document.hidden||!document.hasFocus())return;
   return items.map(({id,text})=>{
    const c=Array.from(contacts.values()).find(c=>c.id===id);
    let unused=true;
    return async()=>{
     if(!unused||!c||!control.isConnected||!control.disabled||control.closest('[hidden],[inert]')||
        document.hidden||!document.hasFocus()||Date.now()>=expires)return {error:'cancelled'};
     unused=false;
     try{await enqueue(c,text)}catch{return {error:'storage'}}
     flush(c);return {queued:true}
    }
   })
  }
 }}
})();
