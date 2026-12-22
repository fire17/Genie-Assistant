// Control the time of each provider acknowledgement independently of the UI.
// Synthetic messages only, no network, Android credentials or actual sends.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const html=require('../src/chat/build.cjs')();
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const p=await browser.newPage({viewport:{width:390,height:875},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.stack));p.setDefaultTimeout(4600);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await p.addInitScript(()=>{
   const jid='15550100001@s.whatsapp.net',at=Date.now()-10000;
   window.rev=1;window.sent=[];window.historyRows=[{id:'in',at,kind:'text',text:'Earlier'}];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);
    const reply=v=>waReply(id,JSON.stringify(v));
    if(r.op==='send'){
     const entry={...r,finish:reply};sent.push(entry);
     if(r.text==='Fast')reply({id:'fast',cached:true,at:Date.now()});
     return
    }
    const v={state:{linked:true,phase:'online',rev,account:'a'.repeat(64)},
     list:{chats:[{jid,name:'River',at,text:'Earlier'},{jid:'15550100002@s.whatsapp.net',name:'Elsewhere',at}]},
     thread:{messages:r.jid===jid?historyRows:[]},saveDraft:{ok:true},readThrough:{ok:true,unread:0}}[r.op]||{};
    queueMicrotask(()=>reply(v))
   }}
  });
  await p.goto('https://example.invalid/');
  await p.evaluate(()=>{document.querySelector('#stage').dir='ltr';waChat.start()});
  const open=name=>p.locator('#chatRows .contact').filter({hasText:name}).tap();
  const editor=p.locator('#draft'),tap=key=>p.locator(key).tap();
  const row=text=>p.locator('#history .post.mine').filter({hasText:text});
  const mark=el=>el.locator('.stamp .waReceipt');
  const status=async(text,n)=>assert.equal(await mark(row(text)).getAttribute('data-status'),String(n));
  const finish=(i,id,error)=>p.evaluate(({i,id,error})=>sent[i].finish(error?{error}:{id,cached:true,at:Date.now()}),{i,id,error});
  const send=async text=>{await editor.fill(text);await tap('#send')};
  await open('River');
  const face=el=>el.evaluate(e=>{
   const c=getComputedStyle(e);
   return [c.fontFamily,c.fontSize,c.fontWeight,c.letterSpacing]
  });
  const caption=p.locator('#history .post .caption').first();
  await caption.waitFor();
  assert.deepEqual(await face(editor),await face(caption),'Type with the same face, size and tracking as sent text');
  await send('Slow');await status('Slow',1);
  assert.equal(await editor.inputValue(),'');
  assert(await editor.evaluate(e=>e===document.activeElement));
  const original=await row('Slow').elementHandle();
  const size=()=>original.evaluate(el=>[el.offsetWidth,el.offsetHeight]);
  const pendingSize=await size();
  assert(await original.evaluate(el=>el.inert&&!el.dataset.waId));
  await p.keyboard.insertText('Next');await tap('#send');await status('Next',1);
  await p.keyboard.insertText('טיוטה 123');
  await editor.evaluate(el=>el.setSelectionRange(1,4));
  await finish(1,'second');await status('Next',2);await status('Slow',1);
  await finish(0,'first');await status('Slow',2);
  assert.deepEqual(await editor.evaluate(el=>[el.value,el===document.activeElement,el.selectionStart,el.selectionEnd]),['טיוטה 123',true,1,4]);
  assert.deepEqual(await size(),pendingSize);
  assert(await original.evaluate(el=>el.isConnected&&!el.inert&&el.dataset.waId==='first'));
  assert.deepEqual(await p.locator('#history .post.mine .caption').allTextContents(),['Slow','Next']);
  await send('Fast');await status('Fast',2);
  await p.evaluate(()=>{document.querySelector('#stage').dir='rtl'});
  await p.emulateMedia({reducedMotion:'reduce'});
  await send('כשל');await status('כשל',1);
  assert(!await row('כשל').evaluate(el=>el.classList.contains('sendPop')));
  await editor.fill('Keep this');await finish(3,null,'offline');
  await status('כשל',0);assert.equal(await editor.inputValue(),'Keep this');
  await send('Echo');
  // A real sync can win the race to display a receipt. The ack must
  // retain the provider's stronger read status and retire the local clock.
  await p.evaluate(()=>{
   historyRows.unshift({id:'canonical',at:Date.now(),mine:true,text:'Echo',kind:'text',receipt:{status:4}});
   rev++;document.dispatchEvent(new Event('visibilitychange'))
  });
  await p.locator('[data-wa-id=canonical]').waitFor();
  assert.equal(await row('Echo').count(),1);await status('Echo',4);
  await finish(4,'canonical');
  assert.equal(await row('Echo').count(),1);await status('Echo',4);
  await send('Private');await tap('#leaveRoom');await open('Elsewhere');
  assert.equal(await row('Private').count(),0);
  await tap('#leaveRoom');await open('River');await status('Private',1);
  await finish(5,null,'uncertain');await status('Private',0);
  assert.equal(await editor.inputValue(),'Private');
  assert.equal(await mark(row('Private')).getAttribute('data-outgoing-state'),'uncertain');
  assert.equal(await p.evaluate(()=>sent.length),6);
  assert.deepEqual(errors,[]);
  console.log('Immediate sends, burst, reverse acknowledgements, drafts, reduced motion, receipt race and room isolation passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
