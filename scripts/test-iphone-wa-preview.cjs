// Two real worker registrations, local synthetic push and display. No
// permission prompt, actual subscription, account or external connection.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createServer}=require('node:http');
const {chromium,webkit}=require('playwright-core');
const docs=path.resolve(__dirname,'../docs');
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.png':'image/png',
 '.webmanifest':'application/manifest+json','.wasm':'application/wasm','.json':'application/json'};
const script=fs.readFileSync(path.join(docs,'iphone/wa-push-sw.js'),'utf8');
assert(script.includes(fs.readFileSync(path.join(docs,'../src/iphone/wa-push-sw.js'),'utf8')));
const fixture=script.replaceAll('self.registration.','registrationFixture.')+String.raw`
let result,number=1;
const registrationFixture={
 scope:self.registration.scope,
 pushManager:{async getSubscription(){
  // Change a persisted choice after the initial snapshot but before
  // accepting the provider's response. The subscription itself is valid.
  if(number===3)await genieWaReceipt('hide');
  if(number===4){
   const config=await genieWaReceipt('config');
   await genieWaReceipt('bind',{key:config.provider,locale:config.locale,account:'c'.repeat(64)})
  }
  return {options:{applicationServerKey:new Uint8Array(65).fill(number>=3?1:number)}}
 }},
 async showNotification(title,options){result={title,options}}
};
self.addEventListener('message',event=>{
 number=event.data.key;
 const task=display({isTrusted:event.data.trust,data:{json:()=>event.data.payload}})
   .then(()=>event.ports[0].postMessage(result));
 event.waitUntil(task)
});
`;
let legacy=false;
const server=createServer((req,res)=>{
 const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
 const file=path.resolve(docs,name);
 if(!file.startsWith(docs+path.sep)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile()){
  res.writeHead(404);return res.end()
 }
 res.setHeader('Content-Type',mime[path.extname(name)]||'application/octet-stream');
 res.setHeader('Cache-Control','no-store');
 if(name==='iphone/wa-push-sw.js')return res.end(legacy?'// synthetic classic push worker from an earlier release':fixture);
 fs.createReadStream(file).pipe(res)
});
const useWebKit=process.env.GENIE_TEST_WEBKIT==='1';
// Real inbox button, preferences and registration state machine. Replace the
// operating system and remote subscription only, never prompt the test host.
async function automaticSetup(page,granted){
 const offer=page.locator('#waAlertOffer button').first();
 await page.evaluate(initial=>{
  const info=window.setupTest={permission:initial?'granted':'default',requests:0,subscribed:0,posts:0};
  Object.defineProperty(window,'Notification',{configurable:true,value:{
   get permission(){return info.permission},
   requestPermission(){
    info.requests++;info.inGesture=navigator.userActivation?.isActive;
    info.permission='granted';return Promise.resolve('granted')
   }
  }});
  if(!window.PushManager)Object.defineProperty(window,'PushManager',{configurable:true,value:class{}});
  const key=new Uint8Array(65).fill(1);key[0]=4;
  const encoded=btoa(String.fromCharCode(...key)).replace(/=+$/,'').replaceAll('+','-').replaceAll('/','_');
  const wa={
   scope:location.origin+'/iphone/wa-alerts/',
   active:{state:'activated',scriptURL:location.origin+'/iphone/wa-push-sw.js'},
   pushManager:{
    getSubscription:async()=>info.sub||null,
    async subscribe(options){
     info.subscribed++;
     return info.sub={options,toJSON:()=>({endpoint:'loopback-only'}),unsubscribe:async()=>{info.sub=null;return true}}
    }
   },
   unregister:async()=>true
  };
  const owner=navigator.serviceWorker,original=owner.register.bind(owner),get=owner.getRegistration.bind(owner);
  owner.register=(url,opts)=>opts?.scope==='/iphone/wa-alerts/'?Promise.resolve(wa):original(url,opts);
  owner.getRegistration=url=>url==='/iphone/wa-alerts/'?Promise.resolve(wa):get(url);
  info.link=()=>genieWaPush.linked('e'.repeat(64),async op=>{
   if(op.op==='browserPushKey')return {key:encoded};
   info.posts++;return {ok:op.op==='browserPushRegister'}
  });
  info.link()
 },granted);
 if(!granted){
  await offer.waitFor();
  assert(await offer.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await offer.evaluate(el=>el.click());
  assert.equal(await page.evaluate(()=>setupTest.requests),0);
  await offer.tap()
 }
 // Do not use an async predicate as a truthy polling signal. Wait for the
 // persisted grant, including the message from the IndexedDB commit.
 const settled=expected=>page.evaluate(async expected=>{
  for(let i=0;i<120;i++){
   if(await genieWaPush.status()==='enabled'&&await genieWaReceipt('previews')===expected&&
      genieWaPreview.enabled()===expected&&!!await genieWaReceipt('account'))return;
   await new Promise(resolve=>setTimeout(resolve,25))
  }
  throw Error('Background alert setup did not settle')
 },expected);
 await settled(true);
 await offer.waitFor({state:'detached',timeout:4000}).catch(async e=>{
  console.error('Offer status',await page.evaluate(async()=>[await genieWaPush.status(),setupTest.posts,setupTest.requests,document.getElementById('waAlertOffer')?.textContent]));
  throw e
 });
 const state=await page.evaluate(async()=>{
  genieWaPush.repair();genieWaPush.repair();
  const {requests,subscribed,posts,inGesture}=setupTest;
  return {requests,subscribed,posts,inGesture,settings:!!document.getElementById('geniePermissions'),
   bound:(await genieWaReceipt('account'))===await genieWaAccount('e'.repeat(64))}
 });
 assert.equal(state.requests,granted?0:1);
 assert.equal(state.settings,false);
 assert.equal(state.subscribed,1);assert.equal(state.posts,1);
 assert.equal(state.bound,true);
 if(!granted)assert.equal(state.inGesture,true);
 // Upgrading an existing, verified subscription without a saved preview
 // choice should require neither a user tap nor a new registration.
 assert.deepEqual(await page.evaluate(async()=>{
  const db=await new Promise(resolve=>{
   const open=indexedDB.open('genie.iphone.wa.receipt.v1');
   open.onsuccess=()=>resolve(open.result)
  });
  try{
   await new Promise((resolve,reject)=>{
    const tx=db.transaction('flags','readwrite');
    tx.objectStore('flags').delete('previews');
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)
   })
  }finally{db.close()}
  return [(await genieWaReceipt('config')).previews,await genieMessagePreviews.allowed(),
   geniePush.inbox.status()]
 }),[true,true,'enabled']);
 await page.evaluate(async()=>{
  await genieWaReceipt('hide');
  genieWaPush.offline();setupTest.link()
 });
 await page.waitForFunction(()=>setupTest.posts===2);
 await settled(false);
 assert.deepEqual(await page.evaluate(async()=>[(await genieWaReceipt('config')).previews,
  await genieMessagePreviews.allowed(),geniePush.inbox.status()]),[false,false,'enabled']);
 assert.equal(await page.evaluate(()=>genieWaReceipt('previews')),false,'Automatic renewal respects hidden previews');
 await page.evaluate(async()=>{
  await genieWaPush.disable();genieWaPush.offline();setupTest.link();genieWaPush.repair()
 });
 assert.equal(await page.evaluate(()=>genieWaPush.status()),'off');
 assert.equal(await page.evaluate(()=>setupTest.subscribed),1);
 await page.evaluate(async()=>{
  genieWaPush.offline();
  localStorage.removeItem('genie.iphone.wa.background.v1');
  await genieWaReceipt('allow')
 });
 await page.reload()
}
async function check(entry,he){
 const c=await (useWebKit?webkit:chromium).launchPersistentContext('',{
  ...(useWebKit?{}:{channel:'chrome'}),isMobile:true,hasTouch:true,viewport:{width:he?390:320,height:he?844:568},
  locale:he?'he-IL':'en-US',userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
 });
 try{
  const origin='http://127.0.0.1:'+server.address().port;
  const p=await c.newPage(),errors=[];
  p.setDefaultTimeout(16000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
  await p.goto(origin+entry);await p.locator('.webWelcomeSkip').tap();
  await p.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
  await automaticSetup(p,he);
  await p.locator('#inboxMore').tap();
  await p.getByText(he?'גרסאות ועדכונים':'Releases',{exact:true}).first().click();
  const feature=JSON.parse(fs.readFileSync(path.resolve(docs,'../src/iphone/releases.json')))[0].previewSetting;
  if(!feature){
   await p.locator('#releaseBack').tap();
   await p.evaluate(()=>window.geniePermissions.open())
  }
  const toggle=p.locator((feature?'#releaseSheet':'#geniePermissions')+' .waPreviewToggle');
  const enabled=on=>p.waitForFunction(on=>window.genieWaPreview.enabled()===on&&!document.querySelector('.waPreviewToggle:disabled'),on);
  await enabled(true);
  assert.equal(await toggle.getAttribute('aria-checked'),'true');
  assert.equal(await toggle.getAttribute('aria-label'),he?'תצוגה מקדימה בהתראות':'Message previews');
  await toggle.evaluate(el=>el.click());await enabled(true);
  await toggle.tap();await enabled(false);
  await toggle.tap();await enabled(true);
  await p.locator(feature?'#releaseBack':'#geniePermissions .gpDone').tap();
  await p.reload();await enabled(true);
  // A returning user already has a classic worker and must keep the
  // same registration and subscription through the module upgrade.
  if(he){
   legacy=true;
   await p.evaluate(async()=>{
    const reg=window.beforeUpdate=await navigator.serviceWorker.register('/iphone/wa-push-sw.js',{scope:'/iphone/wa-alerts/',updateViaCache:'none'});
    const sw=reg.installing||reg.waiting||reg.active;
    if(sw.state!=='activated')await new Promise(resolve=>sw.onstatechange=()=>sw.state==='activated'&&resolve())
   });
   legacy=false
  }
  await p.evaluate(async()=>{
   const reg=await navigator.serviceWorker.register('/iphone/wa-push-sw.js',{type:'module',scope:'/iphone/wa-alerts/'});
   if(window.beforeUpdate&&window.beforeUpdate!==reg)throw Error('Lost existing subscription scope');
   const worker=reg.installing||reg.waiting||reg.active;
   if(worker.state!=='activated')await new Promise(resolve=>{
    worker.onstatechange=()=>worker.state==='activated'&&resolve()
   });
   localStorage.setItem('genie.iphone.wa.remote.v1','fixture');
   await genieWaReceipt('arm');
   await genieWaPreview.bind({options:{applicationServerKey:new Uint8Array(65).fill(1)}});
   window.geniePush.wa.previewForPush=async()=>window.card||null
  });
  const send=async(payload={},key=1,trust=true)=>p.evaluate(async data=>{
   const reg=await navigator.serviceWorker.getRegistration('/iphone/wa-alerts/');
   return new Promise((resolve,reject)=>{
    const channel=new MessageChannel();
    const timer=setTimeout(()=>reject(Error('Timed out')),5000);
    channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data)};
    reg.active.postMessage(data,[channel.port2])
   })
  },{payload,key,trust});
  const fixture={notification:{title:'Travel group',body:'Noa: Tuesday at ten',icon:'https://example.invalid/',data:{waTicket:'b'.repeat(32)}}};
  const ticket='a'.repeat(32);
  await p.evaluate(ticket=>{
   window.card={title:'Ari',options:{body:'Monday at nine',tag:'genie-wa-'+ticket,data:{waTicket:ticket}}}
  },ticket);
  const live=await send();
  assert.equal(live.title,'Ari');assert.equal(live.options.body,'Monday at nine');
  assert.deepEqual(live.options.data,{waTicket:ticket});
  // Move to a separate test URL outside the live inbox. No eligible app
  // window exists when the subscription-only worker receives this push.
  await p.goto(origin+'/web-release.json');
  const cold=await send(fixture);
  assert.equal(cold.title,'Travel group');assert.equal(cold.options.body,'Noa: Tuesday at ten');
  const last=()=>p.evaluate(async()=>{
   const req=indexedDB.open('genie.iphone.wa.receipt.v1',1);
   const db=await new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
   try{
    const tx=db.transaction('flags','readonly'),values=tx.objectStore('flags').getAll(),flag=tx.objectStore('flags').get('lastAlert');
    return await new Promise((resolve,reject)=>{
     tx.oncomplete=()=>resolve({kind:flag.result,values:values.result});tx.onabort=()=>reject(tx.error)
    })
   }finally{db.close()}
  });
  const recorded=await last();
  assert.equal(recorded.kind,'preview');
  assert.doesNotMatch(JSON.stringify(recorded.values),/Noa|Travel group|Tuesday|Monday|Ari|genie-wa|example.invalid/);
  assert.equal(cold.options.data,undefined);assert.equal(cold.options.icon,'/iphone/icon-192.png');
  const privateAlert=card=>{
   assert.equal(card.title,'Genie');
   assert.equal(card.options.body,he?'הודעה חדשה ב־WhatsApp':'New WhatsApp message')
  };
  privateAlert(await send(fixture,2));privateAlert(await send(fixture,1,false));
  privateAlert(await send({text:'Missing name'}));privateAlert(await send());
  assert.equal((await last()).kind,'unavailable');
  privateAlert(await send(fixture,4));
  assert((await last()).values.includes('c'.repeat(64)));
  privateAlert(await send(fixture,3));
  privateAlert(await send(fixture));
  await p.goto(origin+entry);await enabled(false);
  await p.evaluate(()=>{window.geniePermissions.open()});
  await p.locator('#geniePermissions .waPreviewToggle').tap();await enabled(true);
  await p.locator('#geniePermissions .gpDone').tap();
  await p.reload();await enabled(true);
  await p.evaluate(()=>{window.geniePermissions.open()});
  const setting=p.locator('#geniePermissions .waPreviewToggle');
  assert.equal(await setting.getAttribute('aria-checked'),'true');
  assert(await p.locator('#geniePermissions .gpBody').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await setting.tap();await enabled(false);
  privateAlert(await send(fixture));await p.reload();await enabled(false);
  privateAlert(await send(fixture));assert.deepEqual(errors,[]);
  console.log(useWebKit?'WebKit':'Chrome',entry,'real worker handoff, provider isolation, private fallback and persistent choice passed')
 }finally{await c.close()}
}
(async()=>{
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  await check('/',true);await check('/iphone/app.html',false)
 }finally{server.close();server.closeAllConnections()}
})().catch(e=>{console.error(e);process.exitCode=1})
