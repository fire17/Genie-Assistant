// Real shared renderer, synthetic provider data. No login, phone or network.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const html=require('../src/chat/build.cjs')();
async function check(browser){
 const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 try{
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(3800);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({body:html,contentType:'text/html'}):r.abort());
  await p.addInitScript(()=>{
   const sources=['telegram','sms','gmail','messenger','instagram'];
   localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:Object.fromEntries(sources.map(id=>[id,true]))}));
   window.hold=false;window.pending=[];window.receipts=0;
   window.session='fixture';
   const at=Date.now()-36000;
   window.GenieWhatsApp={request(id,raw){
    const {op}=JSON.parse(raw);
    const result=op==='state'?{linked:true,phase:'online',account:'a'.repeat(64),rev:1}:{chats:[]};
    queueMicrotask(()=>waReply(id,JSON.stringify(result)))
   }};
   async function fixture(feed,op){
    const account=feed==='telegram'?window.session:(feed==='messenger'?'b':'c').repeat(32);
    if(op==='state')return {enabled:true,phase:'ready',saved:true,telegramMedia:feed==='telegram',account};
    if(op==='list')return {chats:[{jid:feed==='telegram'?'tg.'+account+'.9':'shared',name:'Room '+feed,
     address:'Test',phone:'+15550100001',at,text:'Summary',canSend:true,unread:hold?1:0}]};
    if(op==='read'){receipts++;return {read:true}}
    if(op!=='thread')return {};
    if(hold)return new Promise(resolve=>pending.push(resolve));
    return {messages:[{id:'1',at,text:feed+' earlier'},{id:'2',at:at+1,text:feed+' latest'}],cacheable:true}
   }
   window.genieProviders=Object.fromEntries(['telegram','gmail'].map(id=>[id,{paired:()=>true,request:op=>fixture(id,op)}]));
   window.GenieSms={request(id,s){fixture('sms',JSON.parse(s).op).then(v=>smsReply(id,JSON.stringify(v)))}};
   window.GenieMeta={request(id,s){const q=JSON.parse(s);fixture(q.provider,q.op).then(v=>metaReply(id,JSON.stringify(v)))}}
  });
  await p.goto('https://example.invalid/');
  await p.evaluate(()=>{document.getElementById('stage').dir='ltr';waChat.start()});
  const open=id=>p.locator('#chatRows .contact').filter({hasText:'Room '+id}).tap();
  const back=()=>p.locator('#leaveRoom').tap();
  const rows=p.locator('#history .post[data-feed] .caption');
  for(const id of ['telegram','sms','gmail','messenger','instagram']){
   await open(id);await rows.last().waitFor();
   assert.deepEqual(await rows.allTextContents(),[id+' earlier',id+' latest']);
   await back();
   await p.evaluate(async id=>{hold=true;await chatFeeds.changed(id)},id);
   const before=await p.evaluate(()=>receipts);
   await open(id);await p.waitForFunction(()=>pending.length===1);
   assert.deepEqual(await rows.allTextContents(),[id+' earlier',id+' latest'],id+' must paint on entry');
   assert.equal(await p.locator('#history .tgLoading').count(),0);
   assert.equal(await p.evaluate(()=>receipts),before,id+' must wait for the live page before marking read');
   await p.evaluate(()=>{hold=false;pending.shift()({messages:[{id:'2',at:Date.now(),text:'Edited'}]})});
   await rows.filter({hasText:'Edited'}).waitFor();
   assert.deepEqual(await rows.allTextContents(),['Edited']);
   await back()
  }
  await p.evaluate(()=>{hold=true});
  await open('telegram');
  await p.waitForFunction(()=>pending.length===1);
  await p.evaluate(()=>pending.shift()({error:'connection'}));
  await p.locator('#history .feedEarlier').waitFor();
  assert.deepEqual(await rows.allTextContents(),['Edited'],'Offline refresh cannot blank a saved conversation');
  await back();
  await p.evaluate(()=>chatFeeds.invalidateTelegram('fixture',9,[2]));
  await open('telegram');await p.waitForFunction(()=>pending.length===1);
  assert.equal(await rows.count(),0,'Do not flash a deleted message on entry');
  await back();
  await p.evaluate(async()=>{session='another';await chatFeeds.changed('telegram')});
  await open('telegram');await p.waitForFunction(()=>pending.length===2);
  await p.evaluate(()=>pending.shift()({cacheable:true,messages:[{id:'1',at:1,text:'Late answer'}]}));
  assert.equal(await rows.count(),0,'An old response belongs to its original account');
  await p.evaluate(()=>pending.shift()({cacheable:false,messages:[{id:'1',at:1,text:'Temporary'}]}));
  await rows.first().waitFor();await back();await open('telegram');
  await p.waitForFunction(()=>pending.length===1);
  assert.equal(await rows.count(),0,'Protected or expiring pages stay in the open view');
  await p.evaluate(()=>{
   window.longRows=Array.from({length:36},(_,i)=>({id:String(i+1),at:Date.now()-36000+i,text:'Line '+(i+1)}));
   pending.shift()({cacheable:true,messages:longRows})
  });
  await rows.last().waitFor();await back();await open('telegram');
  await p.waitForFunction(()=>pending.length===1);
  const beforeScroll=await p.evaluate(()=>{
   const box=document.querySelector('#history'),el=box.querySelectorAll('.post[data-feed]')[9];
   box.scrollTop+=(el.getBoundingClientRect().top-box.getBoundingClientRect().top)*box.clientHeight/box.getBoundingClientRect().height+6;
   window.previousRow=box.querySelectorAll('.post[data-feed]')[12];
   return el.getBoundingClientRect().top
  });
  await p.evaluate(()=>{
   longRows[0].text='Tall '.repeat(65);longRows[9].text='Edited in place';
   pending.shift()({cacheable:true,messages:longRows})
  });
  await rows.filter({hasText:'Edited in place'}).waitFor();
  const top=await p.evaluate(()=>document.querySelectorAll('#history .post[data-feed]')[9].getBoundingClientRect().top);
  assert.ok(Math.abs(top-beforeScroll)<2,'Scroll anchor '+beforeScroll+' -> '+top);
  assert.ok(await p.evaluate(()=>previousRow.isConnected),'Unchanged rows keep their DOM nodes');
  await back();
  await p.evaluate(()=>{chatFeeds.invalidateTelegram('another',9,[10]);geniePrivacy.controls()[0].click()});
  await open('telegram');await p.waitForFunction(()=>pending.length===1);
  await p.evaluate(()=>pending.shift()({cacheable:true,messages:[{id:'37',at:Date.now(),text:'Private visit'}]}));
  await rows.filter({hasText:'Private visit'}).waitFor();
  await back();await p.evaluate(()=>geniePrivacy.controls()[0].click());
  await open('telegram');await p.waitForFunction(()=>pending.length===1);
  await p.locator('#history .tgLoading').waitFor();
  assert.equal(await rows.count(),0,'A private visit must not populate history');
  assert.deepEqual(errors,[]);
  console.log('Instant feed reopen, delayed reconciliation, scroll, deletion, scope, private visits, protected content and offline fallback passed')
 }finally{await p.context().close()}
}
module.exports=check;
if(require.main===module)(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{await check(browser)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
