// Exercise the real inbox in memory. Only synthetic accounts and messages.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const markup=require('../src/chat/build.cjs')();

function fixture(smsOnly){
 const at=Date.now()-60000,identityPhone='+15550100001',account='a'.repeat(64);
 const observe=op=>{
  if(['thread','read','seen','send','archive','settings','connect','pin','logout','disconnect','retry'].includes(op))ops.push(op)
 };
 window.ops=[];window.waQueries=[];window.tgAccount='fixture';
 localStorage.setItem('genie.inbox',JSON.stringify('people'));
 window.GenieWhatsApp={request(id,json){
  const q=JSON.parse(json);observe(q.op);
  if(q.op==='list'&&q.text)waQueries.push(q.text);
  const result={state:{linked:!smsOnly,phase:smsOnly?'idle':'online',rev:1,account},
   list:{chats:[
    {jid:'15550100001@s.whatsapp.net',name:'Shared',at:at+1000,text:'Visible WA',unread:1},
    {jid:'15550100002@s.whatsapp.net',name:'Anchor',at:at+2000,text:'Second WA'}
   ].filter(c=>!q.text||(c.name+' '+c.text).includes(q.text))}
  }[q.op]||{};
  queueMicrotask(()=>waReply(id,JSON.stringify(result)))
 }};
 window.GenieSms={request(id,json){
  const q=JSON.parse(json);observe(q.op);
  const result={state:{enabled:true,contacts:true},list:{chats:[
   {jid:'1@sms',name:'Texting',phone:identityPhone,at:at+3000,text:'Shared SMS',canSend:true,unread:8},
   {jid:'2@sms',name:'Mailbox',phone:'Example',at:at+4000,text:'Separate SMS',canSend:true}
  ]}}[q.op]||{};
  queueMicrotask(()=>smsReply(id,JSON.stringify(result)))
 }};
 if(smsOnly)return;
 window.genieProviders={telegram:{paired:()=>true,open:()=>ops.push('connect'),async request(op){
  observe(op);
  if(op==='state')return {enabled:true,telegramMedia:true,account:tgAccount};
  if(op==='list')return {chats:[
   {jid:'tg.fixture.1',name:'Alias',address:'handle',identityPhone,at:at+6000,text:'Telegram latest',canSend:true,unread:3},
   {jid:'tg.fixture.2',name:'Bulletin',address:'news',group:true,broadcast:true,at:at+5000,text:'Channel news'},
   {jid:'tg.fixture.3',name:'Team',address:'team',group:true,at:at+4000,text:'Group update'}
  ]};
  return {}
 }}}
}

