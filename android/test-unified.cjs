// Synthetic accounts only. Repeated names and opaque IDs are intentional.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const markup=require('../src/chat/build.cjs')();
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.stack));p.setDefaultTimeout(5000);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:markup}):r.abort());
  await p.addInitScript(()=>{
   localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{sms:true,telegram:true}}));
   const at=Date.now()-60000,name='Example',identityPhone='+15550100001',account='a'.repeat(64);
   window.incoming=false;window.tgReads=[];window.outbox=[];window.reveal=true;window.waLookups=[];
   window.GenieWhatsApp={request(id,json){
    const q=JSON.parse(json);
    if(q.op==='addressBook'||q.op==='list'&&q.text)waLookups.push(q.op);
    if(q.op==='send')outbox.push(q);
    const result={
     state:{linked:true,phase:'online',rev:1,account},
     list:{chats:[
      {jid:'12345670001@lid',name,identityPhone,at:at+3000,text:'WA row'},
      {jid:'15550100002@s.whatsapp.net',name,at,text:'Another number'},
      {jid:'12345670002@lid',name,identityPhone:'+15550100002',at,text:'Ambiguous'},
      {jid:'15550100003@g.us',group:true,name,at,text:'Group'}
     ]},
     thread:{lastInbound:at+3000,messages:[{id:'1',kind:'text',at:at+3000,text:'WA'}]}
    }[q.op]||{};
    queueMicrotask(()=>waReply(id,JSON.stringify(result)))
   }};
   window.GenieSms={request(id,json){
    const q=JSON.parse(json);
    if(q.op==='send')outbox.push(q);
    const result={state:{enabled:true,contacts:true},send:{sent:true},
     list:{chats:[{jid:'1@sms',name,phone:identityPhone,at,text:'SMS row',canSend:true}]},
     thread:{messages:[{id:'1',text:'SMS',at:at+1000}]}}[q.op]||{};
    queueMicrotask(()=>smsReply(id,JSON.stringify(result)))
   }};
   window.genieProviders={telegram:{paired:()=>true,async request(op,q){
    if(op==='state')return {enabled:true,telegramMedia:true,account:'fixture'};
    if(op==='list')return {chats:[
     {jid:'tg.fixture.1',name:'Other display name',address:'handle',identityPhone:reveal?identityPhone:'',at:at+4000,
      lastInbound:incoming?at+5000:at+2000,text:'Telegram row',canSend:true,unread:incoming?1:0},
     {jid:'tg.fixture.2',name,address:identityPhone,at,text:'Hidden number'},
     {jid:'tg.fixture.3',name,address:'channel',group:true,identityPhone,at,text:'Telegram group'},
     {jid:'tg.fixture.4',name,address:'conflict',identityPhone:'+15550100002',at,text:'Two possible matches'}
    ]};
    if(op==='thread')return {messages:[{id:'1',text:'TG',at:at+2000},...(incoming?[{id:'2',text:'New TG',at:at+5000}]:[])]};
    if(op==='read'){tgReads.push(q.maxId);return {read:true}}
    if(op==='send')outbox.push(q);
    return {}
   }}}
  });
  const rows=p.locator('#chatRows .contact[data-contact]'),strip=p.locator('#roomFilters');
  const enter=async dir=>{
   await p.goto('https://example.invalid/');
   await p.evaluate(dir=>{document.getElementById('stage').dir=dir;waChat.start()},dir);
   await rows.filter({hasText:'Telegram row'}).waitFor();
   await rows.filter({hasText:'Two possible matches'}).waitFor()
  };
  const tap=selector=>p.locator(selector).tap();
  const filter=async id=>{
   const key=strip.locator('[data-channel="'+id+'"]');await key.tap();
   assert.equal(await key.getAttribute('aria-pressed'),'true')
  };
  const texts=()=>p.locator('#history .post:visible .caption').allTextContents();
  const toggle=p.locator('#menu [role=switch].unifiedSwitch');
  const switchView=async enabled=>{
   await tap('#inboxMore');
   assert.equal(await toggle.getAttribute('aria-checked'),String(!enabled));
   await toggle.tap();
   assert.equal(await toggle.getAttribute('aria-checked'),String(enabled));
   assert(await toggle.isVisible());
   await p.locator('#veil').evaluate(v=>v.click())
  };
  // A newer Telegram message shares this number. New SMS must keep
  // its explicit route even when a provider refreshes before Send.
  await enter('rtl');
  const source=id=>tap('#sourceStrip [data-inbox-source="'+id+'"]');
  await source('sms');await tap('#compose');
  assert.match(await p.locator('#boxTitle').innerText(),/SMS/);
  assert.equal(await rows.count(),1);
  assert.equal(await p.locator('#chatRows .waStart,#chatRows .feedConnect,#providerChats').count(),0);
  await p.fill('#searchBox','+1 (555) 010-0001');
  await rows.tap();
  await p.waitForFunction(()=>document.getElementById('glass').dataset.feedRoute==='sms');
  await p.evaluate(()=>chatFeeds.changed('telegram'));
  await p.fill('#draft','SMS only');await tap('#send');
  await p.waitForFunction(()=>outbox.length);
  assert.deepEqual(await p.evaluate(()=>outbox.map(q=>[q.jid,q.text])),[['1@sms','SMS only']]);
  await tap('#leaveRoom');
  await source('telegram');await tap('#compose');
  await p.fill('#searchBox','Other display');
  await p.waitForTimeout(300);
  assert.deepEqual(await p.evaluate(()=>waLookups),[]);
  assert.equal(await rows.count(),1);
  await rows.tap();
  await p.locator('#glass[data-feed-route=telegram]').waitFor();
  await tap('#leaveRoom');
  await source('whatsapp');await tap('#compose');
  await p.locator('.waStart').first().waitFor();
  assert.equal(await rows.count(),4);
  assert.equal(await p.locator('#providerChats').count(),0);
  await tap('#exitChat');
  await source('main');await tap('#compose');
  await p.locator('.waStart').first().waitFor();
  assert.equal(await p.locator('#chatRows .contact[data-contact]:not(.agentRow)').count(),7);
  assert(await p.locator('#chatKinds').isVisible());
  await enter('ltr');
  assert.equal(await rows.count(),7);
  await rows.filter({hasText:'Telegram row'}).tap();
  await strip.waitFor();
  assert.deepEqual(await texts(),['SMS','TG','WA']);
  const marks=()=>p.locator('#history .post:visible .stamp .feedMark').evaluateAll(els=>els.map(el=>el.dataset.source));
  assert.deepEqual(await marks(),['sms','telegram','whatsapp']);
  await filter('whatsapp');
  assert.deepEqual(await texts(),['WA']);
  await p.locator('#draft').fill('Draft in progress');
  await p.evaluate(()=>{incoming=true;return chatFeeds.changed('telegram')});
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  assert.deepEqual(await texts(),['WA']);
  assert.deepEqual(await p.evaluate(()=>tgReads),[]);
  await filter('telegram');
  assert.deepEqual(await texts(),['TG','New TG']);
  await p.waitForFunction(()=>tgReads.includes('2'));
  await filter('sms');
  assert.deepEqual(await texts(),['SMS']);
  assert.equal(await p.locator('#draft').inputValue(),'Draft in progress');
  await tap('#send');
  await p.locator('#chatInfo .feedItem[data-provider=telegram]').waitFor();
  assert.deepEqual(await p.evaluate(()=>outbox),[]);
  await p.locator('#chatInfo .infoBar button').tap();
  await filter('all');
  assert.deepEqual(await texts(),['SMS','TG','WA','New TG']);
  assert.deepEqual(await marks(),['sms','telegram','whatsapp','telegram']);
  await tap('#leaveRoom');
  await switchView(false);
  assert.equal(await rows.count(),9);
  await enter('rtl');
  assert.equal(await rows.count(),9);
  await rows.filter({hasText:'WA row'}).tap();
  await p.locator('#history .post[data-wa-id]').waitFor();
  await p.evaluate(()=>chatFeeds.changed('telegram'));
  assert(await strip.isHidden());
  assert.deepEqual(await texts(),['WA']);
  await tap('#leaveRoom');
  await switchView(true);
  assert.equal(await rows.count(),7);
  await rows.filter({hasText:'Another number'}).tap();
  await p.locator('#history .post[data-wa-id]').waitFor();
  assert(await strip.isHidden());
  await tap('#leaveRoom');
  await rows.filter({hasText:'Telegram row'}).tap();await strip.waitFor();
  await filter('telegram');
  assert.deepEqual(await texts(),['TG']);
  await p.evaluate(()=>{reveal=false;return chatFeeds.changed('telegram')});
  await p.locator('#inboxMore').waitFor();
  assert.equal(await rows.count(),8);
  assert.deepEqual(errors,[]);
  console.log('Unified inbox, identity boundaries, channel filters, receipts, routing, drafts and split mode passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
