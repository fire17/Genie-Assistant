// Offline UI contract. Synthetic receipts, no microphone, camera or transport.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
function host(){
 const f=window.fixture={observations:[],starts:[],stops:[],volumes:[],mutes:[],taps:[],dev:true,caps:1,settings:16};
 window.GenieHost={
  pinChat(){},chatTask:()=>true,leaveChatTask(){},overlay:()=>false,selected:()=>false,paired:()=>false,
  overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,sharingHealth:()=>false,linkState:()=>'offline',
  linkHealth(){},shareHealth(){},send(){},listen(){},realtime(){},checkUpdates(){},holdUpdates(){},
  installRelease(){},readRelease(){},developmentUpdates:()=>f.dev,setDevelopmentUpdates:on=>f.dev=on,
  deviceDevReady:()=>f.dev,deviceDevStart(){},deviceDevContinue(){},deviceDevDisable(){},
  deviceDevTalkEnabled:()=>f.talk!==false,deviceDevSetTalk:on=>{f.talk=on;genieDevTalk('settings')},
  deviceDevStopTalk:()=>genieDevTalk('stopped'),
  deviceDevStop:()=>genieDeviceDevState('off'),deviceDevSettings:()=>f.settings,deviceDevWindowSupported:()=>true,
  deviceDevObservation:(kind,target)=>f.observations.push([kind,target]),
  deviceDevLiveMute:(id,source,muted)=>f.mutes.push({id,source,muted}),
  deviceDevLiveVolume:id=>f.volumes.push(id),deviceDevLiveTap:value=>f.taps.push(value),deviceDevLiveReady:()=>f.caps,deviceDevLiveStart:(id,video,lab)=>f.starts.push({id,video,lab}),
  deviceDevLiveStartWithCaptions:(id,video,lab)=>f.starts.push({id,video,lab,captions:true}),
  deviceDevLiveStartAuto:(id,video,lab)=>f.starts.push({id,video,lab,captions:true,auto:true}),
  deviceDevLiveStop:id=>f.stops.push(id)
 };
 window.GenieWhatsApp={request(id,raw){
  const op=JSON.parse(raw).op;
  const result=op==='state'?{phase:'online',linked:true,rev:1}:
   op==='list'?{chats:[{name:'Example',jid:'test@s.whatsapp.net',text:'Fixture',at:Date.now()}]}:
   op==='addressBook'?{contacts:[]}:{};
  queueMicrotask(()=>waReply(id,JSON.stringify(result)))
 }};
 window.signal=(kind,text,ms)=>genieDeviceDevLive(f.starts.at(-1).id,kind,text,ms)
}
async function verifyObservations(p){
 const calls=p.locator('#appDock [data-dock=calls]');
 const chat=p.locator('#appDock [data-dock=chat]');
 const reports=()=>p.evaluate(()=>fixture.observations);
 const block=()=>calls.evaluate(b=>b.addEventListener('click',e=>e.stopImmediatePropagation(),{once:true,capture:true}));
 await calls.tap();await chat.tap();
 await p.waitForTimeout(850);
 assert.deepEqual(await reports(),[],'normal navigation stays quiet');
 await block();await calls.tap();
 await p.waitForFunction(()=>fixture.observations.some(x=>x[0]==='delay'));
 assert.deepEqual(await reports(),[['delay','calls']]);
 await calls.evaluate(b=>b.click());
 await p.waitForFunction(()=>fixture.observations.length===2);
 assert.deepEqual((await reports())[1],['recovered','calls']);
 await chat.tap();
 await calls.evaluate(b=>{
  b.style.overflow='hidden';
  const span=document.createElement('div');span.style.width='900px';span.textContent='hidden synthetic canary';b.append(span);
  window.dispatchEvent(new Event('resize'))
 });
 await p.waitForFunction(()=>fixture.observations.length===3);
 assert.deepEqual((await reports())[2],['clipped','navigation']);
 await calls.evaluate(b=>{b.style.overflow='';b.lastElementChild.remove()});
 await p.evaluate(()=>genieDeviceDevState('active'));
 for(let i=0;i<3;i++){await block();await calls.tap()}
 assert.deepEqual((await reports()).slice(3),[['repeated','calls']]);
 await p.evaluate(()=>genieDeviceDevState('waiting'));
 await p.waitForTimeout(1900);
 assert.equal((await reports()).length,4,'stale delay after disconnect');
 await p.evaluate(()=>{genieDeviceDevState('active');window.originalPrivacy=geniePrivacy.incognito;geniePrivacy.incognito=()=>true});
 await block();await calls.tap();
 await p.waitForTimeout(1900);
 assert.equal((await reports()).length,4,'incognito stayed private');
 await p.evaluate(()=>{geniePrivacy.incognito=window.originalPrivacy;delete window.originalPrivacy});
 assert.deepEqual(await p.evaluate(()=>fixture.starts),[],'an observation must not start a call')
}
async function check(browser,html,width,height,dir){
 const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(3500);
 const el=id=>p.locator('#deviceDevLive'+id);
 const event=(kind,text,ms)=>p.evaluate(a=>signal(...a),[kind,text,ms]);
 const proof=async (id,state)=>assert.equal(await el(id).getAttribute('data-proof'),state);
 const fits=async locator=>assert(await locator.evaluate(b=>{
  const box=b.getBoundingClientRect();
  return box.left>=-1&&box.top>=-1&&box.right<=innerWidth+1&&box.bottom<=innerHeight+1&&b.scrollWidth<=b.clientWidth+1
 }),await locator.innerText());
 const open=async caps=>{
  assert(await p.evaluate(c=>{fixture.caps=c;return genieReleases.open()},caps));
  await el('Card').waitFor()
 };
 try{
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await p.addInitScript(host);
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(([w,h,d])=>{deviceInsets(w,h,24,16,0);document.querySelector('#stage').dir=d},[width,height,dir]);
  await p.locator('#chatRows .contact').first().waitFor();
  await p.evaluate(()=>{
   genieReleases.update({current:192,installed:192,available:0,phase:'idle',whatsNew:0,development:true});
   genieDeviceDevState('active')
  });
  if(width===390||width===320)await verifyObservations(p);
  const bulletin=p.locator('#deviceDevBulletin');
  const audio=p.locator('#deviceDevAudio'),talk=p.locator('#deviceDevTalk'),cut=p.locator('#deviceDevCut');
  await audio.tap();assert.equal(await talk.getAttribute('aria-checked'),'true');
  await talk.tap();assert.equal(await talk.getAttribute('aria-checked'),'false');
  await talk.tap();assert.equal(await talk.getAttribute('aria-checked'),'true');await audio.tap();
  await p.evaluate(()=>genieDevTalk('playing'));
  assert(!await p.evaluate(()=>genieDevBulletin('overlap')));
  await fits(bulletin);await fits(cut);
  await audio.tap();await fits(cut);await audio.tap();await fits(cut);
  await cut.evaluate(b=>b.click());assert.equal(await cut.count(),1);
  await cut.tap();assert.equal(await bulletin.count(),0);
  await p.evaluate(()=>{genieDevTalk('playing');genieDevTalk('played')});
  assert.equal(await bulletin.count(),0);
  assert(!await p.evaluate(()=>genieDevBulletin('https://example.org')));
  assert(!await p.evaluate(()=>genieDevBulletin('x'.repeat(161))));
  assert(await p.evaluate(()=>genieDevBulletin('<b>אישור</b>')));
  assert.equal(await bulletin.locator('b').count(),0);
  assert.equal(await bulletin.locator('bdi').innerText(),'<b>אישור</b>');
  await fits(bulletin);await p.locator('#deviceDevDismiss').tap();assert.equal(await bulletin.count(),0);
  // Audio controls and progress share the same space. Keep both usable,
  // including when a notice arrives after the tray was opened.
  const foreground=()=>bulletin.locator('bdi').evaluate(b=>{
   const r=b.getBoundingClientRect();
   return r.height>0&&document.elementFromPoint(r.x+5,r.y+5)===b
  });
  await audio.tap();
  assert(await p.evaluate(()=>genieDevBulletin('עדכון · '+('A'.repeat(148)))));
  await fits(bulletin);assert(await foreground());
  await audio.tap();assert(await foreground());
  await audio.tap();assert(await foreground());
  assert(await p.evaluate(()=>genieDevBulletin('Replacement')));
  assert.equal(await bulletin.locator('bdi').innerText(),'Replacement');
  await p.locator('#deviceDevDismiss').tap();assert.equal(await bulletin.count(),0);
  await talk.tap();assert.equal(await talk.getAttribute('aria-checked'),'false');await talk.tap();await audio.tap();
  await p.evaluate(()=>{
   const dialog=document.createElement('dialog');dialog.id='fixtureModal';document.body.append(dialog);dialog.showModal()
  });
  await p.locator('#fixtureModal #deviceDevBar').waitFor();
  await p.evaluate(()=>document.querySelector('#fixtureModal').remove());
  await p.locator('body > #deviceDevBar').waitFor();
  assert(await p.evaluate(()=>genieDevBulletin('Back')));
  assert(await foreground());await p.locator('#deviceDevDismiss').tap();
  await el('Open').tap();await el('Card').waitFor();
  assert.equal(await p.evaluate(()=>fixture.starts.length),0);
  assert.equal(await el('Video').count(),0);assert.equal(await el('Lab').count(),0);
  await el('Start').evaluate(b=>b.click());
  assert.equal(await p.evaluate(()=>fixture.starts.length),0);
  await el('Start').tap();
  assert.deepEqual(await p.evaluate(()=>fixture.taps),['attempt']);
  const first=await p.evaluate(()=>fixture.starts.at(-1));
  assert.match(first.id,/^[a-f0-9]{32}$/);assert(!first.video&&!first.lab);
  for(const route of ['muted','headset','speaker','earpiece','unknown','focus-denied','interrupted']){
   await event('route',route);assert.equal(await el('Volume').getAttribute('data-route'),route);await fits(el('Volume'))
  }
  await el('Volume').evaluate(b=>b.click());assert.deepEqual(await p.evaluate(()=>fixture.volumes),[]);
  await el('Volume').tap();assert.deepEqual(await p.evaluate(()=>fixture.volumes),[first.id]);
  await event('local-text','early');await event('tool-status','invalid');
  assert.equal(await el('LocalText').innerText(),'');assert.equal(await el('ToolStatus').innerText(),'');
  await event('local-tool','🧪',2);await proof('Tool','waiting');
  const mic=el('Mic'),voice=el('Voice');
  await event('audio','muted muted');assert(await mic.isDisabled()&&await voice.isDisabled());
  await event('listening');assert.equal(await p.locator('#releaseSheet').count(),0);
  await event('audio','on on');
  const checkAudio=async (input,output)=>{
   for(const [button,value] of [[mic,input],[voice,output]]){
    await fits(button);
    assert.equal(await button.getAttribute('data-state'),value);
    assert.equal(await button.getAttribute('aria-pressed'),String(value==='muted'));
    const status=value==='muted'?['מושתק','Muted']:value==='held'?['בהשהיה','Paused']:['פעיל','On'];
    assert.equal(await button.locator('small').innerText(),status[dir==='rtl'?0:1]);
    assert.equal(await button.getAttribute('aria-describedby'),await button.locator('small').getAttribute('id'));
    assert((await button.boundingBox()).height>=44)
   }
  };
  assert.equal(await mic.getAttribute('aria-label'),dir==='rtl'?'השתקת המיקרופון שלי':'Mute my microphone');
  assert.equal(await voice.getAttribute('aria-label'),dir==='rtl'?'השתקת הקול של Live':'Mute Live voice');
  await checkAudio('on','on');
  await mic.evaluate(b=>b.click());await voice.evaluate(b=>b.click());
  assert.deepEqual(await p.evaluate(()=>fixture.mutes),[]);
  await mic.tap();await checkAudio('on','on'); // Wait for the host, including when a gesture fails.
  await event('audio-denied','');await checkAudio('on','on');
  await mic.tap();await event('audio','muted on');await checkAudio('muted','on');
  await voice.tap();await event('audio','muted muted');await checkAudio('muted','muted');
  await event('route','speaker');await event('listening','Live 1.1');await event('audio','on on extra');
  await checkAudio('muted','muted');
  await mic.tap();await event('audio','on muted');await checkAudio('on','muted');
  await event('assistant-caption','Visible');await event('assistant-caption-done','Visible answer');
  assert.equal(await el('Reply').innerText(),'Visible answer');
  await el('Dock').tap();await checkAudio('on','muted');await el('Dock').tap();
  await voice.tap();await event('audio','on on');await checkAudio('on','on');
  await event('audio','held on');await checkAudio('held','on');
  await mic.tap();await event('audio','muted on');await checkAudio('muted','on');
  assert.deepEqual(await p.evaluate(()=>fixture.mutes),[
   ['mic',true],['mic',true],['voice',true],['mic',false],['voice',false],['mic',true]
  ].map(([source,muted])=>({id:first.id,source,muted})));
  assert.deepEqual(await p.evaluate(()=>fixture.volumes),[first.id]);
  await event('transcript','<b>local-tool 🧪 lab-reply</b>');
  assert.equal(await el('Caption').innerText(),'<b>local-tool 🧪 lab-reply</b>');
  await proof('Tool','waiting');await event('lab-pending','🐈',0);await event('lab-reply','🐈',42);await proof('Agent','waiting');
  await event('local-tool','text',3);await event('local-tool','🐈',-1);await proof('Tool','waiting');
  assert.equal(await p.evaluate(()=>genieDeviceDevLiveCanFrame(fixture.starts[0].id)),false);
  await el('Stop').tap();assert.deepEqual(await p.evaluate(()=>fixture.stops),[first.id]);
  await open(15);
  await el('Auto').evaluate(b=>b.click());
  assert.equal(await el('Auto').getAttribute('aria-checked'),'false');
  assert.match(await el('Disclosure').innerText(),/תצוגה מקדימה|previews/);
  assert.equal(await el('Lab').count(),0);assert.match(await el('Info').innerText(),/Lab.*400|למעבדה.*400/);
  assert.equal(await el('Video').getAttribute('aria-checked'),'false');await el('Video').tap();
  await el('Start').tap();
  const second=await p.evaluate(()=>fixture.starts.at(-1));
  assert.notEqual(first.id,second.id);assert(second.video&&second.lab&&second.captions&&!second.auto);
  await event('listening');
  await event('audio','on on');
  await p.evaluate(()=>genieDeviceDevLive(fixture.starts[0].id,'audio','muted muted'));
  await checkAudio('on','on');
  assert(await p.evaluate(()=>genieDeviceDevLiveCanFrame(fixture.starts.at(-1).id)));
  if(width===390){
   // Continue the same conversation before, during and after a missing transition.
   const menu=p.locator('#inboxMore');
   const count=await p.evaluate(()=>fixture.observations.length);
   await event('transcript','בדיקה');
   await menu.evaluate(b=>b.addEventListener('click',e=>e.stopImmediatePropagation(),{once:true,capture:true}));
   await menu.tap();
   await p.waitForFunction(n=>fixture.observations.length>n,count);
   assert.deepEqual(await p.evaluate(()=>fixture.observations.at(-1)),['delay','menu']);
   await menu.evaluate(b=>b.click());
   await p.waitForFunction(n=>fixture.observations.length>n+1,count);
   assert.deepEqual(await p.evaluate(()=>fixture.observations.at(-1)),['recovered','menu']);
   await p.evaluate(()=>genieDeviceDevAct('menu.close'));
   assert.deepEqual(await p.evaluate(()=>[fixture.starts.length,fixture.stops.length]),[2,1]);
  }
  await event('transcript-done','הודעה');await event('assistant-caption','תשובה');
  await event('local-handoff','request');await event('direct-note','בדיקה');
  assert.match(await el('Answer').innerText(),/עדכון ישיר|Direct update/);
  assert.notEqual(await el('Handoff').getAttribute('data-step'),'returned');
  await proof('Agent','waiting');
  await event('local-handoff','start');await event('handoff','accepted');
  const before=await el('Status').innerText(),task=await el('Handoff').innerText();
  await event('caption-received','fake');assert.equal(await el('Relay').innerText(),'Live → Lab');
  await event('caption-received','');await event('caption-received','');
  assert.match(await el('Relay').innerText(),/2/);await fits(el('Relay'));
  assert.equal(await el('Status').innerText(),before);assert.equal(await el('Handoff').innerText(),task);
  assert.equal(await el('Reply').innerText(),'תשובה');await proof('Agent','waiting');
  await p.evaluate(()=>genieDeviceDevLive(fixture.starts[0].id,'local-tool','👋',12));
  await proof('Tool','waiting');await event('lab-reply','🐈',15);await proof('Agent','waiting');
  for(const step of ['pending','accepted','returned','pending','expired','pending','failed']){
   await event('handoff',step);assert.equal(await el('Handoff').getAttribute('data-step'),step);
   await proof('Agent','waiting')
  }
  assert.match(await el('Handoff').innerText(),/4/);
  await event('lab-answer','<b>test</b>');assert.equal(await el('Answer').innerText(),'<b>test</b>');
  await event('transcript','local-tool ❤ lab-reply');await event('assistant-caption','local-tool ❤ lab-reply');
  await event('local-text','<b>❤</b>');await event('local-text','x'.repeat(161));
  assert.equal(await el('LocalText').innerText(),'<b>❤</b>');assert.equal(await el('LocalText').locator('b').count(),0);
  assert.equal(await el('Reply').innerText(),'local-tool ❤ lab-reply');await proof('Tool','waiting');await proof('Agent','waiting');
  for(const code of ['unavailable','too-long','invalid','checking','no-action']){
   await event('tool-status',code);await event('tool-status','invalid extra');
   assert.equal(await el('ToolStatus').getAttribute('data-code'),code);await fits(el('ToolStatus'))
  }
  assert.equal(await el('Handoff').innerText(),'');assert.equal(await el('Answer').innerText(),'');
  await event('local-handoff','start');assert.equal(await el('ToolStatus').innerText(),'');
  await event('tool-status','checking');await event('handoff','pending');
  assert.equal(await el('Answer').innerText(),'');await event('lab-answer','<b>test</b>');
  assert.equal(await el('ToolStatus').innerText(),'');
  await event('tool-status','invalid');
  await event('local-text','🎤'.repeat(160));assert.equal(await el('LocalText').innerText(),'🎤'.repeat(160));
  assert.equal(await el('ToolStatus').innerText(),'');await fits(el('LocalText'));await fits(el('Answer'));
  await event('lab-answer','x'.repeat(161));assert.equal(await el('Answer').innerText(),'<b>test</b>');
  await proof('Agent','waiting');
  await event('transcript-done',dir==='rtl'?'מה קורה עכשיו?':'What is happening now?');
  await event('lab-delivered','emoji');await proof('Agent','waiting');
  await event('lab-pending','🐈',0);await proof('Agent','pending');
  await event('lab-delivered','emoji');await proof('Agent','delivered');await event('lab-timeout');
  await event('lab-reply','🐈',88);await proof('Agent','expired');
  await event('local-tool','🧪',32);await proof('Tool','verified');await proof('Agent','expired');
  await event('lab-pending','🐈',0);await event('lab-reply','🧪',19);await proof('Agent','pending');
  await event('lab-delivered','emoji');await proof('Agent','delivered');
  await event('lab-reply','🐈',1613);await proof('Agent','verified');
  await event('handoff','pending');await proof('Agent','verified');
  assert.match(await el('Agent').innerText(),/1.61 s/);assert.match(await el('Tool').innerText(),/32 ms/);
  const icon=id=>el(id).locator('span').innerText();
  await event('local-tool','❤️',7);assert.equal(await icon('Tool'),'❤️');assert.equal(await icon('Agent'),'🐈');
  await event('lab-reply','❤',1);assert.equal(await icon('Agent'),'🐈');
  await event('lab-pending','❤',0);await proof('Agent','pending');assert.equal(await icon('Agent'),'');
  await event('lab-reply','❤',80);await proof('Agent','verified');assert.equal(await icon('Agent'),'❤');
  await event('tool-status','ending');assert.equal(await el('ToolStatus').getAttribute('data-code'),'ending');
  assert.equal(await icon('Tool'),'❤️');assert.match(await el('Agent').innerText(),/80 ms/);
  await event('handoff','pending');await event('lab-task-symbol','💛',40);assert.equal(await icon('Agent'),'❤');
  await event('lab-delivered','task');assert.equal(await el('Handoff').getAttribute('data-step'),'pending');
  await event('handoff','accepted');await event('lab-delivered','task');
  assert.equal(await el('Handoff').getAttribute('data-step'),'delivered');
  await event('lab-task-symbol','💛',44);assert.equal(await icon('Agent'),'❤');
  assert.equal(await el('Answer').innerText(),'');
  await event('handoff','returned');await event('lab-delivered','task');
  assert.equal(await el('Handoff').getAttribute('data-step'),'returned');await event('lab-task-symbol','💛',45);
  assert.equal(await icon('Agent'),'💛');assert.equal(await icon('Tool'),'❤️');
  await event('lab-pending','🚀',0);await event('lab-task-symbol','💛',40);await proof('Agent','pending');
  const bar=p.locator('#deviceDevBar');
  assert(await p.evaluate(()=>genieDevBulletin('בדיקה • '+('A'.repeat(150)))));
  await fits(bulletin);await fits(bar);await fits(el('Tool'));await fits(el('Agent'));await el('Dock').tap();await fits(bar);await fits(bulletin);
  await audio.tap();assert(await foreground());await audio.tap();assert(await foreground());
  await p.evaluate(()=>genieDeviceDevState('waiting'));
  assert.equal(await bulletin.count(),0);assert(!await p.evaluate(()=>genieDevBulletin('hidden')));
  assert.equal(await el('Proofs').count(),0);assert.deepEqual(await p.evaluate(()=>fixture.stops),[first.id,second.id]);
  await p.evaluate(()=>{fixture.settings=0;genieDeviceDevState('active')});
  await p.evaluate(()=>delete GenieHost.deviceDevLiveMute);
  await open(7);assert.equal(await el('Disclosure').count(),0);assert.equal(await el('Video').count(),0);assert.equal(await el('Lab').count(),0);
  await el('Start').tap();await event('listening');
  assert.equal(await el('Audio').count(),0);
  assert(!await p.evaluate(()=>fixture.starts.at(-1).captions));await event('caption-received','');
  assert.equal(await el('Relay').count(),0);
  await p.evaluate(()=>dispatchEvent(new Event('pagehide')));await event('local-tool','🐈',10);
  assert.equal(await el('Proofs').count(),0);assert.equal(await p.evaluate(()=>fixture.stops.length),3);
  await open(1);await el('Start').tap();await event('listening');
  await p.evaluate(()=>genieDeviceDevState('off'));assert.equal(await el('Proofs').count(),0);
  assert.equal(await p.evaluate(()=>fixture.stops.length),4);
  await p.evaluate(()=>genieDeviceDevState('active'));
  await open(0);assert.equal(await el('Start').count(),0);await p.evaluate(()=>genieReleases.back());
  await open(5);await p.evaluate(()=>fixture.caps=1);await el('Start').tap();
  assert.equal(await p.evaluate(()=>fixture.starts.length),4);
  assert.deepEqual(await p.evaluate(()=>fixture.taps.slice(-2)),['attempt','blocked']);await el('Error').waitFor();
  await el('Start').tap();await event('listening');await event('transcript','Private fixture');
  await p.evaluate(()=>{document.querySelector('#stage').setAttribute('data-setup','')});
  assert.equal(await el('Proofs').count(),0);assert.equal(await p.evaluate(()=>fixture.stops.length),5);
  assert(!(await p.locator('body').innerText()).includes('Private fixture'));
  await p.evaluate(()=>document.querySelector('#stage').removeAttribute('data-setup'));
  await open(1);await el('Start').tap();await event('listening');await event('paused');
  assert.equal(await el('Proofs').count(),0);assert.equal(await p.evaluate(()=>fixture.stops.length),6);
  await open(1);await el('Start').tap();await event('listening');
  await p.evaluate(()=>{
   Object.defineProperty(document,'hidden',{value:true,configurable:true});
   document.dispatchEvent(new Event('visibilitychange'));delete document.hidden
  });
  assert.equal(await el('Proofs').count(),0);assert.equal(await p.evaluate(()=>fixture.stops.length),7);
  await open(1);await el('Start').tap();await event('failed','private error');await event('listening');
  assert.equal(await el('Proofs').count(),0);assert.equal(await p.evaluate(()=>fixture.stops.length),7);
  assert(!(await p.locator('body').innerText()).includes('private error'));
  const messages=new Set();
  for(const code of ['live-model','mic','busy','account','live-start','live-sdp','live-event','limit','blocked','timeout']){
   await el('Start').tap();await event('failed',code);
   messages.add(await el('Error').innerText())
  }
  assert.equal(messages.size,10);
  await p.evaluate(()=>{
   genieReleases.back();
   genieReleases.open(()=>document.querySelector('#stage').setAttribute('data-setup',''))
  });
  await el('Start').tap();await event('listening-requested');
  assert.match(await el('Status').innerText(),/מקשיב|Listening/);
  assert.doesNotMatch(await el('Status').innerText(),/התבקש|requested|1\.2/);
  await event('caption','דיבור');await event('assistant-caption','תשובה');
  await event('transcript-done','דיבור שלי');await event('assistant-caption','תשובה מלאה');
  await event('caption-done','');await event('assistant-caption','');
  for(const model of ['Auto','Live 1.1','Live 1.2']){
   await event('listening',model);assert((await el('Status').innerText()).includes(model))
  }
  assert.equal(await el('Caption').innerText(),'דיבור שלי');
  assert.equal(await el('Reply').innerText(),'תשובה מלאה');
  assert.equal(await p.locator('#stage[data-setup]').count(),0);
  await event('local-tool','🧪',25);await proof('Tool','verified');await el('Stop').tap();
  await open(13);await el('Auto').tap();assert.equal(await el('Auto').getAttribute('aria-checked'),'true');
  await el('Start').tap();await event('listening');
  assert(await p.evaluate(()=>{const s=fixture.starts.at(-1);return s.auto&&s.lab&&s.captions&&!s.video}));
  await el('Stop').tap();await open(13);assert.equal(await el('Auto').getAttribute('aria-checked'),'false');
  await el('Auto').tap();await el('Start').tap();await event('listening');await event('stopped');
  await open(13);assert.equal(await el('Auto').getAttribute('aria-checked'),'false');
  await p.evaluate(()=>genieReleases.back());
  await open(9);assert.equal(await el('Auto').count(),0);assert.equal(await el('Disclosure').count(),0);await p.evaluate(()=>genieReleases.back());
  await open(5);await p.evaluate(()=>fixture.caps=13);
  const count=await p.evaluate(()=>fixture.starts.length);
  await el('Start').tap();assert.equal(await p.evaluate(()=>fixture.starts.length),count);
  await el('Disclosure').waitFor();await p.evaluate(()=>genieReleases.back());
  // Older hosts never imply update consent. Only the newer, explicit Start
  // exports the selected policy. A native return creates no JS start request.
  await p.evaluate(()=>{
   fixture.choice=0;fixture.caps=13;
   GenieHost.deviceDevLiveUpdateChoice=()=>fixture.choice;
   GenieHost.deviceDevLiveStartWithUpdates=(id,auto,updates)=>{
    fixture.choice=Number(updates);
    fixture.starts.push({id,auto,updates})
   }
  });
  await open(13);
  assert.equal(await el('Updates').getAttribute('aria-checked'),'false');
  assert.match(await el('Updates').innerText(),/מיקרופון|mic/);
  await el('Updates').evaluate(b=>b.click());
  assert.equal(await el('Updates').getAttribute('aria-checked'),'false');
  await el('Updates').tap();await el('Auto').tap();
  await el('Start').tap();await event('listening');await el('Stop').tap();
  assert(await p.evaluate(()=>fixture.starts.at(-1).auto&&fixture.starts.at(-1).updates));
  await open(13);
  assert.equal(await el('Updates').getAttribute('aria-checked'),'true');
  assert.equal(await el('Auto').getAttribute('aria-checked'),'false');
  await p.evaluate(()=>genieReleases.back());
  const resume=(connect=false)=>p.evaluate(c=>genieDeviceDevLiveReturn('a'.repeat(32),c),connect);
  const starts=await p.evaluate(()=>fixture.starts.length);
  // A protected field can appear without stealing focus or covering Cancel.
  // Check initial permission, cancellation during the countdown, and a field
  // that first appears on the same task as native confirmation.
  const stops=await p.evaluate(()=>fixture.stops.length);
  await p.evaluate(()=>{
   const field=document.createElement('input');
   field.id='privateFixture';field.type='password';
   field.style.cssText='position:fixed;top:0;left:0;width:30px;height:16px';
   document.body.append(field)
  });
  const field=p.locator('#privateFixture');
  assert.equal(await resume(),false,'visible password must veto Live return');
  await field.evaluate(e=>{e.hidden=true;e.type='text';e.setAttribute('data-private','')});
  assert.equal(await resume(),true,'a hidden control does not block return');
  await field.evaluate(e=>e.hidden=false);
  await el('Return').waitFor({state:'detached'});
  assert.equal(await p.evaluate(()=>fixture.stops.length),stops+1);
  assert.equal(await p.evaluate(()=>fixture.stops.at(-1)),'a'.repeat(32));
  await field.evaluate(e=>{e.hidden=true;e.removeAttribute('data-private');e.autocomplete='one-time-code'});
  assert.equal(await resume(true),false,'a cancelled return stays cancelled');
  assert.equal(await resume(),true);
  assert.equal(await field.evaluate(e=>{
   const clock=performance.now.bind(performance);
   try{
    performance.now=()=>clock()+5000;e.hidden=false;
    return genieDeviceDevLiveReturn('a'.repeat(32),true)
   }finally{delete performance.now}
  }),false,'new protected field must veto the last native check');
  assert.equal(await el('Proofs').count(),0);
  assert.equal(await p.evaluate(()=>fixture.starts.length),starts);
  await el('Return').waitFor({state:'detached'});
  await field.evaluate(e=>e.remove());
  assert.equal(await resume(true),false);
  assert.equal(await resume(),true);
  assert.equal(await resume(true),false);
  await fits(el('Cancel'));await fits(el('Return'));
  await el('Cancel').tap();
  assert.equal(await resume(true),false);assert.equal(await el('Return').count(),0);
  assert.equal(await p.evaluate(()=>fixture.stops.at(-1)),'a'.repeat(32));
  assert.equal(await resume(),true);
  await p.evaluate(()=>dispatchEvent(new Event('blur')));
  assert.equal(await el('Return').count(),0);
  assert.equal(await resume(),true);
  await p.evaluate(()=>genieDeviceDevState('waiting'));
  assert.equal(await el('Return').count(),0);
  assert.equal(await resume(),false);
  await p.evaluate(()=>{genieDeviceDevState('active');fixture.choice=0});
  assert.equal(await resume(),false);
  await p.evaluate(()=>fixture.choice=1);
  assert.equal(await resume(),true);
  await p.evaluate(()=>genieDeviceDevLive('a'.repeat(32),'stopped','',0));
  assert.equal(await el('Return').count(),0);
  assert.equal(await resume(),true);
  await p.evaluate(()=>{const clock=performance.now.bind(performance);performance.now=()=>clock()+5000});
  assert.equal(await resume(true),true);
  await p.evaluate(()=>delete performance.now);
  assert.equal(await resume(true),false);
  assert.equal(await p.evaluate(()=>fixture.starts.length),starts);
  await p.evaluate(()=>genieDeviceDevLive('a'.repeat(32),'listening','Live 1.1',0));
  assert.match(await el('Status').innerText(),/Live 1.1/);
  assert.equal(await el('Relay').innerText(),'Live → Lab');
  await el('Stop').tap();await open(13);await el('Updates').tap();await el('Start').tap();
  assert.equal(await p.evaluate(()=>fixture.starts.at(-1).updates),false);
  await event('listening');await el('Stop').tap();
  await p.evaluate(()=>delete GenieHost.deviceDevLiveStartWithCaptions);
  await open(13);assert.equal(await el('Disclosure').count(),0);assert.equal(await el('Auto').count(),0);
  await p.evaluate(()=>{
   const old=window.setTimeout;
   window.setTimeout=(fn,delay,...args)=>old(fn,delay===45000?20:delay,...args)
  });
  await el('Start').tap();await el('Error').waitFor();
  assert.deepEqual(await p.evaluate(()=>fixture.taps.slice(-2)),['attempt','timeout']);
  assert.deepEqual(errors,[]);console.log('Dev Live controls passed',width,height,dir)
 }finally{if(errors.length)console.error(errors);await p.close()}
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-live-fixture-'));let browser;
 try{
  const file=path.join(dir,'android.html');
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:path.resolve(__dirname,'../..')});
  const html=fs.readFileSync(file,'utf8');
  const channel=process.env.CHROMIUM_CHANNEL||(fs.existsSync(chromium.executablePath())?'chromium':'chrome');
  browser=await chromium.launch({channel});
  for(const size of [[320,700,'ltr'],[390,844,'rtl'],[520,300,'rtl'],[680,336,'ltr']])await check(browser,html,...size)
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
