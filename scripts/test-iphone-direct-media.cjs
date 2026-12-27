// Two independent installations, synthetic identities and an in-memory byte stream.
// No peer, microphone, network or user account is accessed.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {webkit,chromium}=require('playwright-core');
const app=name=>fs.readFileSync(path.join(__dirname,'../docs/iphone',name));
const origin='https://test.invalid';
const transport=`
export default async function(){}
export const IrohLink={bind:async key=>{
 const passive=key[0]==='b',none=new Promise(()=>{});
 let offered=false;
 const io={
  remoteId:()=> (passive?'a':'b').repeat(64),
  write:data=>window.emitBytes(Array.from(data)),
  readExact:async n=>Uint8Array.from(await window.takeBytes(n)),close(){}
 };
 return {nodeId:()=>key,close(){},accept:async()=>{
  if(!passive||offered)return none;
  offered=true;return io
 },connect:async()=>io}
}};`;
// Split length-prefixed frames and multi-part binary bodies across reads.
function pipe(){
 let data=Buffer.alloc(0),ready;
 return {
  put(chunk){data=Buffer.concat([data,Buffer.from(chunk)]);ready?.()},
  async get(n){
   while(data.length<n)await new Promise(done=>ready=done);
   const chunk=data.subarray(0,n);data=data.subarray(n);return Array.from(chunk)
  }
 }
}
async function run(browser){
 const errors=[],wires=[pipe(),pipe()];
 let fault=false,hold,release,legacy=false;
 async function client(index){
  const p=await browser.newPage({viewport:{width:index?390:320,height:index?844:568},
   isMobile:true,hasTouch:true,locale:index?'he-IL':'en-US',serviceWorkers:'block'});
  p.setDefaultTimeout(8000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.route(/^https?:/,r=>{
   const u=new URL(r.request().url());
   if(u.origin!==origin)return r.abort();
   if(u.pathname==='/seed')return r.fulfill({contentType:'text/html',body:'<!doctype html>'});
   if(u.pathname==='/iphone/irohman_web.js')return r.fulfill({contentType:'text/javascript',body:transport});
   if(u.pathname==='/iphone/app.html')return r.fulfill({contentType:'text/html',body:app('app.html')});
   if(u.pathname==='/iphone/app.css')return r.fulfill({contentType:'text/css',body:app('app.css')});
   return r.abort()
  });
  await p.exposeFunction('emitBytes',async bytes=>{
   // Older installations return a ready frame without the media flag.
   if(legacy&&index&&bytes.length<80&&Buffer.from(bytes).subarray(4).toString()==='{"type":"ready","media":1}'){
    const json=Buffer.from('{"type":"ready"}');
    bytes=[0,0,0,json.length,...json]
   }
   if(!index&&hold&&bytes.length===65536){await hold;hold=null}
   if(fault&&!index&&bytes.length===65536)throw Error('disconnected');
   wires[1-index].put(bytes)
  });
  await p.exposeFunction('takeBytes',n=>wires[index].get(n));
  await p.addInitScript(()=>{
   Object.defineProperty(navigator,'standalone',{value:true});
   localStorage.setItem('genie.iphone.welcome.v1','1');
   window.trackStops=0;
   Object.defineProperty(navigator,'mediaDevices',{value:{async getUserMedia(){
    if(window.deny)throw Error('denied');
    if(window.delay)await new Promise(resolve=>window.allow=resolve);
    return {getTracks:()=>[{stop(){window.trackStops++}}]}
   }}});
   window.MediaRecorder=class{
    static isTypeSupported(t){return t==='audio/mp4'}
    mimeType='audio/wav';
    start(){this.state='recording'}
    stop(){this.state='inactive';queueMicrotask(()=>{
     // Three seconds of silence let the actual player decode and seek.
     const bytes=new Uint8Array(24044),view=new DataView(bytes.buffer);
     bytes.set(new TextEncoder().encode('RIFF    WAVEfmt '));
     bytes.set(new TextEncoder().encode('data'),36);
     for(const [i,n] of [[4,24036],[16,16],[24,8000],[28,8000],[40,24000]])view.setUint32(i,n,true);
     for(const [i,n] of [[20,1],[22,1],[32,1],[34,8]])view.setUint16(i,n,true);
     bytes.fill(128,44);
     this.ondataavailable({data:new Blob([bytes],{type:this.mimeType})});
     this.onstop()
    })}
   };
   window.snapshot=async()=>{
    const db=await new Promise(r=>{const q=indexedDB.open('genie-direct-text-v1');q.onsuccess=()=>r(q.result)});
    const tx=db.transaction('records'),store=tx.objectStore('records'),all=store.getAll(),keys=store.getAllKeys();
    await new Promise(r=>tx.oncomplete=r);db.close();
    return {posts:all.result.find(x=>x.posts)?.posts,
     files:all.result.filter(x=>x instanceof ArrayBuffer).map(x=>Array.from(new Uint8Array(x))),
     keys:keys.result}
   }
  });
  await p.goto(origin+'/seed');
  await p.evaluate(async i=>{
   const db=await new Promise(resolve=>{
    const r=indexedDB.open('genie-direct-text-v1',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('records');r.onsuccess=()=>resolve(r.result)
   });
   const tx=db.transaction('records','readwrite'),store=tx.objectStore('records');
   const key=(i?'a':'b').repeat(64);
   store.put((i?'b':'a').repeat(64),'identity');
   store.put({key,id:'direct-test',name:'Example',posts:[],unread:0},key);
   await new Promise(resolve=>tx.oncomplete=resolve);db.close()
  },index);
  await p.goto(origin+'/iphone/app.html');
  await p.evaluate(()=>window.genieDirect.open('direct-test'));
  return p
 }
 const [a,b]=await Promise.all([client(0),client(1)]);
 const send=p=>p.locator('.gdCompose .gdPrimary').tap();
 const attach=(p,buffer,name,mimeType)=>p.locator('.gdTray input').last().setInputFiles({buffer,name,mimeType});
 const get=p=>p.evaluate(()=>window.snapshot());
 const delivered=(p,n)=>p.waitForFunction(count=>document.querySelectorAll('.gdMine small[title="Delivered"],.gdMine small[title="נמסר"]').length===count,n);
 for(const p of [a,b]){
  await p.locator('.gdAttach:enabled').waitFor();
  await p.locator('.gdAttach').tap();
  assert.equal(await p.locator('.gdTray button:visible').count(),3);
  assert(await p.locator('.gdContent').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await p.locator('.gdAttach').tap()
 }
 const png=Buffer.from(await a.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]),'base64');
 await attach(a,png,'photo.png','image/png');
 await a.locator('.gdStage img').waitFor();
 await a.fill('.gdCompose textarea','A caption');
 await send(a);await delivered(a,1);
 await a.waitForFunction(()=>document.querySelector('.gdMine .gdThumb')?.naturalWidth>0);
 await b.locator('.gdTheirs .gdOpenMedia').tap();
 await b.waitForFunction(()=>document.querySelector('.gdPlayer img')?.naturalWidth>0);
 assert.deepEqual(Buffer.from((await get(b)).files[0]),png);
 assert.equal((await get(b)).posts[0].text,'A caption');
 await b.locator('.gdPlayer button').tap();
 // Queue a large document and pause mid-body. No premature delivery.
 const data=Buffer.alloc(132041,19);data[data.length-1]=88;
 hold=new Promise(r=>release=r);
 await attach(a,data,'sample.html','text/html');await send(a);
 await a.locator('.gdMine small[title="Queued"]').waitFor();
 assert.equal((await get(b)).files.length,1);
 release();await delivered(a,2);
 const received=await get(b);
 assert.equal(received.posts[1].media.mime,'application/octet-stream');
 assert(received.files.some(f=>data.equals(Buffer.from(f))));
 await b.locator('.gdTheirs .gdOpenMedia').last().tap();
 await b.locator('.gdPlayer a[download="sample.html"]').waitFor();
 assert.equal(await b.locator('.gdPlayer iframe').count(),0);
 await send(b);await b.locator('.gdTimer').waitFor();
 await b.locator('.gdStage button').tap();
 assert.equal(await b.evaluate(()=>window.trackStops),1);
 await send(b);await b.locator('[data-mode=stop]:enabled').waitFor();await send(b);
 await b.locator('.gdStage .waPlayer').waitFor();
 await b.locator('.gdStage .waDownload').tap();
 await b.waitForFunction(()=>document.querySelector('audio.waMedia')?.readyState>=1);
 await send(b);await delivered(b,1);
 assert.equal(await b.locator('audio.waMedia').count(),0);
 await a.locator('.gdTheirs .waPlayer .waTrack').waitFor();
 await a.locator('.gdTheirs .waDownload').tap();
 await a.waitForFunction(()=>document.querySelector('audio.waMedia')?.readyState>=1);
 await a.locator('.gdTheirs .waRate').tap();
 assert.equal(await a.locator('audio.waMedia').evaluate(el=>el.playbackRate),1.5);
 await a.locator('.gdTheirs .waTrack input').press('Home');
 await a.locator('.gdTheirs .waDownload.running').tap();
 await a.waitForFunction(()=>document.querySelector('audio.waMedia')?.paused);
 assert.equal(await b.evaluate(()=>window.trackStops),2);
 assert.equal((await get(a)).posts.at(-1).media.kind,'voice');
 assert.match(await a.evaluate(()=>genieDirect.rows()[0].posts[0].text),/^Voice message \(0:0\d\)$/);
 await a.evaluate(()=>window.deny=true);await send(a);
 await a.locator('.gdStatus').filter({hasText:'microphone'}).waitFor();
 await a.evaluate(()=>{window.deny=false;window.delay=true});await send(a);
 await a.locator('.gdTimer').waitFor();await a.locator('.gdHead button').first().tap();
 await a.evaluate(()=>window.allow());await a.waitForFunction(()=>window.trackStops===1);
 await a.locator('.gdPerson').tap();
 assert.equal(await a.locator('.gdStage:visible').count(),0);
 await a.evaluate(()=>{
  const add=IDBObjectStore.prototype.add;
  IDBObjectStore.prototype.add=function(...args){
   if(this.name==='records'){IDBObjectStore.prototype.add=add;this.transaction.abort();return}
   return add.apply(this,args)
  }
 });
 await attach(a,png,'again.png','image/png');await a.fill('.gdCompose textarea','Restore');
 await send(a);await a.locator('.gdStatus').filter({hasText:'restored'}).waitFor();
 assert.equal(await a.locator('.gdCompose textarea').inputValue(),'Restore');
 assert.equal((await get(a)).files.length,3);
 await send(a);await delivered(a,3);
 assert.equal((await get(b)).posts.filter(p=>p.text==='Restore').length,1);
 await a.fill('.gdCompose textarea','A later draft');
 await a.locator('.gdMore').tap();await a.locator('.gdFindAction').tap();
 const query=a.locator('.gdFind input');
 await query.fill('.png');assert.equal(await a.locator('.gdFind bdi').textContent(),'2/2');
 await query.press('Enter');
 assert.match(await a.locator('.gdHit').textContent(),/A caption/);
 await query.fill('nothing here');assert.equal(await a.locator('.gdHit').count(),0);
 await query.press('Escape');
 assert.equal(await a.locator('.gdCompose textarea').inputValue(),'A later draft');
 await a.fill('.gdCompose textarea','');
 fault=true;
 await attach(a,data,'interrupted.bin','application/octet-stream');await send(a);
 await a.locator('.gdAway').waitFor();
 assert((await get(a)).posts.at(-1).queued);assert.equal((await get(b)).files.length,4);
 await a.goto(origin+'/seed');await b.goto(origin+'/seed');
 async function resume(){
  wires[0]=pipe();wires[1]=pipe();
  await Promise.all([a,b].map(async p=>{
   await p.goto(origin+'/iphone/app.html');await p.evaluate(()=>window.genieDirect.open('direct-test'));
   await p.locator('.gdOnline').waitFor()
  }))
 }
 fault=false;legacy=true;await resume();
 assert(await a.locator('.gdAttach').isDisabled());
 await a.locator('.gdMine small[title="Queued"]').waitFor();
 await a.fill('.gdCompose textarea','Legacy text www.example.org/watch');await send(a);await delivered(a,4);
 assert.equal((await get(b)).files.length,4);
 legacy=false;await resume();await delivered(a,5);
 assert.equal((await get(b)).files.length,5);
 assert.equal((await get(b)).posts.filter(p=>p.media?.name==='interrupted.bin').length,1);
 await a.evaluate(()=>{
  Object.defineProperty(navigator,'share',{value:async d=>{
   if(d.url)window.sharedURL=d.url;
   else window.exported=Array.from(new Uint8Array(await d.files[0].arrayBuffer()))
  }});
  Object.defineProperty(navigator,'canShare',{value:()=>true})
 });
 const link=a.locator('.gdMine').filter({hasText:'Legacy text'}).locator('.gdShareKey');
 await link.tap();
 await a.locator('.gdShareActions button').filter({hasText:'Share link'}).tap();
 await a.locator('.gdShareMenu').waitFor({state:'detached'});
 assert.equal(await a.evaluate(()=>window.sharedURL),'https://www.example.org/watch');
 const shortcut=a.locator('.gdMine .gdShareKey').first();
 await shortcut.tap();await a.locator('.gdShareActions button').filter({hasText:'Share'}).tap();
 await a.waitForFunction(()=>window.exported);
 assert.deepEqual(Buffer.from(await a.evaluate(()=>window.exported)),png);
 await a.locator('.gdShareMenu').waitFor({state:'detached'});
 await shortcut.tap();await a.locator('.gdShareActions button').first().tap();
 await a.locator('.gdShareActions input').waitFor();
 await a.locator('.gdShareActions button').first().tap();
 assert.equal((await get(b)).files.length,5);
 await a.locator('.gdShareActions button').first().tap();await delivered(a,6);
 assert.equal((await get(b)).files.length,6);
 await a.locator('.gdMine .gdOpenMedia').first().tap();
 await a.waitForFunction(()=>document.querySelector('.gdPlayer img')?.naturalWidth>0);
 await a.locator('.gdMore').tap();await a.locator('.gdOptions .gdSecondary').tap();
 await a.locator('#genieDirect[data-view=list]').waitFor();
 assert.deepEqual((await get(a)).keys,['identity']);assert.deepEqual(errors,[]);
 console.log('Direct media passed: isolated stores, binary integrity, receipt, captions, voice, search, discard, permission, failed writes, text-only peer, interrupted transfer, replay and removal')
}
(async()=>{
 const b=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{await run(b)}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
