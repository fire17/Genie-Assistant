// Test the installed browser app's invitation lifecycle without opening a
// socket or accessing the system clipboard. Load the bundled Iroh WebAssembly
// module normally, then use an in-memory substitute only for network binding.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright-core');
const asset=file=>fs.readFileSync(path.resolve(__dirname,'../docs',file));
const origin='https://test.invalid';
const fakeEndpoint=`
const previous=new Map();
const counters=window.bindings={};
IrohLink.bind=async (key,options)=>{
 if(!(wasmInstance instanceof WebAssembly.Instance))throw Error('WASM not initialized');
 const [scope]=JSON.parse(options).alpns;
 const stats=counters[scope]??={opened:0,closed:0,sameIdentity:true};
 if(previous.has(scope)&&previous.get(scope)!==key)stats.sameIdentity=false;
 previous.set(scope,key);
 stats.opened++;
 let close;
 const accepted=new Promise(resolve=>close=()=>resolve(null));
 return {nodeId:()=>'a'.repeat(64),homeRelay:()=>true,isPublishing:()=>true,
  accept:()=>accepted,close:()=>{stats.closed++;close()}}
};
`;
const routes={
 '/':['text/html',asset('index.html')],
 '/iphone/app.html':['text/html',asset('iphone/app.html')],
 '/iphone/app.css':['text/css',asset('iphone/app.css')],
 '/iphone/irohman_web.js':['application/javascript',asset('iphone/irohman_web.js')+fakeEndpoint],
 '/device/irohman_web_bg.wasm':['application/wasm',asset('device/irohman_web_bg.wasm')]
};
const direct='genie/private-text/1',peers='genie/chat/1';
async function check(browser,entry){
 const p=await browser.newPage({isMobile:true,hasTouch:true,locale:'en-US',serviceWorkers:'block',
  viewport:{width:390,height:844},userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'});
 p.setDefaultTimeout(12000);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.name));
 await p.routeWebSocket('**/*',socket=>{errors.push('Unexpected socket');socket.close()});
 await p.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.origin!==origin||u.search||!Object.hasOwn(routes,u.pathname))return r.abort();
  const [contentType,body]=routes[u.pathname];
  return r.fulfill({contentType,body})
 });
 await p.addInitScript(()=>{
  Object.defineProperty(navigator,'standalone',{value:true});
  localStorage.setItem('genie.iphone.welcome.v1','1')
 });
 const menu=async label=>{
  await p.locator('#inboxMore').tap();
  await p.locator('#menu').getByText(label,{exact:true}).tap()
 };
 const channels=()=>menu('Channels and connections');
 const source=id=>p.locator('.feedItem[data-provider='+id+']');
 const cycle=async()=>p.evaluate(()=>{
  window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
  window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))
 });
 const wait=async (scope,opened,closed)=>{
  await p.waitForFunction(({scope,opened,closed})=>{
   const stats=window.bindings?.[scope];
   return stats?.opened===opened&&stats.closed===closed&&stats.sameIdentity
  },{scope,opened,closed})
 };
 try{
  await p.goto(origin+entry);
  await p.locator('.iphoneWelcome').waitFor();
  assert.equal(await p.evaluate(()=>!!window.bindings),false);
  assert.equal(await p.evaluate(()=>!!window.GenieHost||!!window.GenieProviders||!!window.GenieGmail||!!window.GenieSms),false);
  await channels();
  assert(await source('sms').isEnabled());
  assert.match(await source('sms').innerText(),/Messages.*No inbox sync/);
  assert.match(await source('gmail').innerText(),/computer/i);
  assert.match(await source('agents').innerText(),/computer/i);
  await source('genie').tap();
  const panel=p.locator('#genieDirect');
  await panel.locator('button[data-focus=create]').tap();
  await panel.locator('.gdCode').waitFor();
  await wait(direct,1,0);
  // A user with no prior contacts shares the invite and returns. The
  // original listener must resume without issuing a new invitation.
  await cycle();
  await wait(direct,2,1);
  await p.evaluate(()=>{window.dispatchEvent(new Event('offline'));window.dispatchEvent(new Event('online'))});
  await wait(direct,3,2);
  await panel.getByRole('button',{name:'Back',exact:true}).tap();
  await wait(direct,3,3);
  await panel.getByRole('button',{name:'Close',exact:true}).tap();
  await panel.waitFor({state:'detached'});
  await cycle();
  // A separate protocol handles chat-only agents and the paired
  // computer. Never infer provider account access from an invitation.
  await menu('Connect an agent');
  await p.waitForSelector('#agentPanel .gcPrimary:enabled');
  await wait(peers,1,0);
  await cycle();
  await wait(peers,2,1);
  await p.locator('#agentPanel .gcBack').tap();
  await wait(peers,2,2);
  await channels();await source('gmail').tap();
  await p.locator('[data-gmail-action=connect]').waitFor({state:'visible'});
  await p.locator('[data-gmail-action=computer]').tap();
  await p.waitForSelector('#agentPanel .gcPrimary:enabled');
  await wait(peers,3,2);
  assert.match(await p.locator('#agentPanel .gcCmd').innerText(),/--scope gmail$/);
  assert.equal(await p.evaluate(()=>window.genieProviders.gmail.paired()),false);
  await p.locator('#agentPanel .gcBack').tap();
  await wait(peers,3,3);
  await channels();await source('agents').tap();
  await p.locator('#providerPair').tap();
  await p.waitForSelector('#agentPanel .gcPrimary:enabled');
  await wait(peers,4,3);
  assert.match(await p.locator('#agentPanel .gcCmd').innerText(),/genie_providers\.py pair$/);
  await p.locator('#agentPanel .gcBack').tap();
  await wait(peers,4,4);
  assert.equal(await p.evaluate(scope=>window.bindings[scope].opened,direct),3,'A cancelled invite must stay closed');
  assert.deepEqual(errors,[]);
  console.log('WASM loaded, scoped bindings, cancellation and first-invite resume passed',entry)
 }finally{await p.close()}
}
(async()=>{
 const browser=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{for(const entry of ['/','/iphone/app.html'])await check(browser,entry)}
 finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
