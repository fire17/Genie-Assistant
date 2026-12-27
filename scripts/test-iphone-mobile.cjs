// The standalone app runs entirely against local synthetic fixtures.
// Build with node scripts/iphone.cjs before running this suite.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright-core');
const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
const {routeApp,seed}=require('./test-iphone-chats.cjs');
assert(read('docs/iphone/app.css').includes(read('src/iphone/mobile.css')),'Rebuild the installed app first');
const phones=[
 [320,480],[320,568],[375,667],[390,844,47,34],[430,932,59,34],
 [768,1024,24,20],[899,1100],[480,300],[568,320],[568,320,0,20,44],
 [667,375],[667,375,0,21,47],[812,375,0,21,44],[844,390,0,21,47],[932,430,0,21,59]
];
async function exercise(browser,locale){
 const p=await browser.newPage({locale,viewport:{width:390,height:844},isMobile:true,hasTouch:true,
  serviceWorkers:'block',reducedMotion:'reduce'});
 const errors=[];
 p.on('pageerror',error=>errors.push(error.message));
 p.setDefaultTimeout(5000);
 await p.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
 await routeApp(p);
 await p.addInitScript(()=>localStorage.setItem('genie.iphone.welcome.v1','1'));
 await p.goto(locale==='he-IL'?'https://test.invalid/':'https://test.invalid/iphone/app.html');
 await p.locator('.iphoneWelcome').waitFor();
 const rtl=locale==='he-IL';
 assert.equal(await p.locator('#stage').getAttribute('dir'),rtl?'rtl':'ltr');
 let device;
 const tap=sel=>p.locator(sel).first().tap();
 const settle=()=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 async function resize([width,height,top=0,bottom=0,left=0,right=left]){
  device=locale+' '+width+'×'+height+' insets '+left+'/'+right;
  await p.setViewportSize({width,height});
  await p.evaluate(({top,bottom,left,right})=>{
   document.querySelector('.iphoneInsets').style.padding=top+'px '+right+'px '+bottom+'px '+left+'px';
   window.dispatchEvent(new Event('resize'))
  },{top,bottom,left,right});
  await settle()
 }
 async function keyboard(height=0,y=0){
  await p.evaluate(({height,y})=>{
   const v=visualViewport;
   if(height){
    Object.defineProperty(v,'height',{configurable:true,get:()=>height});
    Object.defineProperty(v,'offsetTop',{configurable:true,get:()=>y})
   }else{delete v.height;delete v.offsetTop}
   v.dispatchEvent(new Event('resize'))
  },{height,y});
  await settle();
  assert.equal(await p.locator('#stage[data-ime]').count(),height?1:0,device+' keyboard')
 }
 async function fit(selector){
  const {count,issues}=await p.evaluate(selector=>{
   const nodes=[...document.querySelectorAll(selector)].filter(el=>el.getClientRects().length);
   const rects=nodes.map(el=>el.getBoundingClientRect()),issues=[];
   const view=visualViewport,safe=getComputedStyle(document.querySelector('.iphoneInsets'));
   const inset=document.querySelector('#stage[data-ime]')?0:parseFloat(safe.paddingBottom);
   const title=node=>node.id||node.className||node.tagName;
   rects.forEach((rect,i)=>{
    const tabs=nodes[i].closest('#appDock')&&innerWidth<500&&innerHeight>innerWidth;
    const bottom=view.offsetTop+view.height-(tabs?Math.min(16,inset):inset);
    if(rect.top<view.offsetTop+parseFloat(safe.paddingTop)-1||rect.bottom>bottom+1||
       rect.left<parseFloat(safe.paddingLeft)-1||rect.right>innerWidth-parseFloat(safe.paddingRight)+1||
       !rect.width||!rect.height)issues.push('outside '+title(nodes[i]));
    for(let j=0;j<i;j++){
     const other=rects[j];
     if(Math.min(rect.right,other.right)-Math.max(rect.left,other.left)>1&&
        Math.min(rect.bottom,other.bottom)-Math.max(rect.top,other.top)>1)
      issues.push('overlap '+title(nodes[i])+' and '+title(nodes[j]))
    }
   });
   return {count:nodes.length,issues}
  },selector);
  assert(count,device+' missing '+selector);
  assert.deepEqual(issues,[],device+' '+issues.join(', '))
 }
 async function sourceFit(){
  const details=await p.evaluate(()=>{
   const visible=[...document.querySelectorAll('#sourceStrip .sourceName')].filter(n=>n.offsetWidth);
   const active=document.querySelector('#sourceStrip button[aria-pressed=true] .sourceName');
   const search=document.querySelector('#searchBox'),style=getComputedStyle(search);
   const textWidth=search.offsetWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
   return {textWidth,visible:visible.length,active:visible.includes(active),clipped:visible.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.textContent)}
  });
  assert(details.textWidth>=76,device+' usable search width '+details.textWidth);
  assert(details.active,device+' missing active channel');
  assert.deepEqual(details.clipped,[],device+' abbreviated channel labels');
  if(p.viewportSize().width>=812)assert(details.visible>1,device+' missing wide channel labels')
 }
 for(const phone of phones){
  await resize(phone);
  await fit('#inbox .lookup,#magicButton,#compose,#chatKinds,#sourceSettings,#inboxMore,.iphoneWelcome button,#appDock button');
  // Off-screen channels live inside the scroller. The anchors and
  // scroller itself must fit, including in compact landscape.
  await fit('#sourceStrip>.sourceChoice,#sourceStrip .sourceRail,#sourceGridKey');
  await sourceFit();
  assert(await p.evaluate(()=>['#stage','#glass','#appDock'].every(sel=>
   Math.abs(document.querySelector(sel).getBoundingClientRect().bottom-innerHeight)<1)),device+' full height')
 }
 // The compact bar must have a real swipe range, not six shrunken
 // buttons. Exercise touch in Chrome and the shared drag path in WebKit.
 await resize([390,844,47,34]);
 const rail=p.locator('#sourceStrip .sourceRail');
 const anchors=()=>p.locator('#sourceStrip>button').evaluateAll(list=>list.map(b=>b.getBoundingClientRect().x));
 const pinned=await anchors(),box=await rail.boundingBox();
 const bounds=await rail.evaluate(r=>{
  const rect=r.getBoundingClientRect();
  const inside=[...r.children].filter(b=>{
   const t=b.getBoundingClientRect();
   return t.left>=rect.left-1&&t.right<=rect.right+1
  });
  return [inside.length,r.scrollWidth-r.clientWidth,getComputedStyle(r).touchAction]
 });
 assert.equal(bounds[0],4,device+' first four channels');
 assert(bounds[1]>60&&bounds[2].includes('pan-x'),device+' horizontal touch range '+bounds);
 const cdp=browser.browserType()===chromium?await p.context().newCDPSession(p):null;
 async function slide(end){
  const point=t=>({x:box.x+box.width*(rtl===end ? .15+.7*t : .85-.7*t),y:box.y+box.height/2});
  if(cdp){
   const send=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
   await send('touchStart',[point(0)]);
   for(let i=1;i<=7;i++)await send('touchMove',[point(i/7)]);
   await send('touchEnd',[])
  }else{
   const from=point(0),to=point(1);
   await p.mouse.move(from.x,from.y);await p.mouse.down();
   await p.mouse.move(to.x,to.y,{steps:6});await p.mouse.up()
  }
  await p.waitForFunction(end=>{
   const r=document.querySelector('.sourceRail'),offset=Math.abs(r.scrollLeft);
   return end?offset>=r.scrollWidth-r.clientWidth-2:offset<2
  },end);
  await p.evaluate(()=>window.sourceStrip.render());await settle();
  assert.deepEqual(await anchors(),pinned,device+' Main and grid moved');
  assert.equal(await p.getAttribute('#sourceStrip>.sourceChoice','aria-pressed'),'true');
  assert(await rail.evaluate((r,end)=>{
   const b=end?r.lastElementChild:r.firstElementChild,t=b.getBoundingClientRect();
   return b.contains(document.elementFromPoint(t.x+t.width/2,t.y+t.height/2))&&
    r.classList.contains(end?'moreStart':'moreEnd')&&!r.classList.contains('sorting')
  },end),device+' swipe endpoint unavailable')
 }
 await slide(true);await slide(false);
 await slide(true);
 if(cdp)await cdp.detach();
 await rail.locator('button').last().tap();await settle();
 assert(await rail.evaluate(r=>{
  const b=r.lastElementChild,t=b.getBoundingClientRect(),bounds=r.getBoundingClientRect();
  return b.getAttribute('aria-pressed')==='true'&&t.left>=bounds.left-1&&t.right<=bounds.right+1
 }),device+' last selected channel must be fully visible');
 await tap('#sourceStrip>.sourceChoice');await settle();
 assert(await rail.evaluate(r=>Math.abs(r.scrollLeft)<2),device+' Main resets the strip');
 // Exercise actual handset controls in the installed build, including
 // touch, keyboard, reload and both languages with the rail open.
 const choose=async kind=>{
  if(await p.getAttribute('#chatKinds','aria-expanded')==='false')await tap('#chatKinds button:not(:disabled)');
  await tap('#chatKinds [data-kind='+kind+']');await settle();
  assert.equal(await p.getAttribute('#chatKinds','data-kind'),kind)
 };
 const option=async (en,he)=>{
  await tap('#inboxMore');
  await p.locator('#menu button').filter({hasText:rtl?he:en}).first().tap();
  await settle()
 };
 await resize([390,844,47,34]);
 await choose('agents');await choose('people');await choose('both');
 await option('Chat selector','בורר שיחות');
 await tap('.kindGroup:nth-child(2) button:last-child');await p.touchscreen.tap(45,650);
 await p.reload();await p.locator('.iphoneWelcome').waitFor();
 assert.equal(await p.getAttribute('#chatKinds','aria-expanded'),'true');
 for(const phone of phones){
  await resize(phone);
  await fit('#inbox .lookup,#compose,#chatKinds button,#sourceSettings,#inboxMore');
 }
 await resize([390,844,47,34]);
 await p.locator('#chatKinds [data-kind=both]').press('End');
 await p.keyboard.press('Enter');
 assert.equal(await p.getAttribute('#chatKinds','data-kind'),'agents');
 await choose('both');
 await option('Chat selector','בורר שיחות');
 await tap('.kindGroup:nth-child(2) button:first-child');await p.touchscreen.tap(45,650);
 await option('Media & storage','מדיה ואחסון');
 await tap('.msPanel button[value=off]');
 assert.equal(await p.locator('.msPanel button[value=off]').first().getAttribute('aria-pressed'),'true');
 await tap('#chatInfo .infoBar button');
 await option('Realtime','מצב זמן אמת');
 await p.locator('.rtSheet .rtClose').waitFor();
 assert.equal(await p.evaluate(()=>window.genieIphone.readyToUpdate()),false,'preserve a live edit across update checks');
 await fit('.rtSheet .rtClose,.rtSheet .rtFoot button');
 await tap('.rtClose');
 // Restoring from the Home Screen can leave every WebKit height short by the
 // safe area, even when the display reports portrait dimensions in landscape.
 for(const [width,height,top,bottom,left,missing,event] of [
  [390,844,47,34,0,34,'pageshow'],[844,390,0,21,47,21,'orientationchange'],
  [390,844,47,34,0,81,'focus'],[390,844,0,0,0,34,'pageshow']
 ]){
  await resize([width,height,top,bottom,left]);
  await p.evaluate(({short,event})=>{
   const probe=document.querySelector('.iphoneInsets');
   const prop=Object.getOwnPropertyDescriptor(window,'innerHeight');
   window.restoreHeight=()=>prop?Object.defineProperty(window,'innerHeight',prop):delete window.innerHeight;
   Object.defineProperty(window,'innerHeight',{value:short,configurable:true});
   Object.defineProperty(visualViewport,'height',{value:short,configurable:true});
   Object.defineProperty(screen,'width',{value:390,configurable:true});
   Object.defineProperty(screen,'height',{value:844,configurable:true});
   probe.style.height=short+'px';probe.style.minHeight='0';
   window.dispatchEvent(new Event(event))
  },{short:height-missing,event});
  await settle();
  const edge=await p.evaluate(()=>['#stage','#glass','#appDock','.dockTabs'].map(sel=>
   Math.round(document.querySelector(sel).getBoundingClientRect().bottom)));
  assert.deepEqual(edge.slice(0,3),[height,height,height],device+' restored edge');
  const inset=height>width?Math.min(16,bottom):bottom;
  assert(edge[3]<=height-inset+1&&edge[3]>=height-inset-(bottom?4:12),device+' unexpected space below tabs');
  await p.evaluate(()=>{
   window.restoreHeight();delete window.restoreHeight;delete visualViewport.height;delete screen.width;delete screen.height;
   const probe=document.querySelector('.iphoneInsets');
   probe.style.removeProperty('height');probe.style.removeProperty('min-height');
   window.dispatchEvent(new Event('resize'))
  });
  await settle()
 }
 await p.evaluate(()=>window.genieReleases.update({current:1,available:2,phase:'available'}));
 for(const phone of [[320,480],[480,300],[568,320,0,20,44],[844,390,0,21,47]]){
  await resize(phone);
  assert(await p.locator('#releaseBanner').isVisible(),device+' update unavailable');
  await fit('#releaseBanner,#inbox .lookup,#compose,#chatKinds,#sourceSettings,#inboxMore,.iphoneWelcome button,#appDock button');
  assert(await p.evaluate(()=>{
   const bottom=document.querySelector('#contacts').getBoundingClientRect().bottom;
   return [...document.querySelectorAll('.iphoneWelcome button')].every(b=>b.getBoundingClientRect().bottom<=bottom+1)
  }),device+' update clipped a welcome action')
 }
 await p.evaluate(()=>window.genieReleases.update({current:1,phase:'idle'}));
 await resize([568,320]);
 await tap('#compose');
 for(const phone of [[480,300],[568,320],[844,390,0,21,47]]){
  await resize(phone);
  await fit('#inbox .lookup,#chatKinds,#exitChat,#boxTitle')
 }
 await tap('#exitChat');
 await resize([568,320]);
 await tap('#inbox [data-inbox-source=telegram]');
 await fit('#chatRows .empty>button,#appDock button');
 for(const phone of [[568,320],[667,375,0,21,47,0],[844,390,0,21,47],[932,430,0,21,0,59]]){
  await resize(phone);
  await sourceFit();
  await fit('#inbox .lookup,#compose,#chatKinds,#sourceSettings,#inboxMore,#inbox .filters button,#appDock button')
 }
 await resize([568,320]);
 await tap('#inbox [data-inbox-source=main]');
 await tap('#sourceGridKey');
 await fit('#sourceGrid .sourceChoice,#sourceGridManage');
 await tap('#sourceGridManage');
 await p.locator('.sourceList').waitFor();
 await resize([320,568]);
 await fit('.sourceList .mainSwitch,#appDock button');
 assert(await p.evaluate(()=>[...document.querySelectorAll('.sourceList .mainSwitch')].every(button=>{
  const r=button.getBoundingClientRect();
  return button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
 })),device+' Main switches must be tappable above the dock');
 await p.reload();await p.locator('.iphoneWelcome').waitFor();
 await tap('#searchBox');await keyboard(235,10);
 await fit('#searchBox,.iphoneWelcome button');
 await keyboard();
 await tap('[data-dock=wishes]');
 await resize([568,320]);
 await fit('#dockPage .empty button,#dockPage .wishFilters button,#appDock button');
 await tap('#dockPage .pearl');
 await fit('#dockPage input,#dockPage select,#dockPage button[type=submit],#appDock button');
 await p.fill('#dockPage input','A synthetic wish');
 await keyboard(136,30);
 await fit('#dockPage input,#dockPage select,#dockPage button[type=submit]');
 await keyboard();
 await resize([320,568]);await keyboard(228);
 await fit('#dockPage input,#dockPage select,#dockPage button[type=submit]');
 await keyboard();await tap('#dockPage button[type=submit]');
 await p.locator('.wishRow').first().waitFor();
 await tap('[data-dock=projects]');
 await p.fill('#dockPage input','A synthetic project with a title longer than its header');
 await tap('#dockPage .newEntry .pearl');
 await resize([667,375]);await tap('#dockPage input');await keyboard(143);
 await fit('#dockPage input,#dockPage .newEntry .pearl,#dockPage .titlebar');
 await keyboard();await tap('[data-dock=chat]');
 await tap('.iphoneWelcome button:nth-last-child(2)');
 await p.fill('#draft','Short test message');
 await keyboard(142);await fit('#draft,#send');
 await keyboard();await resize([390,844,47,34]);await keyboard(454,32);
 await fit('#draft,#send');
 await keyboard();await resize([402,874,59,34]);
 // A Home Screen keyboard can pan the fixed shell as well as shrink the
 // visible area. Its last viewport change can arrive without a resize.
 async function panWithKeyboard(field,button){
  await p.locator(field).focus();
  await keyboard(488);
  // The document can scroll even with overflow hidden on iOS. Allow the
  // same movement in the fixture and verify that only the root is reset.
  assert.equal(await p.evaluate(()=>{
   document.body.style.setProperty('height','1400px','important');
   window.scrollTo(0,344);
   return window.scrollY
  }),344);
  await p.waitForFunction(()=>window.scrollY===0);
  await p.evaluate(()=>{
   document.body.style.removeProperty('height');
   document.body.style.transform='translateY(-344px)';
   window.dispatchEvent(new Event('scroll'))
  });
  await settle();
  await fit(field+','+button);
  const gap=()=>p.locator(button).evaluate(el=>{
   const v=visualViewport;
   return v.height+v.offsetTop-el.getBoundingClientRect().bottom
  });
  assert(Math.abs(await gap())<20,device+' keyboard gap '+button);
  await p.evaluate(()=>{
   document.body.style.removeProperty('transform');
   Object.defineProperty(visualViewport,'offsetTop',{configurable:true,value:64})
  });
  await p.waitForFunction(()=>Math.abs(document.querySelector('#stage').getBoundingClientRect().top-visualViewport.offsetTop)<1);
  assert(Math.abs(await gap())<20,device+' late keyboard pan '+button);
  assert(await p.locator(field).evaluate(el=>document.activeElement===el),device+' focus lost');
  await p.locator(field).blur();await keyboard();
  await fit(field+','+button);
  assert.equal(await p.locator('#stage').evaluate(el=>el.getBoundingClientRect().top),0)
 }
 await panWithKeyboard('#draft','#send');
 // On some iOS versions the layout viewport, 100dvh and visual viewport
 // all shrink together. There is no innerHeight - visualViewport.height.
 async function resizedShell(width,height,top,bottom,side,visible,field,button){
  await resize([width,height,top,bottom,side]);
  await p.locator(field).focus();
  await p.evaluate(({width,height,visible})=>{
   const probe=document.querySelector('.iphoneInsets'),undo=[];
   function override(target,key,value){
    const descriptor=Object.getOwnPropertyDescriptor(target,key);
    undo.push(()=>descriptor?Object.defineProperty(target,key,descriptor):delete target[key]);
    Object.defineProperty(target,key,{value,configurable:true})
   }
   override(screen,'width',Math.min(width,height));override(screen,'height',Math.max(width,height));
   override(window,'innerHeight',visible);override(visualViewport,'height',visible);
   probe.style.height=visible+'px';probe.style.minHeight='0';
   window.restoreShell=()=>{
    undo.forEach(f=>f());delete window.restoreShell;
    probe.style.removeProperty('height');probe.style.removeProperty('min-height');
    window.dispatchEvent(new Event('pageshow'))
   };
   window.dispatchEvent(new Event('resize'))
  },{width,height,visible});
  await settle();
  const distance=()=>p.locator(button).evaluate(el=>visualViewport.height-el.getBoundingClientRect().bottom);
  const gap=await distance();
  assert(gap>=0&&gap<18,device+' double inset above keyboard '+button+' '+gap);
  await fit(field+','+button);
  assert.equal(await p.locator('#stage[data-ime]').count(),1,device+' layout IME');
  assert.equal(await p.locator('#stage.landscape').count(),width>height?1:0,device+' keyboard orientation');
  await p.evaluate(()=>window.restoreShell());await settle();
  assert.equal(await p.locator('#stage[data-ime]').count(),0,device+' closed IME');
  const clearance=(await distance())-bottom;
  assert(clearance>=-1&&clearance<18,device+' resting gap '+clearance);
  assert(await p.locator(field).evaluate(el=>document.activeElement===el),device+' keyboard focus');
  await p.locator(field).blur()
 }
 for(const dimensions of [[390,844,47,34,0,458],[375,812,44,34,0,350],[320,568,20,0,0,246],[844,390,0,21,47,157]])
  await resizedShell(...dimensions,'#draft','#send');
 await resize([402,874,59,34]);
 assert.equal(await p.locator('#draft').inputValue(),'Short test message');
 // Exercise the real photo review UI with a synthetic local contact and
 // generated blank image. Never submit the attachment.
 await tap('#leaveRoom');await tap('#chatRows .contact');
 await p.evaluate(async()=>{
  const contact=document.querySelector('#chatRows .contact').chatPerson;
  contact.wa=true;
  Object.defineProperty(window.waChat,'live',{configurable:true,value:true});
  const canvas=document.createElement('canvas');canvas.width=300;canvas.height=510;
  const blob=await new Promise(resolve=>canvas.toBlob(resolve));
  const file=new File([blob],'test.png',{type:'image/png'});
  await window.waUpload.cameraFile(contact,file,'whatsapp','photo',{})
 });
 await p.fill('#waUpload textarea','Caption');
 await panWithKeyboard('#waUpload textarea','#waUpload .selPrimary');
 assert.equal(await p.locator('#waUpload textarea').inputValue(),'Caption');
 await p.evaluate(()=>window.waUpload.cancel());
 await seed(p);
 await p.reload();await p.locator('#chatRows .contact').first().waitFor();
 await p.evaluate(()=>genieDirect.open('direct-qa'));
 await p.fill('.gdCompose textarea','טיוטה / Draft');
 for(const dimensions of [[390,844,47,34,0,402],[844,390,0,21,47,165]])
  await resizedShell(...dimensions,'.gdCompose textarea','.gdCompose button:last-child');
 assert.equal(await p.locator('.gdCompose textarea').inputValue(),'טיוטה / Draft');
 await p.evaluate(()=>document.querySelector('#genieDirect').close());
 await p.locator('#genieDirect').waitFor({state:'detached'});
 // The opt-in prompt sits above conversations and should return when search ends.
 await p.evaluate(()=>{
  const offer=document.createElement('div');offer.id='waAlertOffer';
  const button=document.createElement('button');button.textContent='Enable alerts';offer.append(button);
  document.querySelector('#chatRows').before(offer)
 });
 for(const phone of [[568,320,0,20,44],[667,375,0,21,47],[844,390,0,21,47]]){
  await resize(phone);await tap('#searchBox');await keyboard(157,10);
  assert(await p.locator('#waAlertOffer').isHidden(),device+' prompt overlaps search results');
  await fit('#inbox .lookup,#chatKinds,#sourceSettings,#inboxMore,#chatRows .contact:first-child');
  await keyboard();await p.locator('#searchBox').blur();await settle();
  assert(await p.locator('#waAlertOffer').isVisible(),device+' missing opt-in prompt');
  await sourceFit()
 }
 assert.deepEqual(errors,[]);await p.close()
}
(async()=>{
 const b=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{
  for(const lang of ['en-US','he-IL'])await exercise(b,lang);
  console.log('Mobile safe areas, rotation, inbox actions, channels, Wishes, Projects and keyboard passed')
 }finally{await b.close()}
})().catch(error=>{console.error(error);process.exitCode=1})
