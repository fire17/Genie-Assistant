// A private browser profile, two local deployments and an interrupted upgrade.
// No account, phone, public host, binary downloads or push subscriptions.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto'),{createServer}=require('node:http');
const {chromium,webkit}=require('playwright-core');
const root=path.resolve(__dirname,'../docs');
const sha=file=>createHash('sha256').update(file).digest('hex');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const worker=fs.readFileSync(path.join(root,'sw.js'),'utf8');
const version=Number(worker.match(/const release=(\d+);/)[1]);
const current=version+1;
const nextHtml=html.replace('const releaseNotes=[','const releaseNotes=[{"version":'+current+',"title":{"he":"בדיקת עדכון","en":"Test release"},"changes":{"he":["בדיקה"],"en":["Test"]}},');
const nextWorker=worker.replace(sha(html),sha(nextHtml)).replace('cacheName=prefix+', "cacheName=prefix+'upgrade-'+")
 .replace('const release='+version+';', 'const release='+current+';');
let step=0;
const counts=new Map();
const server=createServer((req,res)=>{
 const name=req.url==='/'?'/index.html':req.url;
 counts.set(name,(counts.get(name)||0)+1);
 const file=path.resolve(root,'.'+name);
 if(!file.startsWith(root+path.sep)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile()){
  res.writeHead(404);return res.end()
 }
 const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.png':'image/png','.webmanifest':'application/manifest+json','.wasm':'application/wasm'};
 res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
 res.setHeader('Cache-Control','no-store');
 if(name==='/sw.js')return res.end(step?nextWorker+'\n// '+step:worker);
 if(name==='/index.html')return res.end(step===1?'truncated':step?nextHtml:html);
 fs.createReadStream(file).pipe(res)
});
(async()=>{
 const useWebKit=process.env.GENIE_TEST_WEBKIT==='1';
 const c=await (useWebKit?webkit:chromium).launchPersistentContext('',{
  ...(useWebKit?{}:{channel:'chrome'}),hasTouch:true,isMobile:true,locale:'he-IL',viewport:{width:375,height:812},
  userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
 });
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+server.address().port+'/';
  const p=await c.newPage(),errors=[];
  p.setDefaultTimeout(15000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
  await p.goto(url);
  await p.locator('.webWelcomeSkip').click();
  await p.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  const paths=['/iphone/telegram.js','/iphone/wa/worker.js','/iphone/wa/engine.wasm.gz'];
  const read=()=>p.evaluate(async paths=>Promise.all(paths.map(async path=>(await (await fetch(path)).arrayBuffer()).byteLength)),paths);
  const sizes=paths.map(k=>fs.statSync(root+k).size);
  assert(paths.every(k=>!counts.has(k)));
  assert.deepEqual(await read(),sizes);
  const hits=paths.map(k=>counts.get(k));
  await p.locator('#inboxMore').tap();
  await p.getByText('גרסאות ועדכונים',{exact:true}).first().click();
  const button=p.locator('#releaseCheckNow');
  await button.waitFor();
  step=1;await button.click();
  await p.locator('.releaseCheck [role=status]').filter({hasText:'נכשלה'}).waitFor();
  assert(await p.locator('#releaseInstall').isHidden());
  assert.deepEqual(await read(),sizes);
  step=2;await button.click();
  await p.locator('#releaseInstall:visible').waitFor();
  await p.locator('#releaseBack').click();
  assert.deepEqual(paths.map(k=>counts.get(k)),hits);
  assert(!counts.has('/iphone/wa/sqlite3.wasm'));
  const offer=p.locator('#releaseBanner');
  await offer.waitFor();
  assert.equal(await offer.getAttribute('data-version'),String(current));
  assert(await offer.evaluate(b=>b.getBoundingClientRect().width<=innerWidth));
  // Installing in a second window must not evict another session.
  const other=await c.newPage();await other.goto(url);
  await offer.click();
  await p.waitForFunction(()=>document.querySelector('#notice')?.textContent?.includes('חלונות'));
  await other.close();
  // An active draft must survive the automatic offer. Returning to the
  // inbox is enough for the upgrade, with no further update interaction.
  await p.locator('.iphoneWelcome [data-action=write]').tap();
  await p.fill('#draft','preserve me');
  await p.waitForTimeout(2900);
  assert.equal(await p.inputValue('#draft'),'preserve me');
  await p.locator('#leaveRoom').tap();
  const note=p.locator('#webUpdated');
  await note.waitFor({timeout:21000});
  assert((await note.innerText()).includes('בדיקת עדכון'));
  assert.equal(await p.locator('#releaseSheet').count(),0);
  await p.locator('#chatRows .contact').first().tap();
  assert.equal(await p.inputValue('#draft'),'preserve me');
  await p.locator('#leaveRoom').tap();
  server.close();server.closeAllConnections();
  await p.reload();
  await p.locator('#chatRows .contact').first().waitFor();
  assert.deepEqual(await read(),sizes);
  assert.equal(await p.locator('#releaseSheet').count(),0);
  assert.deepEqual(errors,[]);
  console.log(useWebKit?'WebKit':'Chrome','rollback, cached connectors, two windows, draft, automatic update, change notice and offline passed')
 }finally{await c.close();if(server.listening)server.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
