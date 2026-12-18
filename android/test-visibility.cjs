// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-visibility-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(5200);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   window.requests=[];window.revision=1;window.blocked=new Set();
   const at=Date.now(),chat={jid:'test@example',name:'Fixture',at};
   function message(n){
    const id='m'+n,time=at-(200-n)*1000;
    if(blocked.has(id))return {id,kind:'deleted',text:'Message deleted',at:time};
    const m={id,kind:'text',text:'Test '+n,at:time};
    if(n===22)return {...m,kind:'photo',caption:'old photo',width:300,height:200};
    if(n===3)m.text='tall message '.repeat(30);
    if(n===36&&!blocked.has('original')){m.replyId='original';m.reply='quoted old text'}
    return m
   }
   function batch(end){return Array.from({length:80},(_,i)=>message(end-i))}
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:revision,privacyRev:window.privacy||0};break;
     case 'list':v.chats=[chat];break;
     case 'thread':
      if(r.checkIDs)v.blocked=r.checkIDs.filter(i=>blocked.has(i)).map(id=>({id,kind:'deleted',text:'Message deleted'}));
      else{v.messages=batch(r.before?80:160);v.more=!r.before}
      break;
     case 'findPosts':v.matches=[{...message(35),jid:chat.jid,name:chat.name}];break;
     case 'around':v.messages=batch(80);v.historical=true;break;
     case 'preview':v.status='missing';break;
     case 'media':v={mime:'image/png',bytes:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='};break
    }
    if(r.op==='thread'&&r.before){window.finishPage=()=>waReply(id,JSON.stringify(v));return}
    setTimeout(()=>waReply(id,JSON.stringify(v)),8)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const row=n=>p.locator('#history [data-wa-id=m'+n+']');
  const select=n=>row(n).locator('.bubble').dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  const revoke=(...ids)=>p.evaluate(ids=>{
   for(const id of ids)blocked.add(typeof id==='number'?'m'+id:id);
   window.privacy=(window.privacy||0)+1;window.revision++;document.dispatchEvent(new Event('visibilitychange'))
  },ids);
  const text='  unsent\nטיוטה  ';
  await p.locator('#chatRows .contact').first().tap();
  const load=p.locator('#history .waLoad');
  await load.scrollIntoViewIfNeeded();
  await p.waitForFunction(()=>!!window.finishPage);
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  assert.equal(await p.locator('#waScrollDate').isVisible(),false,'date yields to the local history control');
  assert(await load.isDisabled(),'automatic local read cannot overlap a tap');
  await p.evaluate(()=>window.finishPage());
  await row(3).waitFor();
  assert.equal(await p.evaluate(()=>requests.filter(r=>r.op==='thread'&&r.before).length),1);
  assert.equal(await p.evaluate(()=>requests.filter(r=>r.op==='earlier').length),0);
  await p.locator('#draft').fill(text);
  // Finish the initial font swap, multiline draft measurement and room
  // transition before positioning the reader. No waiting after redaction.
  await row(35).evaluate(async el=>{
   const room=el.closest('#room');
   await document.fonts.ready;
   await Promise.allSettled(room.getAnimations().map(a=>a.finished));
   await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   el.scrollIntoView({block:'center',behavior:'instant'});
  });
  const top=()=>row(35).evaluate(el=>el.getBoundingClientRect().top-el.closest('#history').getBoundingClientRect().top);
  const before=await top();
  await row(36).locator('.waQuote').waitFor();
  await select(35);await row(37).locator('.bubble').tap();
  await p.locator('#pickBar [data-act=forward]').click();
  await p.locator('#chatActions .selPerson').first().click();
  await p.locator('#chatActions [data-act=submit]').waitFor();
  const selectedTop=await top();
  await revoke(3,37,'original');
  await row(3).getByText('Message deleted').waitFor();
  await p.locator('#chatActions').waitFor({state:'hidden'});
  assert.equal(await row(36).locator('.waQuote').count(),0);
  assert.equal(await p.locator('#draft').inputValue(),text);
  const after=await top();
  const offsets=JSON.stringify({before,selectedTop,after});
  assert(Math.abs(selectedTop-before)<2,'selecting messages moved the reader '+offsets);
  assert(Math.abs(after-before)<2,'anchor must survive a tall message disappearing above it '+offsets);
  assert.equal(await row(160).count(),1,'latest window retained');
  assert.equal(await row(1).count(),1,'older pages retained');
  await select(34);await p.locator('#pickBar').waitFor();
  await revoke(34);await p.locator('#pickBar').waitFor({state:'hidden'});
  await p.locator('#roomMore').click();
  await p.locator('#menu').getByText('חיפוש בשיחה',{exact:true}).click();
  await p.locator('.waFound').first().click();
  await p.locator('.waLatest').waitFor();
  await row(22).locator('.waPreview').click();
  await p.locator('#picture').waitFor();
  const historic=await p.evaluate(()=>requests.filter(r=>r.op==='thread'&&!r.checkIDs).length);
  await revoke(22);
  await p.locator('#picture').waitFor({state:'hidden'});
  await row(22).getByText('Message deleted').waitFor();
  assert.equal(await row(22).locator('.waPreview').count(),0);
  assert.equal(await p.locator('#draft').inputValue(),text);
  assert.equal(await row(160).count(),0);
  assert.equal(await p.evaluate(()=>requests.filter(r=>r.op==='thread'&&!r.checkIDs).length),historic);
  assert(await p.evaluate(()=>requests.filter(r=>r.checkIDs).every(r=>!r.flag&&r.checkIDs.length<=128)));
  assert.equal(await p.evaluate(()=>requests.some(r=>['send','forwardMedia','revoke','sendReadReceipt'].includes(r.op))),false);
  assert.deepEqual(errors,[]);
  console.log('Loaded older pages, historical gallery, quote, selection, draft and anchor privacy updates passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
