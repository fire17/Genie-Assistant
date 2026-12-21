// Boot the built Home Screen app with a stale CDN response, then make a
// second deployment visible without a reload. Never touch a real account.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto'),{createServer}=require('node:http');
const {chromium,webkit}=require('playwright-core');
const docs=path.resolve(__dirname,'../docs');
const read=file=>fs.readFileSync(path.join(docs,file),'utf8');
const sha=data=>createHash('sha256').update(data).digest('hex');
const index=JSON.parse(read('web-release.json'));
const html=read('index.html'),sw=read('sw.js');
assert(sw.includes(index.root.slice('genie-root-'.length)));
const next={release:index.release+1,root:'genie-root-'+sha('next').slice(0,20)};
const note={version:next.release,title:{en:'Home Screen update',he:'עדכון'},changes:{en:['Test'],he:['בדיקה']}};
const updated=html.replace('const releaseNotes=[','const releaseNotes=['+JSON.stringify(note)+',');
const code=sw.replace(index.root.slice(11),next.root.slice(11)).replace(sha(html),sha(updated))
 .replace('const release='+index.release+';','const release='+next.release+';');
const latest={release:next.release+1,root:'genie-root-'+sha('latest').slice(0,20)};
const newest=updated.replace('const releaseNotes=[','const releaseNotes=['+JSON.stringify({...note,version:latest.release})+',');
const newestCode=sw.replace(index.root.slice(11),latest.root.slice(11)).replace(sha(html),sha(newest))
 .replace('const release='+index.release+';','const release='+latest.release+';');
let deployed=index,offline=false,checks=0,fallback=0,repairs=0;
const server=createServer((req,res)=>{
 const request=new URL(req.url,'http://localhost');
 const name=request.pathname==='/'?'/index.html':request.pathname;
 const file=path.resolve(docs,'.'+name);
 if(!file.startsWith(docs+path.sep)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile()){
  res.writeHead(404);res.end();return
 }
 res.setHeader('Cache-Control','no-store');
 const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.png':'image/png',
  '.webmanifest':'application/manifest+json','.wasm':'application/wasm','.json':'application/json'};
 res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
 if(name==='/web-release.json'){
  assert(!req.headers.cookie&&!req.headers.referer);
  checks++;return res.end(JSON.stringify(deployed))
 }
 if(name==='/sw.js'){
  if(deployed!==index&&request.searchParams.get('build')===deployed.root){
   fallback++;return res.end(deployed===next?code:newestCode)
  }
  return res.end(sw)
 }
 if(name==='/index.html'&&deployed!==index)return res.end(deployed===next?updated:newest);
 if(name==='/iphone/app.css'){
  repairs++;
  if(offline){res.writeHead(503);res.end();return}
 }
 fs.createReadStream(file).pipe(res)
});
(async()=>{
 const useWebKit=process.env.GENIE_TEST_WEBKIT==='1';
 const c=await (useWebKit?webkit:chromium).launchPersistentContext('',{
  ...(useWebKit?{}:{channel:'chrome'}),isMobile:true,hasTouch:true,viewport:{width:320,height:568},locale:'en-US',
  userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
 });
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+server.address().port+'/';
  const p=await c.newPage(),errors=[];
  p.setDefaultTimeout(20000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
  await p.goto(url);
  await p.locator('.webWelcomeSkip').tap();
  await p.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  await p.locator('#inboxMore').tap();
  await p.getByText('Releases',{exact:true}).first().click();
  const repair=p.locator('#webRepairNow');
  await repair.waitFor();
  await p.waitForFunction(()=>!document.querySelector('#webRepairNow').disabled);
  assert(checks>0);
  const before=repairs;
  await p.evaluate(async name=>{
   localStorage.setItem('preserved','yes');
   const url=new URL('/iphone/app.css',location.origin).href;
   await (await caches.open(name)).delete(url);
   const db=await new Promise((resolve,reject)=>{
    const open=indexedDB.open('genie-root-offline-shell',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('files');
    open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(open.error)
   });
   const tx=db.transaction('files','readwrite');
   tx.objectStore('files').delete([name,url]);
   await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=reject});db.close()
  },index.root);
  offline=true;await repair.tap();
  await p.locator('.webRepair [role=status]').filter({hasText:'Repair incomplete'}).waitFor();
  assert.equal(await p.evaluate(()=>localStorage.preserved),'yes');
  offline=false;
  await Promise.all([p.waitForNavigation(),repair.tap()]);
  await p.locator('.iphoneWelcome').waitFor();
  assert(repairs>=before+2);
  assert.equal(await p.evaluate(()=>localStorage.preserved),'yes');
  // Re-enter an unlinked welcome screen to exercise updates even before
  // a user can reach the inbox. Simulate a BFCache restore, no manual check.
  await p.evaluate(()=>window.genieWelcome.open());
  await p.locator('.webWelcomeSkip').waitFor();
  const baseline=checks;
 deployed=next;
  await p.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  const banner=p.locator('#welcomeRelease');
  await banner.waitFor();
  assert(checks>baseline&&fallback>0);
  assert(await banner.evaluate(el=>el.getBoundingClientRect().width<=innerWidth));
 // Leaving the offer untouched must not freeze discovery on this release.
 // Pick up a newer verified worker on reconnect without reloading the app.
 assert.equal(await banner.locator('bdi').textContent(),'Genie Web '+next.release);
 await p.evaluate(()=>window.genieWebRelease.check(false));
 deployed=latest;
 await p.evaluate(()=>window.dispatchEvent(new Event('online')));
 await banner.locator('bdi').filter({hasText:'Genie Web '+latest.release}).waitFor({timeout:12000});
 assert.equal(await p.locator('#releaseGate').count(),0);
 assert.equal(await p.evaluate(()=>localStorage.preserved),'yes');
  await banner.tap();await p.locator('#releaseGate #releaseInstall').tap();
  await p.locator('#releaseSheet[data-fresh]').waitFor();
 assert((await p.locator('#releaseSheet .releaseCurrent').innerText()).includes('Genie Web '+latest.release));
  assert.equal(await p.evaluate(()=>localStorage.preserved),'yes');
  assert.deepEqual(errors,[]);
 console.log(useWebKit?'WebKit':'Chrome','startup, failed repair, safe reopen, resume, stale CDN and superseded welcome update passed')
 }finally{await c.close();server.close();server.closeAllConnections()}
})().catch(error=>{console.error(error);process.exitCode=1})
