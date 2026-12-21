// Run the real service worker source with tiny deterministic public files.
// Exercise interleavings that are difficult to force in a browser, including
// waiting updates, an unresponsive Cache API, and an interrupted repair.
const assert=require('node:assert/strict');
const {createHash,webcrypto}=require('node:crypto');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const source=readFileSync(__dirname+'/../src/iphone/sw.js','utf8');
const digest=str=>createHash('sha256').update(str).digest('hex');
const file=text=>({bytes:new TextEncoder().encode(text).buffer,type:'text/plain'});

function stores(fallback,prefix){
 const cachesByName=new Map(),files=new Map();
 const data=name=>{
  if(!cachesByName.has(name))cachesByName.set(name,new Map());
  return cachesByName.get(name)
 };
 const response=entry=>entry?new Response(entry.bytes,{headers:{'Content-Type':entry.type}}):undefined;
 const caches={
  keys:async()=>[...cachesByName.keys()],delete:async name=>cachesByName.delete(name),
  match:async(url,{cacheName})=>response(cachesByName.get(cacheName)?.get(url)),
  async open(name){
   if(fallback)throw Error('Cache API unavailable');
   const map=data(name);
   return {
    put:async(url,r)=>map.set(url,{bytes:await r.arrayBuffer(),type:r.headers.get('Content-Type')}),
    match:async url=>response(map.get(url)),delete:async url=>map.delete(url)
   }
  }
 };
 const keys=()=>[...files.keys()].map(k=>JSON.parse(k));
 const store={
  getAllKeys:()=>({result:keys()}),
  get:key=>({result:files.get(JSON.stringify(key))}),
  put:(value,key)=>files.set(JSON.stringify(key),value),
  delete:key=>files.delete(JSON.stringify(key)),
  openKeyCursor(){
   const request={},list=keys();
   const next=()=>{
    request.result=list.length?{key:list.shift(),continue:next}:null;
    request.onsuccess()
   };
   queueMicrotask(next);return request
  }
 };
 const indexedDB={open(name){
  assert.equal(name,prefix+'offline-shell');
  const request={result:{close(){},transaction(){
   const tx={objectStore:()=>store};
   setImmediate(()=>tx.oncomplete());
   return tx
  }}};
  queueMicrotask(()=>request.onsuccess());return request
 }};
 return {caches,indexedDB,
  fallback:(name,url,text)=>store.put(file(text),[name,url]),
  write:(name,url,text)=>fallback?store.put(file(text),[name,url]):data(name).set(url,file(text)),
  drop:(name,url)=>fallback?store.delete([name,url]):data(name).delete(url),
  names:()=>[...new Set([...cachesByName.keys(),...keys().map(([name])=>name)])]
 }
}

