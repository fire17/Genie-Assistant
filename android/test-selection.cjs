// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-actions-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.route('**/genie-audio/'+'A'.repeat(26),r=>r.fulfill({contentType:'video/mp4',body:'clip'}));
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   window.requests=[];const at=Date.now(),first={jid:'test@example',name:'מאיה לוי',unread:152,text:'קבענו לשבע?',at},other={jid:'other@example',name:'יונתן',text:'היי',at:at-60000};
   const rows=[{id:'a',textRev:'a1',text:'קבענו לשבע?',kind:'text',at},{id:'b',textRev:'b1',text:'מה לגבי הערב?',kind:'text',at:at-60000,mine:true},{id:'c',kind:'video',thumbRev:'v1',caption:'ים',text:'ים',at:at-70000,width:600,height:310,seconds:14},{id:'d',text:'Message unavailable',kind:'unavailable',reason:'missing_history',at:at-90000}];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,account:window.fakeAccount||'1'.repeat(64),rev:window.fakeRevision||1};break;
     case 'list':v.chats=[first,other];break;
     case 'thread':
      if(r.checkIDs)v.blocked=window.blockWork?[{id:'c',kind:'once'}]:[];
      else v.messages=rows.map(m=>m.id==='a'&&window.fakeRevision===2?
       {...m,quickReplyRevision:'b'.repeat(64),quickReplies:['Morning','Evening']}:
       m.id==='a'&&window.fakeRevision===4?{...m,star:true}:m);
      break;
     case 'openVisual':v.token='A'.repeat(26);break;
     case 'pollAudio':if(window.restrictAfterDownload)window.blockWork=true;v={status:'ready',size:4,mime:'video/mp4'};break;
     case 'preview':v.status='expired';break;
     case 'forwardMedia':v=r.forwardItems?{error:'uncertain',sent:1,failed:2}:window.confirmMedia?{id:'ok',cached:true}:{error:'cancelled'};break;
     case 'recover':v.requested=true;break;
     case 'send':v={cached:true,id:'new',at:Date.now()};break;
     case 'pin':first.pinned=r.flag;break;
     case 'react':rows[0].ownReaction=r.text;rows[0].reactions=r.text?[{emoji:r.text,count:1}]:[];break;
     case 'revise':rows[1].text=r.text;rows[1].edited=true;break;
     case 'star':rows[0].star=r.flag;break;
     case 'hide':
      if(!r.flag){
       if(window.failUndo){window.failUndo=false;v={error:'network'};break}
       const m=rows.find(m=>m.id===r.id);
       if(r.id==='a')m.text='עדכון בזמן ההסרה';
       if(r.id==='b'){m.text='Message deleted';m.kind='deleted'}
       v={restored:m}
      }
      break;
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  // Loading a whole bundled page on a busy runner is separate from the
  // interaction deadlines. Keep the 3900 ms budget on every gesture.
  await p.goto('https://appassets.androidplatform.net/index.html',{timeout:15000});
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const shot=async name=>{if(process.env.SHOTS){await p.waitForTimeout(250);await p.screenshot({path:path.join(process.env.SHOTS,name+'.png')})}};
  const action=id=>p.locator(':is(#pickBar,#chatActions) [data-act="'+id+'"]:visible');
  const post=id=>p.locator('[data-wa-id="'+id+'"] .bubble');
  const hold=async target=>{await target.dispatchEvent('contextmenu',{bubbles:true,cancelable:true});await action('cancel').waitFor()};
  const calls=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  const contact=p.locator('#chatRows .contact').first();
  await contact.waitFor();await hold(contact);assert(await p.locator('#chatActions').isHidden());await shot('conversation-options');
  await p.locator('#chatRows .contact').last().tap();
  assert.equal(await p.locator('#chatRows .picked').count(),2);
  await p.locator('#chatRows .contact').last().tap();
  assert.equal(await p.locator('#chatRows .picked').count(),1);
  assert.equal((await calls('thread')).length,0);
  await action('pin').click();await p.locator('.selPinMark').waitFor();assert.equal((await calls('pin'))[0].flag,true);
  await contact.click();await post('a').waitFor();await p.waitForTimeout(310);
  // Only an explicit selection goes into the agent draft. The original
  // composer and the WhatsApp upload preview must remain separate.
  await hold(post('a'));await action('more').click();
  assert.equal(await action('work').count(),0);await action('cancel').click();
  await p.evaluate(()=>{
   window.GenieProviders={request(){}};
   window.jobs=[];window.guard=true;
   window.peerBefore=window.agentPeer;
   window.agentPeer={...peerBefore,openWork(job){jobs.push(job);return true},
    async workFile(){return new File(['review'],'result.txt',{type:'text/plain'})},
    closeWork(){return window.guard}}
  });
  await hold(post('d'));await action('more').click();
  assert.equal(await action('work').count(),0);await action('cancel').click();
  await hold(post('a'));await action('more').click();await action('work').click();
  await p.waitForFunction(()=>jobs.length===1);
  assert.deepEqual(await p.evaluate(()=>[jobs[0].text,jobs[0].files.length]),['קבענו לשבע?',0]);
  assert.equal((await calls('openVisual')).length,0);
  await p.evaluate(()=>window.restrictAfterDownload=true);
  await hold(post('c'));await action('more').click();await action('work').click();
  await action('work').waitFor();assert.equal(await p.evaluate(()=>jobs.length),1);
  assert.equal((await calls('closeAudio')).length,1);
  await action('cancel').click();
  await p.evaluate(()=>{window.restrictAfterDownload=window.blockWork=false});
  await p.locator('#draft').fill('unrelated draft');
  await hold(post('a'));await post('c').tap();await action('work').click();
  await p.waitForFunction(()=>jobs.length===2);
  assert.deepEqual(await p.evaluate(async()=>{
   const {text,files}=jobs[1],f=files[0];
   return [text,files.length,f instanceof File,f.name,f.type,await f.text()]
  }),['ים\n\nקבענו לשבע?',1,true,'video-1.mp4','video/mp4','clip']);
  assert.deepEqual((await calls('openVisual')).at(-1),{op:'openVisual',jid:'test@example',id:'c',before:'v1'});
  assert.equal((await calls('closeAudio')).length,2);
  assert.equal(await p.evaluate(async()=>{
   window.guard=false;try{await jobs[1].onResult({});return false}catch{return true}finally{window.guard=true}
  }),true);
  assert(await p.locator('#waUpload').isHidden());
  await p.evaluate(()=>jobs[1].onResult({}));
  await p.locator('#waUpload .selPrimary:enabled').waitFor();
  assert.equal(await p.locator('#waUpload textarea').inputValue(),'');
  assert.equal(await p.locator('#draft').inputValue(),'unrelated draft');
  assert.equal((await calls('send')).length+(await calls('upload')).length+(await calls('uploadPart')).length,0);
  await p.locator('#waUpload .selClose').click();await p.locator('#draft').fill('');
  // A result in flight must never follow the user into another chat.
  await p.evaluate(()=>{
   agentPeer.workFile=()=>new Promise(resolve=>{window.finishReturn=()=>resolve(new File(['x'],'safe.txt',{type:'text/plain'}))});
   window.returnBlocked=jobs[1].onResult({}).then(()=>false,()=>true)
  });
  await p.locator('#leaveRoom').tap();await p.locator('#chatRows .contact').last().tap();
  await post('a').waitFor();
  assert.equal(await p.evaluate(()=>{finishReturn();return returnBlocked}),true);
  assert(await p.locator('#waUpload').isHidden());
  await p.evaluate(()=>{delete window.GenieProviders;window.agentPeer=peerBefore});
  await p.locator('#leaveRoom').tap();await contact.tap();await post('a').waitFor();await p.waitForTimeout(310);
  await post('c').locator('.waRecover').click();await post('d').locator('.waRecover').click();
  assert.deepEqual((await calls('recover')).map(r=>r.id),['c','d']);
  // A captioned video must forward its media, never silently send just text.
  for(const approve of [false,true]){
   await p.evaluate(v=>{window.confirmMedia=v},approve);
   await hold(post('c'));await action('forward').click();
   await p.locator('.selPerson').last().click();
   assert.equal(await p.locator('.selText').innerText(),'ים');
   await action('submit').click();await p.locator('#chatActions').waitFor({state:'hidden'});
   const attempt=(await calls('forwardMedia')).at(-1);
   assert.equal(attempt.jid,'other@example');assert.equal(attempt.before,'test@example');
   assert.equal(attempt.id,'c');assert.equal(attempt.revision,'v1');
   assert(!('phase' in attempt)&&!('text' in attempt));
  }
  assert.equal((await calls('forwardMedia')).length,2);
  assert.equal((await calls('send')).length,0);
  // Select in reverse order. An uncertain second send stops the batch.
  await hold(post('a'));await post('b').tap();await post('c').tap();
  await action('forward').click();await p.locator('.selPerson').last().click();
  await action('submit').click();await action('done').waitFor();
  const attempt=(await calls('forwardMedia')).at(-1);
  assert.deepEqual(attempt.forwardItems,[{id:'c',revision:'v1'},{id:'b',revision:'b1'},{id:'a',revision:'a1'}]);
  assert(!('phase' in attempt)&&!('text' in attempt));
  assert.deepEqual(await p.locator('[data-forward-state]').evaluateAll(xs=>xs.map(x=>x.dataset.forwardState)),['sent','uncertain','skipped']);
  await action('done').click();
  assert.equal((await calls('forwardMedia')).length,3);assert.equal((await calls('send')).length,0);
  await hold(post('a'));assert(await p.locator('#chatActions').isHidden());
  assert.equal(await action('quick').count(),1);assert.equal(await p.locator('.selReact').count(),0);
  await post('b').tap();assert.equal(await p.locator('#pickBar strong').innerText(),'2');await shot('bulk');
  assert(await p.locator('.reactionFloat').isHidden(),'multi-select must dismiss the single-message rail');
  for(const id of ['a','b']){
   assert(await post(id).evaluate(el=>{
    const row=el.closest('.post'),band=getComputedStyle(row,'::before');
    return row.classList.contains('picked')&&el.getAttribute('aria-pressed')==='true'&&
     getComputedStyle(el).outlineStyle==='none'&&getComputedStyle(row,'::after').content==='none'&&
     band.content==='""'&&band.pointerEvents==='none'&&band.boxShadow!=='none'&&
     band.clipPath.startsWith('inset(')&&document.getElementById('history').scrollWidth===document.getElementById('history').clientWidth
   }),'Selection spans the row without a check mark or bubble outline')
  }
  assert.equal(await action('quick').count(),0);
  await p.locator('#pickBar [data-act=forward]').click();await p.locator('.selPerson').last().click();
  assert.equal(await p.locator('.selText').innerText(),'מה לגבי הערב?\nקבענו לשבע?');
  await action('cancel').click();assert.equal((await calls('send')).length,0);
  await hold(post('a'));await shot('message-options');
  await action('reply').click();assert.equal(await p.locator('#quoteBox span').textContent(),'קבענו לשבע?');
  await p.locator('#draft').fill('כן');await p.locator('#send').click();await post('new').waitFor();
  assert.equal((await calls('send'))[0].id,'a');assert.equal(await post('new').locator('.snippet').textContent(),'קבענו לשבע?');
  await hold(post('a'));await action('quick').click();assert.equal(await p.locator('#pickBar .selReact button').count(),7);await p.locator('.selReact button').first().click();
  await post('a').locator('.waReactions').waitFor();assert.equal((await calls('react'))[0].text,'👍');
  const count=(await calls('thread')).length;
  await hold(post('a'));
  await action('reply').focus();
  const original=await post('a').elementHandle();
  await p.evaluate(()=>{window.fakeRevision=2;document.dispatchEvent(new Event('visibilitychange'))});
  await p.waitForFunction(n=>requests.filter(r=>r.op==='thread').length>n,count);
  await post('a').locator('.waQuickReplies').waitFor();
  assert(!await original.evaluate(el=>el.isConnected));await original.dispose();
  await p.waitForFunction(()=>{
   const rail=document.querySelector('.reactionFloat'),row=document.querySelector('.picked .bubble');
   return row&&!rail.hidden&&Math.abs(rail.getBoundingClientRect().bottom-row.getBoundingClientRect().top)<5
  });
  assert.equal(await p.locator('.post.picked .waReactions').count(),1,'keep the checked reaction through sync');
  assert.equal(await p.evaluate(()=>document.activeElement.dataset.act),'reply','keep keyboard focus on Reply through sync');
  await action('cancel').click();
  await hold(post('a'));await action('star').click();await post('a').locator('.messageStar').waitFor();
  await hold(post('b'));await action('more').click();await action('edit').click();await p.locator('.selEdit').fill('קפה בערב?');await action('save').click();
  await p.waitForFunction(()=>document.querySelector('[data-wa-id=b] .caption').textContent==='קפה בערב?');
  await hold(post('a'));await action('forward').click();await p.locator('.selPerson').last().click();await action('cancel').click();
  assert.equal((await calls('send')).length,1);
  await hold(post('a'));await action('delete').click();assert.equal(await action('revoke').count(),0);
  await action('hide').click();await post('a').waitFor({state:'detached'});
  await p.waitForTimeout(620);assert.equal(await post('a').count(),0,'stale sync must not resurrect a hidden row');
  assert.equal((await calls('hide'))[0].id,'a');assert.deepEqual(errors,[]);
  const undo=p.locator('.selUndo [data-act=undoHide]');
  await undo.waitFor();await shot('local-undo');
  await p.locator('#draft').fill('לשמור טיוטה');
  await undo.click();await post('a').waitFor();
  assert.equal(await post('a').locator('.caption').innerText(),'עדכון בזמן ההסרה');
  assert.equal(await p.locator('#draft').inputValue(),'לשמור טיוטה');
  assert.deepEqual(await p.locator('#history .post').evaluateAll(rows=>rows.map(el=>el.dataset.waId)),['d','c','b','a','new']);
  const afterRestore=(await calls('thread')).length;
  await p.evaluate(()=>{window.fakeRevision++;document.dispatchEvent(new Event('visibilitychange'))});
  await p.waitForFunction(n=>requests.filter(r=>r.op==='thread').length>n,afterRestore);
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  assert.deepEqual(await p.locator('#history .post').evaluateAll(rows=>rows.map(el=>el.dataset.waId)),['d','c','b','a','new'],'sync after middle-row undo keeps each message once');
  await hold(post('b'));await post('a').tap();await action('delete').click();await action('confirmHide').click();
  await undo.waitFor();assert.equal(await post('b').count(),0);assert.equal(await post('a').count(),0);
  await p.evaluate(()=>window.failUndo=true);await undo.click();
  await post('b').waitFor();assert.equal(await post('b').locator('.caption').innerText(),'Message deleted');
  await p.getByText('לנסות שוב',{exact:true}).waitFor();await undo.click();
  await post('a').waitFor();await p.waitForTimeout(540);
  assert.equal(await post('b').count(),1);assert.equal(await post('a').count(),1);
  assert.equal((await calls('hide')).filter(r=>!r.flag).length,4);
  assert.equal((await calls('send')).length,1);assert.equal((await calls('revoke')).length,0);
  await hold(post('a'));await action('delete').click();await action('hide').click();await undo.waitFor();
  await p.locator('#leaveRoom').click();await contact.click();await post('b').waitFor();
  assert(await undo.isHidden());assert.equal(await post('a').count(),0);assert.deepEqual(errors,[]);
  // Keep the real Android Back route and hardware keyboard on the same
  // selection. No service receives an action while reviewing or cancelling.
  const jumpBack=()=>p.evaluate(()=>deviceBack());
  const settleDialog=()=>p.locator('#chatActions .selPane').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
  const focused=el=>el.evaluate(e=>document.activeElement===e);
  const query=p.locator('#chatActions .selQuery'),list=p.locator('#chatActions .selList');
  for(const dir of ['ltr','rtl']){
   const label=(he,en)=>dir==='ltr'?en:he;
   await p.evaluate(dir=>localStorage.setItem('genie.ui.direction',JSON.stringify(dir)),dir);
   await p.reload();await p.evaluate(()=>deviceInsets(390,900,32,24,0));
   await contact.waitFor();await p.waitForTimeout(280);await contact.focus();await p.keyboard.press('Shift+F10');
   await action('pin').waitFor();
   assert.equal(await action('pin').getAttribute('aria-label'),label('הצמדה','Pin'));
   assert(await focused(action('cancel')));await jumpBack();assert(await focused(contact));
   await contact.click();await post('a').waitFor();await p.waitForTimeout(310);
   await post('a').focus();await p.keyboard.press('Shift+F10');await action('delete').waitFor();
   assert(await focused(action('cancel')));
   // If Star turns into Unstar, Enter must not undo the other device's change.
   await action('star').focus();
   await p.evaluate(()=>{window.fakeRevision=4;document.dispatchEvent(new Event('visibilitychange'))});
   await post('a').locator('.messageStar').waitFor();
   assert.equal(await action('star').getAttribute('aria-pressed'),'true');
   assert(await focused(action('cancel')));
   assert.equal((await calls('star')).length,0);
   assert.equal(await action('delete').getAttribute('aria-label'),label('מחיקה','Delete'));
   await action('delete').tap();await action('hide').waitFor();
   assert.equal(await action('hide').getAttribute('aria-label'),label('הסרה אצלי בג׳יני','Remove for me in Genie'));
   assert(await focused(action('cancel')));
   assert(await action('cancel').evaluate(el=>el.offsetHeight>=48&&el.offsetWidth>=48));
   await p.keyboard.press('Shift+Tab');assert(await focused(action('return')));
   await p.keyboard.press('Tab');assert(await focused(action('cancel')));
   await p.keyboard.press('Enter');assert(await focused(post('a')));assert.equal((await calls('hide')).length,0);
   await hold(post('a'));await post('b').tap();await action('delete').tap();await action('confirmHide').waitFor();
   await p.keyboard.press('Escape');
   assert.equal(await p.locator('#history .picked').count(),2);
   await p.evaluate(()=>waChat.rows.push(...Array.from({length:40},(_,i)=>({
    id:'to'+i,jid:'to'+i+'@example',wa:true,name:'Example '+i,posts:[]
   }))));
   await action('forward').tap();
   assert.equal(await query.getAttribute('placeholder'),label('חיפוש שיחה','Search chats'));
   await query.fill('Examp');await settleDialog();
   const recipient=p.locator('#chatActions .selPerson').filter({hasText:'Example 23'});
   await recipient.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
   const top=await list.evaluate(el=>el.scrollTop);assert(top>40);
   for(const undo of [()=>action('return').tap(),jumpBack,()=>p.keyboard.press('Escape')]){
    const pos=await recipient.boundingBox();await p.touchscreen.tap(pos.x+pos.width/2,pos.y+pos.height/2);await action('submit').waitFor();assert(await focused(action('cancel')));
    await undo();await query.waitFor();await settleDialog();assert.equal(await query.inputValue(),'Examp');
    assert(await focused(recipient));
    assert(Math.abs(await list.evaluate(el=>el.scrollTop)-top)<2)
   }
   await jumpBack();
   assert.equal(await p.locator('#history .picked').count(),2);
   assert(await focused(action('cancel')));
   await p.keyboard.press('Escape');
   assert.equal(await p.locator('#history .picked').count(),0);
   assert(await p.evaluate(()=>document.activeElement.matches('#history .bubble')));
   assert.equal((await calls('send')).length,0);assert.equal((await calls('forwardMedia')).length,0);
   assert.deepEqual(errors,[])
  }
  console.log('Bilingual selection, safe keyboard focus and scroll-preserving Back passed');
  // Exercise both real UI surfaces together. Only the native endpoints
  // are simulated. A fresh load clears the earlier hidden-message fixture.
  await p.addInitScript(require('./test-phone-providers.cjs').phoneFixture,true);
  await p.evaluate(()=>localStorage.clear());
  await p.reload();
  await p.evaluate(()=>{deviceInsets(390,900,32,24,0);phoneMock.agentTools=true;genieProvidersChanged()});
  await p.locator('#chatRows .contact').filter({hasText:'מאיה לוי'}).first().tap();
  await post('a').waitFor();await p.waitForTimeout(310);
  await p.locator('#draft').fill('Existing draft');
  await hold(post('a'));await post('c').tap();await action('work').tap();
  const provider=p.locator('#providerWork [data-provider=chatgpt]');
  await provider.waitFor();assert.equal(await p.evaluate(()=>phoneMock.staging.length),0);
  await provider.tap();
  await p.locator('#providerSend:enabled').waitFor();
  assert.equal(await p.locator('#providerDraft').inputValue(),'ים\n\nקבענו לשבע?');
  assert.equal(await p.evaluate(()=>phoneMock.writes.filter(m=>m.op==='send').length),0);
  const badge=id=>p.locator('#history [data-wa-id="'+id+'"] > .workBadge');
  const status=(id,state)=>p.locator('#history [data-wa-id="'+id+'"] > .workBadge[data-status="'+state+'"]');
  await status('a','pending').waitFor({state:'attached'});
  await status('c','pending').waitFor({state:'attached'});
  assert.equal(await p.locator('#history .workBadge').count(),2);
  await p.locator('#providerSend').tap();await p.locator('#providerStop:enabled').waitFor();
  await status('a','running').waitFor({state:'attached'});
  const turns=await p.evaluate(()=>phoneMock.writes.filter(m=>m.op==='send'));
  assert.equal(turns.length,1);assert.equal(turns[0].agent,true);
  assert.equal(turns[0].text,'ים\n\nקבענו לשבע?');assert.equal(turns[0].media.length,1);
  await p.evaluate(key=>phoneMock.answer(key,'File ready'),turns[0].room);
  await p.locator('#providerHistory').getByText('File ready').waitFor();
  assert.equal(turns[0].workSources.length,2);
  assert(turns[0].workSources.every(key=>/^[a-f0-9]{64}$/.test(key)));
  await status('c','ready').waitFor({state:'attached'});
  await p.locator('#agentPanel .gcBack').tap();
  await status('a','ready').waitFor();await shot('completed-work');
  assert.equal(await p.locator('#draft').inputValue(),'Existing draft');
  await badge('a').tap();
  await p.locator('#providerHistory').getByText('File ready').waitFor();
  assert.equal(await p.evaluate(()=>phoneMock.writes.filter(m=>m.op==='send').length),1);
  await p.locator('#providerWorkspace').tap();await p.locator('.prReturn').tap();
  await p.locator('#waUpload .selClose').waitFor();
  assert.equal(await p.locator('#waUpload textarea').inputValue(),'');
  await p.locator('#waUpload .selClose').tap();
  assert.equal(await p.locator('#draft').inputValue(),'Existing draft');
  assert.equal((await calls('send')).length+(await calls('upload')).length+(await calls('uploadPart')).length,0);
  const saved=await p.evaluate(()=>phoneMock.snapshot());
  // Simulate app restart. The phone host restores only the accepted link.
  await p.reload();
  await p.evaluate(rows=>{
   deviceInsets(390,900,32,24,0);phoneMock.agentTools=true;phoneMock.restore(rows);genieProvidersChanged()
  },saved);
  await p.locator('#chatRows .contact').filter({hasText:'מאיה לוי'}).first().tap();
  await status('a','ready').waitFor();
  await badge('c').tap();await p.locator('#providerHistory').getByText('File ready').waitFor();
  await p.locator('#agentPanel .gcBack').tap();
  await p.evaluate(()=>{phoneMock.hideLinks=true;genieProvidersChanged()});
  await badge('a').waitFor({state:'detached'});
  assert.equal(await p.locator('#history .workBadge').count(),0);
  assert.deepEqual(errors,[]);await p.close();
  // Local/demo posts retain their position relative to one another and to calls.
  const local=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  local.on('pageerror',e=>errors.push(e.message));local.setDefaultTimeout(3900);
  await local.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:require('../src/chat/build.cjs')()}):r.abort());
  await local.goto('https://fixture.invalid/?messages=maya',{timeout:15000});
  const timeline=local.locator('#history > :is(.post,.callEvent,.day)');
  const messages=local.locator('#history .post .bubble');
  await messages.last().waitFor();await local.waitForTimeout(450);
  const before=await timeline.allTextContents();
  await messages.last().dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  await messages.nth(1).tap();await local.locator('[data-act=delete]').click();
  await local.locator('[data-act=confirmHide]').click();
  await local.locator('[data-act=undoHide]').click();
  assert.deepEqual(await timeline.allTextContents(),before);
  assert.deepEqual(errors,[]);await local.close();
  console.log('Linked chat options, agent drafts and guarded returns, quote, star, reaction, edit, forward cancellation, local hide and undo, expired media and history recovery passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
