// Synthetic linked chats only. Exercise the Android panel callback and the
// touch path used by the browser or a thread using shared media controls.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require('playwright-core');

async function check(browser,html,native,dir){
 const page=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(5500);
 await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await page.addInitScript(native=>{
  window.scene={layers:[]};window.operations=[];window.probes=[];
  window.GenieHost={
   pinChat(){},chatTask:()=>true,leaveChatTask(){},overlay:()=>false,selected:()=>false,paired:()=>false,
   overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,sharingHealth:()=>false,linkState:()=>'offline',
   linkHealth(){},shareHealth(){},send(){},listen(){},realtime(){}
  };
  if(native)Object.assign(GenieHost,{
   panelArt(){},clearPanels(){throw Error('Unexpected native fallback')},
   panelGlyphs(raw){
    const glyphs=JSON.parse(raw);
    probes.push(...glyphs);
    return glyphs.map(c=>c==='🫨'?'0':'1').join('')
   },
   panels(json){
    const next=JSON.parse(json);
    next.layers=next.layers.map(layer=>typeof layer==='number'?scene.layers.find(x=>x.id===layer):layer);
    window.scene=next;return true
   }
  });
  const now=Date.now();window.changes=[];window.fail=false;
  const people=Array.from({length:14},(_,i)=>({jid:'test'+i+'@s.whatsapp.net',name:'Example '+i,text:'Fixture',at:now-i*1000,unread:i?0:6}));
  window.GenieWhatsApp={request(id,raw){
   const req=JSON.parse(raw);operations.push(req.op);
   let result={};
   switch(req.op){
    case 'state':result={phase:'online',linked:true,rev:1};break;
    case 'list':result.chats=people;break;
    case 'archive':case 'seen':{
     changes.push(req);
     if(fail){result.error='offline';break}
     const t=people.find(x=>x.jid===req.jid);
     if(req.op==='archive')t.archived=req.flag;
     else if(req.swipe.at!==t.at||req.swipe.was!==t.unread)result.error='changed';
     else t.unread=req.swipe.to;
     break
    }
    case 'thread':result.messages=[
     {id:'msg',text:'Example text 🧑🏽‍🚀 🧑🏽‍🚀',kind:'text',at:now},
     {id:'clip',kind:'video',text:'Video',caption:'',at:now-1000,width:640,height:360,seconds:8}
    ];break;
    case 'preview':case 'avatar':break;
   }
   setTimeout(()=>waReply(id,JSON.stringify(result)),8)
  }};
  window.layer=name=>scene.layers.find(l=>l.kind===name);
  window.hit=(name,selector)=>{
   const layer=window.layer(name),el=document.querySelector(selector);
   if(!layer||!el)return null;
   const {left,top,width,height}=el.getBoundingClientRect();
   return layer.taps.find(({b})=>Math.abs(b[0]+layer.b[0]-left)<1&&Math.abs(b[1]+layer.b[1]-layer.top-top)<1&&
    Math.abs(b[2]-width)<1&&Math.abs(b[3]-height)<1)
  }
 },native);
 const chat='#chatRows .contact',first=page.locator(chat).first();
 const action=page.locator('#quickChatAction'),undo=page.locator('#quickChatUndo button').first();
 const archive=dir==='rtl'?1:-1;
 const cdp=await page.context().newCDPSession(page);
 const touch=(type,point)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
 const center=async()=>{
  const b=await first.boundingBox();
  return {x:b.x+b.width/2,y:b.y+b.height/2}
 };
 async function move(x,y=0,cancel=false){
  const p=await center();
  await touch('touchStart',p);
  for(const f of [.3,.7,1])await touch('touchMove',{x:p.x+x*f,y:p.y+y*f});
  await touch(cancel?'touchCancel':'touchEnd')
 }
 async function reveal(sign){
  if(native){
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   await page.waitForFunction(el=>!!hit('contacts',el),chat);
   await page.evaluate(([el,sign])=>panelClient.action(hit('contacts',el).id,'chatSwipe',sign),[chat,sign]);
   await page.waitForFunction(()=>!layer('contacts')&&!!layer('header'))
  }else await move(101*sign);
  await action.waitFor();
  assert((await action.boundingBox()).x*(sign>0?1:-1)<(sign>0?50:-210));
 }
 const writes=()=>page.evaluate(()=>changes.length);
 async function shot(name){
  if(process.env.SHOTS&&!native){
   await page.waitForTimeout(260);
   await page.screenshot({path:path.join(process.env.SHOTS,name+'-'+dir+'.png')})
  }
 }
 try{
  await page.goto('https://appassets.androidplatform.net/index.html');
  await page.evaluate(dir=>{deviceInsets(390,900,32,24,0);document.querySelector('#stage').dir=dir},dir);
  await first.waitFor();await first.locator('.count').waitFor();
  if(!native){
   await move(32);
   await move(95,0,true);
   assert(await action.isHidden());
   await move(-12,-91);
   assert(await action.isHidden());assert(await page.locator('#pickBar').isHidden());
   await page.waitForTimeout(480);await page.locator('#contacts').evaluate(el=>el.scrollTop=0);
   await page.waitForTimeout(120);
   const p=await center();await touch('touchStart',p);await page.locator('#pickBar').waitFor();await touch('touchEnd');
   await move(108);assert(await action.isHidden());
   // An Android browser may omit a compatibility click after a gesture.
   await page.locator('#pickBar [data-act=cancel]').evaluate(el=>{
    el.addEventListener('click',e=>e.stopImmediatePropagation(),true)
   });
   await page.evaluate(()=>{
    window.cancelTrace=[];
    for(const type of ['pointerdown','pointerup','pointercancel','touchstart','touchend','touchcancel','click'])
     document.addEventListener(type,e=>cancelTrace.push([type,e.target.tagName,e.target.closest('button')?.dataset.act]),true);
   });
   await page.locator('#pickBar [data-act=cancel]').tap();
   // A touchend can be acknowledged before the browser dispatches its
   // synthesized click. Swipes must remain disabled until selection exits.
   await page.locator('#pickBar').waitFor({state:'hidden'}).catch(async err=>{
    console.error('Cancel input sequence',await page.evaluate(()=>cancelTrace));throw err
   });
   assert.equal(await page.locator('#glass').getAttribute('data-picking'),null);
   assert.equal(await first.getAttribute('aria-pressed'),null);
  }
  assert.equal(await writes(),0);
  await reveal(archive);assert(await action.evaluate(b=>b.classList.contains('quickArchive')));
  assert.equal(await writes(),0);
  await shot('archive');
  await page.keyboard.press('Escape');assert(await action.isHidden());
  await reveal(-archive);assert(await action.evaluate(b=>b.classList.contains('quickRead')));
  await action.evaluate(el=>el.addEventListener('click',e=>e.stopImmediatePropagation(),{capture:true,once:true}));
  assert.equal(await writes(),0);await action.tap();await undo.waitFor();
  assert.equal(await first.locator('.count').count(),0);
  await shot('undo');
  await undo.tap();await undo.waitFor({state:'hidden'});
  await first.locator('.count').waitFor();assert.equal(await first.locator('.count').textContent(),'6');
  assert.equal(await writes(),2);
  await reveal(archive);await action.tap();await undo.waitFor();
  assert.equal(await first.locator('strong').textContent(),'Example 1');
  await undo.tap();await first.locator('.count').waitFor();
  assert.equal(await first.locator('strong').textContent(),'Example 0');
  assert.deepEqual(await page.evaluate(()=>changes.map(x=>[x.op,x.flag])),[['seen',false],['seen',true],['archive',true],['archive',false]]);
  await page.evaluate(()=>window.fail=true);await reveal(archive);await action.tap();
  await page.locator('#notice').waitFor();assert.equal(await first.locator('strong').textContent(),'Example 0');
  assert(await undo.isHidden());
  assert.deepEqual(await page.evaluate(()=>operations.filter(op=>!['avatar','state','list','archive','seen'].includes(op))),[]);
  assert.deepEqual(errors,[]);
  console.log('Inbox swipe reveal, guarded read, archive, undo, cancellation and offline errors passed',native?'native':'touch',dir)
 }finally{await page.close()}
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-swipe-'));let browser;
 try{
  const file=path.join(dir,'app.html');
  execFileSync(process.execPath,['android/pack.cjs',file]);
  const html=fs.readFileSync(file,'utf8');
  browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
  for(const direction of ['rtl','ltr'])for(const native of [false,true])await check(browser,html,native,direction)
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
