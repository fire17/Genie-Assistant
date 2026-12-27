// Synthetic installed iPhone. Load the shipped files, including the legacy entry point.
const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright-core');
const {routeApp,seed}=require('./test-iphone-chats.cjs');
const ua='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
async function run(b,rtl){
 const width=rtl?375:393,height=rtl?812:852;
 const p=await b.newPage({viewport:{width,height},locale:rtl?'he-IL':'en-US',isMobile:true,
  hasTouch:true,userAgent:ua,serviceWorkers:'block',reducedMotion:rtl?'reduce':'no-preference'});
 p.setDefaultTimeout(5200);
 const errors=[];
 p.on('pageerror',err=>errors.push(err.message));
 await routeApp(p);
 await p.addInitScript(()=>{
  Object.defineProperty(navigator,'standalone',{value:true});
  localStorage.setItem('genie.iphone.welcome.v1','1')
 });
 const tick=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
 const app=p.locator('#stage'),list=p.locator('#contacts');
 const tab=id=>p.locator('#appDock [data-dock='+id+']');
 const at=async id=>{
  await tick();
  const el=tab(id);
  assert.equal(await el.getAttribute('aria-current'),'page',id);
  assert(await el.evaluate(e=>Math.abs(Number.parseFloat(e.parentElement.style.getPropertyValue('--lens-x'))-e.offsetLeft)<1),'selection alignment')
 };
 const open=async()=>{
  await p.locator('#inboxMore').tap();
  await p.locator('.iphoneLook').waitFor()
 };
 const pick=async name=>{await p.locator('[data-look='+name+']').tap();await tick()};
 await p.goto('https://test.invalid/'+(rtl?'iphone/app.html':''));
 await p.locator('#stage[data-liquid] #inbox[data-flow] .iphoneWelcome').waitFor();
 await seed(p);
 await p.reload();
 await p.locator('#chatRows .contact').first().waitFor();
 await p.addStyleTag({content:'.iphoneInsets{padding:59px 0 34px}'});
 await p.evaluate(()=>window.dispatchEvent(new Event('resize')));
 await at('chat');
 assert.equal(await app.getAttribute('dir'),rtl?'rtl':'ltr');
 const tabRect=await tab('chat').boundingBox();
 assert(Math.abs(height-tabRect.y-tabRect.height-18)<2,'compact safe area');
 assert(await p.locator('.sourceRail').first().evaluate(e=>e.scrollWidth>e.clientWidth),'preserve source scrolling');
 const material=await p.locator('#appDock').evaluate(e=>{
  const s=getComputedStyle(e,'::before');
  return s.backdropFilter||s.webkitBackdropFilter
 });
 assert.match(material,/blur/);
 if(rtl)assert.equal(await p.locator('.dockTabs').evaluate(e=>getComputedStyle(e,'::after').transitionDuration),'0s');
 await p.evaluate(()=>{
  const rows=document.getElementById('chatRows');
  for(let i=0;i<22;i++)rows.append(rows.querySelector('.contact').cloneNode(true))
 });
 const title=p.locator('#boxTitle'),large=await title.boundingBox();
 await list.evaluate(e=>e.scrollTop=40);
 await tick();
 const middle=await title.boundingBox(),selector=await p.locator('#chatKinds').boundingBox();
 assert(rtl?middle.x+middle.width<=selector.x:middle.x>=selector.x+selector.width,'heading clears selector in mid-scroll');
 await list.evaluate(e=>e.scrollTop=225);
 await p.locator('#inbox[data-folded]').waitFor();
 const small=await title.boundingBox(),full=await list.boundingBox();
 assert(small.height<large.height*.6&&Math.abs(small.x+small.width/2-width/2)<3,'collapse into center');
 assert(Math.abs(full.y+full.height-height)<2,'scroll behind floating bar');
 await list.evaluate(e=>e.scrollTop=e.scrollHeight);
 await tick();
 const end=await p.locator('#chatRows .contact').last().boundingBox();
 assert(end.y>height/2&&end.y+end.height<tabRect.y-6,'last row clear of bar');
 await list.evaluate(e=>e.scrollTop=0);
 await tick();
 assert(Math.abs((await title.boundingBox()).y-large.y)<2);
 // Inspect intermediate, released and cancelled states, in physical coordinates for RTL too.
 const point=async id=>{const r=await tab(id).boundingBox();return [r.x+r.width/2,r.y+r.height/2]};
 const from=await point('chat'),to=await point('calls');
 await p.mouse.move(...from);await p.mouse.down();
 await p.mouse.move(...to,{steps:7});
 assert.equal(await tab('chat').getAttribute('aria-current'),'page');
 assert(await tab('calls').evaluate(e=>e.hasAttribute('data-hovered')));
 await p.mouse.up();await at('calls');
 await p.mouse.move(...to);await p.mouse.down();await p.mouse.move(...from,{steps:6});
 await p.mouse.move(from[0],from[1]-90);await p.mouse.up();await at('calls');
 await tab('chat').tap();await at('chat');
 await open();
 assert.equal(await p.locator('[data-look=liquid]').getAttribute('aria-pressed'),'true');
 await pick('classic');
 await p.reload();
 await p.locator('#chatRows .contact').first().waitFor();
 assert.equal(await app.getAttribute('data-liquid'),null);
 assert.equal(await p.locator('#inbox').getAttribute('data-flow'),null);
 await open();
 assert.equal(await p.locator('[data-look=classic]').getAttribute('aria-pressed'),'true');
 await pick('liquid');await at('chat');
 await p.setViewportSize({width:height,height:width});
 await p.locator('#stage.landscape').waitFor();
 await at('chat');
 await p.setViewportSize({width,height});
 await p.locator('#stage:not(.landscape) #inbox[data-flow]').waitFor();
 await at('chat');
 await p.reload();
 await p.locator('#stage[data-liquid] #chatRows .contact').first().waitFor();
 assert.deepEqual(errors,[]);
 await p.close()
}
(async()=>{
 const b=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{
  for(const rtl of [false,true])await run(b,rtl);
  const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,
   serviceWorkers:'block',userAgent:'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/132 Mobile Safari/537.36'});
  await routeApp(p);
  await p.goto('https://test.invalid/');
  assert.equal(await p.locator('#stage').getAttribute('data-liquid'),null);
  console.log('Liquid Glass appearance, drag and cancel, fold, RTL, rotation, persistence and platform isolation passed')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