async function exercise(browser,dir,smsOnly=false){
 const p=await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const errors=[];p.on('pageerror',e=>errors.push(e.stack));p.setDefaultTimeout(5000);
 try{
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:markup}):r.abort());
  await p.addInitScript(fixture,smsOnly);
  const cdp=await p.context().newCDPSession(p);
  const el=s=>p.locator(s),rows=el('#chatRows .contact[data-contact]');
  const row=text=>rows.filter({hasText:text});
  const names=()=>rows.locator('.meta strong').allTextContents();
  const key=id=>el('#sourceStrip [data-inbox-source='+id+']');
  const bar=id=>el('#pickBar [data-act='+id+']');
  const choice=id=>el('#chatActions [data-act='+id+']');
  const toggle=id=>el('#chatInfo [data-main-default='+id+']');
  async function enter(){
   await p.goto('https://example.invalid/');
   await p.evaluate(dir=>{document.querySelector('#stage').dir=dir;waChat.start()},dir);
   await row('Visible WA').waitFor();
   await p.waitForFunction(()=>inboxSources.counts().telegram===3&&inboxSources.counts().sms===8);
   assert.equal(await key('main').getAttribute('aria-pressed'),'true')
  }
  async function select(id,grid=false){
   if(grid)await el('#sourceGridKey').tap();
   const target=grid?el('#sourceGrid [data-inbox-source='+id+']'):key(id);
   await target.tap();
   assert.equal(await key(id).getAttribute('aria-pressed'),'true');
   assert.equal(await p.evaluate(()=>inboxSources.active),id);
   assert(await el('#sourceGrid').isHidden())
  }
  async function hold(text,touch=false){
   const item=row(text);await item.scrollIntoViewIfNeeded();
   if(touch){
    const {x,y,width,height}=await item.boundingBox();
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2}]});
    try{await bar('cancel').waitFor()}finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}
   }else await item.dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
   await bar('cancel').waitFor();
   assert(await item.evaluate(t=>t.classList.contains('picked')))
  }
  async function checkMain(){
   // Later hidden messages cannot change order, preview or unread totals.
   assert.deepEqual(await names(),['Anchor','Shared']);
   assert.equal(await row('Visible WA').locator('.count').innerText(),'1');
   // Source badges also include the built-in sample agents, outside the people filter.
   const agents=Number(await key('agents').locator('.sourceCount').textContent());
   assert.equal(Number(await key('main').locator('.sourceCount').textContent()),1+agents);
   assert.equal(await key('telegram').locator('.sourceCount').innerText(),'3');
   assert.equal(await key('sms').locator('.sourceCount').innerText(),'8')
  }
  if(smsOnly){
   await p.goto('https://example.invalid/');
   await p.evaluate(()=>waChat.start());
   await p.getByText('Other message sources',{exact:true}).tap();
   await el('#chatInfo .infoBar button').tap();
   await row('Mailbox').waitFor();
   assert.equal(await key('sms').getAttribute('aria-pressed'),'true');
   await select('main');
   await p.evaluate(()=>chatFeeds.changed('sms'));
   assert.equal(await rows.count(),0,'A later refresh must respect an explicit selection of Main');
   assert.deepEqual(await p.evaluate(()=>ops),[]);
   return
  }
  async function swipeChannels(){
   const rail=el('#sourceStrip .sourceRail'),lifted=rail.locator('.lifted');
   const current=()=>p.evaluate(()=>inboxSources.ids);
   const saved=()=>p.evaluate(()=>localStorage.getItem('genie.inbox.sources.v1'));
   const original=await current(),before=await saved();
   const direction=dir==='rtl'?-1:1;
   await rail.waitFor();
   await rail.evaluate(r=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
   const box=await rail.boundingBox(),mid={x:box.x+box.width/2,y:box.y+box.height/2};
   const at=f=>({...mid,x:mid.x+direction*box.width*f});
   const point=async id=>{
    const b=await key(id).boundingBox();
    return {x:b.x+b.width/2,y:b.y+b.height/2}
   };
   const touch=(type,pt)=>cdp.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints:pt?[pt]:[]});
   const lift=async id=>{
    await touch('Start',await point(id));
    await lifted.waitFor();
    assert(await el('#chatInfo').isHidden());
    assert.equal(await lifted.getAttribute('data-inbox-source'),id)
   };
   const edge=async end=>p.waitForFunction(end=>{
    const r=document.querySelector('.sourceRail'),x=Math.abs(r.scrollLeft);
    return end?x>=r.scrollWidth-r.clientWidth-2:x<=2
   },end);
   const swipe=async sign=>{
    await touch('Start',at(.435*sign));
    for(let i=1;i<=8;i++)await touch('Move',at((.435-.138*i)*sign));
    await touch('End')
   };
   await swipe(1);await edge(true);
   await p.evaluate(()=>sourceStrip.render());
   assert(await rail.evaluate(r=>Math.abs(r.scrollLeft)>60),'Updating badges must not reset a swipe');
   assert(await key('agents').evaluate(b=>{
    const r=b.getBoundingClientRect();
    return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
   }),'The last source should be tappable without opening the grid');
   await swipe(-1);await edge(false);
   await lift('sms');await touch('End');
   assert(await el('#chatInfo').isHidden());
   await lift('telegram');
   await touch('Move',await point('whatsapp'));
   await touch('Cancel');await lifted.waitFor({state:'hidden'});
   await lift('sms');await touch('Move',await point('telegram'));
   await p.keyboard.press('Escape');await touch('End');
   assert(await rail.isVisible(),'Back should cancel the drag and stay in the inbox');
   assert.equal(await saved(),before);
   assert.deepEqual(await current(),original);
   assert.equal(await p.evaluate(()=>inboxSources.active),'main');
   // Reach both ends under a stationary finger without opening the grid.
   await lift('whatsapp');
   await touch('Move',at(.49));
   await edge(true);
   assert.equal(await saved(),before);
   await touch('End');
   assert.deepEqual(await current(),[...original.slice(1),'whatsapp']);
   assert.equal(await p.evaluate(()=>inboxSources.active),'main');
   await lift('whatsapp');
   await touch('Move',at(-.49));
   await edge(false);
   await touch('End');
   assert.deepEqual(await current(),original);
   assert.equal(await p.evaluate(()=>inboxSources.active),'main');
   await lift('telegram');await touch('Move',await point('whatsapp'));await touch('End');
   const moved=['telegram','whatsapp','sms',...original.slice(3)];
   assert.deepEqual(JSON.parse(await saved()).order,moved);
   await enter();
   await el('#sourceSettings').tap();
   assert.deepEqual(await el('[data-reorder]').evaluateAll(a=>a.map(i=>i.dataset.reorder)),moved);
   await el('#chatInfo .infoBar button').tap();
   const next=direction===1?'ArrowRight':'ArrowLeft';
   await key('telegram').press('Alt+'+next);await key('telegram').press('Alt+'+next);
   assert.deepEqual(await current(),original);
   assert.deepEqual(await p.evaluate(()=>ops),[]);
   await select('telegram');await select('main')
  }
  async function sortChannels(){
   const ids=sel=>el(sel+' [data-inbox-source]:visible').evaluateAll(a=>a.map(b=>b.dataset.inboxSource));
   const order=()=>el('#chatInfo [data-reorder]').evaluateAll(a=>a.map(b=>b.dataset.reorder));
   const handle=id=>el('#chatInfo [data-reorder='+id+']');
   const original=['whatsapp','sms','telegram','github','instagram','messenger','gmail','genie','agents'];
   const settings=()=>p.evaluate(()=>localStorage.getItem('genie.inbox.sources.v1'));
   const point=async id=>{
    const r=await handle(id).boundingBox();
    return {x:r.x+r.width/2,y:r.y+r.height/2}
   };
   const touch=(type,pt)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pt?[pt]:[]});
   await el('#sourceSettings').tap();
   assert.deepEqual(await order(),original);
   const preview=await el('.mainSide').first().elementHandle();
   const before=await settings();
   for(const cancel of [true,false]){
    await touch('touchStart',await point('telegram'));
    await touch('touchMove',await point('whatsapp'));
    await el('.sourceLift').waitFor();
    assert.equal(await settings(),before,'Dragging must not persist before drop');
    await touch(cancel?'touchCancel':'touchEnd');
    await el('.sourceLift').waitFor({state:'hidden'});
    if(cancel)assert.deepEqual(await order(),original)
   }
   assert.deepEqual(await order(),['telegram','whatsapp','sms',...original.slice(3)]);
   assert.equal(await handle('telegram').getAttribute('aria-expanded'),'false');
   assert.equal(await toggle('telegram').getAttribute('aria-checked'),'false');
   const grip=handle('messenger');
   await grip.evaluate(h=>h.scrollIntoView({block:'center',behavior:'instant'}));
   await grip.tap();
   assert.equal(await grip.getAttribute('aria-expanded'),'true','One touch after a drag should expose movement buttons');
   const moveUp=el('.sourceSetting:has([data-reorder=messenger])').locator('.sourceMove').first();
   await moveUp.tap();
   await grip.tap();
   assert.equal(await grip.getAttribute('aria-expanded'),'false');
   await grip.press('Enter');
   await moveUp.waitFor();
   await grip.press('Space');
   await moveUp.waitFor({state:'hidden'});
   assert.equal(await toggle('messenger').getAttribute('aria-checked'),'true');
   // Drag from the bottom past the top of the viewport. Scrolling should
   // continue with a stationary finger and stop on release.
   await handle('agents').scrollIntoViewIfNeeded();
   const bottom=await point('agents');
   const panel=await el('[data-source-list]').boundingBox();
   await touch('touchStart',bottom);
   await touch('touchMove',{x:bottom.x,y:panel.y+1});
   await p.waitForFunction(()=>document.querySelector('[data-source-list]').scrollTop===0);
   await touch('touchEnd');
   assert.equal((await order())[0],'agents');
   await handle('agents').press('End');
   await handle('agents').press('Home');
   assert(await handle('agents').evaluate(h=>h===document.activeElement));
   await handle('agents').press('ArrowDown');
   const custom=['telegram','agents','whatsapp','sms','github','messenger','instagram','gmail','genie'];
   assert.deepEqual(await order(),custom);
   assert(await preview.evaluate(page=>page.isConnected&&page.querySelector('.feedMark').dataset.source==='telegram'));
   await handle('telegram').press('Enter');
   assert(await toggle('telegram').isHidden());
   await preview.tap();
   assert(await toggle('telegram').evaluate(t=>t===document.activeElement));
   assert.equal(await toggle('telegram').getAttribute('aria-checked'),'false');
   await preview.dispose();
   assert.deepEqual(await el('.mainIcons .feedMark').evaluateAll(a=>a.map(i=>i.dataset.source)),
    custom.filter(id=>!['sms','telegram'].includes(id)));
   await el('#chatInfo .infoBar button').tap();
   const quick=['main',...custom];
   const fullyVisible=id=>key(id).evaluate(b=>{
    const r=b.getBoundingClientRect(),box=b.parentElement.getBoundingClientRect();
    return r.left>=box.left-1&&r.right<=box.right+1
   });
   for(const id of custom.slice(0,4))assert(await fullyVisible(id));
   assert.equal(await fullyVisible('gmail'),false);
   assert.deepEqual(await ids('#sourceStrip'),quick);
   await el('#sourceGridKey').tap();
   assert.deepEqual(await ids('#sourceGrid'),['main',...custom]);
   await el('#sourceGrid [data-inbox-source=gmail]').tap();
   assert.deepEqual(await ids('#sourceStrip'),quick);
   assert(await fullyVisible('gmail'),'Selecting a distant source reveals it in place');
   await select('main');
   assert.deepEqual(await ids('#sourceStrip'),quick);
   await checkMain();
   assert.deepEqual(await p.evaluate(()=>ops),[]);
   await enter();
   assert.deepEqual(await ids('#sourceStrip'),quick);
   await el('#sourceSettings').tap();
   assert.deepEqual(await order(),custom);
   await toggle('sms').tap();await toggle('sms').tap();
   assert.deepEqual(JSON.parse(await settings()).order,custom);
   await handle('agents').press('End');
   await handle('telegram').press('ArrowDown');
   await handle('telegram').press('ArrowDown');
   await handle('messenger').press('ArrowDown');
   assert.deepEqual(await order(),original);
   await el('#chatInfo .infoBar button').tap();
   assert.deepEqual(await ids('#sourceStrip'),['main',...original])
  }
  await enter();
  const dot=id=>key(id).locator('.sourceCount');
  const indicator=id=>el('[data-unread-indicator='+id+']');
  const openDots=async()=>{
   await el('#sourceSettings').tap();
   await el('.indicatorHead').tap();
   await indicator('main').waitFor()
  };
  const back=()=>el('#chatInfo .infoBar button').tap();
  assert.equal(await el('#sourceStrip .sourceCount:not([hidden])').count(),0);
  assert.equal(await key('telegram').getAttribute('aria-label'),await key('telegram').locator('.sourceName').textContent());
  await el('#sourceGridKey').tap();
  assert.equal(await el('#sourceGrid .sourceCount:not([hidden])').count(),0);
  await el('#sourceGridManage').tap();
  await el('.indicatorHead').tap();
  assert.equal(await el('[data-unread-indicator][aria-checked=false]').count(),10);
  await indicator('telegram').tap();
  assert.equal(await toggle('telegram').getAttribute('aria-checked'),'false');
  assert.equal(await indicator('telegram').getAttribute('aria-checked'),'true');
  await back();
  assert(await dot('telegram').isVisible());
  assert(await dot('main').isHidden()&&await dot('sms').isHidden());
  assert.equal(await row('Visible WA').locator('.count').innerText(),'1');
  await enter();
  assert(await dot('telegram').isVisible()&&await dot('sms').isHidden());
  await el('#sourceGridKey').tap();
  assert.deepEqual(await el('#sourceGrid .sourceCount:not([hidden])').allTextContents(),['3']);
  await el('#sourceGridManage').tap();
  await el('.indicatorHead').tap();
  await el('.indicatorActions button').last().tap();
  await back();
  assert(await dot('telegram').isHidden());
  await openDots();
  await el('.indicatorActions button').first().tap();
  assert.equal(await el('[data-unread-indicator][aria-checked=true]').count(),10);
  await back();
  assert(await dot('main').isVisible());
  await swipeChannels();
  await sortChannels();
  await checkMain();
  assert.equal(await key('main').locator('.sourceName').textContent(),dir==='rtl'?'ראשי':'Main');
  const compact=await el('#sourceStrip>button, #sourceStrip .sourceRail button:nth-child(-n+4), #sourceSettings').evaluateAll(items=>items.every(el=>{
   const r=el.getBoundingClientRect();
   return r.left>=0&&r.right<=innerWidth&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
  }));
  assert(compact,'The pinned buttons and first four shortcuts must fit the viewport and receive taps');
  await el('#searchBox').fill('Alias');
  await p.waitForFunction(()=>waChat.query==='Alias');
  assert.equal(await rows.count(),0,'Hidden address matched a visible contact');
  await el('#searchBox').fill('');
  await p.waitForFunction(()=>waChat.query==='');
  await row('Visible WA').waitFor();
  await select('sms',true);
  assert.deepEqual(await names(),['Mailbox','Texting']);
  await select('telegram');
  assert.deepEqual(await names(),['Alias','Bulletin','Team']);
  await el('#searchBox').fill('Bulletin');
  await p.waitForTimeout(360); // Let the 220 ms WhatsApp search debounce elapse.
  assert.deepEqual(await names(),['Bulletin']);
  assert.deepEqual(await p.evaluate(()=>[...new Set(waQueries)]),['Alias'],'Telegram search leaked into WhatsApp');
  await el('#searchBox').fill('');
  for(const [filter,expected] of [['private','Alias'],['groups','Team'],['channels','Bulletin']]){
   await el('#inbox .filters [data-filter='+filter+']').tap();
   assert.deepEqual(await names(),[expected])
  }
  await hold('Bulletin',true);
  await bar('main').tap();
  await select('main');
  await row('Bulletin').waitFor();
  assert.deepEqual(await names(),['Bulletin','Anchor','Shared']);
  assert(await el('#archiveEntry').isHidden());
  await hold('Bulletin');await bar('more').tap();await choice('archiveLocal').tap();
  await row('Bulletin').waitFor({state:'detached'});
  await select('telegram');
  assert.deepEqual(await names(),['Alias','Team']);
  await el('#archiveEntry').tap();
  await hold('Bulletin');
  assert(await bar('main').isHidden());
  await bar('archive').tap();await el('#exitChat').tap();
  await select('main');
  await row('Bulletin').waitFor();
  await p.evaluate(async()=>{tgAccount='other';await chatFeeds.changed('telegram')});
  await checkMain();
  await p.evaluate(async()=>{tgAccount='fixture';await chatFeeds.changed('telegram')});
  await hold('Bulletin');await bar('more').tap();await choice('mainReset').tap();
  await checkMain();
  assert(await el('#archiveEntry').isHidden());
  await el('#sourceSettings').tap();
  const preview=id=>el('#chatInfo .mainIcons [data-source='+id+']');
  for(const id of ['whatsapp','sms','telegram','gmail','agents','genie','instagram','messenger','github']){
   const enabled=!['sms','telegram'].includes(id);
   await toggle(id).waitFor();
   assert(await toggle(id).isEnabled());
   assert.equal(await toggle(id).getAttribute('aria-checked'),String(enabled));
   assert.equal(await preview(id).count(),Number(enabled))
  }
  assert(await el('#chatInfo .feedItem[data-provider=messenger]').isDisabled());
  await el('#chatInfo .feedItem[data-provider=whatsapp]').tap();
  await el('#chatInfo .feedItem').filter({hasText:dir==='rtl'?'ניתוק WhatsApp':'Disconnect WhatsApp'}).waitFor();
  assert(await toggle('whatsapp').isHidden());
  await el('#chatInfo .infoBar button').tap();
  await toggle('whatsapp').waitFor();
  await toggle('telegram').tap();
  assert.equal(await toggle('telegram').getAttribute('aria-checked'),'true');
  assert.equal(await preview('telegram').count(),1);
  await el('#chatInfo .infoBar button').tap();
  await row('Telegram latest').waitFor();
  assert.equal(await row('Telegram latest').locator('.count').innerText(),'4');
  assert.equal(await rows.count(),4);
  assert.equal(await row('SMS').count(),0);
  await hold('Telegram latest');await bar('main').tap();
  await el('#chatActions [data-act=mainHide][data-source=telegram]').tap();
  assert.deepEqual(await names(),['Bulletin','Team','Anchor','Shared']);
  assert.equal(await row('Visible WA').locator('.count').innerText(),'1');
  await select('whatsapp');
  await checkMain();
  assert.deepEqual(await p.evaluate(()=>ops),[]);
  await enter();
  assert.deepEqual(await names(),['Bulletin','Team','Anchor','Shared']);
  await select('telegram');
  assert.deepEqual(await names(),['Alias','Bulletin','Team']);
  await hold('Alias');await bar('more').tap();await choice('mainReset').tap();
  await select('main');await row('Telegram latest').waitFor();
  assert.equal(await row('Telegram latest').locator('.count').innerText(),'4');
  await el('#sourceGridKey').tap();await el('#sourceGridManage').tap();
  await toggle('telegram').tap();await toggle('whatsapp').tap();await toggle('sms').tap();
  assert.equal(await preview('telegram').count(),0);
  assert.equal(await preview('whatsapp').count(),0);
  assert.equal(await preview('sms').count(),1);
  await el('#chatInfo .mainPage').tap();
  assert.deepEqual(await names(),['Mailbox','Texting']);
  await select('whatsapp');
  assert.deepEqual(await names(),['Anchor','Shared']);
  // A paired agent and an on-device provider use distinct contact shapes.
  await p.evaluate(()=>{
   const at=Date.now(),base={agent:true,peer:true,unread:0,online:false,posts:[{id:'test',at,text:'Fixture'}]};
   agentPeer.contacts=()=>[
    {...base,id:'agent-peer',name:'Paired',key:'peer',harness:'Claude Code'},
    {...base,id:'agent-device',name:'Local',key:'device',providerRoom:'test',archiveOwner:'fixture',
     providerKey:'codex',providerName:'Codex'}
   ];
   agentPeer.open=()=>ops.push('opened agent')
  });
  await select('agents',true);
  for(const [provider,title] of [['Claude Code','Paired'],['codex','Local']]){
   await el('#inbox .filters [data-filter="provider:'+provider+'"]').tap();
   assert.deepEqual(await names(),[title])
  }
  await hold('Local',true);await bar('main').tap();
  await select('main');
  assert.equal(await el('#chatKinds').getAttribute('data-kind'),'people');
  await el('#chatKinds').tap();await el('#menu [data-kind=both]').tap();
  await row('Paired').waitFor();
  assert.equal(await row('Local').count(),0);
  await select('agents',true);
  await hold('Local');await bar('main').tap();
  await select('main');await row('Local').waitFor();
  assert.equal(await el('#chatKinds').getAttribute('data-kind'),'both');
  assert.deepEqual(await p.evaluate(()=>ops),[],'Views and local choices cannot open, read or mutate source chats')
 }finally{
  await p.close();
  assert.deepEqual(errors,[])
 }
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  for(const dir of ['ltr','rtl'])await exercise(browser,dir);
  await exercise(browser,'ltr',true);
  console.log('Main defaults, swipe, in-place channel order, sources, Telegram and agent filters, merged previews, overrides, local archive and standalone SMS passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
