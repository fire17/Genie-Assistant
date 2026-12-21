// Synthetic linked chats only. Exercise the Android panel callback and the
// touch path used by the browser or a thread using shared media controls.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require('playwright-core');

async function check(browser,html,native,dir){
 const mixed=!native&&dir==='ltr';
 const page=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(5500);
 await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await page.addInitScript(({native,mixed})=>{
  if(mixed)localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{sms:true}}));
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
  const now=Date.now();
  if(mixed)window.GenieSms={request(id,raw){
   const result=({state:{enabled:true,contacts:true},
    list:{chats:[{jid:'fixture@sms',phone:'+15550100001',name:'Example 0',at:now-400,text:'Other source',canSend:true}]},
    thread:{messages:[{id:'file',at:now-400,text:'Other source'}]}})[JSON.parse(raw).op]||{};
   queueMicrotask(()=>smsReply(id,JSON.stringify(result)))
  }};
  window.GenieWhatsApp={videoApp(jid){window.handoff=jid},request(id,raw){
   const req=JSON.parse(raw);operations.push(req.op);
   let result={};
   switch(req.op){
    case 'state':result={phase:'online',linked:true,rev:1};break;
    case 'list':result.chats=Array.from({length:12},(_,i)=>({jid:(i?'test'+i:'15550100001')+'@s.whatsapp.net',name:'Example '+i,text:'Fixture',at:now-i*1000}));break;
    case 'thread':result.messages=[
     {id:'msg',text:'Example text 🧑🏽‍🚀 🧑🏽‍🚀',kind:'text',at:now,reactions:[{emoji:'👍',count:1}]},
     {id:'file',kind:'file',at:now-200,mine:document.getElementById('stage').dir==='ltr',filename:'Sample.apk',text:'Sample.apk',caption:'One caption\nwith two lines',size:2048,canSave:true,thumbRev:'fixture'},
     {id:'clip',kind:'video',text:'Video',caption:'',at:now-1000,width:640,height:360,seconds:8}
    ];break;
    case 'document':result.token='T'.repeat(26);break;
    case 'pollDocument':result={status:'ready',filename:'Sample.apk',size:2048};break;
    case 'documentOpen':result.opened=true;break;
    case 'preview':case 'avatar':break;
   }
   setTimeout(()=>waReply(id,JSON.stringify(result)),8)
  }};
  window.layer=name=>scene.layers.find(l=>l.kind===name);
  window.hit=(name,selector)=>{
   const layer=window.layer(name),el=document.querySelector(selector);
   if(!layer||!el)return null;
   const {left,top,width,height}=el.getBoundingClientRect();
   const badge=el.matches('.bubble')&&el.querySelector('.waReactions')?.getBoundingClientRect();
   const hitHeight=badge?Math.max(height,badge.bottom-top):height;
   return layer.taps.find(({b})=>Math.abs(b[0]+layer.b[0]-left)<1&&Math.abs(b[1]+layer.b[1]-layer.top-top)<1&&
    Math.abs(b[2]-width)<1&&Math.abs(b[3]-hitHeight)<1)
  }
 },{native,mixed});
 const chat='#chatRows .contact',bubble='[data-wa-id=msg] .bubble',media='[data-wa-id=clip] .waPreview';
 const menu=page.locator('#pickBar'),cancel=menu.locator('[data-act=cancel]');
 const cdp=await page.context().newCDPSession(page);
 const touch=(type,point)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
 const center=async selector=>{
  const b=await page.locator(selector).first().boundingBox();
  return {x:b.x+b.width/2,y:b.y+b.height/2}
 };
 async function nativeAction(name,selector,action){
  await page.waitForFunction(([name,selector])=>!!hit(name,selector),[name,selector]);
  const control=await page.evaluate(([name,selector])=>hit(name,selector),[name,selector]);
  assert.equal(control.hold,true,'Android long-click missing on '+selector);
  await page.evaluate(([id,event])=>panelClient.action(id,event,0),[control.id,action]);
  return control.id
 }
 async function hold(name,selector,item){
  await page.locator(selector).first().waitFor();
  const action=menu.locator('[data-act='+item+']');
  if(native){
   const stale=await nativeAction(name,selector,'hold');
   await action.waitFor();
   assert.equal(await page.evaluate(()=>scene.layers.length),0,'Native layer covers the menu');
   await page.evaluate(id=>panelClient.action(id,'tap',0),stale)
  }else{
   await touch('touchStart',await center(selector));
   try{await action.waitFor()}finally{await touch('touchEnd')}
  }
  assert(await page.locator('#chatActions').isHidden());
  assert(await action.isVisible(),'A hold must not trigger a tap on release');
  await cancel.click();await menu.waitFor({state:'hidden'})
 }
 async function fileHolds(){
  const row='[data-wa-id=file]',head=row+' .waDocHead',save=row+' .waDocSave',caption=row+' .caption';
  const count=()=>menu.locator('strong').innerText();
  const tint=()=>page.locator(row+' .waDocPanel').evaluate(el=>getComputedStyle(el).backgroundColor);
  const normal=await tint();
  if(mixed)await page.locator('.post[data-feed=sms]').waitFor();
  for(const part of [head,save,caption]){
   const point=await center(part);
   if(part!==caption){
    const {x,width}=await page.locator(row+' .bubble').boundingBox();
    point.x=x+((part===head)===(dir==='ltr')?2:width-2);
    assert(await page.evaluate(({x,y,part})=>!!document.elementFromPoint(x,y)?.closest(part),{...point,part}),
     'The file and download buttons reach the outer edges of the message')
   }
   // Android has a hit box for each button and one for the whole bubble.
   // Returning with Back does not send a pointerdown to the shared renderer.
   if(native){
    const id=await nativeAction('history',part===caption?row+' .bubble':part,'hold');
    await page.evaluate(id=>panelClient.action(id,'tap',0),id)
   }else await touch('touchStart',point);
   try{
    await menu.locator('[data-act=copy]').waitFor();
    assert.equal(await count(),'1');
    assert.notEqual(await tint(),normal,'The file strip must show the selected state before release');
    assert(await page.locator(row+'.picked .bubble[aria-pressed=true]').evaluate(el=>{
     const row=el.closest('.post'),band=getComputedStyle(row,'::before'),history=row.parentElement;
     return band.content==='""'&&band.boxShadow!=='none'&&Number(band.zIndex)>0&&
      parseFloat(band.height)>=row.offsetHeight&&history.scrollWidth===history.clientWidth&&
      el.contains(row.querySelector('.waDocPanel'))&&el.contains(row.querySelector('.caption'))
    }),'One full-width band covers the file and caption');
   }finally{if(!native)await touch('touchEnd')}
   assert.equal(await count(),'1');
   if(part===caption){
    await page.locator(bubble).tap();
    assert.equal(await count(),'2');
    if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,'selected-'+dir+'.png')});
    if(mixed){
     await page.locator('.post[data-feed=sms] .bubble').tap();
     assert.equal(await count(),'2','An unrelated provider row cannot join a WhatsApp action')
    }
    for(const selector of [save,head,caption]){
     await page.locator(selector).tap();
     assert.equal(await count(),'1');
     assert.equal(await tint(),normal);
     const {x,y,width,height}=await page.locator(row).boundingBox();
     await page.touchscreen.tap(x>40?24:x+width+24,y+height/2);
     assert.equal(await count(),'2','The empty part of the row can toggle the same message')
    }
   }
   assert(await page.evaluate(()=>chatSelection.back()));
   await menu.waitFor({state:'hidden'})
  }
  assert.deepEqual(await page.evaluate(()=>operations.filter(op=>/document/i.test(op))),[]);
  if(native)await nativeAction('history',head,'tap');else await page.locator(head).tap();
  await page.waitForFunction(()=>operations.includes('documentOpen'));
  assert.deepEqual(await page.evaluate(()=>operations.filter(op=>/document/i.test(op))),['document','pollDocument','documentOpen'])
 }
 try{
  await page.goto('https://appassets.androidplatform.net/index.html');
  await page.evaluate(dir=>{
   deviceInsets(390,900,32,24,0);
   document.getElementById('stage').dir=dir
  },dir);
  await page.locator(chat).first().waitFor();
  if(!native){
   // A slow scroll that outlasts the hold timer must remain a scroll.
   const point=await center('#chatRows .contact:nth-child(3)');
   await touch('touchStart',point);
   await touch('touchMove',{...point,y:point.y-60});
   await page.waitForTimeout(700);await touch('touchEnd');
   assert(await menu.isHidden());
   await page.locator('#contacts').evaluate(el=>el.scrollTop=0)
  }
  await hold('contacts',chat,'pin');
  assert.equal(await page.evaluate(()=>operations.some(op=>op==='thread'||op==='readThrough')),false);
  if(native)await nativeAction('contacts',chat,'tap');else await page.locator(chat).first().tap();
  await page.locator(bubble).waitFor();
  await page.waitForFunction(()=>document.getElementById('room').getBoundingClientRect().left===0);
  if(native){
   assert(await page.evaluate(()=>!layer('header')?.taps.some(t=>t.hold)));
   await page.waitForFunction(()=>hit('header','#waVideoDial')&&hit('header','#waDial'));
   await page.evaluate(()=>panelClient.action(hit('header','#waVideoDial').id,'tap',0))
  }else await page.locator('#waVideoDial').tap();
  assert.equal(await page.evaluate(()=>window.handoff),'15550100001@s.whatsapp.net');
  const actions=await Promise.all(['#waVideoDial','#waDial','#roomMore'].map(center));
  const side=dir==='ltr'?1:-1;
  assert((actions[1].x-actions[0].x)*side>=44&&(actions[2].x-actions[1].x)*side>=44);
  if(native){
   await page.evaluate(()=>{const b=document.querySelector('#send');b.hidden=b.disabled=false;document.querySelector('#record').hidden=true});
   await page.waitForFunction(()=>!!layer('send'));
   await page.evaluate(()=>document.querySelector('#glass').dataset.feedRoute='sms');
   await page.waitForFunction(()=>!layer('send')&&!!layer('draft'));
   await page.waitForFunction(()=>!!layer('draft')?.sendHit);
   assert(await page.evaluate(()=>{
    const {b,sendHit:[x,y,w,h]}=layer('draft'),r=document.querySelector('#send').getBoundingClientRect();
    return Math.abs((b[0]+x+w/2)*innerWidth/390-r.left-r.width/2)<1&&
     Math.abs((b[1]+y+h/2)*innerWidth/390-r.top-r.height/2)<1
   }),'Native focus protection must cover exactly the shared Send target');
   await page.evaluate(()=>delete document.querySelector('#glass').dataset.feedRoute);
   await page.waitForFunction(()=>!!layer('send'));
   assert(!await page.evaluate(()=>layer('draft').sendHit),'Native button must release the shared gesture guard');
   await page.evaluate(()=>{const b=document.querySelector('#send');b.hidden=b.disabled=true;document.querySelector('#record').hidden=false})
  }
  // The empty space beside a message supports hold and swipe, without
  // turning an ordinary tap into a click on its contents.
  async function inGutter(action){
   await page.waitForFunction(()=>!!layer('history'));
   await page.evaluate(([selector,action])=>{
    const l=layer('history'),card=hit('history',selector);
    const gutter=l.taps.find(t=>t.bubble===card.id&&t.b[0]===0&&t.b[2]===l.b[2]&&t.hold);
    if(!gutter)throw Error('Missing full-width gesture target');
    const badge=hit('history',selector+' .waReactions');
    if(!badge||badge.b[1]+badge.b[3]>gutter.b[1]+gutter.b[3]+1)throw Error('Reaction detached from swipe area');
    panelClient.action(gutter.id,action,0)
   },[bubble,action])
  }
  const gutterPoint=async()=>{
   const b=await page.locator(bubble).boundingBox();
   return {x:b.x>40?20:365,y:b.y+b.height/2}
  };
  if(native){
   await inGutter('hold')
  }else{
   await touch('touchStart',await gutterPoint())
  }
  await page.locator('.reactionFloat').waitFor();
  if(!native)await touch('touchEnd');
  await cancel.click();
  await hold('history',bubble,'copy');
  await hold('history',media,'reply');
  if(native){
   await page.waitForFunction(()=>!!layer('history'));
   assert(await page.evaluate(([bubble,media])=>{
    const text=hit('history',bubble),video=hit('history','[data-wa-id=clip] .bubble');
    return text.bubble===text.id&&hit('history',media).bubble===video.id
   },[bubble,media]),'Native gesture follows the enclosing message, even on a media button');
   await inGutter('quote')
  }
  else{
   const p=await center(bubble);
   const moved=(min,max)=>page.waitForFunction(([selector,origin,min,max])=>{
    const b=document.querySelector(selector).getBoundingClientRect(),shift=origin-b.x-b.width/2;
    return shift>min&&shift<max
   },[bubble,p.x,min,max]);
   await touch('touchStart',p);
   for(const x of [12,24,39])await touch('touchMove',{x:p.x-x,y:p.y});
   await page.locator('.quoteCue').waitFor();
   await moved(37,41); // Compositor delivery can coalesce the last two moves.
   await touch('touchCancel');
   assert(await page.locator('#quoteBox').isHidden());
   await page.waitForFunction(selector=>!document.querySelector(selector).getAnimations().length,bubble);
   const from=await gutterPoint(),sign=from.x<195?1:-1;
   await touch('touchStart',from);
   for(const x of [18,39,60,74])await touch('touchMove',{x:from.x+sign*x,y:from.y});
   await page.locator('.quoteCue.ready').waitFor();
   await moved(sign===1?-70:62,sign===1?-62:70); // Past the threshold, overdrag has resistance.
   await touch('touchEnd')
  }
  await page.locator('#quoteBox').waitFor();
  assert.match(await page.locator('#quoteBox span').textContent(),/Example text/);
  await page.evaluate(()=>deviceInsets(390,900,32,24,310));
  await page.waitForFunction(()=>{
   const r=id=>document.getElementById(id).getBoundingClientRect();
   return r('quoteBox').bottom<=r('draft').top&&r('quoteBox').top>=r('history').bottom-1&&r('draft').bottom<=590
  });
  assert.equal(await page.locator('.quoteCue,.dragQuote').count(),0);
  await page.evaluate(()=>deviceInsets(390,900,32,24,0));
  await page.locator('#cancelReply').click();
  if(native){
   // An older OS may lack only one emoji. Keep native controls outside
   // the affected list and revert cleanly once the unsupported run leaves.
   await page.waitForFunction(()=>!!layer('history'));
   const caption=page.locator(bubble+' .caption');
   const original=await caption.textContent();
   await caption.evaluate(el=>el.textContent='🫨');
   await page.waitForFunction(()=>!layer('history')&&!!layer('header')&&
    !document.querySelector('#history').hasAttribute('data-platform-paint'));
   await caption.evaluate((el,text)=>el.textContent=text,original);
   await page.waitForFunction(()=>!!layer('history'));
   assert.deepEqual(await page.evaluate(()=>probes.filter(c=>c==='🧑🏽‍🚀'||c==='🫨')),['🧑🏽‍🚀','🫨'])
  }
  assert.deepEqual(await page.evaluate(()=>operations.filter(op=>!['avatar','preview','state','list','thread','readThrough'].includes(op))),[]);
  await fileHolds();
  assert(await page.locator('#picture').isHidden());assert.deepEqual(errors,[]);
  console.log('Passed conversation, message and media holds without activation',native?'Android bridge':'touch',dir)
 }finally{await page.close()}
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-holds-'));let browser;
 try{
  const file=path.join(dir,'app.html');
  execFileSync(process.execPath,['android/pack.cjs',file]);
  const html=fs.readFileSync(file,'utf8');
  browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
  for(const direction of ['rtl','ltr'])await check(browser,html,true,direction);
  for(const direction of ['rtl','ltr'])await check(browser,html,false,direction)
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
