// Local, synthetic contacts only. Exercise changing adapter snapshots without
// retaining a second copy of a chat, sending a message or reading history.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const html=require('../src/chat/build.cjs')();
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const page=await browser.newPage({viewport:{width:360,height:790},isMobile:true,hasTouch:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4600);
  await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await page.addInitScript(()=>{
   localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{sms:true}}));
   localStorage.setItem('genie.inbox',JSON.stringify('both'));
   const at=Date.now()-86400000*6;
   const sms=window.contactsFixture=Array.from({length:64},(_,i)=>({
    jid:i+'@sms',phone:'Example '+i,name:'Sample '+i,text:'Alice '+i,at:at-i*1000,canSend:false
   }));
   const peers=window.peersFixture=Array.from({length:32},(_,i)=>({
    agent:true,peer:true,key:'peer'+i,id:'agent-fixture'+i,name:'Sample Agent '+i,feedLabels:'Test',online:false,
    posts:[{id:i+'a',at:at-i*1000,text:'Hello '+i}],unread:0
   }));
   window.unexpected=[];window.snapshot=0;window.account='account-a';
   window.GenieWhatsApp={request(ticket,raw){
    const {op}=JSON.parse(raw);
    if(['send','readThrough','thread'].includes(op))unexpected.push(op);
    queueMicrotask(()=>waReply(ticket,JSON.stringify(op==='state'?{linked:true,phase:'online',rev:1}:{chats:[]})))
   }};
   window.GenieSms={request(ticket,raw){
    const {op}=JSON.parse(raw);
    if(!['prepare','state','list'].includes(op))unexpected.push(op);
    const response=op==='state'?{enabled:true,contacts:true,account}:op==='list'?{chats:sms}:{};
    queueMicrotask(()=>smsReply(ticket,JSON.stringify(response)))
   }};
   window.snapshotRows=()=>[...document.querySelectorAll('#chatRows .contact[data-contact]')].filter(el=>el.chatPerson?.peer||el.chatPerson?.feed);
   window.refreshFixture=async()=>{
    const before=snapshotRows(),start=performance.now();
    snapshot++;
    await chatFeeds.changed('sms');
    const retained=before.filter(el=>el.isConnected);
    return {kept:retained.length,peers:retained.filter(el=>el.chatPerson.peer).length,
      current:snapshotRows().every(el=>!el.chatPerson.peer||el.chatPerson.snapshot===snapshot),ms:+(performance.now()-start).toFixed(2)}
   }
  });
  await page.goto('https://example.invalid/');
  await page.evaluate(()=>{
   agentPeer.contacts=()=>peersFixture.map(item=>({...item,snapshot}));
   agentPeer.open=(ref,match)=>window.opened=[ref.key,ref.snapshot,match?.id];
   waChat.start()
  });
  await page.waitForFunction(()=>snapshotRows().length===96);
  const rows=page.locator('#chatRows .contact[data-contact]');
  for(const dir of ['ltr','rtl']){
   await page.evaluate(dir=>{document.getElementById('stage').dir=dir},dir);
   await page.evaluate(()=>refreshFixture());
   const stats=await page.evaluate(async()=>{
    const result=[];
    for(let i=0;i<5;i++)result.push(await refreshFixture());
    return result
   });
   console.log(dir,'identical mixed inbox snapshots',JSON.stringify(stats));
   assert(stats.every(v=>v.kept===96&&v.current));
   const change=await page.evaluate(async()=>{
    peersFixture[1].online=!peersFixture[1].online;
    contactsFixture[2].text='New '+document.getElementById('stage').dir;
    return refreshFixture()
   });
   assert.equal(change.kept,94);assert.equal(change.peers,31);
   assert.equal(await rows.filter({hasText:'New '+dir}).count(),1);
   assert.equal(await rows.filter({hasText:'Hello 1'}).first().locator('.face.online').count(),dir==='ltr'?1:0);
   // A recording can arrive before its duration. The one changed row
   // must refresh even when its ID, text and timestamp stay the same.
   const voice=rows.filter({has:page.locator('.voicePreview')});
   for(const seconds of [null,0.25,10,3661]){
    const changed=await page.evaluate(async seconds=>{
     Object.assign(peersFixture[3].posts[0],{text:'Voice.webm',voice:true,seconds});
     return refreshFixture()
    },seconds);
    assert.equal(changed.kept,95);
    const expected=dir==='ltr'?'Voice message':'הודעה קולית';
    const duration=({0.25:' (0:01)',10:' (0:10)',3661:' (1:01:01)'})[seconds]||'';
    assert.equal(await voice.locator('.summary small').textContent(),expected+duration)
   }
   const switched=await page.evaluate(async()=>{account+='b';return refreshFixture()});
   assert.equal(switched.kept,32);assert.equal(switched.peers,32)
  }
  const result=await page.evaluate(async()=>{
   const field=document.getElementById('searchBox');
   field.value='Hello 13';field.dispatchEvent(new InputEvent('input',{bubbles:true}));
   await refreshFixture();
   const row=snapshotRows()[0];row.click();
   return {opened,snapshot,unexpected}
  });
  assert.deepEqual(result.opened,['peer13',result.snapshot,'13a']);
  assert.deepEqual(result.unexpected,[]);assert.deepEqual(errors,[])
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
