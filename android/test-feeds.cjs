// No network, accounts, native providers or real sends. Exercise the shared
// renderer in memory so this also runs before regenerating the static page.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const markup=require('../src/chat/build.cjs')();
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  await require('./test-sms.cjs')(browser);
  await require('./test-feed-history.cjs')(browser);
  await require('./test-multi-number.cjs')(browser);
  const p=await browser.newPage({viewport:{width:410,height:920},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4400);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:markup}):r.abort());
  await p.addInitScript(()=>{
   localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{sms:true,telegram:true}}));
   const at=Date.now()-3600000;
   window.smsQueries=[];window.smsFails=1;window.sent=[];window.reads=[];window.smsAt=at+4000;window.account='1'.repeat(64);
   const person={jid:'15550100001@s.whatsapp.net',name:'Alex',text:'WhatsApp',at:at+3000,mine:true};
   const same={jid:'15550100002@s.whatsapp.net',name:'Alex',at:at+1500,text:'Separate'};
   const unknown={jid:'15550100001@lid',name:'Alex',at:at+500,text:'Private ID'};
   window.GenieWhatsApp={request(id,json){
    const q=JSON.parse(json);reads.push(q);
    const v=({state:{linked:true,phase:'online',rev:1,account},list:{chats:[person,same,unknown]},
     thread:{lastInbound:at+1000,messages:[{id:'b',at:at+3000,text:'outgoing',mine:true,kind:'text'},{id:'a',at:at+1000,text:'hello',kind:'text'}]},
     send:{id:'out',at:Date.now(),cached:true}})[q.op]||{};
    if(q.op==='send')sent.push(q);
    queueMicrotask(()=>waReply(id,JSON.stringify(v)))
   }};
   window.GenieSms={request(id,json){
    const q=JSON.parse(json);
    smsQueries.push(q.op);
    if(q.op==='list'&&smsFails-->0)return queueMicrotask(()=>smsReply(id,JSON.stringify({error:'unavailable'})));
    const v=({prepare:{},state:{enabled:true,contacts:true},list:{chats:[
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
    if(op==='thread')return {messages:[{at,text:'Example mail',id:'a'},...(window.incomingMail||[])]};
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
  assert.equal(await p.evaluate(()=>smsQueries.filter(v=>v==='prepare').length),1);
  assert.equal(await p.evaluate(()=>smsQueries.filter(v=>v==='list').length),2);
  assert.doesNotMatch(await p.locator('#notice').innerText(),/unavailable|אינו זמין/);
  await p.evaluate(()=>chatFeeds.sources());
  await choice('sms').waitFor();
  assert.doesNotMatch(await choice('sms').innerText(),/Disconnect|ניתוק/);
  assert(await choice('sms').isDisabled());
  await p.evaluate(()=>{smsFails=2;return chatFeeds.changed('sms')});
  assert.match(await choice('sms').innerText(),/Retry|ניסיון נוסף/);
  await choice('sms').tap();
  await p.waitForFunction(()=>document.querySelector('.feedItem[data-provider=sms]').disabled);
  await p.locator('#chatInfo .infoBar button').tap();
  // Sending a reply may already have replaced the SMS snippet when we
  // come back. Reopen the same merged identity regardless of its preview.
  const alexID=await rows.filter({hasText:'SMS preview'}).getAttribute('data-contact');
  assert.ok(alexID);
  const alex=p.locator('#chatRows .contact[data-contact='+JSON.stringify(alexID)+']');
  const reopenAlex=async()=>{await alex.tap();await route.waitFor()};
  const mediaKeys=async blocked=>{
   for(const id of ['photo','camera','record']){
    const key=p.locator('#'+id);
    assert(await key.isVisible(),id+' stays in the common bar');
    assert.equal(await key.getAttribute('aria-disabled'),blocked?'true':null,id+' aligns with the active route');
    if(blocked)await key.evaluate(el=>el.click())
   }
   if(blocked){
    assert(await p.locator('#notice').isVisible());
    assert(await p.locator('#waUpload').isHidden()&&await p.locator('#voiceNote').isHidden());
    assert.equal(await p.evaluate(()=>reads.filter(q=>q.op==='uploadStart').length),0)
   }
  };
  await open('SMS preview');await mediaKeys(true);
  await p.locator('[data-feed=sms]').first().waitFor();
  const texts=()=>p.locator('#history .post .caption').allTextContents();
  assert.deepEqual(await texts(),['hello','SMS middle','outgoing','SMS end']);
  // Direction changes should flip the group without flipping the time or
  // putting the network badge between the checks and the outside edge.
  for(const dir of ['rtl','ltr','rtl']){
   const aligned=await p.evaluate(dir=>{
    document.getElementById('stage').dir=dir;
    const box=(n,selector)=>n.querySelector(selector).getBoundingClientRect();
    return Array.from(document.querySelectorAll('#history .post'),row=>{
     const source=row.dataset.feed||'whatsapp';
     const mark=box(row,'.stamp [data-source="'+source+'"] svg'),time=box(row,'.stamp time');
     const tick=row.querySelector('.waReceipt')?.getBoundingClientRect();
     const centered=r=>Math.abs((r.top+r.bottom-time.top-time.bottom)/2)<1;
     return centered(mark)&&(!tick||centered(tick))&&
      (dir==='rtl'?time.right<mark.left&&(!tick||tick.right<time.left):
       mark.right<time.left&&(!tick||time.right<tick.left))
    })
   },dir);
   assert.deepEqual(aligned,[true,true,true,true],dir+' message stamp order and vertical alignment');
  }
  assert.equal(await p.locator('#history .stamp .feedWhatsApp').count(),2);
  assert.equal(await p.locator('#history .stamp .waReceipt').count(),1);
  // The compact header keeps the full destination accessible on demand.
  // The composer cannot contain a second route chooser or reserve its row.
  assert.equal(await route.count(),1);
  assert(await p.locator('.roomHead .feedRoute').isVisible());
  assert.equal(await p.locator('#composeArea .feedRoute').count(),0);
  assert.match(await route.innerText(),/SMS/);
  assert.doesNotMatch(await route.innerText(),/15550100001/);
  assert.match(await route.getAttribute('aria-label'),/SMS.*15550100001/);
  await p.locator('.feedEarlier').tap();await p.getByText('older',{exact:true}).waitFor();
  assert.equal((await texts())[0],'older');
  await draft.fill('sms draft');await send.tap();
  assert.deepEqual(await sent(),[{op:'send',jid:'1@sms',phone:'+15550100001',text:'sms draft'}]);
  assert.equal(await draft.inputValue(),'sms draft');
  await send.dispatchEvent('pointerdown',{isPrimary:true,button:0});
  await choice('whatsapp').waitFor();
  assert.equal(await choice('sms').getAttribute('aria-pressed'),'true');
  assert.match(await choice('sms').innerText(),/15550100001/);
  assert.match(await choice('whatsapp').innerText(),/15550100001/);
  await send.evaluate(el=>el.click());
  assert.equal((await sent()).length,1);
  assert(!await p.evaluate(()=>JSON.stringify(reads).includes('sms draft')));
  await choice('whatsapp').tap();
  assert.equal(await draft.inputValue(),'sms draft');
  await draft.fill('');await mediaKeys(false);await draft.fill('sms draft');
  assert(await route.locator('.feedWhatsApp').isVisible());
  assert.match(await route.getAttribute('aria-label'),/WhatsApp.*15550100001/);
  assert.equal(await draft.inputValue(),'sms draft');
  await draft.fill('WA draft');await send.tap();
  assert.equal((await sent())[1].jid,'15550100001@s.whatsapp.net');
  assert(await draft.evaluate(el=>el===document.activeElement),'Send should keep the draft focused');
  await leave();await reopenAlex();
  assert.match(await route.textContent(),/WhatsApp/);
  await draft.fill('First revision');
  await p.evaluate(()=>{smsAt=Date.now()+100;smsChanged(true,true)});
  await p.waitForFunction(()=>document.querySelector('.feedRoute').textContent.includes('SMS'));
  // The inbound SMS changed the suggested transport. Until the user picks
  // one, the newer text belongs only to this exact mixed room.
  await draft.fill('Still deciding');await leave();await open('No country');
  assert.equal(await draft.inputValue(),'');
  await leave();await reopenAlex();
  assert.equal(await draft.inputValue(),'Still deciding');
  await send.tap();await choice('sms').waitFor();
  assert.equal((await sent()).length,2);
  await p.locator('#chatInfo .infoBar button').tap();
  await draft.fill('');await draft.fill('After cancelling');await leave();await reopenAlex();
  assert.equal(await draft.inputValue(),'After cancelling');
  assert(!await p.evaluate(()=>/Still deciding|After cancelling/.test(JSON.stringify([reads,localStorage,sessionStorage]))));
  await send.tap();await choice('sms').tap();assert.equal((await sent()).length,2);
  assert.equal(await draft.inputValue(),'After cancelling');
  await draft.fill('');await leave();await reopenAlex();assert.equal(await draft.inputValue(),'');
  await leave();await open('Read only');
  await mediaKeys(true);assert(await draft.evaluate(el=>el.readOnly));
  assert.equal(await p.locator('#happy').getAttribute('aria-disabled'),'true');
  await draft.evaluate(el=>{el.value='draft';el.dispatchEvent(new Event('input'));el.form.requestSubmit()});
  assert(await send.isDisabled());
  assert.equal((await sent()).length,2);
  await leave();
  await p.evaluate(()=>{window.incomingMail=Array.from({length:35},(_,i)=>({at:Date.now()-30000+i,text:'Mail '+i,id:'m'+i}))});
  await open('Inbox');await mediaKeys(true);assert(await draft.isEditable());
  const jump=p.locator('#jumpLatest'),pending=jump.locator('.waPending');
  await p.getByText('Mail 12',{exact:true}).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await jump.waitFor();
  assert(await pending.isHidden());
  await p.evaluate(async()=>{
   const stream=document.querySelector('#history');
   let removed=0;
   const track=changes=>{
    for(const c of changes)for(const r of c.removedNodes)if(r.matches?.('.post[data-feed]'))removed++
   };
   const observer=new MutationObserver(track);
   observer.observe(stream,{childList:true});
   incomingMail.push({at:Date.now(),text:'Latest mail',id:'newmail'});
   window.detachedFeedRows=()=>{track(observer.takeRecords());observer.disconnect();return removed};
   await chatFeeds.changed('gmail')
  });
  await pending.waitFor();
  const detached=await p.evaluate(()=>detachedFeedRows());
  console.log('Prior feed rows detached during append:',detached);
  assert.equal(detached,0);
  assert.equal(await pending.textContent(),'1');
  await jump.tap();
  await jump.waitFor({state:'hidden'});
  await p.evaluate(()=>{window.incomingMail=[];return chatFeeds.changed('gmail')});
  await p.getByText('Latest mail',{exact:true}).waitFor({state:'detached'});
  await draft.fill('email draft');await send.tap();
  await p.waitForFunction(()=>sent.length===3);
  assert(await p.locator('.feedReview').isHidden());
  assert((await sent())[2].confirmed);
  assert.equal((await sent())[2].address,'alex@example.invalid');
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
  // Attach only to the exact private WhatsApp JID while the conversation is
  // open. The same digits + same display name on another JID must not match.
  const installGenie=async(slow=false)=>{
   const jid='15550100001@lid',address='a'.repeat(64),at=Date.now()-500;
   window.peerRequests=[];window.peerLinked=true;
   window.peerMessages=[{id:'a',at,text:'Genie private message',mine:false}];
   window.privateThread=()=>waChat.rows.find(t=>t.jid===jid);
   window.genieProviders.genie={
    lookup:id=>peerLinked&&id===jid?{address,account:'b'.repeat(64)}:null,
    async request(op,q){
    peerRequests.push({op,...q});
    if(op==='state')return {enabled:true,account:'b'.repeat(64)};
    if(op==='list'&&slow){slow=false;await new Promise(resolve=>window.releaseList=resolve)}
    if(op==='list')return {chats:peerLinked?[
     {jid,address,name:'Alex',canSend:true,unread:1,...peerMessages.at(-1)},
     {jid:'15550100002@lid',address:'c'.repeat(64),name:'Alex',text:'unmatched',canSend:true,at}]:[]};
    if(q.jid!==jid||q.address!==address)return {error:'wrong target'};
    if(op==='thread'){
     if(window.pauseThread)await new Promise(resolve=>window.releaseThread=resolve);
     return {messages:peerMessages}
    }
    if(op==='read')return {};
    if(op==='send'){
     if(window.failPeer)return new Promise(resolve=>window.failSend=()=>resolve({error:'send_unconfirmed'}));
     peerMessages.push({id:'out',at:Date.now(),mine:true,text:q.text});
     return {sent:true}
    }
   }};
   if(slow)chatFeeds.changed('genie');
   else await chatFeeds.changed('genie')
  };
  const thread=p.locator('#history .post[data-feed=genie]');
  const inboxSize=await rows.count();
  await rows.filter({hasText:'Private ID'}).tap();
  await draft.fill('WhatsApp pending');
  await p.evaluate(()=>window.mountedWA=document.querySelector('#history .post[data-wa-id]'));
  await p.evaluate(installGenie);
  await thread.first().waitFor();
  assert.match(await route.textContent(),/WhatsApp/);
  assert.equal(await draft.inputValue(),'WhatsApp pending');
  assert(await p.evaluate(()=>mountedWA.isConnected&&peerRequests.some(q=>q.op==='read')));
  await draft.fill('');await leave();
  assert.equal(await rows.count(),inboxSize);
  assert.equal(await rows.filter({hasText:'unmatched'}).count(),0);
  await open('Genie private message');
  await route.tap();
  assert(!await p.locator('#chatInfo').textContent().then(v=>v.includes('a'.repeat(64))));
  await choice('genie').tap();
  assert.match(await route.textContent(),/Genie/);
  await draft.fill('Only to Genie');await send.tap();
  await thread.filter({hasText:'Only to Genie'}).waitFor();
  assert.deepEqual(await p.evaluate(()=>peerRequests.filter(q=>q.op==='send')),
   [{op:'send',jid:'15550100001@lid',address:'a'.repeat(64),text:'Only to Genie',confirmed:true}]);
  assert(!await p.evaluate(()=>JSON.stringify(reads).includes('Only to Genie')));
  await p.reload();await p.evaluate(()=>waChat.start());
  await rows.filter({hasText:'Private ID'}).waitFor();
  await p.evaluate(installGenie,true);
  await open('Private ID');
  assert.match(await route.textContent(),/Genie.*(Unavailable|לא זמין)/);
  assert.match(await route.getAttribute('aria-label'),/Genie.*(Unavailable|לא זמין)/);
  await draft.fill('Waiting for startup');await send.tap();
  assert.equal((await sent()).length,0);
  assert(!await p.evaluate(()=>JSON.stringify(reads).includes('Waiting for startup')));
  await p.evaluate(()=>releaseList());
  await thread.first().waitFor();
  assert.equal(await draft.inputValue(),'Waiting for startup');
  await draft.fill('');
  assert.match(await route.textContent(),/Genie/);
  assert.equal(await p.evaluate(()=>chatFeeds.preferred(privateThread())),'genie');
  assert.equal(await p.evaluate(()=>chatFeeds.setPreferred(waChat.rows.find(t=>t.jid.endsWith('.net')),'genie')),false);
  await p.evaluate(()=>{chatFeeds.setPreferred(privateThread(),'whatsapp');chatFeeds.setPreferred(privateThread(),'auto')});
  assert.equal(await p.evaluate(()=>chatFeeds.preferred(privateThread())),'auto');
  await p.evaluate(async()=>{
   peerMessages.push({id:'c',at:Date.now()+1000,text:'Live update',mine:false});
   await chatFeeds.changed('genie')
  });
  await thread.filter({hasText:'Live update'}).waitFor();
  assert.match(await route.textContent(),/Genie/);
  // An older insert must keep the same bubble on screen, including when the
  // selected anchor belongs to the overlay feed instead of WhatsApp.
  await p.evaluate(async()=>{
   for(let i=0;i<35;i++)peerMessages.push({id:'old'+i,at:Date.now()-90000+i,text:'Older '+i,mine:false});
   await chatFeeds.changed('genie')
  });
  const anchor=thread.filter({hasText:'Older 16'});
  await anchor.evaluate(row=>row.scrollIntoView({block:'center',behavior:'instant'}));
  const beforeY=(await anchor.boundingBox()).y;
  await p.evaluate(async()=>{
   peerMessages.unshift({id:'earlier',at:Date.now()-120000,text:'Earlier',mine:false});
   await chatFeeds.changed('genie')
  });
  await thread.filter({hasText:'Earlier'}).waitFor();
  assert(Math.abs((await anchor.boundingBox()).y-beforeY)<=1);
  await jump.waitFor();
  assert(await pending.isHidden(),'an older insert must not count');
  await p.evaluate(()=>{
   const at=Date.now()+5000;
   peerMessages.push({id:'first-new',text:'First arrival',at,mine:false},
    {id:'second-new',text:'Second arrival',at,mine:false},
    {id:'own',at:at+1,text:'Sent from another device',mine:true});
   return chatFeeds.changed('genie')
  });
  await pending.waitFor();
  assert.equal(await pending.textContent(),'2');
  await p.evaluate(()=>chatFeeds.changed('genie'));
  assert.equal(await pending.textContent(),'2');
  assert(Math.abs((await anchor.boundingBox()).y-beforeY)<=1);
  await jump.tap();await jump.waitFor({state:'hidden'});
  await p.evaluate(()=>{window.failPeer=true});
  await draft.fill('Do not fall back');await send.tap();
  await p.locator('.feedRoute[aria-busy=true]').waitFor();
  const waiting=thread.filter({hasText:'Do not fall back'});
  await waiting.locator('.waReceipt[data-status="1"]').waitFor();
  assert.equal(await draft.inputValue(),'');
  await send.evaluate(el=>el.click());
  assert.equal(await p.evaluate(()=>peerRequests.filter(q=>q.op==='send').length),1);
  await p.evaluate(()=>failSend());
  await p.locator('#notice').filter({hasText:/אישור מסירה|confirm receipt/}).waitFor();
  await waiting.locator('.waReceipt[data-outgoing-state="uncertain"]').waitFor();
  assert.equal(await route.getAttribute('aria-busy'),'false');
  assert.equal(await draft.inputValue(),'Do not fall back');
  await p.evaluate(async()=>{
   window.pauseThread=true;
   await chatFeeds.changed('genie');
   window.peerLinked=false;
   await chatFeeds.changed('genie');
   releaseThread()
  });
  assert.equal(await thread.count(),0);
  assert.equal(await draft.inputValue(),'Do not fall back');
  await send.tap();await choice('whatsapp').waitFor();
  assert.equal(await choice('genie').count(),0);
  assert.equal((await sent()).length,0);
  assert(!await p.evaluate(()=>JSON.stringify(reads).includes('Do not fall back')));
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
  // Keep the native result outstanding across Back, reopening and a switch
  // to a different SMS thread with the same display name.
  const holdSms=()=>p.evaluate(()=>{
   const request=GenieSms.request;
   GenieSms.request=(id,json)=>{
    const r=JSON.parse(json);
    if(r.op!=='send')return request(id,json);
    sent.push(r);
    window.finishSms=result=>{delete window.finishSms;smsReply(id,JSON.stringify(result))}
   }
  });
  const submitSms=async text=>{
   await draft.fill(text);await send.tap();
   await p.waitForFunction(()=>!!window.finishSms)
  };
  const finishSms=(result={sent:true})=>p.evaluate(result=>window.finishSms(result),result);
  await holdSms();
  await submitSms('same words');
  assert.equal(await draft.inputValue(),'');
  const smsOut=p.locator('#history .post[data-feed=sms]').filter({hasText:'same words'});
  await smsOut.locator('.waReceipt[data-outgoing-state=pending]').waitFor();
  await leave();await open('No country');assert.equal(await smsOut.count(),0);
  await draft.fill('same words');await finishSms();
  assert.equal(await draft.inputValue(),'same words');
  await leave();await open('SMS preview');
  assert.equal(await draft.inputValue(),'','accepted message must not reappear as a draft');
  await smsOut.locator('.waReceipt[data-outgoing-state=sent]').waitFor();
  await submitSms('pending');await leave();await open('pending');
  assert.equal(await draft.inputValue(),'pending');
  await send.tap(); // A second tap before confirmation must not send again.
  await finishSms();assert.equal(await draft.inputValue(),'');
  await submitSms('new revision');await leave();await open('new revision');
  await draft.fill('different');await draft.fill('new revision');await finishSms();
  assert.equal(await draft.inputValue(),'new revision');
  await leave();await open('new revision');assert.equal(await draft.inputValue(),'new revision');
  await submitSms('uncertain');await leave();await finishSms({error:'unknown'});
  await open('uncertain');assert.equal(await draft.inputValue(),'uncertain');
  assert.deepEqual((await sent()).map(r=>r.text),['same words','pending','new revision','uncertain']);
  assert(!await p.evaluate(()=>JSON.stringify(reads).includes('same words')));
  // A delayed SMS receipt can retire only its own revision, even when the
  // user came back to a review and typed identical words on another route.
  await p.reload();await p.evaluate(()=>waChat.start());await holdSms();
  await open('SMS preview');
  const incomingWA=async()=>{
   await p.evaluate(()=>chatFeeds.sync(waChat.rows.find(t=>t.jid==='15550100001@s.whatsapp.net'),[{wa:true,at:Date.now()}]));
   assert.match(await route.textContent(),/WhatsApp/)
  };
  await submitSms('Accepted');await incomingWA();await leave();await finishSms();
  await reopenAlex();assert.equal(await draft.inputValue(),'');
  await route.tap();await choice('sms').tap();
  await submitSms('Retyped');await incomingWA();
  await draft.fill('new edit');await draft.fill('Retyped');await leave();await finishSms();
  await reopenAlex();assert.equal(await draft.inputValue(),'Retyped');
  await send.tap();await choice('sms').waitFor();await p.locator('#chatInfo .infoBar button').tap();
  assert.deepEqual((await sent()).map(s=>s.text),['Accepted','Retyped']);
  await draft.fill('Private review');await leave();
  await p.evaluate(()=>{smsChanged(false,false);return chatFeeds.changed('sms')});
  await reopenAlex();assert.equal(await draft.inputValue(),'','revoking SMS must forget parked reviews');
  await route.tap();await choice('sms').tap();await draft.fill('Before switch');await incomingWA();
  await draft.fill('Private to this account');await leave();
  await p.evaluate(()=>{
   window.priorScope=waChat.draftScope;window.account='2'.repeat(64);
   document.dispatchEvent(new Event('visibilitychange'))
  });
  await p.waitForFunction(()=>!!waChat.draftScope&&waChat.draftScope!==priorScope);
  await reopenAlex();assert.equal(await draft.inputValue(),'','both ordinary and review drafts are account-scoped');
  assert(!await p.evaluate(()=>JSON.stringify(reads).includes('Private to this account')));
  await route.tap();await choice('sms').tap();assert.equal(await draft.inputValue(),'');await leave();
  // A provider may recycle its own thread ID and destination on a silent
  // account switch. A matching label and address are still insufficient.
  await p.evaluate(()=>{
   window.tgAccount='one';
   genieProviders.telegram={async request(op){
    if(op==='state')return {enabled:true,account:tgAccount};
    if(op==='list')return {chats:[{jid:'shared',address:'@example',name:'Telegram test',at:Date.now(),text:'TG preview',canSend:true}]};
    return {messages:[]}
   }};
   return chatFeeds.changed('telegram')
  });
  await open('TG preview');await draft.fill('Account one only');await leave();
  await open('Account one only');assert.equal(await draft.inputValue(),'Account one only');await leave();
  await p.evaluate(()=>{window.tgAccount='two';return chatFeeds.changed('telegram')});
  await open('TG preview');assert.equal(await draft.inputValue(),'');
  assert.deepEqual(errors,[]);
  console.log('Distinct identities, mixed timeline, reply choice, Genie pairing, persisted routing, standalone and mixed arrival badges, scroll anchoring, review drafts, account changes and revocation passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
