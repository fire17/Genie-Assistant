// No network, accounts, native providers or real sends. Exercise the shared
// renderer in memory so this also runs before regenerating the static page.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const markup=require('../src/chat/build.cjs')();
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const p=await browser.newPage({viewport:{width:410,height:920},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4400);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:markup}):r.abort());
  await p.addInitScript(()=>{
   const at=Date.now()-3600000;
   window.sent=[];window.reads=[];window.smsAt=at+4000;
   const person={jid:'15550100001@s.whatsapp.net',name:'Alex',text:'WhatsApp',at:at+3000,mine:true};
   const same={jid:'15550100002@s.whatsapp.net',name:'Alex',at:at+1500,text:'Separate'};
   const unknown={jid:'15550100001@lid',name:'Alex',at:at+500,text:'Private ID'};
   window.GenieWhatsApp={request(id,json){
    const q=JSON.parse(json);reads.push(q);
    const v=({state:{linked:true,phase:'online',rev:1},list:{chats:[person,same,unknown]},
     thread:{lastInbound:at+1000,messages:[{id:'b',at:at+3000,text:'outgoing',mine:true,kind:'text'},{id:'a',at:at+1000,text:'hello',kind:'text'}]},
     send:{id:'out',at:Date.now(),cached:true}})[q.op]||{};
    if(q.op==='send')sent.push(q);
    queueMicrotask(()=>waReply(id,JSON.stringify(v)))
   }};
   window.GenieSms={request(id,json){
    const q=JSON.parse(json);
    const v=({state:{enabled:true},list:{chats:[
     {jid:'1@sms',phone:'+15550100001',name:'Alex',text:'SMS preview',at:smsAt,lastInbound:smsAt,canSend:true},
     {jid:'2@sms',phone:'5550100001',name:'Alex',text:'No country',at:at+1000,lastInbound:at+1000,canSend:true},
     {jid:'3@sms',phone:'Example',name:'Alex',text:'Read only',at:at+1000,lastInbound:at+1000,canSend:false}]},
     thread:q.before?{messages:[{id:'0',at:at-500,text:'older'}]}:{messages:[{id:'a',at:at+2000,text:'SMS middle'},{id:'c',at:smsAt,text:'SMS end'}],before:'cursor'},
     send:{error:'cancelled'}})[q.op];
    if(q.op==='send')sent.push(q);
    queueMicrotask(()=>smsReply(id,JSON.stringify(v)))
   }};
   window.genieProviders={gmail:{open(){},async request(op,data){
    if(op==='state')return {enabled:true};
    if(op==='list')return {chats:[{jid:'mail',address:'alex@example.invalid',name:'Alex',at,text:'Inbox',canSend:true}]};
    if(op==='thread')return {messages:[{at,text:'Example mail',id:'a'}]};
    if(op==='send'){sent.push(data);return {sent:true}}
   }}}
  });
  await p.goto('https://example.invalid/');
  await p.evaluate(()=>window.waChat.start());
  const rows=p.locator('#chatRows .contact[data-contact]'),draft=p.locator('#draft'),send=p.locator('#send'),route=p.locator('.feedRoute');
  const open=async text=>{await rows.filter({hasText:text}).tap();await route.waitFor()};
  const leave=()=>p.locator('#leaveRoom').tap(),choice=id=>p.locator('.feedItem[data-provider='+id+']');
  const sent=()=>p.evaluate(()=>sent);
  await rows.filter({hasText:'SMS preview'}).waitFor();await rows.filter({hasText:'Inbox'}).waitFor();
  assert.equal(await rows.count(),6);
  // Sending a reply may already have replaced the SMS snippet when we
  // come back. Reopen the same merged identity regardless of its preview.
  const alexID=await rows.filter({hasText:'SMS preview'}).getAttribute('data-contact');
  assert.ok(alexID);
  const alex=p.locator('#chatRows .contact[data-contact='+JSON.stringify(alexID)+']');
  const reopenAlex=async()=>{await alex.tap();await route.waitFor()};
  await open('SMS preview');
  await p.locator('[data-feed=sms]').first().waitFor();
  const texts=()=>p.locator('#history .post .caption').allTextContents();
  assert.deepEqual(await texts(),['hello','SMS middle','outgoing','SMS end']);
  assert.match(await route.textContent(),/SMS.*15550100001/);
  await p.locator('.feedEarlier').tap();await p.getByText('older',{exact:true}).waitFor();
  assert.equal((await texts())[0],'older');
  await draft.fill('sms draft');await send.tap();
  assert.deepEqual(await sent(),[{op:'send',jid:'1@sms',phone:'+15550100001',text:'sms draft'}]);
  assert.equal(await draft.inputValue(),'sms draft');
  await send.dispatchEvent('pointerdown',{isPrimary:true,button:0});
  await choice('whatsapp').waitFor();
  await send.evaluate(el=>el.click());
  assert.equal((await sent()).length,1);
  assert(!await p.evaluate(()=>JSON.stringify(reads).includes('sms draft')));
  await choice('whatsapp').tap();await draft.fill('WA draft');await send.tap();
  assert.equal((await sent())[1].jid,'15550100001@s.whatsapp.net');
  await leave();await reopenAlex();
  assert.match(await route.textContent(),/WhatsApp/);
  await p.evaluate(()=>{smsAt=Date.now()+100;smsChanged(true,false)});
  await p.waitForFunction(()=>document.querySelector('.feedRoute').textContent.includes('SMS'));
  await leave();await open('Read only');await draft.fill('draft');await send.tap();
  assert.equal((await sent()).length,2);
  await leave();await open('Inbox');await draft.fill('email draft');await send.tap();
  await p.locator('.feedReview').waitFor();assert.equal((await sent()).length,2);
  await choice('gmail').tap();assert.equal((await sent())[2].address,'alex@example.invalid');
  // The subject matches a phone contact. It still requires both a target
  // choice and an explicit link confirmation before it joins any timeline.
  await route.tap();await p.locator('.feedItem:not([data-provider])').first().tap();
  await choice('whatsapp').filter({hasText:'15550100001'}).tap();
  await p.locator('.feedItem').tap();await reopenAlex();
  await p.getByText('Example mail',{exact:true}).waitFor();
  await route.tap();await p.locator('.feedItem:not([data-provider])').first().tap();
  await p.locator('.feedItem').tap();await reopenAlex();
  await p.locator('[data-feed=sms]').first().waitFor();
  assert.equal(await p.locator('[data-feed=gmail]').count(),0);
  await p.evaluate(()=>smsChanged(false,false));
  await p.locator('#inbox:not([inert])').waitFor();
  assert.equal(await p.locator('[data-feed=sms]').count(),0);
  assert(!await p.evaluate(()=>JSON.stringify(sessionStorage).includes('SMS middle')));
  await p.reload();
  await p.evaluate(()=>{
   window.GenieWhatsApp.request=(id,q)=>waReply(id,JSON.stringify({linked:false,phase:'idle'}));
   window.waChat.start()
  });
  await p.getByText('Other message sources',{exact:true}).tap();
  await choice('sms').waitFor();await p.locator('#chatInfo .infoBar button').tap();
  await rows.filter({hasText:'SMS preview'}).waitFor();
  assert.equal(await p.locator('#chatRows .contact:not([data-contact^="["])').count(),0);
  assert.equal(await p.locator('#appDock').isVisible(),false);
  await open('SMS preview');assert.match(await route.textContent(),/SMS/);
  assert.deepEqual(errors,[]);
  console.log('Distinct identities, mixed timeline, reply choice, read-only, review and revocation passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
