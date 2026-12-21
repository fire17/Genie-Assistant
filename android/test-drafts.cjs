// The fixture is the only bridge. No real group, participants or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-groups-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(4100);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const alice={jid:'111@s.whatsapp.net',name:'אלה'},ben={jid:'222@lid',name:'בן'},
    team={jid:'100@g.us',group:true,name:'הטיול שלנו',at:Date.now()};
   window.requests=[];window.approve=false;
   const recovery=location.search==='?recovery',ranking=location.search==='?ranking';
   const at=Date.now()-100000;
   const ranked=[{...team,pinned:true,pinRank:2,at:at-1},{...alice,at:at+50000},{...ben,at}];
   if(recovery){window.account='a'.repeat(64);window.polls=0;window.writes=[]}
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    if(ranking&&r.op==='list')return queueMicrotask(()=>waReply(id,JSON.stringify({chats:ranked})));
    if(ranking&&r.op==='thread'){
     const row=ranked.find(x=>x.jid===r.jid);
     return queueMicrotask(()=>waReply(id,JSON.stringify({messages:[{at:row.at,id:'sample',text:'Sample',kind:'text'}]})))
    }
    if(recovery&&r.op==='state'){
     const state={phase:'online',linked:true,rev:1,account};
     const reply=()=>{waReply(id,JSON.stringify(state));window.polls++};
     if(window.holdPoll){delete window.holdPoll;window.releasePoll=reply}
     else queueMicrotask(reply);
     return
    }
    if(recovery&&r.op==='saveDraft'){
     writes.push([r.jid,r.text,document.hidden]);
     const cancelled=document.hidden||window.failRetry;
     queueMicrotask(()=>waReply(id,JSON.stringify(cancelled?{error:'cancelled'}:{ok:true})));
     return
    }
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=r.text?[]:[{...alice,at:Date.now()},{...ben,at:Date.now()-1000}];break;
     case 'thread':v.messages=[];v.draft=r.jid===alice.jid?'restored text':'other draft';break;
     case 'send':
      window.completeSend=ok=>{delete window.completeSend;waReply(id,JSON.stringify(ok?{cached:true,id:'sent-'+id,at:Date.now()}:{error:'cancelled'}))};
      return;
     case 'saveDraft':setTimeout(()=>waReply(id,JSON.stringify({ok:true})),450);return;
     case 'sendContact':v=window.approve?{cached:true,id:'card',at:Date.now()}:{error:'cancelled'};break;
     case 'addressBook':if(window.cards){
      v={contacts:[{jid:'15550100123@s.whatsapp.net',name:'Sam'},ben,team,{name:'אור',jid:'15550100124@s.whatsapp.net'},{jid:'15550100125@s.whatsapp.net',name:'self'}],self:'15550100125@s.whatsapp.net'};break
     }
     v={contacts:[alice,{name:'חדש',jid:'15550100123@s.whatsapp.net'}],self:'123@s.whatsapp.net'};break;
     case 'startContact':v={jid:r.jid||'15550100124@s.whatsapp.net',name:r.phone||'חדש'};break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),15)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.locator('#chatRows .contact').filter({hasText:'אלה'}).tap();
  await p.locator('#draft').waitFor();
  assert.equal(await p.locator('#draft').inputValue(),'restored text');
  await p.locator('#draft').fill('edited');
  await p.waitForFunction(()=>requests.some(r=>r.op==='saveDraft'));
  await p.locator('#draft').fill('revised again');
  await p.locator('#draft').fill('');
  await p.locator('#leaveRoom').tap();
  await p.waitForFunction(()=>requests.some(r=>r.op==='saveDraft'&&r.text===''));
  await p.locator('#chatRows .contact').filter({hasText:'אלה'}).tap();
  await p.locator('#draft').waitFor();
  assert.equal(await p.locator('#draft').inputValue(),'');
  const writes=await p.evaluate(()=>requests.filter(r=>r.op==='saveDraft').map(r=>[r.jid,r.text]));
  assert.deepEqual(writes,[['111@s.whatsapp.net','edited'],['111@s.whatsapp.net','']]);
  const editor=p.locator('#draft'), original='  hello! 🔆\nשלום  ';
  const submit=async()=>{
   await p.locator('#send').tap();
   await p.waitForFunction(()=>!!window.completeSend);
   assert.equal(await p.evaluate(()=>requests.filter(r=>r.op==='send').at(-1).text),original.trim())
  };
  const leave=()=>p.locator('#leaveRoom').tap();
  const open=async name=>{await p.locator('#chatRows .contact').filter({hasText:name}).tap();await editor.waitFor()};
  const complete=ok=>p.evaluate(ok=>window.completeSend(ok),ok);
  await editor.fill(original);await submit();await complete(false);
  assert.equal(await editor.inputValue(),original);
  assert(await editor.evaluate(el=>el===document.activeElement),'failed send dropped the editor');
  await leave();await open('אלה');assert.equal(await editor.inputValue(),original);
  // The same string typed afresh after submission is a new revision.
  await submit();await editor.fill('temporary revision');await editor.fill(original);
  await complete(true);
  assert.equal(await editor.inputValue(),original);
  // A delayed confirmation clears the origin only, even if its write was
  // still queued and a different conversation is now active.
  await submit();await leave();await open('בן');await editor.fill('  other changes  ');
  await complete(true);
  assert.equal(await editor.inputValue(),'  other changes  ');
  assert(await editor.evaluate(el=>el===document.activeElement),'late receipt changed the active editor');
  await p.waitForFunction(()=>requests.filter(r=>r.op==='saveDraft'&&r.jid==='111@s.whatsapp.net').at(-1)?.text==='');
  await leave();await open('אלה');assert.equal(await editor.inputValue(),'');
  await leave();await open('בן');assert.equal(await editor.inputValue(),'  other changes  ');
  const byChat=await p.evaluate(()=>requests.filter(r=>r.op==='saveDraft'&&r.jid==='111@s.whatsapp.net').map(r=>r.text));
  assert.deepEqual(byChat.slice(-2),[original,'']);
  // A real keyboard inserts into the currently focused target. Filling
  // the textarea here would silently refocus it and hide the regression.
  await editor.fill(original);
  for(const next of ['second message','גם בעברית']){
   await p.locator('#send').tap();
   await p.waitForFunction(()=>!!window.completeSend);
   await complete(true);
   await p.waitForFunction(()=>!document.querySelector('#draft').value);
   await p.keyboard.insertText(next);
   assert.equal(await editor.inputValue(),next,'tap Send must leave typing ready for the next draft')
  }
  // Measure real wrapping and undo in the packaged textarea. No keypress
  // should write its height or move the reader through an older conversation.
  const sizing=await p.evaluate(async()=>{
   const field=document.getElementById('draft'),log=document.getElementById('history');
   const frame=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   const pad=document.createElement('div');pad.style.height='2200px';log.append(pad);
   log.scrollTop=log.scrollHeight;await frame();
   const events=new MutationObserver(()=>{});events.observe(field,{attributes:true,attributeFilter:['style']});
   function edit(text,type='insertText'){
    field.value=text;field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:type}))
   }
   for(const text of ['a','ab','abc','abc ד'])edit(text);
   const writes=events.takeRecords().length;events.disconnect();
   await frame();const single=field.clientHeight;
   edit('word '.repeat(90));await frame();
   const max=field.clientHeight,gap=log.scrollHeight-log.scrollTop-log.clientHeight;
   log.scrollTop=125;await frame();
   edit('one\nשתיים','historyUndo');await frame();
   const two=field.clientHeight;
   edit('x','deleteContentBackward');await frame();
   const shrunk=field.clientHeight,reading=log.scrollTop;
   deviceInsets(390,900,32,24,95,0,0,-1,true);
   edit('a\nb\nc');await frame();const held=field.clientHeight;
   deviceInsets(390,900,32,24,305);await frame();
   return {writes,single,max,two,shrunk,gap,reading,held,settled:field.clientHeight}
  });
  assert.deepEqual(sizing,{writes:0,single:23,max:115,two:46,shrunk:23,gap:0,reading:125,held:23,settled:69});
  await draftPosition(p);
  await recoverOnResume(p);
  assert.deepEqual(errors,[]);
  console.log('Draft recovery, ordered persistence, cancellation, edits and delayed confirmation across chats passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})

async function recoverOnResume(p){
 await p.goto('https://appassets.androidplatform.net/index.html?recovery');
 await p.evaluate(()=>deviceInsets(390,900,32,24,0));
 await p.locator('#chatRows .contact').filter({hasText:'אלה'}).tap();
 await p.locator('#draft').waitFor();
 const jid='111@s.whatsapp.net';
 await p.evaluate(()=>{
  window.input=text=>{
   const field=document.querySelector('#draft');
   field.value=text;field.dispatchEvent(new InputEvent('input',{bubbles:true}))
  };
  window.visibility=hidden=>{
   Object.defineProperty(document,'hidden',{value:hidden,configurable:true});
   document.dispatchEvent(new Event('visibilitychange'))
  }
 });
 // Hide in the same task as typing so the debounce has not fired.
 const park=text=>p.evaluate(text=>{input(text);visibility(true)},text);
 const resume=async edit=>{
  const before=await p.evaluate(edit=>{
   visibility(false);if(edit!==undefined)input(edit);return polls
  },edit);
  await p.waitForFunction(n=>polls>n,before)
 };
 const take=()=>p.evaluate(()=>writes.splice(0));
 await park('  שלום 🐝  ');await resume();
 assert.deepEqual(await take(),[[jid,'  שלום 🐝  ',true],[jid,'  שלום 🐝  ',false]]);
 await park('old');await resume('new');
 await p.waitForFunction(()=>writes.at(-1)?.[1]==='new');
 assert.deepEqual(await take(),[[jid,'old',true],[jid,'new',false]]);
 await park('cleared');await resume('');
 assert.deepEqual(await take(),[[jid,'cleared',true],[jid,'',false]]);
 // The user submits once. If Android accepts the message while hidden,
 // resume must recover the local deletion and never restore or resend it.
 assert.equal(await p.evaluate(()=>requests.some(r=>r.op==='send')),false);
 await p.evaluate(()=>{input('late receipt');document.querySelector('#sendForm').requestSubmit();visibility(true)});
 await p.evaluate(()=>completeSend(true));
 await resume();
 assert.deepEqual(await take(),[[jid,'late receipt',true],[jid,'',true],[jid,'',false]]);
 assert.equal(await p.locator('#draft').inputValue(),'');
 await p.evaluate(()=>window.failRetry=true);
 await park('cancel twice');await resume();await resume();
 assert.deepEqual(await take(),[[jid,'cancel twice',true],[jid,'cancel twice',false]]);
 // A pre-pause poll arriving after resume is stale. A subsequent poll
 // belonging to a different account must not replay the previous text.
 await p.evaluate(()=>{window.failRetry=false;window.holdPoll=true;visibility(false)});
 await p.waitForFunction(()=>!!window.releasePoll);
 await park('private');
 await p.evaluate(()=>{window.account='b'.repeat(64);visibility(false);releasePoll()});
 await resume();
 assert.deepEqual(await take(),[[jid,'private',true]]);
 assert.deepEqual(await p.evaluate(()=>requests.filter(r=>r.op==='send').map(r=>r.text)),['late receipt'])
}


async function draftPosition(p){
 await p.goto('https://appassets.androidplatform.net/index.html?ranking');
 await p.evaluate(()=>deviceInsets(390,900,32,24,0));
 const rows=p.locator('#chatRows .contact[data-contact^="wa-"]');
 const field=p.locator('#draft'),ben=rows.filter({hasText:'בן'});
 const order=()=>rows.evaluateAll(rows=>rows.map(row=>row.dataset.contact.split('@')[0]));
 await ben.waitFor();
 const original=['wa-100','wa-111','wa-222'],promoted=['wa-100','wa-222','wa-111'];
 assert.deepEqual(await order(),original);
 await ben.tap();await field.fill('temporary');await p.locator('#leaveRoom').tap();
 assert.deepEqual(await order(),promoted);
 assert.match(await ben.textContent(),/temporary/);
 await ben.tap();await field.fill('');await p.locator('#leaveRoom').tap();
 assert.deepEqual(await order(),original);
 await ben.tap();await field.fill('submit');await p.locator('#send').tap();
 await p.waitForFunction(()=>!!window.completeSend);
 await p.evaluate(()=>completeSend(true));
 await p.locator('#leaveRoom').tap();
 assert.deepEqual(await order(),promoted);
 assert.doesNotMatch(await ben.textContent(),/Draft|טיוטה/)
}
