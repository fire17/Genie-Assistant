// Exercise the packaged page without contacting WhatsApp or any real recipient.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-wa-'));
(async()=>{
 const file=path.join(dir,'index.html');
 execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
 const html=fs.readFileSync(file,'utf8');
 const browser=await chromium.launch({channel:'chrome'});
 try{
 const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
 const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
 p.setDefaultTimeout(6500);
 await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
 const asset=f=>fs.readFileSync(path.join(root,'src/chat',f)).toString('base64');
 await p.addInitScript(({face,sunset,poster,clip})=>{
  window.trail=[];window.timing=false;
  // A fresh launcher tap must ignore role selection left by a killed task.
  localStorage.setItem('genie.setup.roleUntil',String(Date.now()+120000));
  window.GenieHost={
   story:(kind,name)=>trail.push([kind,name]),
   watchScreenshots:room=>window.shotRoom=room,screenshotDetection:()=>true,screenshotAccess:()=>!!window.photosAllowed,
   requestScreenshotAccess(){window.photoRequests=(window.photoRequests||0)+1},
   installRelease:v=>(window.installs??=[]).push(v),readRelease:v=>(window.seen??=[]).push(v),
   autoUpdates:()=>window.updates!==false,appRevision:()=>125,uiRevision:()=>127,
   setAutoUpdates(value){window.updates=value;window.dispatchEvent(new Event('genieUpdatePreference'))},
   storyEnabled:()=>timing,shareStory:value=>window.timing=value,
   chatReady(){window.firstScreen=document.querySelector('#stage').dataset.waScreen},
   chatTask:()=>true,leaveChatTask:()=>{},overlay:()=>false,selected:()=>false,paired:()=>!!window.testPaired,
   overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,sharingHealth:()=>false,linkState:()=>'offline',
   linkHealth(){},shareHealth(){},send(){},listen(){},realtime(){}
  };
  // Each navigation below creates a fresh renderer. The synthetic host can
  // pass only the page number from a simulated saved Activity state.
  const restore=new URLSearchParams(location.search).get('restore');
  if(restore!==null||location.search==='?paired'){
   if(restore!=='role')localStorage.removeItem('genie.setup.roleUntil');
   let pending=restore==='role'?1:restore==='fresh'||restore===null?2:Number(restore);
   Object.assign(GenieHost,{
    restoringChat:()=>restore!=='fresh',
    takeSetupPage(){const step=pending;pending=0;return step},
    rememberSetupPage(step){window.savedSetup=step},
    select(){throw Error('Restoring a page must never ask for a role')}
   })
  }
  if(location.search==='?chooser')window.GenieGmail={request(id,data){
   if(JSON.parse(data).op==='open'){
    window.beforeChooser=trail.filter(([kind])=>kind==='screen').at(-1)?.[1];
    window.finishChooser=result=>gmailReply(id,JSON.stringify(result));
   }else queueMicrotask(()=>gmailReply(id,'{"enabled":false}'))
  }};
  const paired=location.search==='?paired'||location.search==='?chooser';
  window.ops=[];window.s={phase:paired?'online':'idle',linked:paired,rev:1};
  if(paired){
   const key='a'.repeat(64),agent={key,name:'Test agent',scope:'agent',posts:[]};
   window.geniePeerStorage={async item(k){if(k==='contacts')return [key];if(k==='p:'+key)return agent}};
  }
  const jid='client@s.whatsapp.net',historyTime=Date.now();
  window.transition=update=>{
   Object.assign(s,update);
   if(window.listener){waReply(window.listener,JSON.stringify(s));window.listener=0}
  };
  window.GenieWhatsApp={request:(id,json)=>{
   const r=JSON.parse(json);ops.push(r);let v={};
   switch(r.op){
    case 'number':
     if(window.deferNumber){window.numberRequest=id;return}
     v.phone=window.sim||'';break;
    case 'openCode':
    case 'copyCode':
     if(window.clipError)v.error='clipboard';
     else if(!window.unconfirmed)v.copied=true;
     break;
    case 'pair':
    case 'pairQR':
     if(window.holdPair){window.pendingPair=id;return}
     transition({phase:'pairing',phoneCode:'',phoneIssue:'',code:''});v=s;break;
    case 'qrImage':
     // Stand-in pixel only. Never use a real account QR in tests.
     v.png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';break;
    case 'openQR':
     if(window.cancelChooser)v.error='cancelled';
     else if(window.noApp)v.error='unavailable';
     else if(!r.qrOnly){
      if(s.phoneCode!=='ready')throw Error('attempted handoff without a code');
      if(window.clipError)v.error='clipboard';
      else if(!window.unconfirmed)v.copied=true
     }
     break;
    case 'watchPair':if(s.phase===r.phase&&(!r.phoneCode||r.phoneCode===s.phoneCode)){window.listener=id;return}v=s;break;
    case 'cancel':transition({phase:'idle',code:''});break;
    case 'state':v=s;break;
    case 'calls':v.calls=[{jid,name:'Fixture',seconds:68,at:Date.now()}];break;
    case 'list':v.chats=[
     {jid,name:'Fixture <b>Test</b>',text:'A very long history item '.repeat(5),at:historyTime+30000,unread:152},
     {jid:'group@g.us',group:true,name:'Group',at:historyTime},
     {jid:'other@g.us',group:true,name:'🧑‍🚀 Space',text:'Long summary '.repeat(12),unread:10926,at:historyTime-1000}
    ];break;
    case 'avatar':if(!window.privatePortrait&&r.jid===jid)v={bytes:face,mime:'image/jpeg',ttl:300};break;
    case 'thread':
     v.messages=[{id:'a',text:'Diagnostic message',at:Date.now()}];
     if(r.jid===jid)v.messages.push(
      {id:'film',kind:'video',text:'Video',caption:'',at:Date.now()-1000,width:540,height:960,seconds:93,size:6081741},
      {id:'photo',kind:'photo',text:'Photo',caption:'Sunset',at:Date.now()-2000,width:720,height:460,size:200000,edited:true,reactions:[{emoji:'🤩',count:3}]}
     );break;
    case 'preview':v={mime:'image/jpeg',bytes:r.id==='film'?poster:sunset};break;
    case 'media':v=r.id==='film'?{mime:'video/mp4',bytes:clip}:{mime:'image/jpeg',bytes:sunset};break;
    case 'send':v={id:'b',at:Date.now(),cached:true};break;
    case 'dial':s.call={jid,id:'outgoing',name:'Fixture',phase:'ringing'};v=s;break;
    case 'mute':s.call.muted=r.flag;v=s;break;
    case 'hangup':s.call=null;break;
    case 'logout':Object.assign(s,{phase:'idle',linked:false});break;
   }
   setTimeout(()=>waReply(id,JSON.stringify(v)),15)
  }}
 },{face:asset('photos/maya.jpg'),sunset:asset('photos/sun.jpg'),poster:asset('media/poster.jpg'),clip:asset('media/opal.mp4')});
 const shot=async name=>{if(process.env.SHOTS){await p.waitForTimeout(410);await p.screenshot({path:path.join(process.env.SHOTS,name+'.png')})}};
 const text=t=>p.getByText(t,{exact:true}).first();
 await setupRestoreGuard(p);
 await p.goto('https://appassets.androidplatform.net/index.html');
 await p.evaluate(()=>deviceInsets(390,900,32,24,0));
 await text('Continue with WhatsApp').waitFor();await shot('welcome');
 await p.waitForFunction(()=>window.firstScreen==='welcome');
 assert(await p.locator('#deviceUI').isHidden());
 assert.deepEqual(await p.evaluate(()=>ops.map(o=>o.op)),['state']);
 // A cancelled phone link keeps only the last number in memory. Changing
 // the destination should neither pair nor discard a partially edited field.
 const preference=name=>p.getByRole('radio',{name,exact:true});
 const more=()=>p.getByRole('button',{name:'More linking options'}).click();
 const field=p.locator('.waNumber');
 await p.evaluate(()=>window.sim='+15550100123');
 const guide=p.locator('#waGate .waCopy');
 const activate=async(phoneCode,phoneIssue='')=>{
  await text('Continue with WhatsApp').click();await p.waitForFunction(()=>window.listener);
  await p.evaluate(({phoneCode,phoneIssue})=>transition({phase:'qr',phoneCode,phoneIssue}),{phoneCode,phoneIssue});
  await p.waitForFunction(()=>window.listener)
 };
 // Both credentials must come from one attempt. A QR by itself cannot
 // launch the primary flow or replace the spinner while the code is pending.
 await activate('pending');await shot('qr-pending');
 assert.deepEqual(await p.evaluate(()=>trail),[
  ['screen','wa_loading'],['screen','wa_welcome'],['event','wa_start'],
  ['screen','wa_request'],['event','wa_requested']
 ]);
 assert.deepEqual(await p.evaluate(()=>ops.filter(o=>o.op!=='watchPair')),
  [{op:'state'},{op:'number'},{op:'pairQR',phone:'+15550100123',combined:true}]);
 assert.deepEqual(await p.evaluate(()=>ops.at(-1)),{op:'watchPair',phase:'qr',phoneCode:'pending'});
 assert.equal(await text('Reopen WhatsApp').count(),0);
 assert.equal(await text('Copy code').count(),0);
 await text('Cancel').waitFor();
 await p.evaluate(()=>window.spinner=document.querySelector('.waSpinner'));
 const ringStart=await p.locator('.waSpinner').boundingBox();
 // The code may arrive while Genie is temporarily in the background.
 await p.evaluate(()=>{
  Object.defineProperty(document,'hidden',{configurable:true,value:true});
  document.dispatchEvent(new Event('visibilitychange'));transition({phoneCode:'ready'})
 });
 await p.waitForTimeout(90);
 assert.equal(await text('Copy code').count(),0);
 await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
 await text('Copy code').waitFor();await p.waitForFunction(()=>window.listener);
 assert(await p.evaluate(()=>spinner===document.querySelector('.waSpinner')));
 await p.locator('.waCopied').waitFor();
 assert.deepEqual(await p.evaluate(()=>ops.filter(o=>o.op==='openQR')),[{op:'openQR'}]);
 await shot('combined');
 assert.deepEqual(await p.evaluate(()=>trail.slice(-4)),[
  ['event','wa_ready'],['screen','wa_qr'],['event','wa_copy'],['event','wa_open']
 ]);
 assert.deepEqual(await p.locator('.waSpinner').boundingBox(),ringStart);
 assert.match(await guide.innerText(),/Android.*scanner.*Link with phone number instead/);
 assert.equal(await p.locator('.waCode,.waNumber').count(),0);
 assert.equal(await text('Link with phone number').count(),0);
 assert.equal(await p.evaluate(()=>ops.filter(o=>o.op==='openQR').length),1);
 await p.evaluate(()=>window.clipError=true);await text('Copy code').click();
 await p.getByText('Couldn’t verify the copy.',{exact:false}).waitFor();
 assert.deepEqual(await p.evaluate(()=>trail.at(-1)),['event','wa_copy_fail']);
 await p.evaluate(()=>window.clipError=false);
 await text('Copy code').click();await p.locator('.waCopied').waitFor();
 await p.evaluate(()=>transition({phase:'qr',phoneCode:'ready'}));await p.waitForFunction(()=>window.listener);
 assert.equal(await p.evaluate(()=>ops.filter(o=>o.op==='openQR').length),1);
 assert.equal(await p.locator('.waCopied').count(),1);
 await text('Reopen WhatsApp').click();await p.waitForFunction(()=>ops.filter(o=>o.op==='openQR').length===2);
 assert.deepEqual(await p.evaluate(()=>ops.filter(o=>o.op==='pair'||o.op==='pairQR')),[{op:'pairQR',phone:'+15550100123',combined:true}]);
 await text('Cancel').click();
 await text('Check your number').waitFor();await shot('cancel-number');
 await p.waitForFunction(()=>document.querySelector('.waNumber').value==='+15550100123');
 assert(await preference('Phone number').isChecked());
 await field.fill('+1 555 010 0124');await preference('Welcome').check();
 assert.equal(await field.inputValue(),'+1 555 010 0124');
 assert.equal(await p.evaluate(()=>ops.filter(o=>o.op==='pair').length),0);
 assert(!await p.evaluate(()=>JSON.stringify(localStorage).includes('5550100123')));
 await text('Continue').click();await p.waitForFunction(()=>window.listener);
 assert.deepEqual(await p.evaluate(()=>ops.filter(o=>o.op==='pairQR').at(-1)),{op:'pairQR',phone:'+15550100124',combined:true});
 await text('Cancel').click();
 const requestCount=await p.evaluate(()=>ops.length);
 await p.locator('#welcomeSettings').click();
 assert.equal(await p.evaluate(()=>window.genieReady),true);
 const suggestions=p.locator('#shotEntry'),photos=p.locator('#shotAccess');
 assert.equal(await suggestions.getAttribute('aria-checked'),'true');
 assert(await photos.isVisible());
 await suggestions.click();assert(await photos.isHidden());
 await suggestions.click();assert(await photos.isVisible());
 await photos.evaluate(el=>el.click());
 assert(!await p.evaluate(()=>window.photoRequests));
 await photos.click();assert.equal(await p.evaluate(()=>window.photoRequests),1);
 await p.evaluate(()=>{window.photosAllowed=true;window.dispatchEvent(new Event('genieScreenshotAccess'))});
 assert(await photos.isHidden());
 await suggestions.click();assert.equal(await suggestions.getAttribute('aria-checked'),'false');
 await suggestions.click();assert.equal(await suggestions.getAttribute('aria-checked'),'true');
 assert.equal(await p.evaluate(()=>window.photoRequests),1);
 const updates=p.locator('#updateEntry');
 assert.equal(await updates.getAttribute('aria-checked'),'true');
 assert.match(await p.locator('#releaseEntry').innerText(),/125.*127/);
 assert.match(await updates.innerText(),/Tap to install|התקנה בלחיצה/);
 await updates.click();assert.equal(await updates.getAttribute('aria-checked'),'false');
 await updates.click();assert.equal(await updates.getAttribute('aria-checked'),'true');
 await p.evaluate(()=>genieReleases.update({installed:125,current:127,available:129,phase:'available'}));
 await p.locator('#releaseEntry').click();
 await p.locator('#releaseGate #releaseSheet').waitFor();
 const pendingAndroid=p.locator('#releaseInstall');
 assert(await pendingAndroid.isVisible());
 await pendingAndroid.evaluate(el=>el.click());
 assert(!await p.evaluate(()=>window.installs));
 await pendingAndroid.click();
 assert.deepEqual(await p.evaluate(()=>window.installs),[129]);
 assert(await p.evaluate(()=>deviceBack()));
 await p.locator('#releaseEntry').waitFor();
 await p.locator('#assistantEntry').click();
 await p.locator('#deviceRows #storySwitch').waitFor();
 await p.evaluate(()=>window.testPaired=true);
 await p.locator('#chooseLink').click();
 await p.locator('#savedLink #presenceText').waitFor();
 const unlink=p.locator('#forgetPhone'),decision=p.locator('#genieConsent');
 await p.evaluate(()=>{window.forgotten=0;GenieHost.forget=()=>{forgotten++;window.testPaired=false}});
 await unlink.evaluate(el=>el.click());assert(await decision.isHidden());
 await unlink.click();await decision.waitFor();assert(await p.evaluate(()=>deviceBack()));
 await decision.waitFor({state:'detached'});
 assert.equal(await p.evaluate(()=>forgotten),0);assert(await unlink.isVisible());
 await p.evaluate(()=>{deviceBack();deviceBack();deviceBack()});
 await text('Continue with WhatsApp').waitFor();
 assert.equal(await p.evaluate(()=>ops.length),requestCount);
 // The fixture reloads later. Assert the screens in the renderer that saw them.
 const setupTrail=await p.evaluate(()=>trail.filter(([kind])=>kind==='screen').map(([,name])=>name));
 for(const name of ['preferences','settings','paired'])assert(setupTrail.includes(name),name);
 assert.equal(setupTrail.at(-1),'wa_welcome');
 await p.evaluate(()=>{
  GenieHost.takeLinkSettings=()=>true;deviceEvent('chatRoute','');
  GenieHost.takeLinkSettings=()=>false
 });
 await p.locator('#savedLink #presenceText').waitFor();
 await unlink.click();await decision.locator('.consentGo').click();
 assert.equal(await p.evaluate(()=>forgotten),1);
 assert(await unlink.isHidden());
 await p.evaluate(()=>{
  GenieHost.takeChatLaunch=()=>true;deviceEvent('chatRoute','');
  GenieHost.takeChatLaunch=()=>false;window.testPaired=false
 });
 assert(await p.locator('#deviceUI').isHidden());
 assert(!await p.locator('#waGate').evaluate(el=>el.inert));
 await more();assert(await preference('Welcome').isChecked());
 const timingSwitch=p.getByRole('switch',{name:'Screen timing'});
 assert.equal(await timingSwitch.getAttribute('aria-checked'),'false');
 await timingSwitch.click();
 assert.equal(await timingSwitch.getAttribute('aria-checked'),'true');
 assert.equal(await p.evaluate(()=>timing),true);
 await timingSwitch.click();
 assert.equal(await p.evaluate(()=>timing),false);
 await preference('Phone number').check();
 // The optional SIM prefill may not prompt for permission or overwrite edits.
 await p.evaluate(()=>window.deferNumber=true);
 await text('Use QR instead').click();await p.waitForFunction(()=>window.listener);
 await text('Cancel').click();await p.waitForFunction(()=>window.numberRequest);
 assert.deepEqual(await p.evaluate(()=>ops.filter(o=>o.op==='number').at(-1)),{op:'number',silent:true});
 await field.fill('+1 555');await field.fill('');await field.blur();
 await p.evaluate(()=>{window.deferNumber=false;waReply(numberRequest,JSON.stringify({phone:sim}))});
 assert.equal(await field.inputValue(),'');
 assert(await p.evaluate(()=>waChat.back()));await more();assert(await preference('Phone number').isChecked());
 await preference('Welcome').check();await text('Back').click();
 await p.reload();await p.evaluate(()=>deviceInsets(390,900,32,24,0));
 await text('Continue with WhatsApp').waitFor();
 const brand=p.locator('.waBrand');
 const pos=await brand.boundingBox();
 await p.evaluate(()=>window.label=document.querySelector('.waBrand'));
 const stable=async()=>{
  if(await p.locator('#stage').getAttribute('data-wa-screen')==='welcome')
   assert.equal(await p.locator('#waGate').getByRole('button',{name:'Link with phone number',exact:true}).count(),0);
  assert(await p.evaluate(()=>label===document.querySelector('.waBrand')&&!label.getAnimations().length));
  assert.deepEqual(await brand.boundingBox(),pos)
 };
 const waiting=async()=>{await p.locator('.waSpinner').waitFor();await p.waitForFunction(()=>window.listener);await stable()};
 const welcome=async()=>{
  await p.locator('#stage[data-wa-screen=welcome]').waitFor();
  await text('Continue with WhatsApp').waitFor();await stable();
  assert.equal(await p.locator('#waGate input,.waCode,.waQR,.waSpinner').count(),0);
 };
 const cancel=async()=>{await text('Cancel').click();await welcome()};
 const back=async()=>{assert(await p.evaluate(()=>waChat.back()));await welcome()};
 const qrStart=async()=>{
  await p.getByRole('button',{name:'More linking options'}).click();
  await text('Use QR instead').click()
 };
 const qr=async()=>{
  await waiting();
  const position=await p.locator('.waSpinner').boundingBox();
  await p.evaluate(()=>transition({phase:'qr'}));
  await text('Reopen WhatsApp').waitFor();await p.waitForFunction(()=>window.listener);await stable();
  assert.deepEqual(await p.locator('.waSpinner').boundingBox(),position)
 };
 await qrStart();await qr();await shot('handoff');
 assert.deepEqual(await p.evaluate(()=>ops.filter(o=>o.op!=='watchPair')), [{op:'state'},{op:'pairQR'},{op:'openQR',qrOnly:true}]);
 assert.equal(await p.locator('.waNumber,.waCode,.waQR,.waTick').count(),0);
 await p.evaluate(()=>transition({phase:'qr'}));await p.waitForFunction(()=>window.listener);
 assert.equal(await p.evaluate(()=>ops.filter(o=>o.op==='openQR').length),1);
 await text('Reopen WhatsApp').click();await p.waitForFunction(()=>ops.filter(o=>o.op==='openQR').length===2);
 await p.evaluate(()=>transition({phase:'expired'}));await text('Link expired').waitFor();await stable();
 await p.evaluate(()=>window.noApp=true);
 await text('Try again').click();await qr();await p.getByText('Couldn’t open Linked devices.',{exact:false}).waitFor();
 await p.evaluate(()=>window.noApp=false);
 await cancel();
 // Back before a URL is ready and after an error always restores welcome.
 await qrStart();await waiting();await shot('waiting');await back();
 await qrStart();await waiting();
 await p.evaluate(()=>transition({phase:'error'}));await text('Try again').waitFor();await back();
 await qrStart();await qr();await back();
 // Late confirmation for an abandoned attempt must never take over the page.
 await qrStart();await qr();
 await p.evaluate(()=>{window.pendingWatch=window.listener;window.listener=0});
 await cancel();
 await p.evaluate(()=>waReply(pendingWatch,JSON.stringify({phase:'online',linked:true})));await welcome();
 // Cancel must be immediate while a start request is still in flight.
 await p.evaluate(()=>window.holdPair=true);
 await qrStart();await p.waitForFunction(()=>window.pendingPair);await cancel();
 await p.evaluate(()=>{window.holdPair=false;waReply(pendingPair,JSON.stringify({phase:'pairing'}))});await welcome();
 // The desktop scan path shares the same cancellation behavior.
 await p.evaluate(()=>window.GenieWhatsApp.desktop=true);
 await text('Continue with WhatsApp').click();await waiting();
 await p.evaluate(()=>transition({phase:'qr'}));await p.locator('.waQR').waitFor();
 await p.evaluate(()=>window.GenieWhatsApp.desktop=false);await cancel();
 assert(!await p.evaluate(()=>ops.some(o=>o.op==='number'||o.op==='pair')));
 const options=async()=>{
  await p.getByRole('button',{name:'More linking options'}).click();
  await text('Link with phone number').waitFor();await stable()
 };
 await options();assert(await preference('Welcome').isChecked());await shot('options');await text('Back').click();await welcome();
 await options();await back();
 assert(!await p.evaluate(()=>ops.some(o=>o.op==='number')));
 // Delayed permission must never reopen the number screen after a cancel.
 await p.evaluate(()=>window.deferNumber=true);
 await options();await text('Link with phone number').click();
 await p.waitForFunction(()=>window.numberRequest);await cancel();
 await p.evaluate(()=>{window.deferNumber=false;waReply(numberRequest,JSON.stringify({phone:'+15550100123'}))});
 await welcome();assert(!await p.evaluate(()=>ops.some(o=>o.op==='pair')));
 await options();await text('Link with phone number').click();await p.locator('.waNumber').waitFor();await back();
 await qrStart();await qr();await text('Link with phone number').click();
 await p.locator('.waNumber').waitFor();
 assert.deepEqual(await p.evaluate(()=>ops.slice(-2).map(o=>o.op)),['cancel','number']);
 await p.locator('.waNumber').fill('12');await text('Continue').click();await p.locator('.waWarning').waitFor();
 await p.locator('.waNumber').fill('+1 555 010 0124');
 await p.evaluate(()=>deviceInsets(390,900,32,24,320));await stable();await shot('manual');
 await text('Continue').click();await p.evaluate(()=>deviceInsets(390,900,32,24,0));await waiting();
 assert.deepEqual(await p.evaluate(()=>ops.filter(o=>o.op==='pair').at(-1)),{op:'pair',phone:'+15550100124'});
 const issued=async()=>{
  await p.evaluate(()=>transition({phase:'code',code:'TEST-ONLY'}));
  await p.locator('.waCode').waitFor();await p.waitForFunction(()=>window.listener);
  await text('Reopen WhatsApp').waitFor();await stable()
 };
 await issued();await shot('phone-code');
 assert.deepEqual(await p.evaluate(()=>ops.filter(o=>o.op==='openCode')),[{op:'openCode'}]);
 await p.evaluate(()=>transition({phase:'code',code:'TEST-ONLY'}));await p.waitForFunction(()=>window.listener);
 assert.equal(await p.evaluate(()=>ops.filter(o=>o.op==='openCode').length),1);
 await text('Copy code').click();await text('Reopen WhatsApp').click();
 assert.deepEqual(await p.evaluate(()=>ops.filter(o=>['openCode','copyCode'].includes(o.op))),[{op:'openCode'},{op:'copyCode'},{op:'openCode'}]);
 await cancel();
 await p.evaluate(()=>{window.sim='+15550100123';window.clipError=true});
 await options();await text('Link with phone number').click();await waiting();await issued();
 assert.deepEqual(await p.evaluate(()=>ops.filter(o=>o.op==='pair').at(-1)),{op:'pair',phone:'+15550100123'});
 await p.getByText('Couldn’t copy the code.',{exact:false}).waitFor();
 // An unacknowledged write must never show a success message.
 await p.evaluate(()=>{window.clipError=false;window.unconfirmed=true});
 await text('Copy code').click();await text('Copy unconfirmed. Tap Copy code to retry.').waitFor();
 await p.evaluate(()=>window.unconfirmed=false);
 await text('Copy code').click();await p.getByText('Code copied. Long-press',{exact:false}).waitFor();
 await back();
 // A dropped transport before code issuance gets one automatic recovery
 // per tap. Never prompt for the number again or hand off the failed attempt.
 const interrupt=()=>p.evaluate(()=>transition({phase:'expired',phoneIssue:'interrupted'}));
 const combined={op:'pairQR',phone:'+15550100123',combined:true};
 for(const dropsAgain of [false,true]){
  const start=await p.evaluate(()=>ops.length);
  await text('Continue with WhatsApp').click();await waiting();
  await p.evaluate(()=>window.firstSpinner=document.querySelector('.waSpinner'));
  await interrupt();await waiting();
  assert(await p.evaluate(()=>firstSpinner===document.querySelector('.waSpinner')));
  if(dropsAgain){
   await interrupt();await text('Try again').waitFor()
  }else{
   await p.evaluate(()=>transition({phase:'qr',phoneCode:'ready'}));
   await p.locator('.waCopied').waitFor();await text('Reopen WhatsApp').waitFor()
  }
  assert.deepEqual(await p.evaluate(n=>ops.slice(n).filter(o=>!['watchPair','cancel'].includes(o.op)),start),
   [{op:'number'},combined,combined,...(dropsAgain?[]:[{op:'openQR'}])]);
  await back()
 }
 // Leaving during the brief reconnect delay must invalidate the restart.
 const cancelledAt=await p.evaluate(()=>ops.length);
 await text('Continue with WhatsApp').click();await waiting();
 await interrupt();await back();await p.waitForTimeout(420);
 assert.equal(await p.evaluate(n=>ops.slice(n).filter(o=>o.op==='pairQR').length,cancelledAt),1);
 const pendingAt=await p.evaluate(()=>ops.length);
 await text('Continue with WhatsApp').click();await waiting();
 await p.evaluate(()=>transition({phase:'expired',phoneIssue:'awaiting_code'}));
 await text('Connection interrupted').waitFor();
 assert.equal(await p.evaluate(n=>ops.slice(n).filter(o=>o.op==='pairQR').length,pendingAt),1);
 await back();
 // The fallback must be an explicit action on the existing QR, never a
 // second pairing attempt. Rotation must not launch it automatically.
 await activate('pending');
 const launches=await p.evaluate(()=>ops.filter(o=>o.op==='openQR').length);
 const starts=await p.evaluate(()=>ops.filter(o=>o.op==='pairQR').length);
 await p.evaluate(()=>transition({phoneCode:'failed',phoneIssue:'limited'}));
 await p.getByText('WhatsApp has limited code requests.',{exact:false}).waitFor();
 await text('Check your number').waitFor();await shot('qr-failed');
 assert.equal(await p.locator('.waCode,.waNumber').count(),0);
 assert.equal(await p.evaluate(()=>ops.filter(o=>o.op==='openQR').length),launches);
 await text('Use QR instead').click();await p.waitForFunction(n=>ops.filter(o=>o.op==='openQR').length>n,launches);
 assert.deepEqual(await p.evaluate(()=>ops.filter(o=>o.op==='openQR').at(-1)),{op:'openQR',qrOnly:true});
 assert.equal(await p.evaluate(()=>ops.filter(o=>o.op==='pairQR').length),starts);
 await cancel();
 await activate('unavailable');
 await text('Check your number').click();await field.waitFor();
 assert.equal(await field.inputValue(),'+15550100123');await back();
 // Missing or denied number permission requires entry, not silent QR-only.
 await p.evaluate(()=>window.sim='');
 await text('Continue with WhatsApp').click();await field.waitFor();
 await field.fill('+1 555 010 0125');await text('Continue').click();await waiting();
 assert.deepEqual(await p.evaluate(()=>ops.filter(o=>o.op==='pairQR').at(-1)),{op:'pairQR',phone:'+15550100125',combined:true});
 await p.evaluate(()=>transition({phase:'qr',phoneCode:'pending'}));await p.waitForFunction(()=>window.listener);
 await cancel();await p.evaluate(()=>{window.sim='+15550100123';window.clipError=true});
 await activate('ready');await p.getByText('Couldn’t verify the copy.',{exact:false}).waitFor();
 assert.equal(await p.locator('.waCode,.waCopied').count(),0);
 await p.evaluate(()=>window.clipError=false);await text('Copy code').click();await p.locator('.waCopied').waitFor();
 await text('Open WhatsApp').click();await text('Reopen WhatsApp').waitFor();await cancel();
 await options();await text('Link with phone number').click();await waiting();
 await p.evaluate(()=>transition({phase:'error',phoneIssue:'rejected'}));
 await text('Code unavailable').waitFor();await text('Check your number').click();
 await field.waitFor();await back();
 // A rejected paste in the other app may have no event. Re-check the
 // account without auto-submit, and never reuse this attempt or its QR.
 await p.evaluate(()=>window.cancelChooser=true);
 await activate('ready');await p.getByText('Choose the app',{exact:false}).waitFor();
 await p.evaluate(()=>window.cancelChooser=false);
 await text('Open WhatsApp').click();await p.locator('.waCopied').waitFor();
 const since=await p.evaluate(()=>ops.length);
 await text('Couldn’t link?').click();
 await field.waitFor();assert.equal(await field.inputValue(),'+15550100123');
 await field.fill('+1 555 010 0133');await shot('recover');
 assert.deepEqual(await p.evaluate(n=>ops.slice(n).map(x=>x.op),since),['cancel']);
 await text('Get a fresh code').click();await waiting();
 assert.deepEqual(await p.evaluate(n=>ops.slice(n).filter(x=>x.op!=='watchPair'),since),
  [{op:'cancel'},{op:'pair',phone:'+15550100133'}]);
 await issued();
 await p.evaluate(()=>transition({phase:'error',phoneIssue:'finish',code:''}));
 await text('Couldn’t finish linking').waitFor();
 assert.equal(await p.locator('.waCode').count(),0);
 await text('Check your number').click();await field.waitFor();
 assert.equal(await field.inputValue(),'+15550100133');await back();
 await options();await preference('Phone number').check();
 await text('Link with phone number').click();await waiting();await issued();
 await text('Cancel').click();await field.waitFor();
 await text('Continue').click();await waiting();
 assert.equal(await p.evaluate(()=>ops.filter(o=>o.op==='pairQR'||o.op==='pair').at(-1).op),'pair');
 await back();await options();await preference('Welcome').check();await text('Back').click();
 await activate('ready');await text('Copy code').waitFor();
 assert.deepEqual(await p.evaluate(()=>ops.filter(o=>o.op==='pairQR').at(-1)),{op:'pairQR',combined:true,phone:'+15550100123'});
 assert.match(await guide.innerText(),/Android.*scanner/);
 assert(!await p.evaluate(()=>JSON.stringify(ops).includes('TEST-ONLY')));
 await p.evaluate(()=>transition({linked:true,phase:'online',code:''}));
 await p.locator('.waDone .waTick').waitFor();
 await text('Fixture <b>Test</b>').waitFor();
 await p.locator('#chatRows img.waPortrait').waitFor();await shot('inbox');
 assert.deepEqual(await p.locator('#chatRows .count').allTextContents(),['152','10926']);
 assert(await p.locator('#chatRows .count').evaluateAll(items=>items.every(el=>{
  const range=document.createRange();range.selectNodeContents(el);
  return range.getBoundingClientRect().width+7<el.getBoundingClientRect().width&&el.scrollWidth<=el.clientWidth
 })));
 assert.equal(await p.locator('#chatRows .face').nth(2).textContent(),'🧑‍🚀');
 await p.evaluate(()=>{window.preservedRow=document.querySelectorAll('#chatRows .contact')[1]});
 assert.equal(await p.locator('#chatRows').getByText('מאיה לוי',{exact:true}).count(),0);
 await text('Fixture <b>Test</b>').click();await text('Diagnostic message').waitFor();await shot('room');
 assert(!await p.evaluate(()=>ops.some(o=>o.op==='dial'||o.op==='send')));
 assert(await p.evaluate(()=>!ops.some(o=>o.op==='thread'&&o.flag)));
 await p.locator('#who .waPortrait').waitFor();
 assert(await p.locator('.waPortrait').evaluateAll(images=>images.every(img=>img.offsetHeight===img.offsetWidth)));
 await p.waitForFunction(()=>document.querySelectorAll('.waPreview .waThumb').length===2);
 const film=p.locator('[data-wa-id=film] .waPreview'),photo=p.locator('[data-wa-id=photo] .waPreview');
 const frameSize=el=>el.evaluate(b=>[b.offsetWidth,b.offsetHeight]);
 const before=await frameSize(film);
 assert(Math.abs(before[0]/before[1]-9/16)<.01);
 assert.match(await film.locator('.waFetch').innerText(),/5\.8\s*MB/);
 assert(await film.locator('.waLength').isHidden());
 assert.equal(await film.locator('.waLength').textContent(),'1:33');
 assert(await photo.locator('.waFetch').isVisible());
 assert.equal(await p.locator('.waReactions').textContent(),'🤩3');
 assert.equal(await p.locator('.waVisual .caption').textContent(),'Sunset');
 assert(await photo.evaluate(el=>el.parentElement.querySelector('.caption').getBoundingClientRect().top>=el.getBoundingClientRect().bottom));
 assert(!await p.evaluate(()=>ops.some(o=>o.op==='media')));
 await film.click();
 await p.waitForFunction(()=>document.querySelector('#picture video')?.readyState>=2&&
  document.querySelector('[data-wa-id=film] .waPreview')?.dataset.mediaState==='opened');
 // The decoded fixture deliberately differs from the sender's metadata.
 const seconds=await p.locator('#picture video').evaluate(v=>Math.ceil(v.duration));
 const runtime=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
 await p.locator('#closePicture').click();await p.locator('#picture video').waitFor({state:'detached'});
 assert.equal(await film.getAttribute('data-media-state'),'opened');
 assert(await film.locator('.waFetch').isHidden());
 assert(await film.locator('.waLength').isVisible());
 assert.equal(await film.locator('.waLength').textContent(),runtime);
 assert.deepEqual(await frameSize(film),before,'opening the video moved the bubble');
 await photo.click();await p.waitForFunction(()=>document.querySelector('#picture img')?.naturalWidth===720&&
  document.querySelector('[data-wa-id=photo] .waPreview')?.dataset.mediaState==='opened');
 await p.locator('#closePicture').click();
 assert.equal(await photo.getAttribute('data-media-state'),'opened');
 assert(await photo.locator('.waFetch').isHidden());
 assert.equal(await p.locator('.waVisual .caption').textContent(),'Sunset');
 assert.deepEqual(await p.evaluate(()=>ops.filter(o=>o.op==='media').map(o=>o.id)),['film','photo']);
 assert.equal(await p.evaluate(()=>ops.filter(o=>o.op==='avatar'&&o.jid.startsWith('client@')).length),1);
 await p.locator('#draft').fill('טקסט 🎵');await p.locator('#send').click();
 await text('טקסט 🎵').waitFor();
 assert(!await p.evaluate(()=>Object.values(sessionStorage).join().includes('Diagnostic message')));
 const videoDial=p.locator('#waVideoDial');
 assert(await videoDial.isVisible()&&await videoDial.isDisabled());
 await videoDial.dispatchEvent('click');
 assert.equal(await p.locator('#notice').innerText(),await videoDial.getAttribute('aria-description'));
 assert.equal(await p.evaluate(()=>ops.filter(o=>o.op==='dial').length),0,'video never falls back to audio');
 await p.locator('#draft').focus();
 await p.locator('#waDial').click();await p.locator('.waMute').click();await p.locator('.waMute[aria-pressed=true]').waitFor();await shot('calling');
 assert(await p.evaluate(()=>document.activeElement!==document.querySelector('#draft')));
 await p.locator('.waCallPhoto img').waitFor();
 assert(await p.locator('.waSpeaker').isDisabled());
 await p.locator('.waEnd').click();await p.locator('#notice').waitFor({state:'hidden'});
 await p.locator('#leaveRoom').click();
 assert(await p.evaluate(()=>window.preservedRow.isConnected));
 // Rebuilding the rows from this account's preview cache must not offer
 // another download, even when the original photo was already full size.
 await text('Fixture <b>Test</b>').click();await text('Diagnostic message').waitFor();
 await p.waitForFunction(()=>document.querySelectorAll('#history .waPreview[data-media-state="opened"] .waThumb').length===2);
 assert.equal(await p.locator('#history .waFetch:visible').count(),0);
 assert.equal(await film.locator('.waLength').innerText(),runtime);
 assert.equal(await p.evaluate(()=>ops.filter(o=>o.op==='media').length),2);
 await p.locator('#leaveRoom').click();
 await text('Group').click();await text('Diagnostic message').waitFor();
 assert(await p.locator('#waDial').isHidden());await p.locator('#leaveRoom').click();
 await p.locator('[data-dock="calls"]').click();await p.locator('#dockPage .callRow .callToChat').nth(3).waitFor();await text('שיחות WhatsApp').waitFor();
 // One recent call, one contact and both eligible groups.
 assert.deepEqual(await p.locator('#dockPage .callRow .callToChat').evaluateAll(keys=>keys.map(k=>k.getAttribute('aria-label'))),
  ['WhatsApp · Fixture <b>Test</b>','WhatsApp · Fixture <b>Test</b>','WhatsApp · Group','WhatsApp · 🧑‍🚀 Space']);
 await shot('recents');await p.locator('[data-dock="chat"]').click();
 await p.locator('#inboxMore').click();await text('ניתוק WhatsApp').click();
 await text('Continue with WhatsApp').waitFor();assert.equal(await p.locator('#chatRows').getByText('Fixture <b>Test</b>').count(),0);
 await qrStart();await qr();await cancel();
 await qrStart();await qr();
 const ring=await p.locator('.waSpinner').boundingBox();
 await p.evaluate(()=>{
  Object.defineProperty(document,'hidden',{configurable:true,value:true});
  document.dispatchEvent(new Event('visibilitychange'));
  transition({phase:'connecting',linked:true})
 });
 await p.waitForTimeout(150);
 assert.equal(await p.locator('.waTick').count(),0);
 await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
 await p.locator('.waDone .waTick').waitFor();await stable();await shot('check');
 assert.deepEqual(await p.locator('.waSpinner').boundingBox(),ring);
 await text('Fixture <b>Test</b>').waitFor();
 await p.locator('#chatRows .count').first().waitFor();
 // Restoring a session can display cached conversations before the socket connects.
 assert.equal(await p.evaluate(()=>ops.slice(ops.findLastIndex(o=>o.op==='logout')).filter(o=>o.op==='avatar'&&o.phase!=='cached').length),0);
 await p.evaluate(()=>{transition({phase:'online',avatarRev:1});document.dispatchEvent(new Event('visibilitychange'))});
 await p.locator('#chatRows img.waPortrait').waitFor();
 await p.evaluate(()=>{window.privatePortrait=true;transition({avatarRev:2});document.dispatchEvent(new Event('visibilitychange'))});
 await p.waitForFunction(()=>document.querySelector('#chatRows .face').textContent==='F');
 await p.locator('#inboxMore').click();await text('ניתוק WhatsApp').click();
 await text('Explore demo').click();await text('מאיה לוי').waitFor();
 const trail=await p.evaluate(()=>window.trail);
 for(const [kind,label] of trail){
  assert(['screen','event'].includes(kind));
  assert.match(label,/^(?:wa_[a-z_]+|inbox|thread|calls|actions)$/);
 }
 for(const name of ['wa_error','wa_rejected','wa_linked','wa_connected','inbox','thread','calls','wa_call','wa_unlink'])
  assert(trail.some(([,label])=>label===name),name);
 assert(!/Fixture|Diagnostic|TEST-ONLY|55501|@|טקסט/.test(JSON.stringify(trail)));
 await inboxUpdateGuard(p);
 for(const dir of ['ltr','rtl'])await pairedUpdateGuard(p,dir);
 assert.deepEqual(errors,[]);console.log('WhatsApp wait for verified code before QR handoff, permission fallback, explicit QR after failed code, phone-only and QR-only routes, rotation, retry, check on resume, configurable Cancel, Back to welcome, explicit number fallback, copy and auto-open, inbox isolation, messages, call actions, unlink and demo passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(dir,{recursive:true,force:true}));

async function setupRestoreGuard(p){
 const step=()=>p.evaluate(()=>savedSetup);
 async function render(value,expected){
  await p.goto('https://appassets.androidplatform.net/index.html?restore='+value);
  await p.waitForFunction(()=>window.firstScreen==='welcome');
  assert.equal(await p.locator('#deviceUI').getAttribute('data-page'),expected);
  assert.equal(await p.locator('#waGate').evaluate(el=>el.inert),expected!=='ready');
  assert.equal(await p.evaluate(()=>GenieHost.takeSetupPage()),0);
  assert.deepEqual(await p.evaluate(()=>ops.map(o=>o.op)),['state'])
 }
 await render('fresh','ready');
 // The public channel is available on the initial welcome page, before
 // setting up either Genie Link or a messaging account.
 const check=p.locator('#releaseCheckNow'),offer=p.locator('#welcomeRelease');
 await p.evaluate(()=>{
  window.updateChecks=0;
  window.testOffer=(check,available=128)=>genieReleases.update({installed:125,current:127,available,phase:available?'available':'idle',check});
  GenieHost.checkUpdates=()=>{updateChecks++;testOffer('checking')};
  testOffer('available')
 });
 await offer.tap();
 await p.locator('#releaseGate #releaseSheet').waitFor();
 assert.equal(await p.evaluate(()=>GenieHost.paired()),false);
 assert.equal(await p.evaluate(()=>window.installs),undefined);
 await check.evaluate(el=>el.click());
 assert.equal(await p.evaluate(()=>updateChecks),0);
 await check.tap();assert(await check.isDisabled());
 assert.equal(await p.evaluate(()=>updateChecks),1);
 await p.evaluate(()=>testOffer('offline'));
 assert(await check.isEnabled());
 assert.equal(await p.locator('#releaseInstall').getAttribute('data-version'),'128');
 await p.evaluate(()=>testOffer('current',0));
 assert(await p.locator('#releaseInstall').isHidden());
 await p.evaluate(()=>testOffer('disabled',0));
 assert(await check.isHidden());
 await p.evaluate(()=>testOffer('available',129));
 assert.equal(await p.locator('#releaseInstall').getAttribute('data-version'),'129');
 assert.equal(await p.evaluate(()=>window.installs),undefined);
 await p.locator('#releaseBack').tap();
 assert(await offer.evaluate(el=>el===document.activeElement));
 assert.equal(await step(),0);
 await p.evaluate(()=>testOffer('current',0));
 assert(await offer.isHidden());
 await p.locator('#welcomeSettings').tap();assert.equal(await step(),1);
 await render(await step(),'hub');
 await p.locator('#assistantEntry').tap();assert.equal(await step(),2);
 await render(await step(),'settings');
 await p.locator('#chooseRole').waitFor();
 await p.evaluate(()=>deviceBack());assert.equal(await step(),1);
 await p.evaluate(()=>deviceBack());assert.equal(await step(),0);
 assert(await p.locator('#welcomeSettings').evaluate(el=>el===document.activeElement));
 await render('role','settings'); // Existing role return wins over the hub.
 await p.evaluate(()=>{GenieHost.takeChatLaunch=()=>true;deviceEvent('chatRoute','')});
 assert.equal(await step(),0);assert(await p.locator('#deviceUI').isHidden());
 await render(3,'ready');
}
async function inboxUpdateGuard(p){
 const screen=async expected=>assert.equal(await p.evaluate(()=>trail.filter(([kind])=>kind==='screen').at(-1)?.[1]),expected);
 await p.goto('https://appassets.androidplatform.net/index.html?chooser');
 await p.evaluate(()=>deviceInsets(390,900,32,24,0));
 const row=p.locator('#chatRows .contact').filter({hasText:'Fixture'});
 await row.waitFor();await screen('inbox');
 const banner=p.locator('#releaseBanner');
 const update=(available,phase,current=193,whatsNew=0)=>p.evaluate(state=>genieReleases.update(state),
  {installed:192,current,available,phase,whatsNew});
 await update(194,'available');
 await banner.waitFor();
 await banner.evaluate(b=>b.click());
 assert(!await p.evaluate(()=>window.installs));
 await banner.tap();
 await update(194,'installing');
 assert(await banner.isDisabled());
 await update(194,'error');
 assert(await banner.isEnabled());
 assert.deepEqual(await p.evaluate(()=>window.installs),[194]);
 await update(194,'ready');
 await p.locator('#inboxMore').tap();
 await p.locator('#menu').getByText(/Releases|גרסאות ועדכונים/).tap();
 await screen('preferences');
 assert(await p.locator('#releaseSheet .releaseHero').innerText().then(s=>s.includes('193')));
 await p.locator('#releaseSheet details[data-version="192"] summary').tap();
 await update(195,'available');
 assert(await p.locator('#releaseSheet details[open] .releaseChanges').isVisible());
 assert(!await p.evaluate(()=>window.seen));
 await p.locator('#releaseInstall').tap();
 assert.deepEqual(await p.evaluate(()=>window.installs),[194,195]);
 await p.locator('#releaseBack').tap();await screen('inbox');
 await update(0,'idle',194,194);
 assert(await banner.isHidden());
 await p.locator('#releaseSheet[data-fresh]').waitFor();
 assert.deepEqual(await p.evaluate(()=>window.seen),[194]);
 await p.locator('#releaseBack').tap();
 await update(0,'idle',194,194);
 assert.equal(await p.locator('#releaseSheet').count(),0);
 assert.deepEqual(await p.evaluate(()=>window.seen),[194]);
 const search=p.locator('#searchBox');
 await search.fill('Fixture');await search.blur();await screen('actions');
 await row.locator('.face').tap();await p.locator('.avatarClose').tap();
 await screen('actions'); // Closing the overlay must preserve the search.
 await search.fill('');await search.blur();await screen('inbox');
 await row.locator('.face').tap();await screen('actions');
 await p.locator('.avatarClose').tap();await screen('inbox');
 await row.dispatchEvent('contextmenu',{bubbles:true,cancelable:true});await screen('actions');
 await p.locator('#pickBar [data-act=cancel]').tap();await screen('inbox');
 await p.locator('#compose').tap();await search.blur();await screen('actions');
 await p.locator('#exitChat').tap();await screen('inbox');
 assert(!JSON.stringify(await p.evaluate(()=>trail)).includes('Fixture'));

 await p.locator('#inboxMore').tap();await screen('actions');
 await p.locator('#menu').getByText(/Message sources|מקורות הודעות/).tap();
 await screen('actions');
 await p.locator('.feedItem[data-provider=gmail]').tap();
 assert.equal(await p.evaluate(()=>window.beforeChooser),'actions');
 assert(await p.locator('#chatInfo').isHidden());
 await screen('actions');
 await p.evaluate(()=>finishChooser({error:'cancelled'}));await screen('inbox');
 // A lost bridge reply cannot strand updates. Its eventual late completion
 // must not cancel a new chooser or leave the next real inbox protected.
 await p.evaluate(()=>{
  const schedule=window.setTimeout;
  window.setTimeout=(fn,ms,...args)=>{
   if(ms===600000)window.expireGuard=fn;
   return schedule(fn,ms,...args)
  };
  try{
   window.geniePhoneGmail.open();
   window.lateChooser=window.finishChooser
  }finally{window.setTimeout=schedule}
 });
 await screen('actions');
 await p.evaluate(()=>expireGuard());await screen('inbox');
 await p.evaluate(()=>{window.geniePhoneGmail.open();lateChooser({error:'cancelled'})});
 await screen('actions');
 await p.evaluate(()=>finishChooser({error:'cancelled'}));await screen('inbox')
}

// The host uses this screen signal to decide whether a staged page may
// replace a stopped inbox or a native update can interrupt the foreground.
async function pairedUpdateGuard(p,dir){
 const ltr=dir==='ltr',width=ltr?390:320;
 await p.setViewportSize({width,height:800});
 await p.goto('https://appassets.androidplatform.net/index.html?paired');
 await p.evaluate(({dir,width})=>{
  deviceInsets(width,800,32,24,0);
  document.querySelector('#stage').dir=dir;
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{async getUserMedia(){throw Error('private microphone detail')}}})
 },{dir,width});
 const check=async view=>{
  const current=await p.evaluate(()=>[document.querySelector('#stage').dataset.peer||'',
   trail.filter(([kind])=>kind==='screen').at(-1)?.[1]]);
  assert.deepEqual(current,[view,view?'assistant':'inbox'])
 };
 const back=()=>p.locator('#agentPanel .gcBack').tap();
 const toast=p.locator('#agentNotice[role=status][aria-atomic=true]');
 const warning=async message=>{
  await toast.filter({hasText:message}).waitFor({state:'visible'});
  assert.equal(await toast.textContent(),message);
  assert(await toast.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return !el.closest('[inert],[hidden]')&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&
    document.querySelector('#notice').hidden&&[...document.querySelectorAll('[role=status]')].filter(s=>s.textContent===el.textContent).length===1
  }))
 };
 const blocked=async()=>{
  await p.evaluate(()=>{
   GenieWhatsApp.alertsEnabled=()=>true;
   transition({alertChat:{jid:'group@g.us'}});
   document.dispatchEvent(new Event('visibilitychange'))
  });
  await warning(ltr?'Finish the current action before opening the notification.':'יש לסיים את הפעולה הנוכחית לפני המעבר לשיחה');
  await p.evaluate(()=>transition({alertChat:null}))
 };
 await p.locator('#chatKinds').tap();await p.locator('#chatKinds [role=radio][data-kind=agents]').tap();
 const agent=p.locator('.agentRow[data-contact^=agent-a]');
 await agent.waitFor();await check('');
 assert.equal(await p.evaluate(()=>savedSetup),0,'a linked inbox cannot restore the onboarding settings');
 await agent.tap();await check('chat');
 const draft=p.locator('.gcEdit textarea');
 await p.locator('.gcEdit .chatMic').tap();
 await warning(ltr?'Microphone unavailable':'המיקרופון אינו זמין');
 // A full draft must keep its last whole emoji and still allow replacement.
 const limit=await draft.evaluate(el=>el.maxLength);
 await draft.fill('a'.repeat(limit-2));await p.locator('.gcEdit .chatEmoji').tap();
 const glyph=p.locator('#agentPanel #emojiGrid [data-glyph="😀"]').first();
 await glyph.tap();await glyph.tap();
 await warning(ltr?'Your message is full':'ההודעה הגיעה לאורך המרבי');
 assert.equal(await draft.evaluate(el=>el.value.length===el.maxLength&&el.value.endsWith('😀')),true);
 await draft.evaluate(el=>el.setSelectionRange(0,2));await glyph.tap();
 assert(await draft.evaluate(el=>el.value.startsWith('😀')&&el.value.endsWith('😀')));
 await p.locator('.gcEdit .chatEmoji').tap();
 await draft.fill('Unsent draft');await draft.blur();await check('chat');
 // A failed local write must restore the draft without disclosing the error or its contents.
 await p.evaluate(()=>{
  const read=geniePeerStorage.item;
  geniePeerStorage.item=(key,value)=>value===undefined?read(key):Promise.reject(Error('private storage detail'))
 });
 await p.locator('.gcEdit .chatSend').tap();
 await warning(ltr?'Delivery unconfirmed. Check the connection.':'המסירה לא אושרה. כדאי לבדוק את החיבור.');
 assert.equal(await draft.inputValue(),'Unsent draft');
 // A pending notification must leave the active panel and its draft alone.
 await blocked();
 await check('chat');assert.equal(await draft.inputValue(),'Unsent draft');
 await p.locator('.gcWho').tap();await check('profile');
 assert.equal(await toast.textContent(),'');
 await back();await check('chat');assert.equal(await draft.inputValue(),'Unsent draft');
 await p.locator('.gcEdit .chatFile').tap();await blocked();
 assert(await p.locator('.chatAttachMask').isVisible());assert(await draft.evaluate(el=>!!el.closest('[inert]')));
 await p.locator('.chatAttachMask .gcFinish').tap();assert.equal(await draft.inputValue(),'Unsent draft');
 await back();await check('');
 await p.evaluate(()=>{agentPeer.connect()});await check('pair');
 await back();await check('');
 await p.evaluate(()=>agentPeer.providers());await check('providers');
 await blocked();await check('providers');
 await back();await check('');
 assert.equal(await toast.count(),0);assert(await p.locator('#notice').isHidden());
 assert(!await p.evaluate(()=>ops.some(o=>o.op==='thread'||o.op==='send')))
}