async function exercise(root,fallback){
 const site='https://genie.invalid/',scope=site+(root?'':'iphone/');
 const prefix=root?'genie-root-':'genie-iphone-',entry=root?site:scope+'app.html';
 const here=path=>new URL(path,scope).href;
 const index=root?'index.html':'app.html',css=root?'iphone/app.css':'app.css';
 const wa=root?'iphone/wa/worker.js':'wa/worker.js',tg=root?'iphone/telegram.js':'telegram.js';
 const untouched=root?'iphone/wa/sqlite3.wasm':'wa/sqlite3.wasm';
 const storage=stores(fallback,prefix),requests=[],server=new Map();
 const sourceWindow={type:'window',id:'current',url:entry+'?launch=1#inbox'};
 let windows=[sourceWindow],skips=0;
 function release(version,module='stable',sqlite='sqlite'){
  const build=digest(String(version)).slice(0,20);
  const manifest=entries=>JSON.stringify(Object.fromEntries(Object.entries(entries).map(([k,v])=>[k,digest(v)])));
  const shell={[index]:'app-'+version,[css]:'style'};
  const optional={[wa]:module,[tg]:'telegram',[untouched]:sqlite};
  const setup=()=>{
   server.clear();
   for(const [path,text] of Object.entries({...shell,...optional}))server.set(here(path),text)
  };
  const worker=source.replace('genie-iphone-',prefix).replace('/*VERSION*/',build)
   .replace('/*WEB_PAGE*/',build).replace('/*WEB_RELEASE*/0',String(version))
   .replace('/*FILES*/{}',manifest(shell)).replace('/*WA*/{}',manifest(optional))
   .replaceAll("here('app.html')",root?"here('./')":"here('app.html')");
  const handlers={};
  const self={registration:{scope},navigator:{onLine:true},
   addEventListener:(type,handler)=>{handlers[type]=handler},
   clients:{claim:async()=>{},matchAll:async()=>windows},skipWaiting:async()=>{skips++}};
  const fetch=async(url,{credentials,cache,redirect,referrerPolicy})=>{
   assert.equal(referrerPolicy,'no-referrer');
   assert.equal(credentials,'omit');assert.equal(cache,'no-store');assert.equal(redirect,'error');
   requests.push(url);
   return server.has(url)?new Response(server.get(url)):new Response('',{status:503})
  };
  vm.runInNewContext(worker,{self,caches:storage.caches,indexedDB:storage.indexedDB,
   URL,Response,fetch,crypto:webcrypto,setTimeout});
  async function emit(type,event={}){
   let job;handlers[type]({...event,waitUntil:task=>{job=task}});
   await job
  }
  async function ask(op,build,client=sourceWindow){
   let reply;
   await emit('message',{source:client,data:{op,build},ports:[{postMessage:data=>{reply={...data}}}]});
   return reply
  }
  function request(url,method='GET'){
   let job;handlers.fetch({request:{url,method,headers:new Headers()},respondWith:task=>{job=task}});
   return job
  }
  return {setup,emit,ask,request,build:prefix+build,read:async url=>(await request(url)).text()}
 }
 const first=release(1),second=release(2);
 const other=(root?'genie-iphone-':'genie-root-')+'f'.repeat(20);
 storage.write(other,here(index),'separate app');storage.write(prefix+'non-shell',here(css),'private');
 first.setup();await first.emit('install');await first.emit('activate');
 assert.equal(requests.length,2);
 assert.equal(await first.read(entry),'app-1');
 assert.deepEqual(await first.ask('webVersion'),{build:first.build,release:1,page:first.build.slice(-20)});
 for(const url of [entry+'?invitation=private',site+'private','https://other.invalid/app.html']){
  assert.equal(first.request(url),undefined)
 }
 assert.equal(first.request(entry,'POST'),undefined);
 assert.equal(await first.ask('repairWebShell',undefined,{...sourceWindow,url:site+'demo/'}),undefined);

 // Failed installation must not evict the active install or another scope.
 second.setup();server.set(here(index),'stale');
 await assert.rejects(second.emit('install'),/Incomplete/);
 assert(!storage.names().includes(second.build));assert.equal(await first.read(entry),'app-1');
 const bypass=here(index)+'?genie_asset='+digest('app-2');
 assert.equal(requests.at(-1),bypass);
 server.set(bypass,'app-2');await second.emit('install');
 assert.equal(skips,0);
 // This asset is loaded by the active client after the new worker is waiting.
 // Simultaneous tabs need independent bodies but just one public download.
 server.set(here(wa),'wrong bytes');
 requests.length=0;
 const broken=await Promise.allSettled([first.read(here(wa)),first.read(here(wa))]);
 assert(broken.every(result=>result.status==='rejected'&&result.reason.mismatch));
 assert.deepEqual(requests,[here(wa),here(wa)+'?genie_asset='+digest('stable')]);
 server.set(here(wa),'stable');
 requests.length=0;
 assert.deepEqual(await Promise.all([first.read(here(wa)),first.read(here(wa))]),['stable','stable']);
 assert.deepEqual(requests,[here(wa)]);
 // This one simulates an older public release, which had per-build assets.
 storage.write(first.build,here(tg),'telegram');
 windows.push({...sourceWindow,id:'other',url:entry+'#other'});
 assert.deepEqual(await second.ask('applyWebUpdate',second.build),{busy:true});
 windows.pop();assert.equal(skips,0);
 server.clear();requests.length=0;
 assert.deepEqual(await second.ask('applyWebUpdate',second.build),{ok:true});assert.equal(skips,1);
 await second.emit('activate');
 assert.equal(await second.read(entry),'app-2');
 assert.equal(await second.read(here(wa)),'stable');assert.equal(await second.read(here(tg)),'telegram');
 assert.equal(requests.length,0);assert(!storage.names().includes(first.build));
 assert(storage.names().includes(other));assert(storage.names().includes(prefix+'non-shell'));

 // A new script URL with an identical build must never erase existing files.
 storage.drop(second.build,here(css));
 await assert.rejects(second.emit('install'),/Missing/);
 assert.equal(await second.read(entry),'app-2');
 assert.deepEqual(await second.ask('repairWebShell'),{ok:false});
 assert.equal(await second.read(entry),'app-2');
 const module=storage.names().find(name=>name.endsWith(digest('stable')));
 assert(module);storage.write(module,here(wa),'damaged');
 storage.fallback(module,here(wa),'stale fallback');
 second.setup();requests.length=0;
 assert.deepEqual(await second.ask('repairWebShell','wrong'),{ok:false});
 assert.equal(requests.length,0);
 const results=await Promise.all([second.ask('repairWebShell'),second.ask('repairWebShell',second.build)]);
 assert.deepEqual(results,[{ok:true},{ok:true}]);
 assert.deepEqual(requests.sort(),[here(css),here(wa)].sort());
 assert.equal(await second.read(here(wa)),'stable');
 if(!fallback){
  storage.drop(module,here(wa));
  assert.equal(await second.read(here(wa)),'stable','stale backup must not undo repair')
 }
 const third=release(3,'updated');
 third.setup();requests.length=0;
 await third.emit('install');assert.equal(await second.read(here(wa)),'stable');
 await third.emit('activate');server.clear();
 assert.equal(await third.read(here(wa)),'updated');
 assert(!storage.names().includes(module));
 assert.deepEqual(requests.sort(),[here(index),here(wa)].sort());
 // The first request for a module can occur after installation even
 // when the next release changes that module. Don't switch on failed preflight.
 const fourth=release(4,'updated','sqlite-4');
 fourth.setup();await fourth.emit('install');
 third.setup();assert.equal(await third.read(here(untouched)),'sqlite');
 server.clear();requests.length=0;
 assert.deepEqual(await fourth.ask('applyWebUpdate',fourth.build),{ok:false});
 assert.equal(await third.read(here(untouched)),'sqlite');
 assert.equal(skips,1);
 fourth.setup();
 assert.deepEqual(await fourth.ask('applyWebUpdate',fourth.build),{ok:true});assert.equal(skips,2);
 server.clear();await fourth.emit('activate');
 assert.equal(await fourth.read(here(untouched)),'sqlite-4');
 assert.deepEqual(requests,[here(untouched),here(untouched)]);
 // The offer may sit for days. Losing even one required file after
 // installation must not replace a healthy offline app with a blank page.
 const fifth=release(5,'updated','sqlite-4');
 fifth.setup();await fifth.emit('install');
 storage.drop(fifth.build,here(css));
 storage.write(fifth.build,here(index),'corrupt');
 server.clear();requests.length=0;
 assert.deepEqual(await fifth.ask('applyWebUpdate',fifth.build),{ok:false});
 assert.equal(skips,2);
 assert.equal(await fourth.read(entry),'app-4');
 assert.equal(await fourth.read(here(css)),'style');
 // Reuse the verified local stylesheet and redownload only the new page.
 assert.deepEqual(requests,[here(index)]);
 fifth.setup();requests.length=0;
 assert.deepEqual(await fifth.ask('applyWebUpdate',fifth.build),{ok:true});
 assert.deepEqual(requests,[here(index)]);
 server.clear();await fifth.emit('activate');
 assert.equal(await fifth.read(entry),'app-5');
 assert.equal(await fifth.read(here(css)),'style');
 console.log(root?'Root':'Legacy',fallback?'IndexedDB':'CacheStorage','overlap, late downloads, repair, rollback and update scope passed')
}
(async()=>{
 for(const root of [true,false])for(const fallback of [false,true])await exercise(root,fallback)
})().catch(error=>{console.error(error);process.exitCode=1})
