// Synthetic users only. Rebuild the PWA before running.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright-core');
const {seed,routeApp}=require('./test-iphone-chats.cjs');
const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
for(const [target,file] of [['app.css','desktop.css'],['app.html','desktop.js']])
 assert(read('docs/iphone/'+target).includes(read('src/iphone/'+file)),'Rebuild web app first');
async function run(browser,locale){
 const rtl=locale==='he-IL',url='https://test.invalid/iphone/app.html';
 const p=await browser.newPage({locale,viewport:{width:1366,height:768}});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6500);
 await routeApp(p);
 const click=s=>p.locator(s).first().click();
 async function rect(s){
  const target=p.locator(s).first();
  await target.waitFor({state:'visible'});
  const box=await target.boundingBox();
  assert(box&&box.width>0&&box.height>0&&box.x>=-1&&box.y>=-1&&
    box.x+box.width<=p.viewportSize().width+1&&box.y+box.height<=p.viewportSize().height+1,s+' '+JSON.stringify(box));
  return box
 }
 async function resize(width,height,wide=true){
  await p.setViewportSize({width,height});
  await p.waitForFunction(({width,wide})=>Math.abs(parseFloat(document.querySelector('#stage').style.getPropertyValue('--device-width'))-width)<1&&
   document.querySelector('#stage').classList.contains('webWide')===wide,{width,wide});
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
 }
 async function split(right){
  const [rail,sidebar,pane]=await Promise.all(['#appDock','#inbox',right].map(rect));
  const [a,b]=rtl?[pane,sidebar]:[sidebar,pane];
  assert(Math.abs(a.x+a.width-b.x)<2&&Math.abs(a.x)<1&&Math.abs(b.x+b.width-p.viewportSize().width)<2,'Two adjoining panes');
  assert(sidebar.width>=340&&sidebar.width<=540&&pane.width>=500);
  assert(Math.abs(rail.x-sidebar.x)<1&&Math.abs(rail.width-sidebar.width)<1&&Math.abs(sidebar.y+sidebar.height-rail.y)<1,'Dock below list');
  assert(Math.abs(rail.y+rail.height-pane.y-pane.height)<1,'Thread occupies full window height');
  const [start,end]=await Promise.all(['[data-dock=chat]','.webBell'].map(rect));
  assert(Math.abs(start.y-end.y)<1&&start.y>=rail.y&&Math.abs(start.x-end.x)>230,'Horizontal navigation');
  const [search,tools]=await Promise.all(['#searchBox','.webFilterKey'].map(rect));
  assert(search.width>140&&(search.x+search.width<=tools.x||tools.x+tools.width<=search.x),'Unobstructed search');
  if(right!=='.webIntro'){
   const [header,footer]=await Promise.all(['.roomHead,.gcHead,.gdHead','#composeArea,.gcEdit,.gdCompose'].map(s=>rect(right+' :is('+s+')')));
   assert(header.y<2&&Math.abs(footer.y+footer.height-pane.height)<2,'Pinned header and composer');
   assert(Math.abs(header.width-pane.width)<2&&Math.abs(footer.width-pane.width)<2,'Full width conversation bars')
  }
  assert(!await p.locator('#inbox').evaluate(n=>!!n.closest('[inert]')),'Interactive inbox');
  assert(!await p.locator('.glass-content').evaluate(n=>n.scrollWidth>n.clientWidth+1),'Page overflow')
 }
 try{
  await p.addInitScript(()=>localStorage.setItem('genie.iphone.welcome.v1','1'));
  await p.goto(url);
  await p.locator('.iphoneWelcome').waitFor();
  for(const [w,h] of [[900,580],[1024,900],[1440,850],[1920,1080]]){
   await resize(w,h);
   await split('.webIntro');
   for(const selector of ['.webBell','.webHeading','#compose','#sourceStrip','#chatKinds','.webStart','.webArt'])await rect(selector);
   const art=await rect('.webArt'),cta=await rect('.webStart');
   assert(Math.abs(art.x+art.width/2-cta.x-cta.width/2)<2,'Centered welcome');
   assert(await p.locator('#inbox .titlebar').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Title overflow')
  }
  await click('.webBell');await rect('#geniePermissions');await click('.gpDone');
  await click('#inboxMore');await rect('#menu');await click('#veil');
  await p.keyboard.press('Control+k');assert(await p.locator('#searchBox').evaluate(n=>document.activeElement===n));
  await click('.webStart');
  await p.locator('#exitChat:not([hidden])').waitFor();
  assert(!await p.locator('.webStart').isVisible());
  await click('#exitChat');
  await click('.iphoneWelcome [data-action=write]');
  await split('#room');
  await click('#inboxMore');await rect('#menu');await split('#room');await click('#veil');
  await p.fill('#draft','Desk note');await click('#send');
  await p.locator('#chatRows .contact').filter({hasText:'Desk note'}).waitFor();
  await p.fill('#draft','Keep this draft');
  await resize(390,844,false);await rect('#sendForm');
  assert(await p.locator('#inbox').evaluate(n=>n.inert),'Mobile conversation covers inbox');
  assert(!await p.locator('.webBell').first().isVisible());
  await resize(1280,740);await split('#room');await rect('#sendForm');
  assert.equal(await p.inputValue('#draft'),'Keep this draft');
  await click('[data-dock=projects]');await rect('#dockPage .newEntry');await rect('#dockPage .empty');
  await click('[data-dock=chat]');await split('#room');
  assert.equal(await p.inputValue('#draft'),'Keep this draft');
  await click('#leaveRoom');await split('.webIntro');
  await seed(p);await p.reload();await click('#chatRows :text("QA agent")');
  await split('#agentPanel');
  await rect('#agentPanel .gcEdit textarea');
  const selected=p.locator('#chatRows .contact[aria-current=true]').filter({hasText:'QA agent'});
  await selected.waitFor();
  await selected.locator('.count').waitFor({state:'detached'});
  assert.equal(await p.locator('#chatRows .contact:has-text("QA person") .count').innerText(),'1');
  await resize(900,640);await split('#agentPanel');
  await click('#chatRows :text("QA person")');await rect('#genieDirect .gdCompose');
  await split('#genieDirect');
  assert.equal(await p.locator('#chatRows [aria-current=true]').count(),1);
  assert(!await p.locator('#sourceStrip').isVisible());
  await click('.webFilterKey');await rect('#sourceStrip');await rect('#chatKinds');await split('#genieDirect');
  await click('.webFilterKey');
  const message=p.locator('#genieDirect textarea');
  await message.fill('Test across resize');
  await resize(390,844,false);await rect('#genieDirect:modal');
  await resize(1240,820);await split('#genieDirect');assert.equal(await message.inputValue(),'Test across resize');
  await click('#chatRows .contact:has-text("Keep this draft")');await split('#room');
  await click('#chatRows :text("QA agent")');await split('#agentPanel');
  await resize(768,1024,false);await rect('#agentPanel .gcEdit textarea');
  assert(await p.locator('.glass-content').evaluate(n=>n.inert));
  await resize(1440,880);await split('#agentPanel');await selected.waitFor();
  await click('#agentPanel .gcBack');await split('.webIntro');
  assert.deepEqual(errors,[]);
  console.log(locale,'Desktop navigation, mirrored panes, live preview, drafts and responsive reflow passed')
 }finally{await p.close()}
}
(async()=>{
 const b=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{for(const lang of ['en-US','he-IL'])await run(b,lang)}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
