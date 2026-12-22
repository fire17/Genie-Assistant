// Exercise the packaged page with the same in-memory Android bridge as
// regular ChatGPT chats. No real provider, user files, microphone or network.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright-core');
const {phoneFixture}=require('./test-phone-providers.cjs');

// Extend only the native response fields introduced by SuperGenie. Keep
// both Agent and a second provider available to catch accidental rerouting.
function superFixture({saved=[],roles=[]}={}){
 const mock=window.phoneMock,request=GenieProviders.request,receive=window.genieProviderReply;
 const pending=new Map(),special=new Set(roles);
 mock.agentTools=true;mock.epoch='00000000-0000-4000-8000-000000000001';mock.omit=new Set();
 GenieProviders.request=(ticket,raw)=>{
  const m=JSON.parse(raw);
  pending.set(ticket,m);request(ticket,raw)
 };
 window.genieProviderReply=(ticket,raw)=>{
  const m=pending.get(ticket),data=JSON.parse(raw);
  pending.delete(ticket);
  if(m?.op==='send'&&data.accepted&&m.superGenie)special.add(m.room);
  if(m?.op==='state'){
   if(mock.supported){data.superGenie=true;data.superGenieEpoch=mock.epoch}
   data.rooms=data.rooms.filter(r=>!mock.omit.has(r.id)).reverse();
   for(const r of data.rooms)if(special.has(r.id))r.superGenie=true
  }
  if(m?.op==='thread'&&special.has(m.room)){
   if(mock.denied===m.room){mock.omit.add(m.room);return receive(ticket,JSON.stringify({error:'account'}))}
   if(mock.mismatch==='provider')data.messages[0].provider='codex';
   if(mock.mismatch!=='role')data.superGenie=true
  }
  receive(ticket,JSON.stringify(data))
 };
 if(saved.length){mock.supported=true;mock.restore(saved)}
 mock.set('codex','ready');mock.set('chatgpt',saved.length?'ready':'signin')
}

