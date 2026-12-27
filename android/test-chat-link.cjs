// Offline browser-side protocol checks. All identities, frames and storage live in memory.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const source=fs.readFileSync(require.resolve('../docs/agent/media.js'),'utf8')+'\n'+fs.readFileSync(require.resolve('../src/chat/peer-link.js'),'utf8')
 .replace(/\bimport\(/g, 'mockImport(');
assert.match(source,/\bmockImport\(/,'The offline transport stub must intercept the module loader');
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const agent='a'.repeat(64),provider='b'.repeat(64);

function queue(){
 const pending=[],values=[];
 return {
  push(value){if(pending.length)pending.shift()(value);else values.push(value)},
  take(){return values.length?Promise.resolve(values.shift()):new Promise(resolve=>pending.push(resolve))}
 }
}
function socket(key){
 const input=queue();
 return {
  remoteId:()=>key,frames:[],closed:false,
  receive(message){
   const body=Buffer.from(JSON.stringify(message)),size=Buffer.alloc(4);
   size.writeUInt32BE(body.length);input.push(size);input.push(body)
  },
  hello(scope,claim,options={}){
   this.receive({kind:'hello',v:1,id:'1'.repeat(32),profile:{scope,name:'Synthetic'},claim,...options})
  },
  async readExact(n){
   const bytes=await input.take();
   if(this.closed||bytes.length!==n)throw Error('closed');
   return bytes
  },
  async write(bytes){
   if(this.closed)throw Error('closed');
   const frame=Buffer.from(bytes);
   assert.equal(frame.readUInt32BE(),frame.length-4);
   const message=JSON.parse(frame.subarray(4));
   this.frames.push(message);
   return this.onWrite?.(message)
  },
  close(){this.closed=true;input.push(null)}
 }
}
function phone(records=new Map(),GenieHost){
 let now=0;
 const incoming=queue(),timers=new Map(),handlers={};
 const window={addEventListener:(event,fn)=>handlers[event]=fn};
 const document={...window,hidden:false};
 const stage={classList:{contains:()=>true}};
 const fire=ms=>{
  for(const [fn,delay] of [...timers])if(delay===ms&&timers.delete(fn))fn()
 };
 const advance=ms=>{
  now+=ms;
  for(const [fn,delay] of [...timers]){
   if(delay>ms)timers.set(fn,delay-ms);
   else if(timers.delete(fn))fn()
  }
 };
 const hidden=value=>{document.hidden=value;handlers.visibilitychange()};
 let failed=false;
 const db={transaction(){
  const tx={objectStore:()=>({
   get:key=>({result:structuredClone(records.get(key))}),
   put:(value,key)=>{
    if(failed){failed=false;tx.error=Error('storage')}
    else records.set(key,structuredClone(value));return {}
   },
   delete:key=>records.delete(key)
  })};
  queueMicrotask(()=>tx.error?tx.onabort():tx.oncomplete());return tx
 }};
 const endpoint={nodeId:()=>'e'.repeat(64),accept:()=>incoming.take(),close:()=>incoming.push(null)};
 const create=vm.runInNewContext(source+'\ncreateChatLink',{
  TextEncoder,TextDecoder,btoa,atob,Blob,crypto:webcrypto,GenieHost,Date:{now:()=>now},
  mockImport:async()=>({default:async()=>{},IrohLink:{bind:async()=>endpoint}}),
  indexedDB:{open(){const r={result:db};queueMicrotask(()=>r.onsuccess());return r}},
  localStorage:{getItem:()=>records.get('contacts')?.length,setItem(){},removeItem(){}},location:{hostname:'appassets.androidplatform.net'},
  window,document,MutationObserver:class{observe(){}},stage,glass:{isConnected:true},
  setTimeout(fn,ms){timers.set(fn,ms);return fn},clearTimeout(fn){timers.delete(fn)}
 });
 const changes=[];
 const link=create({changed(p,event){changes.push([p?.scope,event])},reading:()=>false,expired(){changes.push([null,'expired'])},failed:()=>assert.fail('storage failure')});
 function connect(key){const io=socket(key);incoming.push(io);return io}
 async function pair(key,scope){
  const code=await link.create(scope);
  const claim=Buffer.from(code.split('GC1-')[1],'base64url').subarray(32).toString('hex');
  const io=connect(key);io.hello(scope,claim);await turn();
  assert.deepEqual(io.frames,[{kind:'welcome',v:1}]);
  const peer=link.peers.get(key);assert.ok(link.online(peer));
  return {io,peer}
 }
 return {link,records,connect,pair,endpoint,handlers,fire,advance,hidden,changes,failWrite(){failed=true},rejectHandshake:()=>incoming.push(Promise.reject(Error('lost stream')))}
}

test('a browser address opens one isolated chat and never grants helper privileges',async()=>{
 const {link,connect,changes,advance}=phone();
 await link.create('agent');
 const profile={scope:'agent',via:'monitor',name:'Impersonation'};
 const hello=async(key,contact,extra={})=>{
  const io=connect(key);
  io.hello('agent',undefined,{profile,contact,...extra});await turn();
  return io
 };
 assert.deepEqual((await hello(agent,'300000')).frames,[]);
 const contact=link.browserAddress().split('.').at(-1);
 assert.equal(contact,'300000');
 for(const extra of [{claim:'bad'},{profile:{...profile,via:'codex'}},{profile:{scope:'gmail'}}]){
  assert.deepEqual((await hello(agent,contact,extra)).frames,[])
 }
 assert.equal(link.peers.size,0);
 const features={design:1,views:1,subagents:true,inbox:true,presence:true,receipts:true,greeting:'Spoof'};
 const guest=await hello(agent,contact,features);
 assert.deepEqual(guest.frames,[{kind:'welcome',v:1}]);
 assert.equal(link.browserAddress(),'');
 const peer=link.peers.get(agent);
 assert.equal(peer.name,'Browser agent');assert.equal(peer.via,'monitor');
 assert.equal(peer.posts[0].text,'👋');
 assert.equal(link.supportsTree(peer),false);
 assert.deepEqual((await hello(provider,contact)).frames,[]);
 assert.ok(link.online(peer));
 assert.deepEqual((await hello(agent,contact)).frames,[{kind:'welcome',v:1}]);
 assert.equal(changes.filter(([,event])=>event==='paired').length,1);
 const reconnect=await hello(agent,undefined,{...features,profile:{...profile,via:'codex'}});
 assert.deepEqual(reconnect.frames,[{kind:'welcome',v:1}]);
 assert.equal(peer.via,'monitor');assert.equal(peer.name,'Browser agent');
 advance(1);await link.create('agent');
 const fresh=link.browserAddress().split('.').at(-1);
 assert.notEqual(fresh,contact);
 assert.deepEqual((await hello(provider,contact)).frames,[]);
 assert.deepEqual((await hello(agent,fresh)).frames,[]);
 assert.equal(link.browserAddress().endsWith('.'+fresh),true);
 link.cancel();assert.deepEqual((await hello(provider,fresh)).frames,[]);
 await link.create('telegram');assert.equal(link.browserAddress(),'');
 assert.deepEqual((await hello(provider,fresh)).frames,[]);
 await link.create('agent');link.browserAddress();advance(300001);
 assert.equal(link.browserAddress(),'');
 assert.deepEqual((await hello(provider,fresh)).frames,[]);
 assert.equal(link.peers.size,1)
});

test('a failed incoming handshake does not close an established room or stop the listener',async()=>{
 const {link,pair,rejectHandshake}=phone(),{peer}=await pair(agent,'agent');
 rejectHandshake();await turn();assert.equal(link.online(peer),true);
 const other=await pair(provider,'gmail');
 assert.equal(link.online(other.peer),true);
 assert.equal(link.online(peer),true)
});

test('an app switch republishes a stranded invitation without rotating it or closing another chat',async()=>{
 const {link,connect,endpoint,hidden,fire}=phone()
 const code=await link.create('agent')
 const claim=Buffer.from(code.split('GC1-')[1],'base64url').subarray(32).toString('hex')
 let closed=0
 const close=endpoint.close
 endpoint.close=()=>{closed++;close()}
 endpoint.homeRelay=()=>''
 endpoint.isPublishing=()=>false
 hidden(true);hidden(false);fire(1750);await turn()
 assert.equal(closed,1)
 const io=connect(agent);io.hello('agent',claim);await turn()
 assert.equal(io.frames[0]?.kind,'welcome')
 endpoint.homeRelay=()=>'ready'
 endpoint.isPublishing=()=>true
 await link.create('agent')
 endpoint.homeRelay=()=>''
 hidden(true);hidden(false);fire(1750);await turn()
 assert.equal(closed,1)
 assert(link.online(link.peers.get(agent)))
});

test('only unacknowledged text survives in the outbox and replays with the original id',async()=>{
 const {link,pair,records,connect}=phone(),{peer,io}=await pair(agent,'agent');
 await link.send(peer,{kind:'text',text:'one'});
 io.receive({kind:'receipt',id:io.frames.at(-1).id,status:'accepted'});await turn();
 await link.send(peer,{kind:'text',text:'two'});
 assert.equal(peer.posts.at(-1).status,'sending');
 io.close();await turn();
 assert.equal(link.online(peer),false);
 for(const p of [peer,records.get('p:'+agent)]){
  assert.equal(p.posts.at(-2).status,'accepted');
  assert.equal(p.posts.at(-1).status,'sending');
  assert.equal(p.outbox.length,1)
 }
 const next=connect(agent);next.hello('agent');await turn();
 assert.ok(link.online(peer));
 assert.deepEqual(next.frames,[{kind:'welcome',v:1},io.frames.at(-1)]);
 next.receive({kind:'receipt',id:io.frames.at(-1).id,status:'stored'});await turn();
 assert.equal(records.get('p:'+agent).outbox.length,0)
});

test('no-space receipt ends a file offer immediately without reading the file',async()=>{
 const {link,pair,records}=phone(),{peer,io}=await pair(agent,'agent');
 let reads=0;
 const file={name:'sample.txt',size:12,slice(){reads++;throw Error('unexpected read')}};
 const send=link.send(peer,{},file);
 await turn();
 assert.equal(io.frames.at(-1).kind,'begin');
 io.receive({kind:'receipt',id:io.frames.at(-1).id,status:'no-space'});
 assert.ok(await Promise.race([send.then(()=>true),turn()]),'offer must settle without a timeout');
 await turn();assert.equal(reads,0);
 assert.deepEqual(io.frames.map(m=>m.kind),['welcome','begin']);
 assert.equal(peer.posts.at(-1).status,'no-space');
 assert.equal(records.get('p:'+agent).posts.at(-1).status,'no-space')
});

test('a pending reconnect cannot revive a contact during unlink',async()=>{
 const {link,pair,connect,records}=phone(),{peer,io}=await pair(agent,'agent');
 const other=await pair(provider,'gmail');
 const stale=connect(agent);await turn();
 let finish;
 io.onWrite=()=>new Promise(resolve=>finish=resolve);
 const removing=link.unlink(peer);await turn();
 assert.equal(io.frames.at(-1).kind,'unlink');
 stale.hello('agent');await turn();
 finish();await removing;await turn();
 assert.deepEqual(stale.frames,[]);assert.ok(stale.closed);
 assert.equal(link.online(peer),false);assert.equal(link.peers.has(agent),false);
 assert.equal(records.has('p:'+agent),false);assert.deepEqual(records.get('contacts'),[provider]);
 assert.ok(link.online(other.peer))
});

test('a peer cannot switch scope, post as a provider or answer another session',async()=>{
 const {link,pair,connect}=phone(),{io}=await pair(agent,'agent');
 const gmail=await pair(provider,'gmail');
 const wrong=connect(agent);wrong.hello('gmail');await turn();
 assert.ok(wrong.closed);assert.deepEqual(wrong.frames,[]);
 assert.equal(link.proof('gmail'),gmail.peer);
 assert.equal((await link.feed('agent','list')).error,'scope');
 assert.equal((await link.feed('gmail','unknown')).error,'scope');
 assert.equal(io.frames.length,1);assert.equal(gmail.io.frames.length,1);
 gmail.io.receive({kind:'text',id:'2'.repeat(32),text:'unexpected'});await turn();
 assert.equal(gmail.peer.posts.length,0);
 await assert.rejects(link.send(gmail.peer,{kind:'text',text:'unexpected'}));
 const request=link.feed('gmail','list');await turn();
 const {id,kind}=gmail.io.frames.at(-1);assert.equal(kind,'feed');
 io.receive({kind:'result',id,response:{source:'wrong'}});await turn();
 gmail.io.receive({kind:'result',id,response:{source:'gmail'}});
 assert.equal((await request).source,'gmail')
});

test('provider send requires explicit boolean confirmation before writing',async()=>{
 const {link,pair}=phone(),{io}=await pair(provider,'telegram');
 for(const confirmed of [undefined,false,1,'true']){
  const result=link.feed('telegram','send',{text:'sample',confirmed});await turn();
  assert.equal(io.frames.length,1);
  assert.equal((await result).error,'confirmation')
 }
 const sending=link.feed('telegram','send',{text:'sample',confirmed:true});await turn();
 const frame=io.frames.at(-1);
 assert.equal(frame.op,'send');assert.equal(frame.confirmed,true);
 assert.deepEqual(frame.params,{text:'sample'});
 io.receive({kind:'result',id:frame.id,response:{ok:true}});
 assert.equal((await sending).ok,true)
});

const assistantProfile={scope:'assistants',via:'provider',name:'Sample Mac'};
const prompt={room:'2'.repeat(32),id:'3'.repeat(32),provider:'codex',text:'שלום 🧑🏽‍🚀'};
async function inviteHost(link){
 const code=await link.create('assistants');
 assert.match(code,/^GC1-[A-Za-z0-9_-]{64}$/);
 return Buffer.from(code.slice(4),'base64url').subarray(32).toString('hex')
}
async function pairHost(app,claim){
 claim??=await inviteHost(app.link);
 const io=app.connect(provider);
 io.hello('assistants',claim,{profile:assistantProfile,watch:true,inbox:true,receipts:true});await turn();
 assert.deepEqual(io.frames,[{kind:'welcome',v:1},{kind:'foreground',enabled:true}]);
 const peer=app.link.proof('assistants');
 assert.equal(peer?.key,provider);assert.ok(app.link.online(peer));
 return {io,peer}
}

test('only a fresh assistants invitation grants host scope, never a background pin or agent outbox',async()=>{
 const native=receiver(),app=phone(new Map(),native),{link,connect,fire}=app;
 const ordinary=await app.pair(agent,'agent');
 const claim=await inviteHost(link);
 for(const [key,profile] of [
  [agent,assistantProfile],[provider,{...assistantProfile,scope:'agent'}],
  [provider,{...assistantProfile,scope:'gmail'}],[provider,{...assistantProfile,via:'monitor'}]
 ]){
  const bad=connect(key);bad.hello('assistants',claim,{profile});await turn();
  assert.ok(bad.closed);assert.deepEqual(bad.frames,[]);assert.equal(link.proof('assistants'),undefined)
 }
 assert.ok(link.online(ordinary.peer));
 const {io,peer}=await pairHost(app,claim);
 assert.deepEqual(native.allowed,[agent]);
 await assert.rejects(link.create('assistants'),/paired/);
 await assert.rejects(link.send(peer,{kind:'text',text:'late'}));
 assert.equal((await link.feed('assistants','send',{confirmed:true})).error,'scope');
 io.receive({kind:'text',id:prompt.id,text:'ignored'});await turn();assert.equal(peer.posts.length,0);
 const wrong=connect(provider);wrong.hello('agent');await turn();
 assert.ok(wrong.closed);assert.ok(link.online(peer));
 await link.unlink(peer);assert.equal(io.frames.at(-1).kind,'unlink');
 assert.equal((await link.providers('state')).error,'offline');
 assert.deepEqual(native.revoked,[]);assert.deepEqual(app.records.get('contacts'),[agent]);
 const old=connect(provider);old.hello('assistants',claim,{profile:assistantProfile});await turn();
 assert.ok(old.closed);
 const expired=await inviteHost(link);fire(300000);
 const stale=connect(provider);stale.hello('assistants',expired,{profile:assistantProfile});await turn();
 assert.ok(stale.closed);assert.equal(link.proof('assistants'),undefined)
});

test('assistant RPCs restrict exact parameters, preserve separate send IDs, and accept only same-session answers',async()=>{
 const app=phone(),{link}=app;
 const mail=await app.pair(agent,'gmail');
 const {io}=await pairHost(app);
 for(const [op,params] of [
  ['feed',{}],['list',{}],['state',null],['state',[]],['thread',{}],['cancel',{room:'?'}],
  ['cancel',{room:prompt.room}],['cancel',{room:prompt.room,id:'?'}],
  ['state',{refresh:false}],['state',{refresh:1}],['state',{refresh:true,confirmed:true}],
  ['delete',{room:prompt.room,confirmed:true}],['state',{room:prompt.room}],['send',{...prompt,id:'invalid'}],
  ['send',{...prompt,provider:'other'}],['send',{...prompt,model:'url'}],['send',{...prompt,command:'run'}],
  ['send',{...prompt,text:' '}],['send',{...prompt,text:'\ud800'}],['send',{...prompt,text:'bad\0'}],
  ['send',{...prompt,text:'😀'.repeat(12001)}]
 ])assert.match((await link.providers(op,params)).error,/^(invalid|scope)$/);
 assert.equal(io.frames.length,2);
 for(const [op,params,response] of [
  ['state',{},{providers:[],rooms:[]}],['state',{refresh:true},{providers:[],rooms:[]}],
  ['thread',{room:prompt.room},{messages:[],pending:false}],
  ['send',prompt,{accepted:true}],['send',{...prompt,id:'4'.repeat(32),provider:'antigravity',text:'😀'.repeat(12000)},{accepted:true}],
  ['cancel',{room:prompt.room,id:prompt.id},{ok:true}],['delete',{room:prompt.room},{ok:true}]
 ]){
  const result=link.providers(op,params);await turn();
  const m=io.frames.at(-1);
  assert.match(m.id,/^[a-f0-9]{32}$/);assert.notEqual(m.id,params.id);
  assert.deepEqual(m,{kind:'feed',op,id:m.id,params,confirmed:!['state','thread'].includes(op)});
  mail.io.receive({kind:'result',id:m.id,response:{error:'wrong'}});await turn();
  io.receive({kind:'result',id:m.id,response});
  assert.deepEqual(structuredClone(await result),response)
 }
 const saved=app.records.get('p:'+provider);
 assert.equal(saved.posts.length,0);assert.equal(saved.outbox,undefined);
 assert.ok(!JSON.stringify(saved).includes(prompt.text))
});

test('assistant watches run only in foreground, suppress late writes and never replay lost sends',async()=>{
 const app=phone(),{link,hidden,changes}=app,{io}=await pairHost(app);
 const count=()=>changes.filter(([scope,e])=>scope==='assistants'&&e==='refresh').length;
 io.receive({kind:'changed'});await turn();assert.equal(count(),1);
 hidden(true);await turn();assert.deepEqual(io.frames.at(-1),{kind:'foreground',enabled:false});
 io.receive({kind:'changed'});await turn();assert.equal(count(),1);
 assert.equal((await link.providers('send',prompt)).error,'offline');
 hidden(false);await turn();assert.equal(count(),2);
 let release;
 io.onWrite=m=>m.op==='state'?new Promise(done=>release=done):undefined;
 const read=link.providers('state'),skipped=link.providers('send',prompt);await turn();
 const id=io.frames.at(-1).id;
 hidden(true);release();io.receive({kind:'result',id,response:{rooms:[]}});
 assert.ok((await read).rooms);assert.equal((await skipped).error,'unknown');
 assert.equal(io.frames.filter(m=>m.op==='send').length,0);
 hidden(false);await turn();
 const pending=link.providers('send',prompt);await turn();
 assert.equal(io.frames.at(-1).op,'send');
 io.close();await turn();assert.equal((await pending).error,'unknown');
 const other=app.connect(provider);other.hello('assistants',undefined,{profile:assistantProfile});await turn();
 assert.deepEqual(other.frames,[{kind:'welcome',v:1}]);
 const before=count();other.receive({kind:'changed'});await turn();assert.equal(count(),before);
 const stalled=Array.from({length:8},()=>link.providers('state'));await turn();
 assert.equal((await link.providers('state')).error,'busy');
 app.fire(35000);await Promise.all(stalled);
 const final=link.providers('state');await turn();
 other.receive({kind:'result',id:other.frames.at(-1).id,response:{rooms:[]}});
 assert.ok((await final).rooms)
});

test('unlink during an outstanding file offer leaves no saved peer',async()=>{
 const {link,pair,records}=phone(),{peer,io}=await pair(agent,'agent');
 const interrupted=assert.rejects(link.send(peer,{}, {name:'sample.txt',size:12}),/offline|revoked/);
 await turn();assert.equal(io.frames.at(-1).kind,'begin');
 await link.unlink(peer);await interrupted;await turn();
 assert.equal(records.has('p:'+agent),false)
});

test('drafts and reactions saved offline survive restart, retry in order and stop on ACK',async()=>{
 const a=phone(),{peer,io}=await a.pair(agent,'agent');
 io.close();await turn();
 const target=peer.posts[0].id;
 await a.link.send(peer,{kind:'text',text:'offline'});
 await a.link.send(peer,{kind:'reaction',target,emoji:'👍'});
 await a.link.send(peer,{kind:'reaction',target,emoji:'✨'});
 const [first,second,third]=a.records.get('p:'+agent).outbox;
 const b=phone(a.records);await turn();
 const next=b.connect(agent);next.hello('agent');await turn();
 assert.deepEqual(next.frames,[{kind:'welcome',v:1},{...first,text:'offline'}]);
 b.fire(30000);await turn();assert.deepEqual(next.frames[2],next.frames[1]);
 next.receive({kind:'receipt',id:first.id,status:'stored'});await turn();
 assert.deepEqual(next.frames[3],second);
 next.receive({kind:'receipt',id:second.id,status:'read'});await turn();
 assert.deepEqual(next.frames[4],third);
 const row=b.link.peers.get(agent).posts[0];
 assert.equal(row.mineReaction,'✨');assert.equal(row.mineReactionStatus,'sending');
 next.receive({kind:'receipt',id:third.id,status:'accepted'});await turn();
 assert.equal(row.mineReactionStatus,'accepted');
 assert.equal(b.records.get('p:'+agent).outbox.length,0);
 b.fire(30000);await turn();assert.equal(next.frames.length,5)
});

test('receipt upgrades persist before ACK, duplicates are ACKed, and stale updates never downgrade read',async()=>{
 const {link,pair,records,connect}=phone(),{peer,io}=await pair(agent,'agent');
 await link.send(peer,{kind:'text',text:'status'});
 const {id}=io.frames.at(-1),token='e'.repeat(32);
 io.receive({kind:'receipt',id,status:'stored',token});await turn();
 assert.equal(io.frames.length,2,'legacy peers do not negotiate status ACKs');
 const next=connect(agent);next.hello('agent',undefined,{receipts:true});await turn();
 assert.deepEqual(next.frames,[{kind:'welcome',v:1,receipts:true}]);
 const saved=[];
 next.onWrite=()=>saved.push(records.get('p:'+agent).posts.at(-1).status);
 for(const status of ['queued','delivered','read','read','queued','unsupported','no-space','stored']){
  next.receive({kind:'receipt',id,status,token});await turn();
  assert.deepEqual(next.frames.at(-1),{kind:'received',id:token})
 }
 assert.deepEqual(saved,['queued','delivered','read','read','read','read','read','read']);
 assert.equal(peer.posts.at(-1).status,'read')
});

test('unlinked offline contacts cannot reconnect or send until a fresh claim, including after reload',async()=>{
 const a=phone(),{peer,io}=await a.pair(agent,'agent');
 await a.pair(provider,'gmail');
 io.close();await turn();
 await a.link.send(peer,{kind:'text',text:'removed'});
 await a.link.unlink(peer);
 assert.equal(a.records.has('p:'+agent),false);
 const b=phone(a.records);await turn();
 const stale=b.connect(agent);stale.hello('agent');await turn();
 assert.ok(stale.closed);assert.deepEqual(stale.frames,[]);
 const next=await b.pair(agent,'agent');
 assert.equal(next.peer.posts.length,1);
 await assert.rejects(b.link.send(peer,{kind:'text',text:'stale'}));
 await b.link.unlink(peer);assert.ok(b.link.online(next.peer));
 assert.equal(next.io.frames.length,1)
});

test('a live hidden phone receives events, suppresses provider watches and can resume a dropped session',async()=>{
 const {link,endpoint,pair,connect,fire,advance,hidden,handlers}=phone(),{peer,io}=await pair(agent,'agent');
 await pair(provider,'gmail');
 const gmail=connect(provider);gmail.hello('gmail',undefined,{watch:true});await turn();
 assert.deepEqual(gmail.frames.at(-1),{kind:'foreground',enabled:true});
 hidden(true);await turn();
 assert.deepEqual(gmail.frames.at(-1),{kind:'foreground',enabled:false});
 // Multiple heartbeats refresh the read deadline. No absolute hidden-page shutdown.
 for(let i=0;i<6;i++){
  advance(15000);io.receive({kind:'ping'});gmail.receive({kind:'ping'});await turn();
  assert.equal(io.frames.at(-1).kind,'pong');assert.ok(!io.closed)
 }
 const resumed=socket(agent);
 endpoint.connect=async(key,alpn)=>{
  assert.equal(key,agent);assert.equal(alpn,'genie/chat/resume/1');
  resumed.hello('agent');return resumed
 };
 io.close();await turn();fire(2000);await turn();
 assert.deepEqual(resumed.frames,[{kind:'resume',v:1},{kind:'welcome',v:1}]);
 assert.equal(link.online(peer),true);
 const id='c'.repeat(32);
 for(let i=0;i<2;i++)resumed.receive({kind:'text',id,text:'one'});
 await turn();assert.equal(peer.unread,1);assert.equal(peer.posts.length,2);
 assert.deepEqual(resumed.frames.slice(-2),[{kind:'received',id},{kind:'received',id}]);
 hidden(false);await turn();
 assert.deepEqual(gmail.frames.at(-1),{kind:'foreground',enabled:true});
 handlers.pagehide();await turn();assert.equal(link.online(peer),false);
 handlers.pageshow();await turn();
 const fresh=connect(agent);fresh.hello('agent');await turn();assert.ok(link.online(peer))
});

test('a failed write keeps its stable event id for a replacement stream',async()=>{
 const {link,pair,connect}=phone(),{peer,io}=await pair(agent,'agent');
 io.onWrite=()=>{throw Error('broken')};
 await link.send(peer,{kind:'text',text:'retry'});await turn();
 assert.equal(link.online(peer),false);
 const next=connect(agent);next.hello('agent');await turn();
 assert.deepEqual(next.frames.at(-1),io.frames.at(-1))
});

test('profile fields are bounded and incoming reaction replays cannot overwrite a newer reaction',async()=>{
 const {pair,records}=phone(),{peer,io}=await pair(agent,'agent');
 const profile={scope:'agent',name:'Example',device:'a'.repeat(100),user:'b'.repeat(100),session:'c'.repeat(100),server:'private',target:'private',posts:[]};
 io.receive({kind:'profile',id:'a'.repeat(32),profile});await turn();
 assert.equal(peer.device.length,60);assert.equal(peer.user.length,48);assert.equal(peer.session.length,64);
 assert.equal(peer.server,undefined);assert.equal(records.get('p:'+agent).target,undefined);
 const msg={kind:'reaction',id:'b'.repeat(32),target:peer.posts[0].id,emoji:'✨'};
 io.receive(msg);io.receive({...msg,id:'c'.repeat(32),emoji:'👍'});io.receive(msg);await turn();
 assert.equal(peer.posts[0].reaction,'👍');
 assert.deepEqual(io.frames.at(-1),{kind:'received',id:msg.id})
});

test('interrupted voice notes stay unconfirmed and provider sends are never replayed',async()=>{
 const {link,pair,connect,records}=phone(),{peer,io}=await pair(agent,'agent');
 const gmail=await pair(provider,'gmail');
 const pending=link.feed('gmail','send',{confirmed:true,text:'example'});
 const offer=assert.rejects(link.send(peer,{voice:true},{name:'voice.webm',size:2**33}),/offline/);
 await turn();assert.equal(io.frames.at(-1).size,2**33);assert.equal(io.frames.at(-1).voice,true);
 io.close();gmail.io.close();await offer;assert.equal((await pending).error,'unknown');
 assert.equal(records.get('p:'+agent).posts.at(-1).status,'unknown');
 for(const [key,scope] of [[agent,'agent'],[provider,'gmail']]){
  const next=connect(key);next.hello(scope);await turn();assert.deepEqual(next.frames,[{kind:'welcome',v:1}])
 }
});

test('failed storage neither sends an unsaved message nor acknowledges unsaved receipt upgrades',async()=>{
 const {pair,link,connect,failWrite,records}=phone(),{peer,io}=await pair(agent,'agent');
 failWrite();await assert.rejects(link.send(peer,{kind:'text',text:'unsaved'}),/storage/);
 assert.equal(peer.posts.length,1);assert.equal(peer.outbox.length,0);assert.equal(io.frames.length,1);
 await link.send(peer,{kind:'text',text:'saved'});
 const next=connect(agent);next.hello('agent',undefined,{receipts:true});await turn();
 const {id}=next.frames[1],token='d'.repeat(32);
 failWrite();next.receive({kind:'receipt',id,token,status:'delivered'});await turn();
 assert.equal(next.frames.length,2);assert.ok(next.closed);
 assert.equal(peer.posts.at(-1).status,'sending');assert.equal(records.get('p:'+agent).outbox[0].id,id);
 const again=connect(agent);again.hello('agent',undefined,{receipts:true});await turn();
 assert.deepEqual(again.frames[1],io.frames[1]);
 again.receive({kind:'receipt',id,token,status:'delivered'});await turn();
 assert.deepEqual(again.frames.at(-1),{kind:'received',id:token});
 assert.equal(records.get('p:'+agent).outbox.length,0)
});

test('partial reading coalesces full-record writes, flushes on hide and never revives an unlinked room',async()=>{
 const {link,pair,records,advance,hidden}=phone(),{peer}=await pair(agent,'agent');
 const writes=[],set=records.set.bind(records);
 records.set=(k,v)=>{if(k==='p:'+agent)writes.push(v.unread);return set(k,v)};
 peer.unread=80;
 for(let count=79;count>=30;count--)link.seen(peer,count);
 await turn();assert.equal(peer.unread,30);assert.deepEqual(writes,[]);
 advance(200);await turn();assert.deepEqual(writes,[30]);
 link.seen(peer,20);hidden(true);await turn();assert.deepEqual(writes,[30,20]);
 hidden(false);link.seen(peer,12);link.seen(peer);await turn();
 advance(200);await turn();assert.deepEqual(writes,[30,20,0]);
 peer.unread=10;link.seen(peer,5);await link.unlink(peer);
 advance(200);await turn();assert.equal(records.has('p:'+agent),false)
});

test('a full timeline preserves pending messages and can receive the reply that precedes an ACK',async()=>{
 const {pair,link,connect,records}=phone(),{peer,io}=await pair(agent,'agent');
 io.close();await turn();
 // Simulate a full offline history without hundreds of storage transactions.
 peer.posts=[];peer.outbox=[];
 for(let i=0;i<249;i++){
  const id=i.toString(16).padStart(32,'0');
  peer.posts.push({id,mine:true,status:'sending',text:'pending'});
  peer.outbox.push({id,kind:'text'})
 }
 await link.send(peer,{kind:'text',text:'last'});
 await assert.rejects(link.send(peer,{kind:'text',text:'over limit'}),/storage/);
 assert.equal(peer.outbox.length,250);
 const next=connect(agent);next.hello('agent');await turn();
 assert.equal(next.frames[1].id,peer.posts[0].id);
 const id='f'.repeat(32);
 next.receive({kind:'text',id,text:'reply'});
 next.receive({kind:'receipt',id:peer.posts[0].id,status:'monitor'});await turn();
 assert.deepEqual(next.frames[2],{kind:'received',id});
 assert.equal(next.frames[3].id,peer.posts[1].id);
 assert.equal(records.get('p:'+agent).outbox.length,249)
});

test('only the chat task opens the shared Android storage and owns its outbox',async()=>{
 const app=phone(new Map(),{chatTask:()=>true});
 const {peer}=await app.pair(agent,'agent');
 await app.link.send(peer,{kind:'text',text:'pending'});
 const overlay=phone(app.records,{chatTask:()=>false});
 overlay.link.resume();overlay.handlers.online();overlay.handlers.pageshow();
 const stray=overlay.connect(agent);stray.hello('agent');await turn();
 assert.equal(overlay.link.peers.size,0);assert.deepEqual(stray.frames,[]);
 await assert.rejects(overlay.link.create('agent'),/chat task/);
 assert.equal(app.records.get('p:'+agent).outbox.length,1)
});

test('a hung dial times out, online skips backoff, and the late stream cannot replace the new one',async()=>{
 const {link,pair,endpoint,fire,handlers}=phone(),{peer,io}=await pair(agent,'agent');
 const late=socket(agent),fresh=socket(agent);
 let finish,dials=0;
 endpoint.connect=async()=>{
  if(++dials===1)return new Promise(resolve=>finish=resolve);
  fresh.hello('agent');return fresh
 };
 io.close();await turn();
 link.resume();fire(0);await turn();
 handlers.online();fire(0);assert.equal(dials,1);
 fire(15000);await turn();
 handlers.online();fire(0);await turn();
 assert.equal(dials,2);assert.ok(link.online(peer));
 finish(late);await turn();
 assert.ok(late.closed);assert.deepEqual(late.frames,[]);assert.ok(!fresh.closed)
});

test('native resume probes stale sessions and replays only on an unresponsive connection',async()=>{
 const {link,pair,advance,hidden,connect}=phone(new Map(),{chatTask:()=>true});
 const {peer,io}=await pair(agent,'agent');
 link.resume();await turn();assert.equal(io.frames.length,1);
 hidden(true);advance(31000);link.resume();hidden(false);await turn();
 assert.deepEqual(io.frames.slice(1),[{kind:'ping'}]);
 io.receive({kind:'pong'});await turn();advance(5000);await turn();
 assert.ok(link.online(peer));
 advance(26000);link.resume();await turn();
 assert.equal(io.frames.length,3);
 await link.send(peer,{kind:'text',text:'pending'});
 advance(5000);await turn();
 assert.ok(io.closed);assert.equal(link.online(peer),false);
 const fresh=connect(agent);fresh.hello('agent');await turn();
 assert.deepEqual(fresh.frames[1],io.frames.at(-1))
});

// Simulated native durable queue, independent of browser transport and storage.
function receiver(){
 const host={
  chatTask:()=>true,address:'c'.repeat(64),pins:new Set(),allowed:[],kept:[],revoked:[],reads:[],confirmed:[],queue:[],
  agentKeep(raw){const keys=JSON.parse(raw);host.kept.push(keys);for(const k of host.pins)if(!keys.includes(k))host.pins.delete(k)},
  agentAllow(key){host.allowed.push(key);host.pins.add(key);return host.address},
  agentNext(key){host.reads.push(key);return host.queue.length?JSON.stringify(host.queue[0]):''},
  agentConfirm(key,id){
   if(host.blockConfirm)return false;
   const first=host.queue[0];
   if((first?.token||first?.id)!==id)return false;
   host.confirmed.push([key,id]);host.queue.shift();return true
  },
  agentRevoke(key){host.revoked.push(key);return host.pins.delete(key)}
 };
 return host
}

test('only persisted agents on the chat task register a background endpoint, advertised only by negotiation',async()=>{
 const host=receiver(),app=phone(new Map(),host);
 const code=await app.link.create('agent');
 assert.deepEqual(host.kept,[[]]);
 const bad=app.connect(agent);bad.hello('agent','wrong',{inbox:true});await turn();
 assert.ok(bad.closed);assert.deepEqual(host.allowed,[]);
 const claim=Buffer.from(code.split('GC1-')[1],'base64url').subarray(32).toString('hex');
 const failed=app.connect(agent);app.failWrite();failed.hello('agent',claim,{inbox:true});await turn();
 assert.deepEqual(failed.frames,[]);assert.deepEqual(host.allowed,[]);
 await app.pair(provider,'gmail');
 const gmail=app.connect(provider);gmail.hello('gmail',undefined,{inbox:true});await turn();
 assert.deepEqual(gmail.frames,[{kind:'welcome',v:1}]);
 const {io}=await app.pair(agent,'agent');
 assert.deepEqual(io.frames,[{kind:'welcome',v:1}]);
 const next=app.connect(agent);next.hello('agent',undefined,{inbox:true,receipts:true});await turn();
 assert.deepEqual(next.frames,[{kind:'welcome',v:1,receipts:true,inbox:host.address}]);
 assert.deepEqual(host.allowed,[agent]);assert.ok(host.reads.every(k=>k===agent));
 const other=receiver();other.chatTask=()=>false;
 const overlay=phone(app.records,other);overlay.link.resume();await turn();
 assert.deepEqual(other.kept,[]);assert.deepEqual(other.allowed,[]);assert.deepEqual(other.reads,[]);
 const invalid=receiver();phone(new Map([['contacts','invalid']]),invalid);await turn();
 assert.deepEqual(invalid.kept,[])
});

test('delayed binding updates only the current opted-in stream and cannot restore a revoked pin',async()=>{
 const host=receiver();host.address='';
 const {link,pair,connect,fire}=phone(new Map(),host),{peer,io}=await pair(agent,'agent');
 host.address='invalid';fire(500);await turn();
 const late=connect(agent);late.hello('agent',undefined,{inbox:true});await turn();
 assert.deepEqual(late.frames,[{kind:'welcome',v:1}]);
 host.address='d'.repeat(64);fire(1000);await turn();
 assert.deepEqual(late.frames[1],{kind:'inbox',address:host.address});
 assert.equal(io.frames.length,1);assert.ok(io.closed);
 host.address='';link.resume();await turn();
 const unlink=link.unlink(peer);assert.deepEqual(host.revoked,[agent]);
 await unlink;host.address='e'.repeat(64);fire(500);link.resume();await turn();
 assert.equal(host.pins.size,0);assert.equal(late.frames.at(-1).kind,'unlink')
});

test('restoration prunes stale pins and imports text, reactions and receipts without a live stream',async()=>{
 const a=phone(),{peer,io}=await a.pair(agent,'agent');
 await a.pair(provider,'telegram');
 io.close();await turn();
 await a.link.send(peer,{kind:'text',text:'pending'});
 const [outgoing]=peer.outbox;
 const host=receiver(),id='3'.repeat(32),reaction='4'.repeat(32),token='5'.repeat(32);
 host.pins.add(provider);
 const text={kind:'text',id,text:'offline reply'};
 host.queue.push(text,text,{kind:'reaction',id:reaction,target:id,emoji:'✨'},
  {kind:'receipt',id:outgoing.id,token,status:'delivered'});
 const b=phone(a.records,host);await turn();
 assert.deepEqual(host.kept,[[agent]]);assert.deepEqual([...host.pins],[agent]);
 assert.deepEqual(host.confirmed,[id,id,reaction,token].map(key=>[agent,key]));
 const saved=a.records.get('p:'+agent);
 assert.equal(saved.posts.length,3);assert.equal(saved.unread,1);
 assert.equal(saved.posts.at(-1).reaction,'✨');assert.equal(saved.posts.at(-2).status,'delivered');
 assert.equal(saved.outbox.length,0);assert.equal(b.link.online(b.link.peers.get(agent)),false);
 host.queue.push({kind:'text',id:'6'.repeat(32),text:'on welcome'});
 const fresh=b.connect(agent);fresh.hello('agent',undefined,{inbox:true});fresh.receive(text);await turn();
 assert.deepEqual(fresh.frames,[{kind:'welcome',v:1,inbox:host.address},{kind:'received',id}]);
 assert.equal(a.records.get('p:'+agent).unread,2);assert.equal(host.queue.length,0)
});

test('native imports serialize with live packets, retry failed storage and require durable confirmation',async()=>{
 const host=receiver(),a=phone(new Map(),host),{peer,io}=await a.pair(agent,'agent');
 const text={kind:'text',id:'7'.repeat(32),text:'one copy'};
 host.queue.push(text);a.failWrite();a.link.resume();a.link.resume();await turn();
 assert.equal(peer.posts.length,1);assert.deepEqual(host.confirmed,[]);
 host.blockConfirm=true;a.fire(1000);io.receive(text);await turn();
 assert.equal(peer.posts.length,2);assert.equal(peer.unread,1);
 assert.equal(a.records.get('p:'+agent).posts.at(-1).text,text.text);
 assert.deepEqual(io.frames.at(-1),{kind:'received',id:text.id});
 assert.equal(host.queue.length,1);
 host.blockConfirm=false;a.link.resume();a.link.resume();await turn();
 assert.deepEqual(host.confirmed,[[agent,text.id]]);assert.equal(peer.unread,1);
 const reaction={kind:'reaction',id:'8'.repeat(32),target:text.id,emoji:'👍'};
 host.queue.push(reaction);a.failWrite();a.link.resume();await turn();
 assert.equal(peer.posts.at(-1).reaction,undefined);assert.equal(host.queue.length,1);
 a.fire(1000);await turn();assert.equal(peer.posts.at(-1).reaction,'👍');
 await a.link.send(peer,{kind:'text',text:'test'});
 const id=peer.outbox[0].id,token='9'.repeat(32);
 host.queue.push({kind:'receipt',id,token,status:'read'});a.failWrite();a.link.resume();await turn();
 assert.equal(peer.posts.at(-1).status,'sending');assert.equal(host.queue.length,1);
 a.fire(1000);await turn();assert.equal(peer.posts.at(-1).status,'read');
 assert.equal(peer.outbox.length,0);assert.deepEqual(host.confirmed.at(-1),[agent,token]);
 await a.link.send(peer,{kind:'text',text:'next'});await turn();
 assert.equal(io.frames.at(-1).text,'next')
});

test('background frames cannot change profile, act as providers or confirm a revoked edit',async()=>{
 const host=receiver(),a=phone(new Map(),host),{peer}=await a.pair(agent,'agent');
 const id='a'.repeat(32);
 for(const packet of [
  {kind:'profile',id,profile:{scope:'agent',name:'unexpected'}},
  {kind:'feed',id,op:'send'},{kind:'text',id:'invalid',text:'invalid'},
  {kind:'receipt',id,token:'invalid',status:'read'},{kind:'reaction',id,target:'invalid',emoji:'👍'}
 ]){
  host.queue[0]=packet;a.link.resume();await turn();
  assert.equal(host.confirmed.length,0);assert.equal(peer.name,'Synthetic')
 }
 host.queue[0]={kind:'text',id,text:'unlink race'};a.link.resume();
 await a.link.unlink(peer);a.fire(30000);await turn();
 assert.equal(host.confirmed.length,0);assert.equal(a.records.has('p:'+agent),false);
 assert.equal(host.pins.size,0)
});

test('a failed native revoke keeps the contact visible and retryable',async()=>{
 const host=receiver(),a=phone(new Map(),host),{peer}=await a.pair(agent,'agent');
 const revoke=host.agentRevoke;host.agentRevoke=()=>false;
 await assert.rejects(a.link.unlink(peer),/revoke/);
 assert.equal(a.link.peers.get(agent),peer);assert.ok(a.records.has('p:'+agent));
 host.agentRevoke=revoke;await a.link.unlink(peer);
 assert.ok(!a.link.peers.has(agent));assert.equal(host.pins.size,0)
});

test('paired voice notes persist once, after complete bytes, before acknowledgement',async()=>{
 const app=phone(),code=await app.link.create('agent');
 const claim=Buffer.from(code.split('GC1-')[1],'base64url').subarray(32).toString('hex');
 const io=app.connect(agent);io.hello('agent',claim,{voice:true});await turn();
 assert.equal(io.frames[0].voice,true);
 const bytes=Buffer.alloc(50000);bytes.write('OggS');bytes.write('OpusHead',28);
 // Synthetic header and terminal page. Include pre-skip so naive division
 // of the last granule would count an extra second.
 bytes[26]=1;bytes[27]=19;bytes.writeUInt16LE(312,38);
 const end=bytes.length-29;
 bytes.write('OggS',end);bytes[end+5]=4;bytes.writeUInt32LE(312+48000*10,end+6);
 bytes[end+26]=1;bytes[end+27]=1;
 const id='5'.repeat(32),note=(n=id)=>{
  io.receive({kind:'voiceStart',id:n,text:'Recording',size:bytes.length});
  for(let i=0;i<bytes.length;i+=49152)io.receive({kind:'voicePart',id:n,data:bytes.subarray(i,i+49152).toString('base64')})
 };
 note();await turn();assert.equal(io.frames.length,1);
 io.receive({kind:'voiceEnd',id});await turn();
 assert.deepEqual(io.frames.at(-1),{kind:'received',id});
 note();io.receive({kind:'voiceEnd',id});await turn();
 const posts=app.records.get('p:'+agent).posts.filter(r=>r.id===id);
 assert.equal(posts.length,1);assert.equal(posts[0].text,'Recording');
 assert.equal(posts[0].voice,true);assert.equal(posts[0].seconds,10);
 assert.deepEqual(Buffer.from(await posts[0].audio.arrayBuffer()),bytes);
 const peer=app.link.peers.get(agent);
 await assert.rejects(app.link.send(peer,{kind:'text',text:'x',replyTo:'9'.repeat(32)}),/quote/);
 await app.link.send(peer,{kind:'text',text:'A reply',replyTo:id});await turn();
 assert.equal(io.frames.at(-1).replyTo,id);
 assert.equal(peer.posts.at(-1).replyTitle,'Recording');
 assert.equal(peer.posts.at(-1).replySeconds,10);
 const textId=peer.posts.at(-1).id;
 io.receive({kind:'receipt',id:textId,status:'stored'});await turn();
 await app.link.send(peer,{kind:'text',text:'Another',replyTo:textId});await turn();
 assert.equal(io.frames.at(-1).text,'↪ A reply\nAnother');
 assert.equal(io.frames.at(-1).replyTo,textId);
 assert.equal(peer.posts.at(-1).text,'Another');
 io.receive({kind:'receipt',id:peer.posts.at(-1).id,status:'stored'});await turn();
 const recording=Object.assign(new Blob(['x'],{type:'audio/webm'}),{name:'voice.webm'});
 const upload=app.link.send(peer,{voice:true,replyTo:id},recording);
 await turn();const begin=io.frames.at(-1);
 assert.equal(begin.kind,'begin');assert.equal(begin.replyTo,id);
 io.receive({kind:'ready',id:begin.id});await upload;
 io.receive({kind:'receipt',id:begin.id,status:'stored'});await turn();
 assert.equal(await app.records.get('p:'+agent).posts.at(-1).audio.text(),'x');
 assert.equal(peer.posts.at(-1).voice,true);
 const next='6'.repeat(32);
 note(next);await turn();app.failWrite();io.receive({kind:'voiceEnd',id:next});await turn();
 assert(!io.frames.some(m=>m.id===next));assert(!app.records.get('p:'+agent).posts.some(m=>m.id===next))
});

test('paired voice uses one persisted Blob and one ID across offline send, interrupted upload and lost ACK',async()=>{
 const original=phone(),{io,peer}=await original.pair(agent,'agent');
 const payload=Buffer.alloc(49152+27,0x42);
 const audio=Object.assign(new Blob([payload],{type:'audio/webm'}),{name:'Voice.webm'});
 io.close();await turn();
 const replyTo=peer.posts[0].id;
 await original.link.send(peer,{voice:true,seconds:5,replyTo},audio);
 const key='p:'+agent,stored=original.records.get(key),row=stored.posts.at(-1);
 const id=row.id;
 assert.equal(row.seconds,5);assert.equal(row.status,'sending');
 assert.equal(row.audio.size,payload.length);
 assert.deepEqual(stored.outbox,[{kind:'voice',id}]);
 assert.deepEqual(io.frames.map(f=>f.kind),['welcome']);
 const app=phone(original.records);await turn();
 function resume(){
  const session=app.connect(agent);session.hello('agent',undefined,{voice:true});return session
 }
 const offer={kind:'begin',id,name:'Voice.webm',size:payload.length,voice:true,replyTo};
 const first=resume();await turn();assert.deepEqual(first.frames.at(-1),offer);
 first.close();await turn();
 const second=resume();await turn();assert.deepEqual(second.frames.at(-1),offer);
 second.receive({kind:'ready',id});
 for(let n=0;n<30&&second.frames.at(-1).kind!=='finish';n++)await turn();
 assert.deepEqual(second.frames.map(f=>f.kind),['welcome','begin','part','part','finish']);
 const parts=second.frames.filter(f=>f.kind==='part').map(f=>Buffer.from(f.data,'base64'));
 assert.equal(parts[0].length,49152);
 assert.deepEqual(Buffer.concat(parts),payload);
 second.close();await turn();
 const last=resume();await turn();assert.deepEqual(last.frames.at(-1),offer);
 last.receive({kind:'receipt',id,status:'stored'});await turn();
 last.receive({kind:'receipt',id,status:'delivered'});await turn();
 assert.deepEqual(last.frames.map(f=>f.kind),['welcome','begin']);
 const committed=app.records.get(key);
 assert.equal(committed.outbox.length,0);
 assert.equal(committed.posts.filter(p=>p.id===id).length,1);
 assert.equal(committed.posts.at(-1).status,'delivered');
 assert.equal(committed.posts.at(-1).audio.size,payload.length);
 last.close();await turn();
 const after=resume();await turn();assert.deepEqual(after.frames.map(f=>f.kind),['welcome'])
});

test('paired recording rollback, no-space retry and unlink keep only the explicitly approved event',async()=>{
 const app=phone(),{io,peer}=await app.pair(agent,'agent');
 const audio=Object.assign(new Blob(['voice'],{type:'audio/webm'}),{name:'Voice.webm'});
 app.failWrite();
 await assert.rejects(app.link.send(peer,{voice:true},audio),/storage/);
 assert.equal(peer.outbox.length,0);assert.equal(peer.posts.length,1);
 assert.deepEqual(io.frames.map(f=>f.kind),['welcome']);
 await app.link.send(peer,{voice:true},audio);await turn();
 const row=peer.posts.at(-1),id=row.id;
 io.receive({kind:'receipt',id,status:'no-space'});await turn();
 assert.equal(row.status,'no-space');assert.equal(peer.outbox.length,0);
 await Promise.all([app.link.retryVoice(peer,row),app.link.retryVoice(peer,row)]);await turn();
 assert.equal(row.status,'sending');assert.equal(peer.outbox.length,1);
 assert.deepEqual(io.frames.map(f=>f.kind),['welcome','begin','begin']);
 assert.equal(io.frames.at(-1).id,id);
 await app.link.unlink(peer);await turn();
 assert(!app.records.has('p:'+agent));
 await assert.rejects(app.link.retryVoice(peer,row),/revoked/);
 assert(!io.frames.some(f=>f.kind==='part'))
});

test('an unreadable local recording cannot put a peer in a reconnect loop',async()=>{
 const app=phone(),{io,peer}=await app.pair(agent,'agent');
 const audio=Object.assign(new Blob(['voice'],{type:'audio/webm'}),{name:'Voice.webm',slice(){throw Error('removed')}});
 await app.link.send(peer,{voice:true},audio);await turn();
 const id=peer.posts.at(-1).id;
 io.receive({kind:'ready',id});await turn();
 assert.equal(peer.posts.at(-1).status,'unknown');
 assert.equal(peer.outbox.length,0);
 await app.link.send(peer,{kind:'text',text:'Next message'});
 const next=app.connect(agent);next.hello('agent');await turn();
 assert.deepEqual(next.frames.map(m=>m.kind),['welcome','text'])
});

test('a large offline recording stays queued and a second cannot evict it or block text',async()=>{
 const app=phone(),{io,peer}=await app.pair(agent,'agent');
 io.close();await turn();
 // Use a small stand-in for a recording larger than the pending budget.
 const file=Object.assign(new Blob(['voice'],{type:'audio/webm'}),{name:'Voice.webm'});
 Object.defineProperty(file,'size',{value:25*1024*1024});
 await app.link.send(peer,{voice:true},file);
 const first=peer.posts.at(-1);
 await assert.rejects(app.link.send(peer,{voice:true},file),/voice-queue-full/);
 await app.link.send(peer,{kind:'text',text:'next'});
 assert.equal(peer.outbox.length,2);assert.equal(peer.outbox[0].id,first.id);
 assert.equal(peer.posts.at(-2),first)
});

test('plain helper photo keeps a preview and bounded retries do not block later text',async()=>{
 const app=phone(),{peer,io}=await app.pair(agent,'agent');
 const file=new Blob(['image body'],{type:'image/jpeg'});file.name='picture.jpg';
 io.onWrite=frame=>{if(frame.kind==='begin')io.receive({kind:'ready',id:frame.id})};
 await app.link.send(peer,{},file);await turn();
 const photo=peer.posts.at(-1);
 assert.equal(await app.records.get('p:'+agent).posts.at(-1).attachment.text(),'image body');
 assert.equal(app.link.transfer(photo),100);
 await app.link.send(peer,{kind:'text',text:'Next message'});
 app.fire(30000);await turn();app.fire(30000);await turn();
 assert.equal(photo.status,'unknown');
 assert.equal(io.frames.at(-1).text,'Next message');
 io.receive({kind:'receipt',id:peer.posts.at(-1).id,status:'delivered'});await turn();
 await app.link.retryVoice(peer,photo);await turn();
 const starts=io.frames.filter(f=>f.kind==='begin');
 assert.deepEqual(starts.map(f=>f.id),[photo.id,photo.id,photo.id]);
 io.receive({kind:'receipt',id:photo.id,status:'delivered'});await turn();
 assert.equal(photo.status,'delivered');assert.equal(peer.outbox.length,0)
});

test('binary media frames are bounded and tied to the matching message',async()=>{
 const api=vm.runInNewContext(source+'\nGenieAgentFiles',{TextEncoder,TextDecoder,Uint8Array,btoa,atob,Blob})
 const id='a'.repeat(32),part=Uint8Array.of(0,9,255)
 const file=api.begin({name:'test.bin',size:3,id})
 const frame=api.pack(id,part)
 assert.equal(frame.length,part.length+33)
 assert.throws(()=>api.unpack(frame.subarray(0,33)))
 assert.throws(()=>api.unpack(new Uint8Array(api.chunk+34)))
 assert.throws(()=>api.unpack(new Uint8Array(34)))
 assert.throws(()=>api.append(file,api.unpack(api.pack('b'.repeat(32),part))))
 assert.throws(()=>api.append(file,api.unpack(api.pack(id,part.slice(1)))))
 api.append(file,api.unpack(frame))
 assert.throws(()=>api.append(file,api.unpack(frame)))
 assert.deepEqual(new Uint8Array(await api.finish(file,{id}).arrayBuffer()),part)
})
