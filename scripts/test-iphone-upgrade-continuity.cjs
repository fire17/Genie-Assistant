// Upgrade two generations of an installed, cache-first PWA at both entry
// points. Only the previous shell is simulated. The destination runs the
// generated app, its service worker, and the actual WhatsApp OPFS database.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {createServer}=require('node:http');
const {readFileSync,createReadStream,statSync}=require('node:fs');
const path=require('node:path');
const {chromium,webkit}=require('playwright-core');
const docs=path.resolve(__dirname,'../docs');
const read=name=>readFileSync(path.join(docs,name),'utf8');
const version=JSON.parse(read('web-release.json')).release;
const sha=body=>createHash('sha256').update(body).digest('hex');
const companion=read('iphone/wa/worker.js');
// Forbid connections even when the fixture restores a linked account.
const isolated="globalThis.WebSocket=class {constructor(){throw Error('offline fixture')}};\n"+companion;
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript',
 '.json':'application/json','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json',
 '.wasm':'application/wasm','.gz':'application/gzip'};
const useWebKit=process.env.GENIE_TEST_WEBKIT==='1';

function oldApp(web4){
 // Minimal compatibility fixture for the shipped Web 4 message protocol.
 // Earlier builds called registration.update() but had no activation UI.
 return `<!doctype html><meta name="viewport" content="width=device-width">
 <p id="old">Earlier installation</p><script>
 const registration=navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
 async function discover(){
  const reg=await registration;
  await reg.update();
  if(!${web4})return;
  for(let n=0;n<400&&!reg.waiting;n++)await new Promise(resolve=>setTimeout(resolve,50));
  const worker=reg.waiting;
  if(!worker)throw Error('No waiting update');
  function ask(op,build){
   return new Promise((resolve,reject)=>{
    const c=new MessageChannel();
    const timeout=setTimeout(()=>reject(Error('No update response')),6500);
    c.port1.onmessage=e=>{clearTimeout(timeout);c.port1.close();resolve(e.data)};
    worker.postMessage({op,build},[c.port2])
   })
  }
  const {release,build}=await ask('webVersion');
  if(!Number.isSafeInteger(release)||release<4||!build)throw Error('Incompatible version response');
  const banner=document.createElement('button');
  banner.id='releaseBanner';banner.textContent='Install '+release;
  banner.onclick=async()=>{
   navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true});
   const result=await ask('applyWebUpdate',build);
   if(!result.ok)throw Error('Update did not activate')
  };
  document.body.append(banner)
 }
 </script>`
}

function deployment(entry,web4){
 const main=entry==='/'?'/index.html':entry;
 const sw=entry==='/'?'/sw.js':'/iphone/sw.js';
 const prefix=entry==='/'?'genie-root-':'genie-iphone-';
 const previous=oldApp(web4);
 const legacy=`
 const entry=new URL('${entry}',self.registration.scope).href;
 const name='${prefix}legacy';
 self.oninstall=e=>e.waitUntil(caches.open(name).then(c=>c.add(entry)));
 self.onactivate=e=>e.waitUntil(self.clients.claim());
 self.onfetch=e=>{
  if(e.request.url===entry)e.respondWith(caches.open(name).then(async c=>
    await c.match(entry)||new Response(${JSON.stringify(previous)},{headers:{'Content-Type':'text/html'}})))
 }`;
 // Adjust just the hash of the isolated worker in the test server's copy.
 const latest=read(sw).replace(sha(companion),sha(isolated));
 assert(latest.includes(sha(isolated)));
 let live=false;
 const server=createServer((req,res)=>{
  const name=new URL(req.url,'http://localhost').pathname;
  const file=name==='/'?'/index.html':name;
  const local=path.resolve(docs,'.'+file);
  if(!local.startsWith(docs+path.sep)||!statSync(local,{throwIfNoEntry:false})?.isFile()){
   res.writeHead(404);res.end();return
  }
  res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"connect-src 'self' blob:");
  if(file===sw)return res.end(live?latest:legacy);
  if(file===main&&!live)return res.end(previous);
  if(file==='/iphone/wa/worker.js')return res.end(isolated);
  createReadStream(local).pipe(res)
 });
 return {server,publish(){live=true}}
}

async function seed(page,web4){
 await page.evaluate(async web4=>{
  localStorage.setItem('genie.iphone.welcome.v1','1');
  localStorage.setItem('genie.iphone.wa.session.v1','1');
  localStorage.setItem('genie.iphone.wa.alerts.v1','0');
  if(web4)localStorage.setItem('genie.iphone.release.'+location.pathname,'4');
  const db=await new Promise((resolve,reject)=>{
   const req=indexedDB.open('genie-iphone-notes-v1',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('journal');
   req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
  });
  await new Promise((resolve,reject)=>{
   const tx=db.transaction('journal','readwrite');
   tx.objectStore('journal').put({draft:'טיוטה',draftAt:Date.now(),unread:0},'state');
   tx.objectStore('journal').put([{id:'one',text:'Stored note',at:Date.now(),mine:true}],'posts');
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)
  });
  db.close();
  const w=window.fixture=new Worker('/iphone/wa/worker.js',{type:'module'});
  await new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>reject(Error('Fixture worker timed out')),20000);
   w.onerror=()=>reject(Error('Fixture worker error'));
   w.onmessage=e=>{
    clearTimeout(timeout);
    if(JSON.parse(e.data.response).phase==='idle')resolve();else reject(Error('Not a fresh profile'))
   };
   w.postMessage({id:1,request:'{"op":"state"}'})
  })
 },web4);
 const worker=page.workers().find(w=>w.url().endsWith('/iphone/wa/worker.js'));
 // A synthetic, disconnected device. There are no usable account keys.
 await worker.evaluate(()=>self.genieStore.exec(`
 INSERT INTO whatsmeow_device(jid,registration_id,noise_key,identity_key,signed_pre_key,signed_pre_key_id,signed_pre_key_sig,adv_key,adv_details,adv_account_sig,adv_account_sig_key,adv_device_sig)
 VALUES('15550100101:2@s.whatsapp.net',1,zeroblob(32),zeroblob(32),zeroblob(32),1,zeroblob(64),zeroblob(32),zeroblob(32),zeroblob(64),zeroblob(32),zeroblob(64));
 INSERT INTO conversations(jid,name,ts) VALUES ('15550100001@s.whatsapp.net','Upgrade fixture',123);
 WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<101)
 INSERT INTO synced_calls SELECT 'call-'||i,'15550100001@s.whatsapp.net',1700000000000-i*60000,
 CASE WHEN i=101 THEN 0 ELSE 72 END,CASE WHEN i=101 THEN 'missed' ELSE 'incoming' END,1,i FROM seq;
 INSERT INTO messages VALUES('15550100001@s.whatsapp.net','m',123,0,'','Restored history','text',NULL);`));
 await page.evaluate(()=>window.fixture.terminate())
}

