// Exercise the assembled page with synthetic group and Telegram identities.
// Nothing in this test can reach a device, a provider or a live account.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const markup=require('../src/chat/build.cjs')();
(async()=>{
 const browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
 try{
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.stack));p.setDefaultTimeout(4700);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:markup}):r.abort());
  await p.addInitScript(()=>{
   localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{telegram:true}}));
   const at=Date.now()-60000,account='b'.repeat(64),group='1234@g.us';
   window.eventsSent=[];window.modes=[];window.genieProviders={telegram:{paired:()=>true,async request(op,q){
    if(op==='state')return {enabled:true,telegramMedia:true,account:'sample'};
    if(op==='list')return {chats:[
     {jid:'tg.sample.1',name:'Sample',address:'handle',at,lastInbound:at,text:'Telegram row',canSend:true,unread:1}
    ]};
    if(op==='thread')return {messages:[{id:'8',text:'Telegram test',at}]};
    if(op==='read'){eventsSent.push({op,...q});return {read:true}}
    if(op==='send')return {sent:true,id:'9'};
    return {}
   }}};
   window.GenieWhatsApp={setReceiptMode:(n,visit)=>modes.push([n,visit]),request(id,json){
    const q=JSON.parse(json);
    if(['played','seen','readThrough','sendReadReceipt'].includes(q.op))eventsSent.push(q);
    const result={
     state:{linked:true,phase:'online',rev:1,account},
     list:{chats:[{jid:group,group:true,name:'Sample group',at,text:'WhatsApp row',unread:1}]},
     thread:{messages:[
      {id:'visible',kind:'text',text:'New message',at:at+2000},
      {id:'mine',mine:true,kind:'text',text:'Old message',at,receipt:{status:4}}
     ]},readThrough:{ok:true,unread:0}
    }[q.op]||{};
    if(q.op==='send'){
     window.settle=ok=>{delete window.settle;waReply(id,JSON.stringify(ok?{id:'sent',cached:true}:{error:'cancelled'}))};
     return
    }
    queueMicrotask(()=>waReply(id,JSON.stringify(result)))
   }}
  });
  const rows=p.locator('#chatRows .contact'),group=rows.filter({hasText:'Sample group'}),telegram=rows.filter({hasText:'Telegram row'});
  const launch=async dir=>{
   await p.goto('https://example.invalid/');
   await p.evaluate(dir=>{document.getElementById('stage').dir=dir;waChat.start()},dir);
   await group.waitFor();await telegram.waitFor()
  };
  const toggle=async name=>{
   await p.tap('#inboxMore');
   await p.tap('#menu [data-receipts='+name+']');
   await p.locator('#veil').evaluate(v=>v.click())
  };
  const check=async expected=>{
   await p.waitForTimeout(450);
   assert.deepEqual(await p.evaluate(()=>eventsSent),expected)
  };
  const send=async text=>{
   await p.fill('#draft',text);await p.tap('#send');
   await p.waitForFunction(()=>typeof settle==='function')
  };
  const post=p.locator('[data-wa-id=visible]');
  await launch('ltr');
  await group.dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  await p.tap('#pickBar [data-act=incognito]');
  await post.waitFor();await check([]);
  assert.deepEqual(await p.evaluate(()=>modes.at(-1)),[0,true]);
  await p.locator('[data-wa-id=mine] .waReceipt[data-status="4"]').waitFor();
  for(const op of ['seen','sendReadReceipt']){
   assert.equal(await p.evaluate(async op=>(await waChat.action(waChat.rows[0],op,{id:'visible',flag:false})).error,op),'privacy')
  }
  await p.tap('#leaveRoom');
  assert.deepEqual(await p.evaluate(()=>modes.at(-1)),[0,false]);
  await toggle('reply');await toggle('private');
  await launch('rtl');
  assert.deepEqual(await p.evaluate(()=>modes.at(-1)),[3,false]);
  await group.tap();await post.waitFor();
  await send('Private reply');await p.evaluate(()=>settle(true));await check([]);
  await p.tap('#leaveRoom');await telegram.tap();await p.getByText('Telegram test').waitFor();await check([]);
  await p.tap('#leaveRoom');await toggle('private');
  await group.tap();await post.waitFor();await check([]);
  await send('Cancelled');await p.evaluate(()=>settle(false));await check([]);
  await send('Successful');await check([]);await p.evaluate(()=>settle(true));
  const released=[{op:'readThrough',jid:'1234@g.us',id:'visible'}];
  await check(released);
  await p.tap('#leaveRoom');await telegram.tap();await p.getByText('Telegram test').waitFor();await check(released);
  await p.fill('#draft','Telegram reply');await p.tap('#send');
  await check([...released,{op:'read',jid:'tg.sample.1',maxId:'8'}]);
  assert.deepEqual(errors,[]);
  console.log('Incognito, group reads, private visits, incoming blue checks and confirmed provider-specific replies passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
