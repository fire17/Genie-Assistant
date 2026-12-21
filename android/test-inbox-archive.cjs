// Exercise an isolated packaged inbox with simultaneous synthetic sources.
// No account access, device writes or requests outside this browser context.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');

function fixture(native){
 localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{sms:true,telegram:true}}));
 localStorage.setItem('genie.inbox',JSON.stringify('both'));
 const at=Date.now(),key='a'.repeat(64),room='b'.repeat(32);
 window.ops=[];window.account='demo';window.preview='Telegram preview';
 const peer={key,name:'Paired',harness:'Codex',scope:'agent',unread:2,posts:[{id:'e'.repeat(32),at,text:'Test'}]};
 window.geniePeerStorage={async item(k,v){
  if(v!==undefined&&k==='p:'+key)ops.push('peer-write');
  return k==='contacts'?[key]:k==='p:'+key?peer:undefined
 }};
 window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
  overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},
  pinChat(){},storyEnabled:()=>false,story(){},agentAllow:()=>key,agentNext:()=>'',agentConfirm(){return true},agentRevoke(){}};
 if(native){
  let layers=[];
  Object.assign(GenieHost,{panelArt(){},clearPanels(){layers=[]},panels(json){
   layers=JSON.parse(json).layers.map(l=>typeof l==='number'?layers.find(o=>o.id===l):l);return true
  }});
  window.nativeRow=el=>{
   const layer=layers.find(l=>l.kind==='contacts'),r=el.getBoundingClientRect();
   return layer?.taps.find(({b})=>Math.abs(layer.b[1]+b[1]-layer.top-r.top)<1&&Math.abs(b[2]-r.width)<1)
  }
 }
 const people=['Linked','Remote'].map((name,n)=>({name,jid:(n?name:'15550100001')+'@s.whatsapp.net',archived:!!n,at,text:'Test',unread:1}));
 window.GenieWhatsApp={request(id,json){
  const {op,jid,flag}=JSON.parse(json);
  let result={};
  if(op==='state')result={phase:'online',linked:true,account:'1'.repeat(64),rev:1};
  else if(op==='list')result={chats:people};
  else if(op==='archive'){
   ops.push([op,jid,flag]);
   if(window.fail==='uncached')result.cached=false;
   else if(window.fail)result.error='offline';
   else people.find(t=>t.jid===jid).archived=flag
  }else if(!['avatar','addressBook','preview'].includes(op))ops.push('wa-'+op);
  queueMicrotask(()=>waReply(id,JSON.stringify(result)))
 }};
 window.GenieSms={request(id,json){
  const {op}=JSON.parse(json);
  if(!['state','prepare','list'].includes(op))ops.push('sms-'+op);
  const reply={state:{enabled:true,contacts:true},list:{chats:[
   {jid:'1@sms',phone:'Fixture',name:'Texting',at,text:'SMS preview',unread:1},
   {jid:'2@sms',phone:'+15550100001',name:'Alternate',at:at+1,text:'Merged SMS',unread:2}
  ]}}[op]||{};
  queueMicrotask(()=>smsReply(id,JSON.stringify(reply)))
 }};
 window.genieProviders={telegram:{paired:()=>true,open(){},async request(op){
  if(op==='state')return {enabled:true,telegramMedia:true,account};
  if(op==='list')return {chats:[{jid:'tg.fixture.1',address:'private',name:'Orchard',at,text:preview,unread:1,canSend:true}]};
  ops.push('telegram-'+op)
 }},gmail:{open(){},async request(op){
  if(op==='state')return {enabled:true,account:'example'};
  if(op==='list')return {chats:[{jid:'m1',address:'inbox@example.invalid',name:'Mailbox',at,text:'Test'}]};
  ops.push('gmail-'+op)
 }}};
 window.GenieProviders={request(id,json){
  const {op}=JSON.parse(json);
  if(op!=='state')ops.push('provider-'+op);
  queueMicrotask(()=>genieProviderReply(id,JSON.stringify({providers:[{id:'codex',status:'ready'}],rooms:[
   {id:room,provider:'codex',title:'Assistant',at}
  ]})))
 }}
}

