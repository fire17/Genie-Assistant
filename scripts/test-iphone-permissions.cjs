// Isolated mobile browser with stubbed OS request APIs. No sensors, accounts or network.
const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright-core');
const path=require('node:path');
const root=path.resolve(__dirname,'../src/iphone');
async function test(browser,width,height,lang){
 const desktop=width>=1024;
 const p=await browser.newPage({viewport:{width,height},hasTouch:!desktop,isMobile:!desktop,reducedMotion:'reduce'});
 const press=async button=>{if(desktop){await button.hover();await button.focus();await p.keyboard.press('Enter')}else await button.tap()};
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',route=>route.abort());
 p.setDefaultTimeout(6000);
 const panel=p.locator('#geniePermissions');
 const row=name=>panel.locator('[data-permission="'+name+'"]');
 const allow=name=>row(name).locator('.gpAllow');
 const state=(name,value)=>row(name).and(p.locator('[data-state="'+value+'"]')).waitFor();
 const requests=()=>p.evaluate(()=>window.calls);
 const fit=async()=>{
  assert(await panel.evaluate(panel=>{
   const body=panel.querySelector('.gpBody'),box=panel.getBoundingClientRect();
   return box.left>=0&&box.right<=innerWidth+1&&box.top>=-1&&box.bottom<=innerHeight+1&&
    body.scrollWidth<=body.clientWidth+1&&panel.scrollHeight<=panel.clientHeight+1&&
    [...panel.querySelectorAll('button:not([hidden])')].every(b=>b.offsetHeight>=44)
  }),'Panel and controls fit the viewport');
 };
 const open=async()=>{
  await p.evaluate(()=>{window.geniePermissions.open();window.geniePermissions.open()});
  await panel.waitFor();assert.equal(await panel.count(),1);
  assert.equal(await panel.getAttribute('dir'),lang==='he'?'rtl':'ltr')
 };
 const close=async()=>{await press(panel.locator('.gpDone'));await panel.waitFor({state:'detached'})};
 const refresh=()=>p.evaluate(()=>window.dispatchEvent(new Event('focus')));
 try{
  await p.setContent('<!doctype html><html lang="'+lang+'"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0}</style></head><body><button>Open</button></body></html>');
  await p.addStyleTag({path:path.join(root,'permissions.css')});
  await p.addScriptTag({path:path.join(root,'permissions.js')});
  if(height<500)await p.addStyleTag({content:'#geniePermissions{--gpLeft:48px;--gpRight:28px;--gpBottom:20px}'});
  await p.evaluate(()=>{
   window.calls=[];window.states={push:'pair',microphone:'prompt',camera:'unsupported',geolocation:'prompt'};
   window.geniePush={
    senderName:()=>'<em>Example</em> כלי',
    status:async()=>states.push,
    enable:async()=>{calls.push('enable');states.push='enabled'},
    disable:async()=>{calls.push('disable');states.push='off'},
    test:async()=>{calls.push('test')}
   };
   const mock=(key,value)=>Object.defineProperty(navigator,key,{configurable:true,value});
   mock('permissions',{async query({name}){
    if(states[name]==='unsupported')throw TypeError('Unsupported');
    return {state:states[name]}
   }});
   mock('mediaDevices',{async getUserMedia(options){
    calls.push(options);
    if(options.video)throw new DOMException('Blocked','NotAllowedError');
    states.microphone='granted';
    return {getTracks:()=>[1,2].map(i=>({stop(){calls.push('stopped '+i)}}))}
   }});
   mock('geolocation',{getCurrentPosition(ok,fail,opts){
    calls.push(opts);fail({code:1})
   }})
  });
  await open();await state('push','pair');await state('camera','off');
  assert(await allow('push').isHidden());await fit();assert.deepEqual(await requests(),[]);
  await allow('microphone').evaluate(el=>el.click());assert.deepEqual(await requests(),[]);
  await press(allow('microphone'));await state('microphone','enabled');
  assert.deepEqual(await requests(),[{audio:true},'stopped 1','stopped 2']);
  await press(allow('camera'));await state('camera','denied');assert(await allow('camera').isHidden());
  await press(allow('geolocation'));await state('geolocation','denied');await fit();
  assert.deepEqual((await requests()).slice(3),[{video:true},{enableHighAccuracy:false,maximumAge:0,timeout:12000}]);
  await p.evaluate(()=>{states.push='off';window.dispatchEvent(new Event('geniepushchange'))});await state('push','off');
  assert.equal(await row('push').locator('bdi').innerText(),'<em>Example</em> כלי');
  assert.equal(await row('push').locator('em').count(),0);
  await press(allow('push'));await state('push','enabled');await fit();
  await press(row('push').locator('.gpTest'));await press(allow('push'));await state('push','off');
  await p.evaluate(()=>states.push='offline');await refresh();await state('push','offline');
  assert(await row('push').locator('.gpTest').isHidden());
  await press(allow('push'));await state('push','off');
  assert.deepEqual((await requests()).slice(5),['enable','test','disable','disable']);
  await p.evaluate(()=>{window.geniePush.enable=async()=>{states.push='denied';throw Error()}});
  await press(allow('push'));await state('push','denied');
  assert(await allow('push').isHidden());await close();
  await p.evaluate(()=>{
   states.microphone='prompt';
   navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{
    window.finish=()=>resolve({getTracks:()=>[{stop(){calls.push('late stream stopped')}}]})
   })
  });
  await open();await state('microphone','off');await press(allow('microphone'));
  assert(await allow('camera').isDisabled());await close();
  await p.evaluate(()=>window.finish());
  assert.equal((await requests()).at(-1),'late stream stopped');
  await p.evaluate(()=>{
   delete window.geniePush;
   for(const key of ['mediaDevices','geolocation'])Object.defineProperty(navigator,key,{value:undefined})
  });
  await open();await state('push','unavailable');await state('microphone','unavailable');
  await state('geolocation','unavailable');await fit();await p.keyboard.press('Escape');
  await panel.waitFor({state:'detached'});
  // A previous opt-in survives a failed renewal. Let the user retry
  // without toggling local alerts, or cancel even with revoked permission.
  await p.evaluate(()=>{
   states.waClosed='unconfirmed';
   window.genieWaPush={
    status:async()=>states.waClosed,
    enable:async()=>{calls.push('renew');states.waClosed='enabled'},
    disable:async()=>{calls.push('cancel');states.waClosed='off'}
   }
  });
  await open();await state('waClosed','unconfirmed');await fit();
  const retry=row('waClosed').locator('.gpTest');
  await press(retry);await state('waClosed','enabled');
  assert(await retry.isHidden());
  await p.evaluate(()=>states.waClosed='paused');await refresh();await state('waClosed','paused');
  await press(allow('waClosed'));await state('waClosed','off');
  assert.deepEqual((await requests()).slice(-2),['renew','cancel']);
  await close();
  assert.deepEqual(errors,[]);
  console.log(lang,width,height,'Permission actions, failure states, sender identification and layout passed')
 }finally{await p.close()}
}
(async()=>{
 const browser=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{
  await test(browser,390,844,'he');
  await test(browser,320,568,'en');
  await test(browser,812,375,'en');
  await test(browser,1366,768,'en');
  await test(browser,1440,900,'he')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
