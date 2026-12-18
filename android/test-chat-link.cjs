// Offline browser-side protocol checks. All identities, frames and storage live in memory.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const source=fs.readFileSync(require.resolve('../src/chat/peer-link.js'),'utf8')
 .replace('await import(', 'await mockImport(');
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
  hello(scope,claim){
   this.receive({kind:'hello',v:1,id:'1'.repeat(32),profile:{scope,name:'Synthetic'},claim})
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
function phone(){
 const records=new Map(),incoming=queue();
 const db={transaction(){
  const tx={objectStore:()=>({
   get:key=>({result:structuredClone(records.get(key))}),
   put:(value,key)=>records.set(key,structuredClone(value)),
   delete:key=>records.delete(key)
  })};
  queueMicrotask(()=>tx.oncomplete());return tx
 }};
 const endpoint={nodeId:()=>'e'.repeat(64),accept:()=>incoming.take(),close:()=>incoming.push(null)};
 const create=vm.runInNewContext(source+'\ncreateChatLink',{
  TextEncoder,TextDecoder,btoa,crypto:webcrypto,
  mockImport:async()=>({default:async()=>{},IrohLink:{bind:async()=>endpoint}}),
  indexedDB:{open(){const r={result:db};queueMicrotask(()=>r.onsuccess());return r}},
  localStorage:{getItem(){},setItem(){},removeItem(){}},location:{hostname:'appassets.androidplatform.net'},
  document:{addEventListener(){}},MutationObserver:class{observe(){}},stage:{},
  // Timers never advance. A reply must settle in the current event loop turn.
  setTimeout(){},clearTimeout(){}
 });
 const link=create({changed(){},reading:()=>false,failed:()=>assert.fail('storage failure')});
 function connect(key){const io=socket(key);incoming.push(io);return io}
 async function pair(key,scope){
  const code=await link.create(scope);
  const claim=Buffer.from(code.split('GC1-')[1],'base64url').subarray(32).toString('hex');
  const io=connect(key);io.hello(scope,claim);await turn();
  assert.deepEqual(io.frames,[{kind:'welcome',v:1}]);
  const peer=link.peers.get(key);assert.ok(link.online(peer));
  return {io,peer}
 }
 return {link,records,connect,pair,rejectHandshake:()=>incoming.push(Promise.reject(Error('lost stream')))}
}

test('a failed incoming handshake does not close an established room or stop the listener',async()=>{
 const {link,pair,rejectHandshake}=phone(),{peer}=await pair(agent,'agent');
 rejectHandshake();await turn();assert.equal(link.online(peer),true);
 const other=await pair(provider,'gmail');
 assert.equal(link.online(other.peer),true);
 assert.equal(link.online(peer),true)
});

test('disconnect marks only unacknowledged posts unknown, including in storage',async()=>{
 const {link,pair,records,connect}=phone(),{peer,io}=await pair(agent,'agent');
 await link.send(peer,{kind:'text',text:'one'});
 io.receive({kind:'receipt',id:io.frames.at(-1).id,status:'accepted'});await turn();
 await link.send(peer,{kind:'text',text:'two'});
 assert.equal(peer.posts.at(-1).status,'sending');
 io.close();await turn();
 assert.equal(link.online(peer),false);
 for(const p of [peer,records.get('p:'+agent)]){
  assert.equal(p.posts.at(-2).status,'accepted');
  assert.equal(p.posts.at(-1).status,'unknown')
 }
 const next=connect(agent);next.hello('agent');await turn();
 assert.ok(link.online(peer));
 assert.deepEqual(next.frames,[{kind:'welcome',v:1}],'no automatic resend')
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

test('unlink during an outstanding file offer leaves no saved peer',async()=>{
 const {link,pair,records}=phone(),{peer,io}=await pair(agent,'agent');
 const interrupted=assert.rejects(link.send(peer,{}, {name:'sample.txt',size:12}),/offline|revoked/);
 await turn();assert.equal(io.frames.at(-1).kind,'begin');
 await link.unlink(peer);await interrupted;await turn();
 assert.equal(records.has('p:'+agent),false)
});
