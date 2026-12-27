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
 const lens=p.locator('filter[id^="genie-dock-refraction-"]');
 const optics=p.locator('#inbox[data-dock-optics]');
 await optics.waitFor();
 const ref=await lens.getAttribute('id');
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
 assert.equal(await lens.getAttribute('id'),ref,'scroll keeps the same lens');
 const rim=()=>p.locator('#appDock').evaluate(e=>getComputedStyle(e,'::before').backgroundImage);
 const folded=await rim();
 await list.evaluate(e=>e.scrollTop+=180);await tick();
 assert.equal((await rim())!==folded,!rtl,'reflection follows scrolling after header collapse unless motion is reduced');
 assert.equal(await tab('chat').evaluate(e=>getComputedStyle(e).color),'rgb(145, 255, 230)','visible selection at rest');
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
 const pressed=p.locator('.dockTabs[data-pressed]');
 await p.mouse.move(...from);await p.mouse.down();
 await tick();
 assert.equal(await pressed.count(),1,'stationary contact lifts the selected tab');
 assert.equal(await lens.locator('[result=lift]').evaluate(el=>el.scale.baseVal>0),!rtl,'no need to drag for refraction');
 assert.equal(await pressed.evaluate(e=>getComputedStyle(e,'::after').scale!=='none'),!rtl);
 await p.mouse.move(...to,{steps:7});
 assert.equal(await tab('chat').getAttribute('aria-current'),'page');
 assert(await tab('calls').evaluate(e=>e.hasAttribute('data-hovered')));
 await tick();
 assert.equal(await lens.locator('[result=lift]').evaluate(el=>el.scale.baseVal>0),!rtl,'respect reduced motion');
 await p.mouse.up();await at('calls');
 assert.equal(await pressed.count(),0);
 await p.mouse.move(...to);await p.mouse.down();await p.mouse.move(...from,{steps:6});
 await p.mouse.move(from[0],from[1]-90);await p.mouse.up();await at('calls');
 await tab('chat').tap();await at('chat');
 if(!rtl&&b.browserType().name()==='chromium'){
  const client=await p.context().newCDPSession(p);
  const touch=(type,pt)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:pt?[{x:pt[0],y:pt[1]}]:[]});
  await touch('touchStart',from);await tick();
  assert.equal(await pressed.count(),1);
  await touch('touchMove',to);await tick();
  assert(await tab('calls').evaluate(e=>e.hasAttribute('data-hovered')));
  await touch('touchCancel');await at('chat');
  assert.equal(await pressed.count(),0);
  await touch('touchStart',from);await touch('touchMove',to);await touch('touchEnd');
  await at('calls');await tab('chat').tap();await at('chat');
  await client.detach()
 }
 await open();
 assert.equal(await p.locator('[data-look=liquid]').getAttribute('aria-pressed'),'true');
 await pick('frosted');
 await p.reload();
 await p.locator('#stage[data-liquid=frosted] #chatRows .contact').first().waitFor();
 assert.equal(await lens.count(),0);
 await open();
 assert.equal(await p.locator('[data-look=frosted]').getAttribute('aria-pressed'),'true');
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
 await optics.waitFor();
 await p.setViewportSize({width,height});
 await p.locator('#stage:not(.landscape) #inbox[data-flow]').waitFor();
 await at('chat');
 await p.reload();
 await p.locator('#stage[data-liquid] #chatRows .contact').first().waitFor();
 await optics.waitFor();
 if(!rtl){
  await p.setViewportSize({width:402,height:874});
  await tick();
  await open();
  await p.locator('#menu').getByText('Personal notes',{exact:true}).tap();
  await p.locator('#glass.thread').waitFor();
  await p.waitForTimeout(320);
  await p.locator('#leaveRoom').tap();
  await p.locator('#glass:not(.thread)').waitFor();
  await tick();
  assert.equal(await optics.count(),1,'lens uses the layout slot even during the back transition');
  await p.waitForTimeout(330);
  assert.equal(await optics.count(),1,'back navigation restores the lens without requiring a viewport resize');
  await paintedLens(p,tick)
 }
 assert.deepEqual(errors,[]);
 await p.close()
}
// Keep the tab controls interactive but hide their paint. The only change
// in these frames should be a second, moving refraction of the real stripes.
async function movingLens(p,tick,shot){
 const tabs=p.locator('#appDock');
 const key=await tabs.locator('[data-dock=chat]').boundingBox();
 const y=key.y+key.height/2;
 const hidden=await p.addStyleTag({content:'#appDock{opacity:0!important}'});
 await tick();
 const rest=await shot(),offset=p.locator('filter feOffset[result="track"]');
 await p.mouse.move(key.x+key.width/2,y);
 await p.mouse.down();
 async function dragTo(x){
  await p.mouse.move(x,y,{steps:3});await tick();
  await offset.waitFor({state:'attached'});
  const width=await offset.evaluate(el=>Number(el.previousElementSibling.getAttribute('width')));
  const dx=await offset.evaluate(el=>Number(el.getAttribute('dx'))+Number(el.getAttribute('x')));
  assert(Math.abs(dx+width/2-x)<2,'the optical centre tracks the pointer');
  return shot()
 }
 const left=await dragTo(145),right=await dragTo(255);
 await p.mouse.move(255,y-110);await p.mouse.up();await tick();
 assert.equal(await p.locator('filter [result=lift]').evaluate(el=>el.scale.baseVal),0);
 const release=await shot();
 const deltas=await p.evaluate(async frames=>{
  const [base,...moved]=await Promise.all(frames.map(async data=>{
   const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
   const canvas=document.createElement('canvas');canvas.width=390;canvas.height=100;
   const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,390,100);
   return ctx.getImageData(0,0,390,100).data
  }));
  function delta(data,cx){
   let sum=0;
   for(let i=0;i<100;i++)for(let x=cx-28;x<cx+28;x++){
    const j=4*(i*390+x)+2;sum+=Math.abs(base[j]-data[j])
   }
   return sum/5600
  }
  return moved.flatMap(m=>[delta(m,145),delta(m,255)])
 },[rest,left,right,release]);
 const [l1,r1,l2,r2,l3,r3]=deltas;
 assert(l1>3&&r2>3&&r1<1&&l2<1&&l3<1&&r3<1,'moving refraction and cancellation '+deltas);
 await hidden.evaluate(e=>e.remove())
}
// A late safe-area change once left the old SVG region in WebKit's
// compositor even though the DOM reported the right bounds. Compare
// the painted edges against the same dock with displacement disabled.
async function paintedLens(p,tick){
 await p.setViewportSize({width:390,height:844});
 await tick();
 await p.addStyleTag({content:'.iphoneInsets{padding:59px 0 34px}'});
 await p.evaluate(()=>{
  window.dispatchEvent(new Event('resize'));
  const el=document.querySelector('#contacts');
  el.innerHTML='<div style="height:4000px;background:repeating-linear-gradient(#2dbce8 0 4px,#000 4px 12px)"></div>';
  el.style.paddingTop=0;el.scrollTop=220
 });
 await tick();await p.waitForTimeout(300);
 // Repeat with test stripes still present and start scrolling mid-return.
 // A resize here would inadvertently repair the missing filter.
 await p.locator('#glass').evaluate(el=>el.classList.add('thread'));
 await p.waitForTimeout(320);
 await p.locator('#glass').evaluate(el=>el.classList.remove('thread'));
 await tick();
 await p.locator('#contacts').evaluate(el=>el.scrollTop+=36);
 await p.waitForTimeout(340);
 assert.equal(await p.locator('#inbox[data-dock-optics]').count(),1);
 const shot=async()=>(await p.screenshot({clip:{x:0,y:744,width:390,height:100}})).toString('base64');
 await movingLens(p,tick,shot);
 const bent=await shot();
 await p.locator('#inbox').evaluate(el=>el.style.filter='none');
 await tick();
 const [top,bottom,above,below]=await p.evaluate(async frames=>{
  const [a,b]=await Promise.all(frames.map(async data=>{
   const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
   const canvas=document.createElement('canvas');canvas.width=390;canvas.height=100;
   const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,390,100);
   return ctx.getImageData(0,0,390,100).data
  }));
  const dock=document.querySelector('#appDock'),css=getComputedStyle(dock,'::before');
  const y=Math.round(dock.getBoundingClientRect().top+parseFloat(css.top))-744;
  const end=y+Math.round(parseFloat(css.height));
  function delta(from,to){
   let sum=0;
   for(let i=from;i<to;i++)for(let x=70;x<320;x++){
    const j=4*(i*390+x)+2;sum+=Math.abs(a[j]-b[j])
   }
   return sum/((to-from)*250)
  }
  return [delta(y+2,y+15),delta(end-15,end-2),delta(y-9,y-2),delta(end+2,end+9)]
 },[bent,await shot()]);
 assert(top>3&&bottom>3,'both rims refract the stripes '+[top,bottom]);
 assert(above<2&&below<2,'displacement stays inside the dock '+[above,below])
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