async function verify(page){
 await page.waitForFunction(()=>window.waChat?.live&&window.GenieWhatsApp?.hasSession());
 await page.locator('#chatRows .contact').filter({hasText:'Restored history'}).waitFor({state:'attached'});
 assert.equal(await page.locator('.webWelcome').count(),0);
 assert.deepEqual(await page.evaluate(async()=>{
  const values=await new Promise((resolve,reject)=>{
   const req=indexedDB.open('genie-iphone-notes-v1',1);
   req.onerror=()=>reject(req.error);
   req.onsuccess=()=>{
    const db=req.result,tx=db.transaction('journal');
    const state=tx.objectStore('journal').get('state'),posts=tx.objectStore('journal').get('posts');
    tx.oncomplete=()=>{db.close();resolve([state.result?.draft,posts.result?.[0]?.text])};
    tx.onabort=()=>reject(tx.error)
   }
  });
  return [...values,...['welcome','wa.session','wa.alerts'].map(key=>localStorage.getItem('genie.iphone.'+key+'.v1'))]
 }),['טיוטה','Stored note','1','1','0'])
}

async function history(page){
 const tap=selector=>page.locator(selector).first().tap({timeout:5000});
 await tap('[data-dock=calls]');
 const log=page.locator('.waLog');
 await log.locator('.recent.incoming').first().waitFor({timeout:5000});
 assert(await log.locator('.recent.incoming').first().innerText().then(t=>t.includes('1:12')));
 assert.equal(await log.locator('.callToChat').first().getAttribute('aria-disabled'),'true');
 await tap('[data-log-filter=missed]');
 await tap('.waLog .recent.missed');
 await tap('.waLog .waLoad');
 await log.locator('.logAttempt[aria-current=true]').waitFor({timeout:5000});
 assert.equal(await log.locator('.logAttempt').count(),101);
 assert.equal(await log.locator('.logCallback').getAttribute('aria-disabled'),'true');
 await tap('#dockPage .next');
 await tap('[data-log-filter=contacts]');
 await tap('.waLog .logDirectory .recent');
 await page.locator('#history').getByText('Restored history',{exact:false}).first().waitFor({timeout:5000});
 await tap('#leaveRoom')
}

async function run(entry,web4){
 const {server,publish}=deployment(entry,web4);
 const errors=[];
 const context=await (useWebKit?webkit:chromium).launchPersistentContext('',{
  ...(useWebKit?{}:{channel:'chrome'}),locale:'he-IL',isMobile:true,hasTouch:true,viewport:{width:390,height:844},
  userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
 });
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+entry;
  async function launch(){
   const p=await context.newPage();p.setDefaultTimeout(25000);
   p.on('pageerror',e=>errors.push(e.message));
   await p.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
   await p.goto(url);return p
  }
  let page=await launch();
  await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  await seed(page,web4);
  publish();
  await page.evaluate(()=>discover());
  await page.waitForFunction(async()=>!!(await navigator.serviceWorker.ready).waiting);
  if(web4){
   await page.locator('#releaseBanner').tap()
  }else{
   assert.equal(await page.locator('#releaseBanner').count(),0);
   await page.close();
   // A same-tick re-open can reattach to the outgoing worker. Simulate
   // closing the app and returning via the icon a few seconds later.
   await new Promise(resolve=>setTimeout(resolve,2000));
   page=await launch()
  }
  await verify(page);
  const notes=page.locator('#webUpdated');
  await notes.waitFor();
  assert((await notes.innerText()).includes('Genie Web '+version));
  assert.equal(await page.locator('#releaseSheet').count(),0);
  assert.equal(await page.evaluate(()=>localStorage.getItem('genie.iphone.release.'+location.pathname)),String(version));
  server.close();server.closeAllConnections();
  await page.reload();await verify(page);
  await history(page);
  assert.equal(await notes.count(),0,'A restored session must not replay release notes');
  assert.deepEqual(errors,[]);
  console.log(useWebKit?'WebKit':'Chrome',entry,web4?'Web 4 tap':'legacy restart','retained preferences, IndexedDB notes, linked SQLite history and offline access')
 }finally{
  if(server.listening){server.close();server.closeAllConnections()}
  await context.close()
 }
}
(async()=>{
 for(const entry of ['/','/iphone/app.html'])for(const web4 of [false,true])await run(entry,web4)
})().catch(error=>{console.error(error);process.exitCode=1})