async function exercise(browser,file,dir){
 const rtl=dir==='rtl',errors=[],network=[],url='https://appassets.androidplatform.net/index.html';
 const p=await browser.newPage({viewport:rtl?{width:320,height:650}:{width:390,height:844},
  isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
 p.setDefaultTimeout(6000);
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',r=>{
  const req=r.request();
  if(req.resourceType()==='document'&&req.url()===url)return r.fulfill({contentType:'text/html',path:file});
  network.push(req.url());return r.abort()
 });
 await p.addInitScript(phoneFixture,true);
 const q=s=>p.locator(s),tap=s=>q(s).tap(),wait=s=>q(s).waitFor(),back=()=>tap('#agentPanel .gcBack');
 const row=id=>'#agentPanel [data-room="'+id+'"]',history=text=>q('#providerHistory').getByText(text,{exact:true}).waitFor();
 const operations=op=>p.evaluate(op=>phoneMock.writes.filter(m=>m.op===op),op);
 const phase=status=>p.evaluate(s=>phoneMock.set('chatgpt',s),status);
 const sends=()=>operations('send'),draft=q('#providerDraft'),stop=q('#providerStop');
 const hidden=async s=>assert.equal(await q(s+':visible').count(),0,s+' must stay hidden');
 async function layout(name){
  const overflow=await q('#agentPanel,.gcHead,#superGenieIntro,#superGeniePracticeSheet,.sgPractice,.sgPicnic,.sgMonday,#providerHistory,#providerPlan,.gcEdit')
   .evaluateAll(nodes=>nodes.filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+1).map(n=>n.id||n.className));
  assert.deepEqual(overflow,[],dir+' '+name+' horizontal overflow');
  if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'supergenie-'+name+'-'+dir+'.png'),animations:'disabled'})
 }
 async function coordinator(){
  await wait('#superGenieRoom');await wait('#superGenieExit');await draft.waitFor();
  assert.match(await q('#superGenieRoom').innerText(),/SuperGenie/);
  assert.equal(await q('#providerSwitch,#providerPicker').count(),0);
  await hidden('#providerWorkspace')
 }
 async function send(text){
  const n=(await sends()).length;
  await draft.fill(text);await tap('#providerSend:enabled');
  await p.waitForFunction(n=>phoneMock.writes.filter(m=>m.op==='send').length>n,n);
  const frames=await sends();
  assert.equal(frames.length,n+1);
  const m=frames.at(-1);
  assert.equal(m.text,text);
  assert.match(m.room,/^[0-9a-f]{32}$/);assert.match(m.id,/^[0-9a-f]{32}$/);
  return m
 }
 async function answer(room,text){
  await p.evaluate(([room,text])=>phoneMock.answer(room,text),[room,text]);
  await history(text);await stop.waitFor({state:'hidden'})
 }
 function checkRequest(m,epoch='1'){
  assert.equal(m.provider,'chatgpt');
  assert.equal(m.superGenie,true);assert.equal(m.superGenieEpoch,'00000000-0000-4000-8000-00000000000'+epoch);
  assert.equal(m.agent,false);
  for(const k of ['workSources','workProvider','workspace','tools'])assert.equal(m[k],undefined)
 }
 try{
  await p.goto(url);await wait('#stage.in-chat');
  await q('#stage').evaluate((e,d)=>e.dir=d,dir);
  await p.evaluate(superFixture);
  await tap('#compose');
  await q('.prQuick [data-provider=chatgpt]').filter({hasText:rtl?'המשך':'Continue'}).waitFor();
  await layout('quick');await tap('#superGenieEntry');await wait('#superGenieIntro');
  // An older phone bridge must offer practice only, never a regular Agent chat.
  assert.ok(await q('#superGenieStart').isDisabled());
  await layout('legacy');
  for(const choice of ['indoor','postpone']){
   await tap('#superGeniePractice');await wait('#superGeniePracticeSheet');
   const demo='.sgPractice ',pick=key=>tap(demo+'[data-sg-choice='+key+']');
   await wait(demo+'.sgLocal');await wait(demo+'.sgPicnic[data-state=pending]');
   await wait(demo+'.sgMonday[data-state=prepared]');
   assert.equal(await q(demo+'.sgLocal').innerText(),rtl?'תרגול בדיוני · במכשיר בלבד':'Fictional practice · offline');
   await hidden(demo+'.sgExtra');await hidden(demo+'.sgCheckpoint');
   await layout('practice');
   await pick(choice);await wait(demo+'.sgPicnic[data-state='+choice+']');
   await wait(demo+'.sgMonday[data-state=prepared]');
   await pick('revoke');await wait(demo+'.sgMonday[data-state=revoked]');
   await wait(demo+'.sgPicnic[data-state='+choice+']');
   await pick(choice==='indoor'?'postpone':'indoor');await wait(demo+'.sgMonday[data-state=revoked]');
   await pick('add');await wait(demo+'.sgExtra');await pick('handoff');await wait(demo+'.sgCheckpoint');
   assert.match(await q(demo+'.sgCheckpoint').innerText(),rtl?/ההרשאות לא עברו/:/No permissions carried over/);
   await pick('stop');await wait('#superGenieIntro');
   assert.equal(await q('.sgPractice').count(),0)
  }
  await back();await wait('#providerChats');
  assert.deepEqual(await p.evaluate(()=>phoneMock.writes.filter(m=>m.op!=='state')),[]);
  assert.equal(await p.evaluate(()=>phoneMock.snapshot().length),0);
  // Start through the full provider directory and interrupt sign-in.
  await p.evaluate(()=>{phoneMock.supported=true;genieProvidersChanged()});
  await tap('#providerChats');await wait('#providerPhone[aria-pressed=true]');
  await tap('#superGenieHomeEntry');await wait('#superGenieStart:enabled');
  assert.equal(await q('#agentPanel').getAttribute('dir'),dir);
  await layout('setup');await tap('#superGenieStart');await wait('#superGenieCancelSetup');
  assert.deepEqual(await operations('connect'),[{op:'connect',provider:'chatgpt'}]);
  await tap('#superGenieCancelSetup');
  await p.waitForFunction(()=>phoneMock.writes.some(m=>m.op==='dismissSetup'));
  await phase('ready');await q('#superGenieStart').filter({hasText:rtl?'שיחה חדשה':'New conversation'}).waitFor();
  await layout('ready');
  await back();await wait('#superGenieHomeEntry');
  await phase('signin');
  await q('#agentPanel [data-provider=chatgpt] .prChoice').filter({hasText:rtl?'כניסה':'Sign in'}).waitFor();
  assert.equal(await draft.count(),0,'late sign-in must not open a room after cancellation');
  await tap('#superGenieHomeEntry');await tap('#superGenieStart:enabled');
  await wait('#superGenieCancelSetup');
  assert.equal((await operations('connect')).length,2);
  await phase('consent');
  await q('#superGenieStart').filter({hasText:rtl?'אישור':'Review ChatGPT'}).waitFor();
  await wait('#superGenieIntro');assert.equal(await draft.count(),0);
  await phase('ready');await coordinator();await layout('room');
  assert.equal(await draft.inputValue(),'');assert.deepEqual(await sends(),[]);
  assert.equal(await p.evaluate(()=>phoneMock.snapshot().length),0);
  // Park a draft before the room exists. Reopening must keep its restrictions.
  const text=rtl?'תכנון יום לדוגמה':'Plan a sample day';
  await draft.fill(text);await tap('#superGenieExit');await wait('#superGenieResume');
  await tap('#superGenieResume');await coordinator();assert.equal(await draft.inputValue(),text);
  assert.deepEqual(await sends(),[]);
  await tap('#providerModel:enabled');await tap('[data-model=vision]');await tap('[data-effort=high]');await tap('#providerApply');
  const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  await q('#agentPanel .gcEdit input[type=file][multiple]').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:pixel});
  await wait('.prTray .prAttachment');await wait('#providerSend:enabled');
  assert.deepEqual(await sends(),[]);
  const first=await send(text);checkRequest(first);
  assert.equal(first.model,'vision');assert.equal(first.effort,'high');assert.equal(first.media.length,1);
  assert.deepEqual(await p.evaluate(()=>phoneMock.staging.filter(m=>m.op==='mediaStart').map(m=>m.mode)),['image']);
  await wait('#providerStop:enabled');await tap('#superGenieExit');await wait('#superGenieResume');
  assert.deepEqual(await operations('cancel'),[],'leaving must not cancel a running request');
  await tap('#superGenieResume');await coordinator();await wait('#providerStop:enabled');
  assert.equal((await sends()).length,1);
  await stop.tap();await stop.waitFor({state:'hidden'});
  assert.deepEqual(await operations('cancel'),[{op:'cancel',id:first.id,room:first.room}]);
  const second=await send('Continue planning');checkRequest(second);
  assert.equal(second.room,first.room);assert.equal(second.media,undefined);
  await wait('#providerStop:enabled');await answer(second.room,'First room result');
  await layout('results');await draft.fill('Only in the first room');await back();await wait('#superGenieIntro');
  // A second coordinator cannot inherit drafts, previous files or history.
  await tap('#superGenieStart:enabled');await coordinator();
  assert.equal(await draft.inputValue(),'');assert.equal(await q('#providerHistory .post').count(),0);
  const other=await send('Separate project');checkRequest(other);assert.notEqual(other.room,first.room);
  await wait('#providerStop:enabled');await answer(other.room,'Separate result');
  assert.doesNotMatch(await q('#providerHistory').textContent(),/First room result|Continue planning/);
  await back();await wait('#superGenieResume');
  assert.equal(await q('#superGenieResume').getAttribute('data-room'),other.room);
  await back();await wait(row(first.room));
  await tap(row(first.room));await coordinator();await history('First room result');
  assert.equal(await draft.inputValue(),'Only in the first room');
  assert.doesNotMatch(await q('#providerHistory').textContent(),/Separate project|Separate result/);
  await phase('signin');await p.waitForFunction(()=>document.querySelector('#providerSend')?.disabled);
  assert.equal(await draft.inputValue(),'Only in the first room');
  await phase('ready');await wait('#providerSend:enabled');await coordinator();
  assert.equal((await sends()).length,3);
  // Retrying an uncertain delivery is an explicit decision and reuses the exact request.
  await p.evaluate(()=>phoneMock.lost=true);
  const missing=await send('Retry me');checkRequest(missing);
  await wait('#providerReview');await tap('#providerReview');await tap('#providerDelivery .gcPrimary');
  await wait('#providerStop:enabled');assert.deepEqual((await sends()).at(-1),missing);
  await answer(first.room,'Confirmed once');await back();await wait('#superGenieIntro');await back();
  // Ordinary chats retain their workspace, agent flag and provider picker.
  await tap('#agentPanel [data-provider=chatgpt]:enabled');
  await wait('#providerSwitch:enabled');await wait('#providerWorkspace');
  assert.equal(await q('#superGenieRoom').count(),0);
  const normal=await send('Regular chat');
  assert.equal(normal.superGenie,undefined);assert.equal(normal.superGenieEpoch,undefined);assert.equal(normal.agent,true);
  assert.notEqual(normal.room,first.room);assert.notEqual(normal.room,other.room);
  await wait('#providerStop:enabled');await answer(normal.room,'Ordinary answer');
  await layout('regular');await tap('#providerSwitch');await tap('#providerPicker [data-provider=codex]');
  await wait('#providerSwitch[data-choice=codex]');await back();await wait('#superGenieHomeEntry');
  await tap('#superGenieHomeEntry');await tap('#superGenieResume');await coordinator();
  assert.doesNotMatch(await q('#providerHistory').textContent(),/Ordinary answer|Regular chat/);
  // A mismatched or legacy thread response cannot expose the wrong messages
  // or turn a parked coordinator into a regular chat.
  for(const mismatch of ['role','provider']){
   await back();await back();await wait(row(first.room));
   await p.evaluate(what=>phoneMock.mismatch=what,mismatch);
   await tap(row(first.room));await coordinator();
   await q('#agentPanel .prStatus').filter({hasText:rtl?'לא ניתן לאמת':'verify the chat type'}).waitFor();
   assert.equal(await q('#providerHistory .post').count(),0);
   await draft.fill('Wrong context');
   assert.ok(await q('#providerSend').isDisabled());
   await draft.press('Enter')
  }
  assert.equal((await sends()).length,6);
  assert.deepEqual(await p.evaluate(()=>phoneMock.writes.filter(m=>m.op.startsWith('agent')||m.op==='manage')),[]);
  // A fresh renderer has no surviving JS room or draft. Inbox metadata
  // alone must restore the role, even with stale Agent preferences.
  const saved=await p.evaluate(()=>phoneMock.snapshot());
  await p.reload();await wait('#stage.in-chat');
  await q('#stage').evaluate((e,d)=>e.dir=d,dir);
  await p.evaluate(superFixture,{saved,roles:[first.room,other.room]});
  await p.waitForFunction(()=>agentPeer.contacts().filter(c=>c.providerName==='SuperGenie').length===2);
  await p.evaluate(room=>{
   localStorage.setItem('genie.providerChoices.v1',JSON.stringify([{room,provider:'chatgpt',model:'vision',effort:'high',agent:true}]));
   agentPeer.open(agentPeer.contacts().find(c=>c.providerRoom==='phone:'+room))
  },first.room);
  await coordinator();await history('Confirmed once');
  assert.deepEqual(await sends(),[]);assert.equal(await draft.inputValue(),'');
  const resumed=await send('After reopening');checkRequest(resumed);assert.equal(resumed.room,first.room);
  await wait('#providerStop:enabled');await answer(first.room,'Reopened');
  // A room can disappear from a valid state, or a thread read can reject
  // a stale account first. Neither case may park its draft or expose history.
  for(const id of [first.room,other.room]){
   if(id===other.room){await tap(row(id));await history('Separate result')}
   await draft.fill('Discard this private draft');
   await p.evaluate(([key,deny])=>{
    if(deny)phoneMock.denied=key;else phoneMock.omit.add(key);
    genieProvidersChanged()
   },[id,id===other.room]);
   await wait('#superGenieIntro');
   assert.equal(await q('#providerHistory,#providerDraft,#superGenieResume[data-room="'+id+'"]').count(),0);
   await back();await wait('#superGenieHomeEntry');
   assert.equal(await q(row(id)).count(),0)
  }
  // Even a brand-new, unsent draft must not cross an account change.
  await tap('#superGenieHomeEntry');await tap('#superGenieStart');await coordinator();
  await draft.fill('Do not transfer');
  await p.evaluate(()=>{phoneMock.epoch='00000000-0000-4000-8000-000000000002';genieProvidersChanged()});
  await wait('#superGenieIntro');
  assert.equal(await q('#providerDraft,#superGenieResume').count(),0);
  await tap('#superGenieStart');await coordinator();
  assert.equal(await draft.inputValue(),'');assert.deepEqual(await sends(),[resumed]);
  const fresh=await send('New account');checkRequest(fresh,'2');
  await wait('#providerStop:enabled');await answer(fresh.room,'New result');
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
  console.log('SuperGenie',dir,'offline practice, interrupted setup, coordinator, receipts, room isolation, normal chats passed')
 }finally{await p.context().close()}
}
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'genie-supergenie-'));let browser;
 try{
  const file=path.join(tmp,'index.html');
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:path.resolve(__dirname,'..')});
  browser=await chromium.launch({channel:'chrome'});
  for(const dir of ['ltr','rtl'])await exercise(browser,file,dir)
 }finally{await browser?.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
