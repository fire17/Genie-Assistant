// Exercise the actual room layout without a paired account. Use the longest
// strip with a pinned message and unread boundary, then rotate and type.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright-core');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-room-filters-')),file=path.join(dir,'chat.html');
(async()=>{
 let browser;
 try{
  execFileSync(process.execPath,['android/pack.cjs',file]);
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({viewport:{width:390,height:860},isMobile:true,hasTouch:true});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(4500);
  await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await page.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
    overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){}}
  });
  await page.goto('https://appassets.androidplatform.net/index.html');
  const q=s=>page.locator(s).first(),history=q('#history'),bar=q('#roomFilters');
  async function size(width,height){
   await page.setViewportSize({width,height});
   await page.evaluate(args=>deviceInsets(...args),[width,height,24,16,0,width>height?32:0,width>height?8:0]);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  }
  async function keyboard(open){
   if(open)await q('#draft').focus();else await q('#draft').blur();
   await page.evaluate(async open=>{
    for(const step of open?[80,240]:[240,80]){
     deviceInsets(390,860,24,16,step,0,0,-1,true);
     await new Promise(requestAnimationFrame)
    }
    deviceInsets(390,860,24,16,open?320:0)
   },open);
   await page.waitForFunction(open=>{
    const bar=document.getElementById('roomFilters');
    return !bar.getAnimations().length&&(open?!bar.clientHeight&&getComputedStyle(bar).visibility==='hidden':bar.clientHeight===44)
   },open)
  }
  await size(390,860);
  await q('#contacts .contact').tap();
  await q('#history .post').waitFor();
  await page.evaluate(()=>Promise.all([document.fonts.ready,...document.getElementById('room').getAnimations().map(a=>a.finished)]));
  await page.evaluate(()=>{
   const h=document.getElementById('history'),post=h.querySelector('.post');
   for(let i=0;i<40;i++)h.append(post.cloneNode(true));
   const unread=document.createElement('div');
   unread.className='day waUnread';unread.textContent='1 unread message';h.lastChild.before(unread);
   const pin=document.getElementById('waPinned');
   pin.hidden=false;pin.querySelector('bdi').textContent='Pinned message';
   const providers=['whatsapp','telegram','sms','genie','gmail','telegram'];
   const refresh=id=>roomFilters.show(providers,id,refresh);
   refresh('unknown');
   h.scrollTop=h.scrollHeight
  });
  const selected='#roomFilters button[aria-pressed=true]';
  assert.equal(await page.locator('#roomFilters [data-channel]').count(),6);
  assert.equal(await page.locator('#roomFilters .feedMark').count(),5);
  async function check(channel){
   const [head,row,key,pin,h]=await Promise.all(['.roomHead','#roomFilters',selected,'#waPinned','#history'].map(s=>q(s).boundingBox()));
   assert.equal(await q(selected).getAttribute('data-channel'),channel);
   assert(head.y+head.height<=row.y+1&&row.height>=36&&row.y+row.height<=pin.y+1&&pin.y+pin.height<=h.y+1);
   assert(key.x>=row.x+8&&key.x+key.width<=row.x+row.width-8&&key.height>=30);
   assert(h.height>70)
  }
  const bottom=()=>history.evaluate(h=>h.scrollHeight-h.scrollTop-h.clientHeight<4);
  for(const dir of ['ltr','rtl']){
   await page.evaluate(dir=>document.getElementById('stage').dir=dir,dir);
   await check('all');
   assert.equal(await q(selected).textContent(),dir==='ltr'?'All':'הכול');
   await q('#roomFilters [data-channel=gmail]').tap();
   await check('gmail');
   await size(812,375);await check('gmail');
   await size(390,860);await check('gmail');
   await q('#roomFilters [data-channel=all]').tap();
   await check('all');
   const before=await bar.boundingBox();
   await history.evaluate(h=>h.scrollTop=100);
   assert.deepEqual(await bar.boundingBox(),before);
   await keyboard(true);await keyboard(false);
   assert.equal(await history.evaluate(h=>h.scrollTop),100);
   await history.evaluate(h=>h.scrollTop=h.scrollHeight);
   await keyboard(true);assert(await bottom());
   await keyboard(false);
   await check('all');assert(await bottom());
   await page.emulateMedia({reducedMotion:'reduce'})
  }
  await page.evaluate(()=>roomFilters.show(['sms','sms'],'all',()=>{}));
  assert(await bar.isHidden());assert.equal(await page.locator('#roomFilters button').count(),0);
  assert.deepEqual(errors,[]);
  console.log('Room filters passed both directions, pin, unread, overflow, rotation and IME')
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exitCode=1})
