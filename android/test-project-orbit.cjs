// Offline rendering contract. No phone, real project data or external requests.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
async function check(browser,html,width,height,dir){
 const p=await browser.newPage({viewport:{width,height}});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4500);
 const url='https://appassets.androidplatform.net/index.html';
 await p.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await p.addInitScript(()=>{
  const row={key:'main',name:'Genie Chat',kind:'Main session',at:1770000010,step:'Running command',active:true,state:'Working',topics:['Audio'],checks:2,failed:0,edits:3,queued:1};
  window.packet={v:1,total:3,rows:[row,{...row,key:'side',parent:'main',name:'עריכה בזמן אמת',kind:'Side chat',step:'Writing',topics:['Audio','Realtime']},
    {...row,key:'extra',name:'<img src=x> Very long synthetic name in another language',needs:true,active:false,step:'Completed',state:'Plan only?',kind:'Agent',parent:'side'}]};
  window.allowed=false;window.rev=1;window.released=0;
  window.GenieHost={
   selected:()=>true,overlay:()=>true,overlayBounds(){},dismissOverlay(){},lineMode:()=>'home',
   overlayAllowed:()=>true,homeAccess:()=>true,linkState:()=>'online',linkHealth(){},shareHealth(){},
   sharingHealth:()=>false,paired:()=>false,listen(){},directTap:()=>false,send(){},
   projectOrbit(id,open,known){
    if(!id){window.released++;return}
    window.answer=id;
    const ready=window.allowed;
    const result=!ready?{}:!open?{available:true}:{available:true,revision:rev,snapshot:known===rev?undefined:packet};
    queueMicrotask(()=>window.genieOrbitReceive(id,JSON.stringify(result)))
   }
  }
 });
 try{
  await p.goto(url);
  await p.evaluate(async ([w,h,d])=>{
   window.deviceInsets(w,h,20,20,0,0,0,Math.round(h*.8));
   window.deviceEvent('L','');window.deviceEvent('assist','0.83');
   window.deviceEvent('J','{"type":"ready"}');
   await new Promise(resolve=>setTimeout(resolve,150));
   document.getElementById('stage').dir=d;
   window.deviceEvent('J','{"type":"open_messages"}')
  },[width,height,dir]);
  await p.locator('[data-dock=projects]').click();
  assert.equal(await p.locator('.opCard').count(),0);
  await p.evaluate(()=>{window.allowed=true});
  await p.locator('.opCard').click();
  const rows=p.locator('.opRow');
  await rows.first().waitFor();
  assert.equal(await rows.count(),2);
  await rows.first().locator('button').click();
  await p.locator('.opProof').waitFor();
  if(process.env.ORBIT_TEST_DIR)await p.screenshot({path:path.join(process.env.ORBIT_TEST_DIR,dir+width+'.png')});
  assert(await p.locator('.opPage').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await p.evaluate(()=>{window.packet.rows[0].checks=9;window.rev++});
  await p.waitForFunction(()=>document.querySelector('.opProof')?.textContent.includes('9'));
  await p.locator('.opTopic').first().click();
  assert.equal(await rows.count(),2);
  await p.locator('[data-scope=needs]').click();
  assert.equal(await rows.count(),1);
  assert.equal(await p.locator('.opRow img').count(),0);
  await p.locator('[data-scope=all]').click();
  await p.locator('.opQuery').fill('Realtime');
  assert.equal(await rows.count(),1);
  await p.evaluate(()=>{window.allowed=false});
  await p.waitForFunction(()=>!document.querySelector('.opRow'));
  assert.equal(await p.locator('.opQuery').inputValue(),'');
  await p.locator('#dockPage .titlebar button').click();
  assert(await p.evaluate(()=>window.released>0));
  assert.equal(await p.locator('.opCard').count(),0);
  assert.deepEqual(errors,[]);
 }catch(e){console.error(errors);throw e}finally{await p.close()}
}
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'orbit-test-'));
 let browser;
 try{
  const out=path.join(tmp,'phone.html');execFileSync(process.execPath,['android/pack.cjs',out]);
  const html=fs.readFileSync(out,'utf8');
  browser=await chromium.launch({channel:process.env.CHROMIUM_CHANNEL||'chrome'});
  for(const [w,h,dir] of [[390,844,'rtl'],[320,670,'ltr'],[720,350,'rtl']])await check(browser,html,w,h,dir);
  console.log('Orbit packaged UI passed · access, live revision, details, search, topic, revocation and back');
 }finally{await browser?.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
