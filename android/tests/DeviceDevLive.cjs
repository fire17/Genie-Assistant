// Offline UI contract. Synthetic receipts, no microphone, camera or transport.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
function host(){
 const f=window.fixture={starts:[],stops:[],taps:[],dev:true,caps:1,settings:16};
 window.GenieHost={
  pinChat(){},chatTask:()=>true,leaveChatTask(){},overlay:()=>false,selected:()=>false,paired:()=>false,
  overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,sharingHealth:()=>false,linkState:()=>'offline',
  linkHealth(){},shareHealth(){},send(){},listen(){},realtime(){},checkUpdates(){},holdUpdates(){},
  installRelease(){},readRelease(){},developmentUpdates:()=>f.dev,setDevelopmentUpdates:on=>f.dev=on,
  deviceDevReady:()=>f.dev,deviceDevStart(){},deviceDevContinue(){},deviceDevDisable(){},
  deviceDevStop:()=>genieDeviceDevState('off'),deviceDevSettings:()=>f.settings,deviceDevWindowSupported:()=>true,
  deviceDevLiveTap:value=>f.taps.push(value),deviceDevLiveReady:()=>f.caps,deviceDevLiveStart:(id,video,lab)=>f.starts.push({id,video,lab}),
  deviceDevLiveStop:id=>f.stops.push(id)
 };
 window.GenieWhatsApp={request(id,raw){
  const op=JSON.parse(raw).op;
  const result=op==='state'?{phase:'online',linked:true,rev:1}:
   op==='list'?{chats:[{name:'Example',jid:'test@s.whatsapp.net',text:'Fixture',at:Date.now()}]}:
   op==='addressBook'?{contacts:[]}:{};
  queueMicrotask(()=>waReply(id,JSON.stringify(result)))
 }};
 window.signal=(kind,text,ms)=>genieDeviceDevLive(f.starts.at(-1).id,kind,text,ms)
}
async function check(browser,html,width,height,dir){
 const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(3500);
 const el=id=>p.locator('#deviceDevLive'+id);
 const event=(kind,text,ms)=>p.evaluate(a=>signal(...a),[kind,text,ms]);
 const proof=async (id,state)=>assert.equal(await el(id).getAttribute('data-proof'),state);
 const fits=async locator=>assert(await locator.evaluate(b=>{
  const box=b.getBoundingClientRect();
  return box.left>=-1&&box.top>=-1&&box.right<=innerWidth+1&&box.bottom<=innerHeight+1&&b.scrollWidth<=b.clientWidth+1
 }),await locator.innerText());
 const open=async caps=>{
  assert(await p.evaluate(c=>{fixture.caps=c;return genieReleases.open()},caps));
  await el('Card').waitFor()
 };
 try{
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await p.addInitScript(host);
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(([w,h,d])=>{deviceInsets(w,h,24,16,0);document.querySelector('#stage').dir=d},[width,height,dir]);
  await p.locator('#chatRows .contact').first().waitFor();
  await p.evaluate(()=>{
   genieReleases.update({current:192,installed:192,available:0,phase:'idle',whatsNew:0,development:true});
   genieDeviceDevState('active')
  });
  const bulletin=p.locator('#deviceDevBulletin');
  assert(!await p.evaluate(()=>genieDevBulletin('https://example.org')));
  assert(!await p.evaluate(()=>genieDevBulletin('x'.repeat(161))));
  assert(await p.evaluate(()=>genieDevBulletin('<b>אישור</b>')));
  assert.equal(await bulletin.locator('b').count(),0);
  assert.equal(await bulletin.locator('bdi').innerText(),'<b>אישור</b>');
  await fits(bulletin);await p.locator('#deviceDevDismiss').tap();assert.equal(await bulletin.count(),0);
  await el('Open').tap();await el('Card').waitFor();
  assert.equal(await p.evaluate(()=>fixture.starts.length),0);
  assert.equal(await el('Video').count(),0);assert.equal(await el('Lab').count(),0);
  await el('Start').evaluate(b=>b.click());
  assert.equal(await p.evaluate(()=>fixture.starts.length),0);
  await el('Start').tap();
  assert.deepEqual(await p.evaluate(()=>fixture.taps),['attempt']);
  const first=await p.evaluate(()=>fixture.starts.at(-1));
  assert.match(first.id,/^[a-f0-9]{32}$/);assert(!first.video&&!first.lab);
  await event('local-tool','🧪',2);await proof('Tool','waiting');
  await event('listening');assert.equal(await p.locator('#releaseSheet').count(),0);
  await event('transcript','<b>local-tool 🧪 lab-reply</b>');
  assert.equal(await el('Caption').innerText(),'<b>local-tool 🧪 lab-reply</b>');
  await proof('Tool','waiting');await event('lab-pending','🐈',0);await event('lab-reply','🐈',42);await proof('Agent','waiting');
  await event('local-tool','text',3);await event('local-tool','🐈',-1);await proof('Tool','waiting');
  assert.equal(await p.evaluate(()=>genieDeviceDevLiveCanFrame(fixture.starts[0].id)),false);
  await el('Stop').tap();assert.deepEqual(await p.evaluate(()=>fixture.stops),[first.id]);
  await open(7);
  assert.equal(await el('Lab').count(),0);assert.match(await el('Info').innerText(),/Lab/);
  assert.equal(await el('Video').getAttribute('aria-checked'),'false');await el('Video').tap();
  await el('Start').tap();
  const second=await p.evaluate(()=>fixture.starts.at(-1));
  assert.notEqual(first.id,second.id);assert(second.video&&second.lab);
  await event('listening');
  assert(await p.evaluate(()=>genieDeviceDevLiveCanFrame(fixture.starts.at(-1).id)));
  await p.evaluate(()=>genieDeviceDevLive(fixture.starts[0].id,'local-tool','👋',12));
  await proof('Tool','waiting');await event('lab-reply','🐈',15);await proof('Agent','waiting');
  await event('transcript-done',dir==='rtl'?'מה קורה עכשיו?':'What is happening now?');
  await event('lab-pending','🐈',0);await proof('Agent','pending');await event('lab-timeout');
  await event('lab-reply','🐈',88);await proof('Agent','expired');
  await event('local-tool','🧪',32);await proof('Tool','verified');await proof('Agent','expired');
  await event('lab-pending','🐈',0);await event('lab-reply','🧪',19);await proof('Agent','pending');
  await event('lab-reply','🐈',1613);await proof('Agent','verified');
  assert.match(await el('Agent').innerText(),/1.61 s/);assert.match(await el('Tool').innerText(),/32 ms/);
  const bar=p.locator('#deviceDevBar');
  assert(await p.evaluate(()=>genieDevBulletin('בדיקה • '+('A'.repeat(150)))));
  await fits(bulletin);await fits(bar);await fits(el('Tool'));await fits(el('Agent'));await el('Dock').tap();await fits(bar);await fits(bulletin);
  await p.evaluate(()=>genieDeviceDevState('waiting'));
  assert.equal(await bulletin.count(),0);assert(!await p.evaluate(()=>genieDevBulletin('hidden')));
  assert.equal(await el('Proofs').count(),0);assert.deepEqual(await p.evaluate(()=>fixture.stops),[first.id,second.id]);
  await p.evaluate(()=>{fixture.settings=0;genieDeviceDevState('active')});
  await open(7);assert.equal(await el('Video').count(),0);assert.equal(await el('Lab').count(),0);
  await el('Start').tap();await event('listening');
  await p.evaluate(()=>dispatchEvent(new Event('pagehide')));await event('local-tool','🐈',10);
  assert.equal(await el('Proofs').count(),0);assert.equal(await p.evaluate(()=>fixture.stops.length),3);
  await open(1);await el('Start').tap();await event('listening');
  await p.evaluate(()=>genieDeviceDevState('off'));assert.equal(await el('Proofs').count(),0);
  assert.equal(await p.evaluate(()=>fixture.stops.length),4);
  await p.evaluate(()=>genieDeviceDevState('active'));
  await open(0);assert.equal(await el('Start').count(),0);await p.evaluate(()=>genieReleases.back());
  await open(5);await p.evaluate(()=>fixture.caps=1);await el('Start').tap();
  assert.equal(await p.evaluate(()=>fixture.starts.length),4);
  assert.deepEqual(await p.evaluate(()=>fixture.taps.slice(-2)),['attempt','blocked']);await el('Error').waitFor();
  await el('Start').tap();await event('listening');await event('transcript','Private fixture');
  await p.evaluate(()=>{document.querySelector('#stage').setAttribute('data-setup','')});
  assert.equal(await el('Proofs').count(),0);assert.equal(await p.evaluate(()=>fixture.stops.length),5);
  assert(!(await p.locator('body').innerText()).includes('Private fixture'));
  await p.evaluate(()=>document.querySelector('#stage').removeAttribute('data-setup'));
  await open(1);await el('Start').tap();await event('listening');await event('paused');
  assert.equal(await el('Proofs').count(),0);assert.equal(await p.evaluate(()=>fixture.stops.length),6);
  await open(1);await el('Start').tap();await event('listening');
  await p.evaluate(()=>{
   Object.defineProperty(document,'hidden',{value:true,configurable:true});
   document.dispatchEvent(new Event('visibilitychange'));delete document.hidden
  });
  assert.equal(await el('Proofs').count(),0);assert.equal(await p.evaluate(()=>fixture.stops.length),7);
  await open(1);await el('Start').tap();await event('failed','private error');await event('listening');
  assert.equal(await el('Proofs').count(),0);assert.equal(await p.evaluate(()=>fixture.stops.length),7);
  assert(!(await p.locator('body').innerText()).includes('private error'));
  const messages=new Set();
  for(const code of ['live-model','mic','busy','account','live-start','live-sdp','live-event','limit','blocked','timeout']){
   await el('Start').tap();await event('failed',code);
   messages.add(await el('Error').innerText())
  }
  assert.equal(messages.size,10);
  await p.evaluate(()=>{
   genieReleases.back();
   genieReleases.open(()=>document.querySelector('#stage').setAttribute('data-setup',''))
  });
  await el('Start').tap();await event('listening-requested');
  assert.match(await el('Caption').innerText(),/התבקש|requested/);
  assert.equal(await p.locator('#stage[data-setup]').count(),0);
  await event('local-tool','🧪',25);await proof('Tool','verified');await el('Stop').tap();
  await open(1);
  await p.evaluate(()=>{
   const old=window.setTimeout;
   window.setTimeout=(fn,delay,...args)=>old(fn,delay===45000?20:delay,...args)
  });
  await el('Start').tap();await el('Error').waitFor();
  assert.deepEqual(await p.evaluate(()=>fixture.taps.slice(-2)),['attempt','timeout']);
  assert.deepEqual(errors,[]);console.log('Dev Live controls passed',width,height,dir)
 }finally{if(errors.length)console.error(errors);await p.close()}
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-live-fixture-'));let browser;
 try{
  const file=path.join(dir,'android.html');
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:path.resolve(__dirname,'../..')});
  const html=fs.readFileSync(file,'utf8');
  const channel=process.env.CHROMIUM_CHANNEL||(fs.existsSync(chromium.executablePath())?'chromium':'chrome');
  browser=await chromium.launch({channel});
  for(const size of [[320,700,'ltr'],[390,844,'rtl'],[520,300,'rtl'],[680,336,'ltr']])await check(browser,html,...size)
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
