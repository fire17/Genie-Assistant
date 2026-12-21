// Packaged PWA with a blocked network. No provider sign-in or navigation.
const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright-core');
const {routeApp}=require('./test-iphone-chats.cjs');

async function run(browser,locale){
 const rtl=locale==='he-IL';
 const page=await browser.newPage({viewport:{width:320,height:568},locale,isMobile:true,hasTouch:true,
  serviceWorkers:'block',reducedMotion:'reduce'});
 const errors=[],providers=[];
 page.setDefaultTimeout(12000);
 page.on('pageerror',e=>errors.push(e.name));
 page.on('request',req=>{
  if(/^https?:/.test(req.url())&&new URL(req.url()).origin!=='https://test.invalid')providers.push(req.resourceType())
 });
 await routeApp(page);
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'standalone',{value:true});
  localStorage.setItem('genie.iphone.welcome.v1','1');
  window.destinations=[];
  window.open=(...args)=>window.destinations.push(args)
 });
 try{
  await page.goto('https://test.invalid/iphone/app.html');
  await page.locator('.iphoneWelcome').waitFor();
  await page.locator('#sourceGridKey').tap();
  await page.locator('#sourceGridManage').tap();
  await page.locator('#chatInfo .sourceList').waitFor();
  const expected=[];
  for(const [id,url] of [['messenger','https://www.facebook.com/messages/'],['instagram','https://www.instagram.com/direct/inbox/']]){
   const link=page.locator('#chatInfo .feedItem[data-provider='+id+']');
   assert.equal(await link.getAttribute('role'),'link');
   assert.match(await link.innerText(),rtl?/ללא סנכרון עם ג׳יני/:/No sync with Genie/);
   assert.equal(await page.locator('[data-main-default='+id+'],[data-inbox-source='+id+']').count(),0);
   assert(await link.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   await link.evaluate(el=>el.click());
   assert.deepEqual(await page.evaluate(()=>window.destinations),expected);
   await link.tap();
   expected.push([url,'_blank','noopener,noreferrer']);
   assert.deepEqual(await page.evaluate(()=>window.destinations),expected)
  }
  assert.equal(await page.evaluate(()=>!!window.GenieMeta),false);
  assert.deepEqual(providers,[]);
  assert.deepEqual(errors,[])
 }finally{await page.close()}
}
(async()=>{
 const browser=process.env.GENIE_TEST_WEBKIT?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{
  for(const locale of ['en-US','he-IL'])await run(browser,locale);
  console.log('Meta inbox handoffs require an explicit tap and never register a connection')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
