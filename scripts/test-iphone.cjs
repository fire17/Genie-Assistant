// The built PWA, a loopback static origin, a disposable browser profile.
// No real agent, Apple device, permission dialog or push delivery.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {webkit,chromium}=require('playwright-core'),vm=require('node:vm');
const docs=path.join(__dirname,'../docs'),get=name=>fs.readFileSync(path.join(docs,'iphone',name),'utf8');
// Direct messaging, My connections and agent chats each bind their own endpoint.
for(const [file,prefix] of [['app.html','./'],['../index.html','./iphone/']]){
 const page=get(file);
 const loads=page.split("import('"+prefix+"irohman_web.js')").length-1;
 assert.equal(loads,3,file);
 for(const marker of ['genie/private-text/1','genie/directory/1','function loadChatTransport()']){
  assert.equal(page.split(marker).length-1,1,file+' '+marker)
 }
}
const manifest=JSON.parse(get('app.webmanifest'));
assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'./app.html');assert.equal(manifest.scope,'./');
for(const icon of manifest.icons){
 const bytes=fs.readFileSync(path.join(docs,'iphone',icon.src));
 assert.equal(bytes.readUInt32BE(16)+'x'+bytes.readUInt32BE(20),icon.sizes)
}
let telegramRequests=0,workerRequests=0;
const server=require('node:http').createServer((req,res)=>{
 const url=new URL(req.url,'http://example.org');
 // Simulate an interrupted first download and an outdated CDN asset.
 if(url.pathname==='/iphone/wa/worker.js'&&++workerRequests===1){res.writeHead(503);res.end();return}
 if(url.pathname==='/iphone/telegram.js'&&++telegramRequests===1){res.end('incomplete');return}
 let f=path.resolve(docs,'.'+url.pathname);
 if(f===docs||f===path.join(docs,'demo'))f+='/index.html';
 if(!f.startsWith(docs+path.sep)){res.writeHead(403);return res.end()}
 if(f.endsWith('/iphone'))f+='/index.html';
 if(!fs.statSync(f,{throwIfNoEntry:false})?.isFile()){res.writeHead(404);return res.end()}
 res.setHeader('Content-Type',({'.html':'text/html; charset=UTF-8','.css':'text/css','.js':'text/javascript','.png':'image/png','.wasm':'application/wasm','.webmanifest':'application/manifest+json'})[path.extname(f)]||'text/plain');
 fs.createReadStream(f).pipe(res)
});
async function lifecycle(){
 const listeners={},notices=[],opened=[],target='https://example.org/iphone/';
 const fake={navigator:{language:'he-IL'},addEventListener:(k,v)=>listeners[k]=v,
  registration:{scope:target,showNotification:(...p)=>{notices.push(p);return Promise.resolve()}},
  clients:{matchAll:async()=>[],openWindow:async u=>opened.push(u)}};
 vm.runInNewContext(get('sw.js'),{self:fake,URL});
 let work;
 const event={waitUntil(task){work=task},data:{json:()=>({title:'secret',body:'private',url:'https://example.net'})}};
 listeners.push(event);await work;
 assert.equal(notices[0][0],'Genie');assert.equal(notices[0][1].lang,'he');
 assert(!JSON.stringify(notices).match(/secret|private|example.net/));
 listeners.notificationclick({...event,notification:{close(){}}});await work;
 assert.deepEqual(opened,[target+'app.html']);
 for(const [url,method] of [['./agent.txt','GET'],['./app.html?invitation=fake','GET'],['./app.html','POST'],['https://example.net/','GET']]){
  listeners.fetch({request:{method,url:new URL(url,target).href,headers:new Headers()},respondWith(){assert.fail('non-shell fetch intercepted')}})
 }
}
async function push(){
 const handlers={},store=new Map(),session=[],agentKey='B'+('A'.repeat(86)),messages=[],controller={};
 let sub=null,requests=0;
 const pm={getSubscription:async()=>sub,subscribe:async options=>{
  sub={options,unsubscribe:async()=>{sub=null;return true},toJSON:()=>({endpoint:'synthetic'})};return sub
 }};
 let show=true;
 const api={crypto:require('node:crypto').webcrypto,document:{documentElement:{lang:'en'},addEventListener:(n,f)=>handlers[n]=f},Event,
  window:{PushManager:{},genieMessagePreviews:{allowed:async()=>show,enabled:()=>show},dispatchEvent(){}},isSecureContext:true,
  navigator:{serviceWorker:{controller,addEventListener:(n,f)=>messages.push(f),ready:Promise.resolve({pushManager:pm})}},
  localStorage:{setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k),removeItem:k=>store.delete(k)},atob,setTimeout,clearTimeout};
 api.Notification=api.window.Notification={permission:'default',requestPermission:async()=>{requests++;return api.Notification.permission='granted'}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/iphone/push.js'),'utf8'),api);
 const push=api.window.geniePush,peer={scope:'agent',key:'one',name:'Guide'};
 const conn={write:async m=>{
  session.push(m);
  if(m.id)queueMicrotask(()=>push.frame(peer,conn,{kind:'webPushResult',id:m.id,ok:true}))
 }};
 assert.equal(await push.status(),'pair');
 push.frame({...peer,scope:'gmail'},conn,{kind:'webPushKey',key:agentKey});
 assert.equal(await push.status(),'pair');
 push.frame(peer,conn,{kind:'webPushKey',key:agentKey});
 assert.equal(await push.status(),'off');assert.equal(requests,0);
 handlers.visibilitychange();assert.equal(session.length,0);
 const enabled=push.enable();assert.equal(requests,1);await enabled;
 assert.equal(await push.status(),'enabled');
 assert(!JSON.stringify([...store.values()]).includes('synthetic'));
 await push.test();assert.deepEqual(session.map(m=>m.op),['subscribe','visibility','test']);
 // Only a trusted, content-free wake can consume a recent, committed local
 // unread for the selected sender. Never copy it into the relay session.
 const registration={scope:'https://example.org/iphone/',showNotification(title,options){this.last={title,...options}}};
 const view={url:registration.scope+'app.html',visibilityState:'hidden',postMessage(data,ports){
  for(const fn of messages)fn({isTrusted:true,data,ports,source:controller})
 }};
 let windows=[view];
 const events={},worker={registration,navigator:{language:'en'},clients:{matchAll:async()=>windows},
  addEventListener:(n,f)=>events[n]=f};
 vm.runInNewContext(get('sw.js')+'\ngenieWaReceipt=()=>privacyChoice()',{
  self:worker,privacyChoice:()=>show,MessageChannel,URL,setTimeout,clearTimeout
 });
 async function wake(){
  let task;
  events.push({isTrusted:true,data:{json:()=>({type:'new',title:'untrusted',body:'do not display'})},waitUntil(p){task=p}});
  await task;
  assert(!JSON.stringify(registration.last).includes('untrusted'));
  return registration.last
 }
 api.document.hidden=true;
 peer.unread=1;peer.posts=[{id:'fixture',at:Date.now(),text:'Recent local reply'}];
 const offer=()=>push.agentUnread(peer,peer.posts[0]);
 offer();const rich=await wake();
 assert.equal(rich.title,'Guide');assert.equal(rich.body,'Recent local reply');
 assert.equal((await wake()).title,'Genie','a wake cannot replay the same preview');
 offer();show=false;assert.equal((await wake()).title,'Genie');
 show=true;peer.unread=0;assert.equal((await wake()).title,'Genie');
 peer.unread=1;windows=[];assert.equal((await wake()).title,'Genie');
 windows=[view];peer.posts[0].at=Date.now()-15000;assert.equal((await wake()).title,'Genie');
 assert(!JSON.stringify([session,[...store]]).includes('Recent local reply'));
 push.disconnect(peer,conn);assert.equal(await push.status(),'offline');
 await push.disable();assert.equal(sub,null);assert.equal(await push.status(),'pair')
}
async function browserTest(root=false){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port+(root?'/':'/iphone/');
 const start=root?'./':manifest.start_url;
 const engine=process.env.WEBKIT?webkit:chromium;
 const persistent=root&&engine===webkit;
 const b=persistent?await webkit.launchPersistentContext(''):await engine.launch(engine===webkit?{}:{channel:'chrome'});
 try{
  const c=persistent?b:await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'en-US',
   userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'});
  const errors=[];c.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  if(persistent)await c.addInitScript(()=>Object.defineProperty(navigator,'userAgent',{value:'iPhone Version/18.0 Safari/604.1'}));
  const p=await c.newPage();p.setDefaultTimeout(12000);
  await p.goto(url);await p.locator('#genie-install').waitFor();
  assert.equal(await p.locator('#stage:visible').count(),0);
  await p.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
  await p.goto(url+start);
  if(root)assert.equal(p.url(),url);
  await p.locator('.webWelcomeSkip').click();
  await p.locator('.iphoneWelcome').waitFor();
  await p.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  const cached=await p.evaluate(async()=>{
   const keys=await caches.keys();
   const prefix=location.pathname==='/'?'genie-root-':'genie-iphone-';
   const name=keys.find(k=>k.startsWith(prefix));
   const paths=(await (await caches.open(name)).keys()).map(r=>new URL(r.url).pathname);
   const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open(prefix+'offline-shell');
    req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result)
   });
   const entries=await new Promise((resolve,reject)=>{
    const req=db.transaction('files').objectStore('files').getAllKeys();
    req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result)
   });
   db.close();
   for(const [version,url] of entries)if(name===version)paths.push(new URL(url).pathname);
   return paths
  });
  for(const f of ['app.css','irohman_web.js'])assert(cached.includes('/iphone/'+f),f);
  assert(!cached.some(url=>url.includes('/wa/')),'Companion should be lazy');
  for(const f of root?['/index.html','/app.webmanifest']:['/iphone/index.html','/iphone/app.html','/iphone/app.webmanifest'])assert(cached.includes(f),f);
  assert.equal(telegramRequests+workerRequests,0,'optional modules must wait for first use');
  if(root){
   const data=await p.evaluate(async()=>await (await fetch('./app.webmanifest')).json());
   assert.equal(data.start_url,'./');assert.equal(data.scope,'./');
   const runtime=await p.evaluate(async()=>await (await fetch('/iphone/wa/worker.js')).text());
   assert.equal(runtime,get('wa/worker.js'));
   assert.equal(workerRequests,2);
   const size=await p.evaluate(async()=>(await (await fetch('/iphone/telegram.js')).arrayBuffer()).byteLength);
   assert.equal(size,Buffer.byteLength(get('telegram.js')));
   assert.equal(telegramRequests,2)
  }
  assert(cached.includes('/device/irohman_web_bg.wasm'));
  // Take the entire server down, then launch a new standalone window.
  server.close();server.closeAllConnections();
  await p.close();
  const again=await c.newPage();
  await again.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
  await again.goto(url+start,{timeout:12000});
  await again.locator('.iphoneWelcome').waitFor({timeout:9000});
  if(root)assert(await again.evaluate(async()=> (await fetch('/iphone/wa/worker.js')).ok&&(await fetch('/iphone/telegram.js')).ok));
  assert(await again.evaluate(async()=>{const mod=await import('/iphone/irohman_web.js');await mod.default();return !!mod.IrohLink}));
  assert.deepEqual(errors,[]);
  console.log('Install gate, scoped shell, offline restart and offline transport module passed',engine.name())
 }finally{await b.close()}
}
(async()=>{await lifecycle();await push();await browserTest();await browserTest(true)})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{if(server.listening)server.close()});