async function check(browser,html,native){
 const page=await browser.newPage({viewport:{width:390,height:900},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
 try{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(5200);
  await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await page.addInitScript(fixture,native);
  const q=s=>page.locator(s);
  const row=name=>q('#chatRows .contact').filter({has:q('.meta strong').filter({hasText:name})});
  const bar=id=>q('#pickBar [data-act='+id+']'),option=id=>q('#chatActions [data-act='+id+']');
  const ready=async()=>{
   await page.evaluate(dir=>{deviceInsets(390,900,32,24,0);document.querySelector('#stage').dir=dir},native?'rtl':'ltr');
   await q('#stage.in-chat').waitFor()
  };
  await page.goto('https://appassets.androidplatform.net/index.html');await ready();
  const cdp=await page.context().newCDPSession(page);
  async function nativeAction(el,type,value=0){
   const handle=await el.elementHandle(),item=await page.waitForFunction(el=>nativeRow(el),handle);
   const target=await item.jsonValue();await item.dispose();await handle.dispose();
   assert.equal(target.hold,true,'Missing Android long-click target');
   await page.evaluate(([id,type,value])=>panelClient.action(id,type,value),[target.id,type,value])
  }
  async function hold(name,method){
   const el=row(name);
   await el.scrollIntoViewIfNeeded();
   if(method==='native')await nativeAction(el,'hold');
   else if(method==='touch'){
    const {x,y,width,height}=await el.boundingBox();
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2}]});
    try{await bar('cancel').waitFor()}finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}
   }else await el.dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
   await bar('cancel').waitFor();
   assert(await el.evaluate(t=>t.classList.contains('picked')),name+' missing from selection')
  }
  async function swipeArchive(){
   const el=row('Orchard'),action=q('#quickChatAction'),undo=q('#quickChatUndo');
   if(native)await nativeAction(el,'chatSwipe',1);
   else{
    const {x,y,width,height}=await el.boundingBox();
    for(const n of [0,34,71,102])await cdp.send('Input.dispatchTouchEvent',{
     type:n?'touchMove':'touchStart',touchPoints:[{x:x+width/2-n,y:y+height/2}]
    });
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
   }
   const label=native?'בג׳יני בלבד':'Genie only';
   await action.waitFor();
   assert.equal(await action.locator('small').innerText(),label);
   assert(await el.isVisible(),'a swipe alone must not archive');
   await action.tap();await undo.waitFor();await el.waitFor({state:'detached'});
   assert((await undo.innerText()).includes(label));
   await undo.locator('button').first().tap();await el.waitFor();
   assert.deepEqual(await calls(),[],'swipe and undo must be local')
  }
  const other=['Orchard','Texting','Mailbox','Paired','Assistant','ג׳יני'];
  const local=[...other,'Linked'],calls=()=>page.evaluate(()=>ops);
  async function scope(name,where){
   const tag=row(name).locator('.archiveScope');
   await tag.waitFor();
   assert.equal(await tag.getAttribute('data-scope'),where,name);
   assert((await tag.innerText()).trim(),name+' must visibly identify its archive')
  }
  async function choose(name,both=false){
   await hold(name);await bar('more').tap();await option(both?'archiveBoth':'archiveLocal').tap()
  }
  for(const name of local)await row(name).waitFor();
  assert.equal(await row('Remote').count(),0);
  await row('Linked').getByText('Merged SMS').waitFor();
  await swipeArchive();
  for(const name of local){
   await hold(name,native?'native':'touch');
   assert(await bar('archive').isVisible(),name+' archive shortcut');
   await bar('more').tap();
   await option('archiveLocal').waitFor();
   assert.equal(await option('archiveBoth').isVisible(),name==='Linked');
   await option('archiveLocal').tap();
   await row(name).waitFor({state:'detached'})
  }
  assert.deepEqual(await calls(),[],'local archive must not open, read or mutate any source');
  // Replacing snapshots and receiving a new unread item must preserve local scope.
  await page.evaluate(async()=>{
   window.preview='A newer Telegram message';
   await chatFeeds.changed('telegram');await chatFeeds.changed('sms');genieProvidersChanged()
  });
  // A matching chat ID on another account must stay independent.
  await page.evaluate(async()=>{window.account='other';await chatFeeds.changed('telegram')});
  await row('Orchard').waitFor();
  await page.evaluate(async()=>{window.account='demo';await chatFeeds.changed('telegram')});
  await row('Orchard').waitFor({state:'detached'});
  await q('#archiveEntry').tap();
  await row('Orchard').getByText('A newer Telegram message').waitFor();
  for(const name of local)await scope(name,'genie');
  await scope('Remote','whatsapp');
  await page.reload();await ready();
  await q('#archiveEntry').waitFor();
  await q('#inboxMore').tap();
  await q('#menu button').filter({hasText:/^(Archive|ארכיון)$/}).tap();
  for(const name of local)await scope(name,'genie');
  await scope('Remote','whatsapp');
  // Restore a heterogeneous set together. Never apply WhatsApp actions to
  // a non-WhatsApp row, even when it shares an inbox with linked contacts.
  await hold('Orchard');
  for(const name of other.slice(1))await row(name).tap();
  assert.equal(await q('#chatRows .picked').count(),other.length);
  await bar('archive').tap();
  await row('Orchard').waitFor({state:'detached'});
  await choose('Linked');await row('Linked').waitFor({state:'detached'});
  await scope('Remote','whatsapp');
  // Local restoration of an already-archived source is an inbox override.
  await choose('Remote');await row('Remote').waitFor({state:'detached'});
  await q('#exitChat').tap();
  for(const name of local)await row(name).waitFor();
  await scope('Remote','whatsapp');
  assert.deepEqual(await calls(),[],'local restoration must not write back to providers');
  await page.reload();await ready();
  await scope('Remote','whatsapp');await row('Linked').waitFor();
  assert.deepEqual(await calls(),[],'restoring overrides at startup must leave providers alone');
  // Remote refusal and pending cache confirmation are different states.
  // Neither should force a local archive or issue an automatic retry.
  const change=on=>['archive','15550100001@s.whatsapp.net',on];
  for(const failure of ['offline','uncached']){
   await page.evaluate(reason=>window.fail=reason,failure);
   await choose('Linked',true);
   const label=failure==='uncached'?/Waiting for WhatsApp sync|ממתינים לסנכרון WhatsApp/:/Couldn’t update the WhatsApp archive|הארכיון לא עודכן ב־WhatsApp/;
   await q('#notice').filter({hasText:label}).waitFor();
   await row('Linked').getByText('Merged SMS').waitFor();
   assert.deepEqual(await calls(),failure==='offline'?[change(true)]:[change(true),change(true)])
  }
  await page.evaluate(()=>window.fail=false);
  await choose('Linked',true);
  await row('Linked').waitFor({state:'detached'});
  await q('#archiveEntry').tap();await scope('Linked','both');
  await choose('Linked',true);await row('Linked').waitFor({state:'detached'});
  await q('#exitChat').tap();await scope('Remote','whatsapp');
  const expected=[change(true),change(true),change(true),change(false)];
  assert.deepEqual(await calls(),expected);
  // The menu refers to the selected account, not a recycled row with the
  // same name and ID. Opening a replacement account must cancel this write.
  await hold('Orchard');await bar('more').tap();
  await page.evaluate(async()=>{window.account='other';await chatFeeds.changed('telegram')});
  if(await option('archiveLocal').isVisible())await option('archiveLocal').tap();
  await q('#chatActions').waitFor({state:'hidden'});await row('Orchard').waitFor();
  // Persisting can fail in low-storage environments. A retry must be safe.
  await hold('Texting');await bar('more').tap();
  await page.evaluate(()=>{
   const put=Storage.prototype.setItem;
   Storage.prototype.setItem=function(k,v){
    if(k==='genie.inbox.archive.v1'){Storage.prototype.setItem=put;throw new DOMException('Quota','QuotaExceededError')}
    return put.call(this,k,v)
   }
  });
  await option('archiveLocal').tap();
  assert(await row('Texting').isVisible(),'failed writes must not hide a row');
  await option('archiveLocal').tap();await row('Texting').waitFor({state:'detached'});
  assert.deepEqual(await calls(),expected);
  assert.deepEqual(errors,[])
 }finally{await page.close()}
}
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'genie-inbox-')),file=path.join(tmp,'archive.html');
 let browser;
 try{
  execFileSync(process.execPath,['android/pack.cjs',file]);
  const html=fs.readFileSync(file,'utf8');
  browser=await chromium.launch({channel:'chrome'});
  for(const native of [false,true])await check(browser,html,native);
  console.log('Local inbox archive, source scope, multi-selection and restoration passed')
 }finally{await browser?.close();fs.rmSync(tmp,{force:true,recursive:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
