// The Android page and native gesture boundary, with a synthetic local log.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{fixture,silence}=require('./test-callrec.cjs');
const origin='https://appassets.androidplatform.net',index=origin+'/index.html';
function linked(dir){
 const he=dir==='rtl',at=new Date().setHours(16,30,0,0);
 const names=he?['מאיה כהן','עידו לוי','אמא','תמר גל','דניאל רז']:['Maya Cohen','Ido Levi','Mom','Tamar Gal','Daniel Raz'];
 const log=names.map((name,i)=>({jid:'person'+i+'@s.whatsapp.net',name,
  direction:['incoming','missed','outgoing','incoming','outgoing'][i],
  seconds:[145,0,239,45,188][i],at:at-[0,29,53,84,103][i]*60000,recordingKey:i%2?'':String(i+1).repeat(64)}));
 log.push({...log[0],at:at-7200000,seconds:40,recordingKey:'f'.repeat(64)});
 log.push({...log[3],at:at-8000000,seconds:60,recordingKey:'b'.repeat(64)});
 const row=(i,name,entry)=>({id:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),
  title:name,at:entry?.at||at+1800000,source:entry?'whatsapp':'mic',duration:120,
  recordingKey:entry?.recordingKey||''});
 window.rows.push(row(1,he?'שיחה סלולרית':'Cellular call'),row(2,names[0],log[0]),
  row(3,names[2],log[2]),row(4,names[4],log[4]),row(5,names[0],log[5]));
 window.waOps=[];
 window.GenieWhatsApp={request:(id,json)=>{
  const r=JSON.parse(json);waOps.push(r.op);
  const result=r.op==='state'?{phase:'online',linked:true,rev:1}:
   r.op==='calls'?{calls:log.filter(e=>!r.jid||e.jid===r.jid)}:
   r.op==='list'?{chats:log.slice(0,5)}:{error:'cancelled'};
  setTimeout(()=>waReply(id,JSON.stringify(result)),8)
 }};
}
async function check(browser,html,dir,width,height){
 const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 p.setDefaultTimeout(4500);
 const errors=[],external=[],audio=[],q=s=>p.locator(s);
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',route=>{
  const r=route.request(),url=r.url();
  if(url===index&&r.resourceType()==='document')return route.fulfill({contentType:'text/html',body:html});
  if(r.resourceType()==='media'&&url.startsWith(origin+'/callrec/')){
   audio.push(url);
   const data=silence(120),start=Number(/^bytes=(\d+)-/.exec(r.headers().range)?.[1]||0);
   return route.fulfill({status:206,contentType:'audio/wav',headers:{
    'Accept-Ranges':'bytes','Content-Range':'bytes '+start+'-'+(data.length-1)+'/'+data.length
   },body:data.subarray(start)})
  }
  external.push(url);return route.abort()
 });
 const shot=async name=>{
  if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,dir+'-'+width+'-'+name+'.png')})
 };
 const fits=async()=>assert.deepEqual(await q('#dockPage,.crHome,.crConsent,.crNow,.crLocal,.callRow,.crRow,.logAttempt,.crAuto').evaluateAll(
  els=>els.filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>[el.className,el.clientWidth,el.scrollWidth])),[]);
 const rows=q('.waLog>.callRow'),toggle=q('.crAuto'),one=rows.first().locator('.crQuick'),two=rows.nth(2).locator('.crQuick');
 const box=()=>rows.evaluateAll(els=>els.map(el=>[el.offsetTop,el.offsetHeight]));
 try{
  await p.addInitScript(fixture);await p.addInitScript(linked,dir);await p.goto(index);
  await p.evaluate(([w,h,d])=>{deviceInsets(w,h,26,23,0);document.querySelector('#stage').dir=d},[width,height,dir]);
  await q('#chatRows .contact').first().waitFor();await q('[data-dock=calls]').tap();
  await one.waitFor();await q('.crAuto:enabled').waitFor();
  assert.equal(await rows.count(),6);assert.equal(await rows.nth(3).locator('.logCount').textContent(),'×2');assert.equal(await rows.locator('.crQuick').count(),4);
  assert.equal(await q('.crLocal').count(),1);assert.equal(await rows.nth(1).locator('.crQuick').count(),0);
  assert.equal(await toggle.getAttribute('aria-checked'),'false');
  await toggle.evaluate(b=>b.click());assert.equal(await q('.crConsent').count(),0);
  await p.waitForTimeout(250);await shot('calls');await fits();
  assert.equal(audio.length,0);
  const before=await box();
  await one.tap();await q('.crNow .crSeek:enabled').waitFor();
  await q('.crPlaying').waitFor();assert.deepEqual(await box(),before);
  assert(audio.at(-1).endsWith('02'));
  await q('.crNow .crSeek').tap();await q('.crNow .crSpeed').tap();
  assert.equal(await q('.crNow .crSpeed').innerText(),'1.25×');
  await shot('play');await fits();
  await one.tap();await q('.crPlaying').waitFor({state:'detached'});
  await two.tap();await q('.crPlaying').waitFor();
  assert(audio.at(-1).endsWith('03'));assert.equal(await q('.crNow').count(),1);
  assert.equal(await q('.crPlayer,.crDetail,.crLibrary').count(),0);
  await q('[data-log-filter=missed]').tap();assert.equal(await q('.crNow,.crQuick').count(),0);
  await q('[data-log-filter=all]').tap();await one.waitFor();
  await p.evaluate(()=>window.delayPlay=true);await one.tap();await two.tap();
  await two.evaluate(b=>b.scrollIntoView({block:'center'}));await q('.crPlaying').waitFor();
  assert(audio.at(-1).endsWith('03'));assert.equal(await q('.crNow').count(),1);
  await p.evaluate(()=>window.delayPlay=false);
  await q('.crLocal .crQuick').tap();await q('.crLocal .crPlaying').waitFor();
  assert(audio.at(-1).endsWith('01'));await q('.crLocal .crQuick').tap();
  await toggle.tap();await q('.crConsent[data-repeat=true][data-persistent=true]').waitFor();
  assert.match(await q('.crConsent').textContent(),/WhatsApp/);
  assert.doesNotMatch(await q('.crConsent').textContent(),/8.hours|8 שעות/);await fits();await shot('consent');
  await q('.crConsent .crCancel').tap();assert.equal(await p.evaluate(()=>ops.filter(o=>o.op==='start').length),0);
  await toggle.tap();await p.evaluate(()=>failures.start='permission');await q('.crStart').tap();await q('.crError:not(:empty)').waitFor();
  assert.equal(await toggle.getAttribute('aria-checked'),'false');await q('.crStart').tap();
  await q('.crAuto[aria-checked=true]:enabled').waitFor();await q('.crBar[data-phase=armed]').waitFor();
  assert.deepEqual(await p.evaluate(()=>ops.filter(o=>o.op==='start').at(-1)),{op:'start',repeat:true,nextCall:true,persistent:true});
  await q('.waLog').evaluate(n=>n.scrollTop=0);await p.waitForTimeout(280);await shot('armed');await fits();
  await one.tap();await q('.crPlaying').waitFor();await shot('armed-play');
  await p.evaluate(()=>window.dispatchEvent(new Event('genieCallPlaybackInterrupted')));
  assert.equal(await q('.crNow').count(),0);
  await p.evaluate(()=>{phase='idle';document.dispatchEvent(new Event('visibilitychange'))});
  await q('.crBar[data-paused] .crAuto[aria-checked=true]').waitFor();await q('.crError .crSettings').waitFor();await fits();await shot('paused');
  await p.evaluate(()=>{phase='armed';window.noSim=true;document.dispatchEvent(new Event('visibilitychange'))});
  await q('.crBar[data-phase=armed]').waitFor();
  assert.match(await toggle.innerText(),/WhatsApp/);assert.equal(await q('.crError .crSettings').count(),0);
  await p.evaluate(()=>{phase='recording';window.noSim=false;window.audioSource='whatsapp';document.dispatchEvent(new Event('visibilitychange'))});
  await q('.crBar[data-phase=recording]').waitFor();assert.match(await q('.crMain').innerText(),/WhatsApp/);
  assert.doesNotMatch(await q('.crBar').innerText(),/8h|8 שעות/);await fits();await shot('recording');
  const plays=await p.evaluate(()=>ops.filter(r=>r.op==='play').length);
  await one.tap();assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='play').length),plays);
  await toggle.tap();await q('.crAuto[aria-checked=false]:enabled').waitFor();
  await one.waitFor();await rows.first().locator('.recent').tap();
  await q('.logAttempt .crQuick').first().tap();await q('.logAttempt .crPlaying').waitFor();await fits();
  await q('#dockPage .titlebar button.next').tap();await one.waitFor();
  await q('.crOpen').tap();await q('.crLibrary .crQuick').first().tap();await q('.crLibrary .crPlaying').waitFor();await fits();
  await q('[data-dock=chat]').tap();assert.equal(await q('.crNow').count(),0);
  assert.equal(await p.evaluate(()=>!!window.wrongRoute),false);
  assert.deepEqual(await p.evaluate(()=>waOps.filter(s=>s.startsWith('dial'))),[]);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('Inline calls, switch, permission retry, routing and playback passed',dir,width,height)
 }catch(e){console.error(errors,external,await p.evaluate(()=>ops.slice(-3)));await shot('error');throw e}
 finally{await p.close()}
}
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'genie-recorded-calls-'));
 let browser;
 try{
  const file=path.join(tmp,'index.html');execFileSync(process.execPath,['android/pack.cjs',file]);
  const html=fs.readFileSync(file,'utf8');browser=await chromium.launch({channel:'chrome'});
  for(const [dir,w,h] of [['rtl',390,845],['ltr',320,720],['rtl',720,360],['rtl',320,720]])await check(browser,html,dir,w,h)
 }finally{await browser?.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
