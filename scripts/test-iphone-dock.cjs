// Check all four tab labels, not only the synthetic full-screen canvas.
const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright-core');
const {routeApp}=require('./test-iphone-chats.cjs');
// Start with a status-bar-short visual viewport before any app JS runs.
// There is no resize or physical rotation to fix the first portrait frame.
async function cold(browser,root){
 const p=await browser.newPage({viewport:{width:393,height:852},locale:root?'he-IL':'en-US',
  isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
 p.setDefaultTimeout(5000);
 await routeApp(p);
 const css=require('node:fs').readFileSync(require('node:path').join(__dirname,'../docs/iphone/app.css'),'utf8');
 await p.route('https://test.invalid/iphone/app.css',r=>r.fulfill({contentType:'text/css',
  body:css+'\n.iphoneInsets{padding:59px 0 34px}'}));
 await p.addInitScript(()=>{
  Object.defineProperty(navigator,'standalone',{value:true});
  Object.defineProperty(screen,'width',{value:393});
  Object.defineProperty(screen,'height',{value:852});
  Object.defineProperty(visualViewport,'height',{value:793,configurable:true});
  localStorage.setItem('genie.iphone.welcome.v1','1')
 });
 await p.goto('https://test.invalid/'+(root?'':'iphone/app.html'));
 await p.locator('.iphoneWelcome').waitFor();
 const measure=()=>p.evaluate(()=>[...document.querySelectorAll('#appDock [data-dock]')].map(b=>{
  const r=b.getBoundingClientRect();
  return b.contains(document.elementFromPoint(r.x+r.width/2,r.bottom-4))?Math.round(852-r.bottom):null
 }));
 const first=await measure();
 assert.deepEqual(first,[18,18,18,18],'cold portrait before any resize');
 await p.evaluate(()=>{delete visualViewport.height});
 await p.setViewportSize({width:852,height:393});await p.locator('#stage.landscape').waitFor();
 await p.setViewportSize({width:393,height:852});await p.locator('#stage:not(.landscape)').waitFor();
 assert.deepEqual(await measure(),first,'rotation should not be needed to place tabs');
 await p.close()
}
async function run(browser,locale){
 const p=await browser.newPage({viewport:{width:390,height:844},locale,isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
 p.setDefaultTimeout(4600);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await routeApp(p);
 await p.addInitScript(()=>{
  Object.defineProperty(navigator,'standalone',{value:true});
  Object.defineProperty(screen,'width',{value:390});
  Object.defineProperty(screen,'height',{value:844});
  localStorage.setItem('genie.iphone.welcome.v1','1')
 });
 await p.goto('https://test.invalid/iphone/app.html');
 await p.locator('.iphoneWelcome').waitFor();
 const settle=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
 async function check({h=844,top=47,bottom=34,banner=false,layout=h,visible=layout,event='pageshow'}={}){
  await p.setViewportSize({width:390,height:h});
  await p.evaluate(({top,bottom,banner,layout,visible,event})=>{
   document.querySelector('.iphoneInsets').style.padding=top+'px 0 '+bottom+'px';
   Object.defineProperty(document.documentElement,'clientHeight',{value:layout,configurable:true});
   Object.defineProperty(visualViewport,'height',{value:visible,configurable:true});
   window.genieReleases.update(banner?{current:1,available:2,phase:'available'}:{current:1,phase:'idle'});
   (event==='visibilitychange'?document:window).dispatchEvent(new Event(event));
  },{top,bottom,banner,layout,visible,event});
  await settle();
  const result=await p.evaluate(()=>{
   const stage=document.getElementById('stage'),dock=document.getElementById('appDock');
   const tabs=[...dock.querySelectorAll('[data-dock]')].filter(t=>t.offsetWidth);
   const label=t=>t.querySelector('span:not(.dockLens)');
   const rect=t=>t.getBoundingClientRect();
   return {ime:stage.hasAttribute('data-ime'),canvas:rect(stage).bottom,dock:rect(dock).bottom,
    line:parseFloat(stage.style.getPropertyValue('--dock-y')),
    tabs:tabs.map(t=>{
     const text=rect(label(t)),box=rect(t);
     return {top:box.top,bottom:Math.max(text.bottom,box.bottom),visible:text.height>10&&t.contains(document.elementFromPoint(text.left+text.width/2,text.top+text.height/2))}
    })};
  });
  const place=locale+' '+JSON.stringify({h,layout,top,bottom,banner,visible,event,result});
  assert(!result.ime&&result.tabs.length===4,place);
  assert(result.canvas>=h-1&&result.dock>=h-1,place);
  assert.equal(await p.locator('#releaseBanner').isVisible(),banner,place);
  const usable=Math.min(h,844-Math.min(16,bottom),visible<layout?visible:h);
  assert.equal(await p.evaluate(()=>document.getElementById('stage').deviceLayout.viewport.bottom),844-Math.min(h,844-bottom,visible<layout?visible:h),place+' editor inset');
  for(const t of result.tabs){
   assert(t.visible&&t.top>result.line&&t.bottom<=usable+1,place);
   assert(t.bottom>=usable-(bottom?4:12),place)
  }
 }
 await check();
 await check({bottom:21});
 await check({bottom:12});
 // Full touch surface with status-bar-short root and visual measurements.
 await check({top:59,layout:785});
 await check({top:62,layout:782,banner:true,event:'visibilitychange'});
 await check({top:59,layout:785,visible:844,event:'focus'});
 // A genuinely shorter window must still fit all labels inside its edge.
 await check({h:797});
 await check({h:797,banner:true,event:'visibilitychange'});
 await check({h:763,top:47,bottom:34,banner:true});
 await check({h:844,visible:781,event:'focus'});
 await check({h:844,top:0,bottom:0});
 await check({h:844,top:47,bottom:34});
 await p.locator('#searchBox').focus();
 // A focused control can have an input accessory the same height as
 // the status bar. Respect that obstruction while editing.
 await check({h:844,visible:797,event:'focus'});
 await p.evaluate(()=>{
  Object.defineProperty(visualViewport,'height',{value:468,configurable:true});
  visualViewport.dispatchEvent(new Event('resize'));
 });
 await settle();
 assert(await p.locator('#appDock').isHidden());
 await p.locator('#searchBox').blur();
 await check({h:797,event:'visibilitychange'});
 await check({h:844,event:'pageshow'});
 assert.deepEqual(errors,[]);
 await p.close();
}
(async()=>{
 const b=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{
  for(const locale of ['en-US','he-IL']){
   await cold(b,locale==='he-IL');
   await run(b,locale)
  }
 }finally{await b.close()}
 console.log('Home Screen tab label visibility, safe edges and return from background passed')
})().catch(error=>{console.error(error);process.exitCode=1})
