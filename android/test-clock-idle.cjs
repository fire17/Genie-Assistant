// No microphone, real alarm or network. Run the packaged Android controls
// and shared browser page with a deterministic clock and synthetic commands.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright-core');
function fixture(phone){
 const nativeSet=window.setInterval,nativeClear=window.clearInterval,active=new Map();
 let now=Date.now(),key=0,saved='',rings=0;
 Date.now=()=>now;
 window.setInterval=(fn,ms,...args)=>{
  if(ms!==220)return nativeSet(fn,ms,...args);
  active.set(--key,{fn,ms,next:now+ms});return key
 };
 window.clearInterval=id=>{if(!active.delete(id))nativeClear(id)};
 window.clocks={
  results:[],count:()=>active.size,rings:()=>rings,
  read:()=>JSON.parse(saved).clocks,
  advance(ms){
   const end=now+ms;let runs=0;
   while(active.size){
    if(active.size>1)throw Error('Duplicate countdown intervals');
    const timer=active.values().next().value;
    if(timer.next>end)break;
    now=timer.next;timer.next+=timer.ms;runs++;timer.fn()
   }
   now=end;return runs
  },
  jump(ms){now+=ms;for(const timer of active.values())timer.next=now+timer.ms}
 };
 const inactive={id:'disabled',kind:'alarm',enabled:false,at:now+1000};
 if(!phone){
  const timer={kind:'timer',id:'web',title:'Web',span:3000,at:now+3000};
  const alarm={kind:'alarm',id:'alarm',title:'Web alarm',span:6000,at:now+6000};
  sessionStorage.setItem('nima.clock.v1',JSON.stringify({events:[],clocks:[inactive,timer,alarm]}));return
 }
 saved=JSON.stringify({events:[],clocks:[]});
 clocks.disableAlarm=()=>{saved=JSON.stringify({events:[],clocks:[inactive]})};
 window.GenieHost={separateLine:()=>true,displayLine(){},labMeter(){},lineCover(){},selected:()=>true,
  overlay:()=>true,overlayBounds(){},dismissOverlay(){},lineMode:()=>'home',overlayAllowed:()=>true,
  homeAccess:()=>true,linkState:()=>'online',linkHealth(){},shareHealth(){},sharingHealth:()=>false,
  paired:()=>false,listen(){},directTap:()=>false,exactClocks:()=>true,clockData:()=>saved,
  saveClocks(raw){
   saved=raw;if(clocks.read().some(c=>c.ringing))rings++;
   return 'exact'
  },
  send(type,raw){if(type==='T')clocks.results.push(JSON.parse(raw))}
 }
}
async function check(browser,phone,html){
 const page=await browser.newPage({viewport:{width:390,height:903},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
 const url='https://appassets.androidplatform.net/index.html',errors=[];
 page.setDefaultTimeout(4000);page.on('pageerror',err=>errors.push(err.message));
 await page.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await page.addInitScript(fixture,phone);await page.goto(url);
 const count=async n=>assert.equal(await page.evaluate(()=>clocks.count()),n);
 const minute=async n=>assert.equal(await page.evaluate(()=>clocks.advance(60000)),n);
 const event=(type,data='')=>page.evaluate(args=>deviceEvent(...args),[type,data]);
 let serial=0;
 async function command(text,args,status,reply){
  const id=String(++serial);
  await event('J',JSON.stringify({type:'phone_action',id,args:{kind:'timer',text,...args}}));
  await page.waitForFunction(id=>clocks.results.some(r=>r.type==='phone_result'&&r.id===id),id);
  const result=await page.evaluate(id=>clocks.results.find(r=>r.type==='phone_result'&&r.id===id).result,id);
  assert.equal(result.status,status);assert.match(result.summary,reply);
  assert.doesNotMatch(result.summary,/דף פתוח|לשונית|בדפדפן/)
 }
 if(phone){
  await page.evaluate(()=>deviceInsets(390,903,32,24,0,0,0,735));
  await event('clockResume');await count(0);await minute(0);
  await page.evaluate(()=>clocks.disableAlarm());await event('clockResume');await minute(0);
  await event('L');await event('assist','.83');await event('J','{"type":"ready"}');
  await command('Start a five minute timer',{seconds:300},'started',/5 דק/);
  await event('clockResume');await count(1);await minute(272);
  await command('Pause that timer',{action:'pause'},'updated',/מושהה/);
  assert.equal(await page.evaluate(()=>clocks.read()[0].left),240000);
  await count(0);await minute(0);
  await command('Resume the timer',{action:'resume'},'updated',/הופעל מחדש/);
  await count(1);
  await command('Cancel that timer',{action:'cancel'},'updated',/בוטל/);
  await count(0);await minute(0);
  await command('שימי טיימר לשתי דקות',{seconds:120},'started',/2 דק/);
  await count(1);await event('clockHold');await count(0);await minute(0);await minute(0);
  await event('clockTick');assert.equal(await page.evaluate(()=>clocks.rings()),0);
  await event('clockResume');await event('clockTick');await event('clockResume');
  assert.equal(await page.evaluate(()=>clocks.rings()),1);await count(0);
  await page.locator('#clockAlert .opChip').tap();await count(1);
  await page.evaluate(()=>clocks.jump(300000));await event('clockTick');
  assert.equal(await page.evaluate(()=>clocks.rings()),2);await count(0);
  await page.locator('#clockAlert button').last().tap();
  assert.deepEqual(await page.evaluate(()=>clocks.read().map(c=>c.id)),['disabled']);
  await event('pause');await minute(0)
 }else{
  await count(1);
  await page.evaluate(()=>{clocks.jump(3000);document.dispatchEvent(new Event('visibilitychange'))});
  assert.equal(await page.locator('#stage').getAttribute('data-ringing'),'timer');
  await page.locator('#clockAlert button').last().tap();await count(1);
  await minute(14);
  assert.equal(await page.locator('#stage').getAttribute('data-ringing'),'alarm');
  await count(0);await minute(0)
 }
 assert.deepEqual(errors,[]);await page.context().close()
}
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'genie-clocks-')),file=path.join(tmp,'index.html');
 let browser;
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:path.resolve(__dirname,'..')});
  browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
  await check(browser,true,fs.readFileSync(file,'utf8'));
  await check(browser,false,require('../src/chat/build.cjs')());
  console.log('Clock delivery passed. 272 countdown ticks per active minute, zero with no running clock or while Android owns delivery.')
 }finally{await browser?.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exitCode=1});
