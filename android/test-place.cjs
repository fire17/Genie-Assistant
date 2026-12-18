// Only synthetic coordinates and a local stub. Never open maps or request real location.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-place-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[],external=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(4600);
  await p.route('**/*',r=>{
   if(r.request().resourceType()==='document')return r.fulfill({contentType:'text/html',path:file});
   if(!r.request().url().startsWith('https://appassets.androidplatform.net/'))external.push(r.request().url());
   return r.abort()
  });
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   window.requests=[];window.approve=false;window.fixes=0;
   Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok,bad,opts){
    window.fixes++;window.finishFix=()=>ok({coords:{latitude:-1.23000002,longitude:2.999}});
    window.failFix=()=>bad({code:1});
   },watchPosition(){throw Error('Tracking forbidden')}}});
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    if(r.op==='state')v={phase:'online',linked:true,rev:1};
    if(r.op==='list')v.chats=[{jid:'111@s.whatsapp.net',name:'Sam',at:Date.now()}];
    if(r.op==='thread')v.messages=[];
    if(r.op==='sendPlace')v=window.approve?{cached:true,id:'ok'}:{error:'cancelled'};
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));await p.locator('#chatRows .contact').first().click();
  await p.locator('#draft').fill('טיוטה');
  const tray=p.locator('#waUpload'),go=tray.locator('.selPrimary'),current=tray.locator('.waLocate');
  const field=k=>tray.locator('input[name='+k+']');
  const show=async()=>{await p.locator('#photo').tap();await tray.locator('[data-attach=place]').tap()};
  const sends=()=>p.evaluate(()=>requests.filter(r=>r.op==='sendPlace'));
  await show();assert.equal(await current.count(),0);assert(await go.isDisabled());
  await field('lat').fill('https://invalid.example');assert(await go.isDisabled());
  await field('lat').fill('91, -181');assert(await go.isDisabled());
  await field('lon').fill('-1.2345678912, 2.341234569');assert(await go.isEnabled());
  await field('title').fill('Example');await field('address').fill('Test place');
  assert.equal(await tray.locator('.waPlacePreview bdi').innerText(),'-1.2345678912, 2.341234569');
  if(process.env.SHOTS){await p.waitForTimeout(350);await p.screenshot({path:path.join(process.env.SHOTS,'place.png')})}
  assert.equal((await sends()).length,0);await go.tap();
  await p.waitForFunction(()=>!document.querySelector('.waPlace .selPrimary').disabled);
  assert.equal(await field('title').inputValue(),'Example');
  assert.deepEqual(await sends(),[{op:'sendPlace',jid:'111@s.whatsapp.net',place:{name:'Example',address:'Test place',lat:-1.2345678912,lon:2.341234569}}]);
  await p.keyboard.press('Escape');await tray.waitFor({state:'hidden'});
  await p.evaluate(()=>window.GenieWhatsApp.desktop=true);await show();
  assert.equal(await p.evaluate(()=>fixes),0);await current.tap();await p.evaluate(()=>failFix());
  assert.equal(await p.evaluate(()=>fixes),1);assert(await go.isDisabled());
  await current.tap();await field('lon').fill('0,0');await p.evaluate(()=>finishFix());
  assert.equal(await field('lat').inputValue(),'0','late fix replaced typed coordinates');
  await current.tap();await p.evaluate(()=>{window.approve=true;finishFix()});
  assert.equal(await field('lat').inputValue(),'-1.23000002');assert.equal((await sends()).length,1);
  await go.tap();await tray.waitFor({state:'hidden'});
  assert.equal((await sends()).length,2);assert.equal(await p.locator('#draft').inputValue(),'טיוטה');
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Static pin preview, cancellation, explicit single fixes, stale fix suppression and draft preserved.')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
