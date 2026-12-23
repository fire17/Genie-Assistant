// Device-free mock. No real provider, user address book or SMS.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const markup=require('../src/chat/build.cjs')();
async function checkSms(browser){
 const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const errors=[];p.on('pageerror',e=>{errors.push(e.stack);console.error(e.message)});p.setDefaultTimeout(3700);
 try{
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:markup}):r.abort());
  await p.addInitScript(()=>{
   const at=Date.now()-60000,account='e'.repeat(64);
   window.smsChats=[];window.smsHistory=[];window.requests=[];
   window.GenieWhatsApp={request(id,json){
    const q=JSON.parse(json);
    if(q.op==='send'||q.op==='addressBook'||q.op==='list'&&q.text)window.waAction=q.op;
    const result={
     state:{linked:true,phase:'online',rev:1,account},
     list:{chats:[
      {jid:'12025550123@s.whatsapp.net',name:'River',at,text:'WA row'},
      {jid:'12025550124@lid',name:'River',at,text:'Opaque ID'},
      {jid:'12025550125@g.us',name:'Group',group:true,at,text:'Group'},
      {jid:'123451234@lid',name:'Lid',identityPhone:'+12025550126',at,text:'Verified number'},
      {jid:'12025550128@s.whatsapp.net',name:'Brook',at,text:'Transfer'},
      {jid:'12025550129@s.whatsapp.net',name:'Forest',at,text:'Leave early'}
     ]},
     startContact:{jid:q.phone?.slice(1)+'@s.whatsapp.net',name:'Phone contact'},
     thread:{lastInbound:at,messages:[{id:'w',kind:'text',at,text:'WA'}]}
    }[q.op]||{};
    queueMicrotask(()=>waReply(id,JSON.stringify(result)))
   }};
   window.GenieSms={request(id,json){
    const q=JSON.parse(json);requests.push(q);
    const result={
     state:{enabled:true,contacts:true,compose:true},
     list:{chats:smsChats},
     thread:{messages:q.jid==='10@sms'?window.forestHistory:smsHistory},
     selectNumber:window.simError?{error:'sim'}:{phone:q.phone==='2025550130'?'+12025550130':q.phone,ticket:'single-route'},
     pickContact:window.cancelPick?{error:'cancelled'}:{phone:'+12025550127',name:'Phone contact',ticket:'picked'},
     sendNumber:{sent:true},send:{sent:true}
    }[q.op]||{};
    const done=()=>smsReply(id,JSON.stringify(result));
    if(q.op==='selectNumber'&&window.holdNumber){window.holdNumber=false;window.finishNumber=done;return}
    if(q.op==='list'&&window.stall){window.stall=false;window.releaseList=done;return}
    if(q.op==='sendNumber'&&window.stallSend){window.stallSend=false;window.releaseSend=done;return}
    queueMicrotask(done)
   }}
  });
  await p.goto('https://example.invalid/');
  await p.evaluate(()=>window.waChat.start());
  const q=s=>p.locator(s),tap=s=>q(s).tap(),open=text=>q('#chatRows .contact').filter({hasText:text}).tap();
  const sends=()=>p.evaluate(()=>requests.filter(r=>r.op.startsWith('send')));
  const leave=()=>tap('#leaveRoom'),draft=q('#draft');
  for(const label of ['Group','Opaque ID']){
   await open(label);await q('#history .caption').first().waitFor();
   assert(await q('.feedRoute').isHidden());await leave()
  }
  await open('WA row');await draft.fill('first SMS');
  await tap('.feedRoute');await tap('[data-route=sms]');
  await q('.feedSendHint').waitFor();
  assert.match(await q('.feedSendHint').textContent(),/12025550123/);
  assert.equal(await draft.inputValue(),'first SMS');
  assert.deepEqual(await sends(),[]);
  await p.evaluate(()=>window.stallSend=true);
  await tap('#send');
  await q('#history [data-feed=sms] .caption').waitFor();
  assert.deepEqual(await sends(),[{op:'sendNumber',ticket:'single-route',phone:'+12025550123',text:'first SMS'}]);
  assert(!await p.evaluate(()=>requests.some(r=>r.op==='thread')));
  const editorState=()=>draft.evaluate(el=>[el.value,el===document.activeElement,el.selectionStart,el.selectionEnd]);
  const face=locator=>locator.evaluate(el=>{
   const style=getComputedStyle(el);
   return [style.fontFamily,style.fontSize,style.fontWeight,style.letterSpacing]
  });
  assert.deepEqual(await face(draft),await face(q('#history [data-feed=sms] .caption').first()));
  assert.deepEqual(await editorState(),['',true,0,0]);
  // No refocus or fill. Start the next message on the same keyboard
  // while the temporary destination still awaits its real thread.
  const followUp='המשך 123';
  await p.keyboard.insertText(followUp);
  await draft.evaluate(el=>el.setSelectionRange(2,5));
  await p.evaluate(()=>{
   const at=Date.now();
   window.smsChats=[{jid:'9@sms',phone:'+12025550123',text:'first SMS',mine:true,at,canSend:true}];
   window.smsHistory=[{id:'sms:1',text:'first SMS',at,mine:true}];
   return smsChanged(true,true)
  });
  await p.waitForFunction(()=>requests.some(r=>r.op==='thread'&&r.jid==='9@sms'));
  await p.evaluate(()=>releaseSend());
  await q('#history [data-feed=sms] .waReceipt[data-status="2"]').waitFor();
  assert.equal(await q('#history [data-feed=sms]').count(),1);
  assert.deepEqual(await editorState(),[followUp,true,2,5],'First SMS thread and ACK keep the selection');
  await p.evaluate(()=>{window.stall=true;smsChanged(true,true)});
  await p.waitForFunction(()=>!!window.releaseList);
  await p.evaluate(()=>{
   window.smsHistory.push({id:'sms:2',text:'late arrival',at:Date.now()});
   window.smsChats=[{...smsChats[0],at:Date.now(),text:'late arrival',mine:false}];
   for(let i=0;i<8;i++)smsChanged(true,true);
   releaseList()
  });
  await q('#history [data-feed=sms]').filter({hasText:'late arrival'}).waitFor();
  assert.deepEqual(await editorState(),[followUp,true,2,5],'Incoming SMS updates keep the selection');
  await tap('#send');
  assert.deepEqual((await sends()).at(-1),{op:'send',jid:'9@sms',phone:'+12025550123',text:followUp});
  await leave();await open('Verified number');await tap('.feedRoute');
  assert.match(await q('[data-route=sms]').innerText(),/12025550126/);
  await tap('#chatInfo .infoBar button');await leave();
  await tap('#compose');await tap('[data-sms-contact]');await q('.feedSendHint').waitFor();
  assert.match(await q('.feedSendHint').textContent(),/12025550127/);
  assert.equal((await sends()).length,2);
  await draft.fill('picked');await tap('#send');
  assert.deepEqual((await sends()).at(-1),{op:'sendNumber',ticket:'picked',phone:'+12025550127',text:'picked'});
  await tap('.feedRoute');await tap('[data-route=whatsapp]');
  await q('#history .caption').filter({hasText:'WA'}).waitFor();
  assert(await q('#chatInfo').isHidden());
  assert(!await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('single-route')));
  await leave();await p.evaluate(()=>chatFeeds.setUnified(false));
  await open('Lid');await tap('.feedRoute');await tap('[data-route=sms]');
  await q('.feedSendHint').waitFor();
  assert.match(await q('.feedSendHint').textContent(),/12025550126/);
  assert.equal((await sends()).length,3);
  await leave();await p.evaluate(()=>chatFeeds.setUnified(true));
  // Switching before the first SMS carries the visible WhatsApp text.
  // Once sent, the original draft must not reappear on the old route.
  await open('Brook');await draft.fill('send only once');
  await tap('.feedRoute');await tap('[data-route=sms]');
  await q('.feedSendHint').waitFor();
  assert.equal(await draft.inputValue(),'send only once');
  await tap('#send');
  await q('#history [data-feed=sms] .waReceipt[data-status="2"]').waitFor();
  assert.equal((await sends()).at(-1).phone,'+12025550128');
  await leave();await open('Brook');
  await q('#history .caption').first().waitFor();
  assert.equal(await draft.inputValue(),'','A sent SMS must not reappear as a WhatsApp draft');
  await leave();
  // The temporary target can acquire a real thread after Back. A delayed
  // acknowledgement may retire only the submitted revision for its number.
  await open('Forest');await tap('.feedRoute');await tap('[data-route=sms]');
  await q('.feedSendHint').waitFor();
  await draft.fill('first in Forest');
  await p.evaluate(()=>{window.releaseSend=null;window.stallSend=true});
  await tap('#send');await p.waitForFunction(()=>!!window.releaseSend);
  await draft.fill('unsent follow-up');await leave();
  await p.evaluate(()=>{
   const at=Date.now(),text='first in Forest';
   window.smsChats.unshift({jid:'10@sms',phone:'+12025550129',text,mine:true,at,canSend:true});
   window.forestHistory=[{id:'sms:3',text,at,mine:true}];
   return smsChanged(true,true)
  });
  await p.evaluate(()=>releaseSend());
  await open('Forest');
  await q('#history [data-feed=sms] .caption').filter({hasText:'first in Forest'}).waitFor();
  assert(await q('.feedSendHint').isVisible(),'The chosen SMS route must survive the first real thread');
  assert.match(await q('.feedSendHint').textContent(),/12025550129/);
  assert.equal(await draft.inputValue(),'unsent follow-up','A late SMS thread must inherit the newer draft after Back');
  assert.equal(await q('#history [data-feed=sms]').count(),1);
  assert.equal((await sends()).length,5);
  await p.evaluate(()=>smsChanged(false,false));
  await q('#chatRows .contact').first().waitFor();
  // Start with an entirely empty SMS inbox and a linked WhatsApp account.
  await p.reload();
  await p.evaluate(()=>{document.getElementById('stage').dir='rtl';waChat.start()});
  await q('#chatRows .contact').filter({hasText:'WA row'}).waitFor();
  await tap('#sourceStrip [data-inbox-source=sms]');await tap('#compose');
  const search=q('#searchBox'),pick='[data-sms-contact]',manual='[data-sms-number]';
  await q(pick).waitFor();
  assert.equal(await q('#chatRows [data-contact]').count(),0);
  for(const value of ['+120','+0123456789','1234567890123456','2025550130x9','*1234567#','2025550130,2025550131']){
   await search.fill(value);await search.press('Enter');
   assert.equal(await q(manual).count(),0)
  }
  assert(!await p.evaluate(()=>requests.some(r=>['selectNumber','pickContact','sendNumber'].includes(r.op))));
  // An abandoned lookup may not open the room after leaving and returning.
  await p.evaluate(()=>window.holdNumber=true);
  await search.fill('+1 (202) 555-0131');await tap(manual);
  await p.waitForFunction(()=>!!window.finishNumber);
  await tap('#exitChat');await tap('#compose');
  await search.fill('+1 (202) 555-0131');
  await p.evaluate(()=>finishNumber());
  await q(manual).waitFor();
  assert(await q('.feedSendHint').isHidden());
  await p.evaluate(()=>window.simError=true);
  await search.fill('202-555-0130');await tap(manual);
  assert.equal(await search.inputValue(),'202-555-0130');
  assert.deepEqual(await sends(),[]);
  await p.evaluate(()=>window.simError=false);
  await search.press('Enter');
  await q('.feedSendHint').waitFor();
  assert.match(await q('.feedSendHint').textContent(),/12025550130/);
  assert.deepEqual(await sends(),[]);
  await draft.fill('local');await tap('#send');
  await q('#history [data-feed=sms] .waReceipt[data-status="2"]').waitFor();
  assert.deepEqual(await sends(),[{op:'sendNumber',phone:'+12025550130',ticket:'single-route',text:'local'}]);
  await leave();await tap('#compose');
  await search.fill('\u200e+1 (202) 555-0132\u200f');
  assert.equal(await q(manual+' small').innerText(),'+12025550132');
  await tap(manual);await q('.feedSendHint').waitFor();
  assert.match(await q('.feedSendHint').textContent(),/12025550132/);
  await draft.fill('international');await tap('#send');
  await q('#history [data-feed=sms] .waReceipt[data-status="2"]').waitFor();
  assert.equal((await sends()).at(-1).phone,'+12025550132');
  await leave();
  await p.evaluate(()=>{document.getElementById('stage').dir='ltr';window.cancelPick=true});
  await tap('#compose');await search.fill('Phone contact');
  await tap(pick);assert.equal(await search.inputValue(),'Phone contact');
  await p.evaluate(()=>window.cancelPick=false);
  await tap(pick);await q('.feedSendHint').waitFor();
  assert.match(await q('#who').textContent(),/Phone contact/);
  assert.equal((await sends()).length,2);
  await draft.fill('selected');await tap('#send');
  await q('#history [data-feed=sms] .waReceipt[data-status="2"]').waitFor();
  assert.deepEqual((await sends()).at(-1),{op:'sendNumber',phone:'+12025550127',ticket:'picked',text:'selected'});
  await leave();
  await p.evaluate(()=>{
   const contact={name:'Phone contact',phones:[{number:'+12025550126',primary:true},{number:'+12025550127'}]};
   window.smsChats=contact.phones.map(({number},i)=>({jid:(10+i)+'@sms',name:contact.name,phone:number,
    contact,at:Date.now(),text:'selected',canSend:true}));
   window.smsChats.unshift({...smsChats[1],jid:'12@sms',at:Date.now()-60000,text:'older history'});
   return smsChanged(true,true)
  });
  await tap('#compose');
  assert.equal(await q('#chatRows [data-contact]').count(),2,'Two numbers on one card, with one recipient for both histories of the second line');
  await search.fill('+1 (202) 555-0127');
  assert.equal(await q(manual).count(),0);
  assert.equal(await q('#chatRows [data-contact]').count(),1);
  await search.press('Enter');await q('.feedSendHint').waitFor();
  await draft.fill('existing');await tap('#send');
  assert.deepEqual((await sends()).at(-1),{op:'send',phone:'+12025550127',jid:'11@sms',text:'existing'});
  assert.equal(await p.evaluate(()=>window.waAction),undefined);
  await leave();await p.evaluate(()=>smsChanged(false,false));await tap('#compose');
  assert.equal(await q(pick+','+manual).count(),0);
  await q('#chatRows .empty button').filter({hasText:'SMS settings'}).tap();
  assert.equal(await p.evaluate(()=>requests.at(-1).op),'settings');
  assert.equal((await sends()).length,4);
  console.log('New SMS from empty inbox, typed international and SIM-local numbers, cancelled and selected contacts, stale responses and exact thread reuse passed');
  assert.deepEqual(errors,[]);
  console.log('SMS contact choice, first Send, draft transfer, delayed thread after Back, echo before acknowledgment, refresh burst and exact thread reply passed')
 }finally{await p.close()}
}
module.exports=checkSms;
if(require.main===module)(async()=>{const b=await chromium.launch({channel:'chrome'});try{await checkSms(b)}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
