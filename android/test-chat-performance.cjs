// Synthetic linked account, packed client and native scene bridge. No network or phone.
const {chromium}=require('playwright-core'), assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
async function run(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-speed-'));
 let html;
 try{
  const file=path.join(dir,'index.html');
  execFileSync(process.execPath,['android/pack.cjs',file]);
  html=fs.readFileSync(file,'utf8')
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6800);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await p.addInitScript(()=>{
   let layers=[],poll;
   const measure=window.stats={reads:0,dates:0,scenes:0,thread:0,states:0};
   const range=Range.prototype.getClientRects,time=Date.prototype.toLocaleTimeString,date=Date.prototype.toLocaleDateString;
   Range.prototype.getClientRects=function(){measure.reads++;return range.call(this)};
   Date.prototype.toLocaleTimeString=function(...args){measure.dates++;return time.apply(this,args)};
   Date.prototype.toLocaleDateString=function(...args){measure.dates++;return date.apply(this,args)};
   const defer=window.setTimeout;
   window.setTimeout=function(fn,ms,...args){
    if(fn?.name==='poll'){poll=fn;return 0}
    return defer(fn,ms,...args)
   };
   window.tick=()=>poll();
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){},
    panelArt(){},clearPanels(){},panelGlyphs:q=>'1'.repeat(JSON.parse(q).length),
    panels(raw){measure.scenes++;layers=JSON.parse(raw).layers.map(l=>typeof l==='number'?layers.find(v=>v.id===l):l);return true}};
   window.hasLayer=k=>layers.some(l=>l.kind===k);
   let editVersion=0;
   window.typeSearch=value=>panelClient.input(layers.find(l=>l.kind==='search').edit[0].id,value,++editVersion,value.length,value.length);
   window.tapSearchResult=()=>panelClient.action(layers.find(l=>l.kind==='contacts').taps.find(t=>t.hold).id,'tap',0);
   const at=Date.now()-86400000*7;
   const chats=window.fixtureChats=Array.from({length:200},(_,i)=>({name:'Fixture '+i,jid:i+'@s.whatsapp.net',at:at-i*100000,text:'Preview '+i}));
   window.rev=1;window.tail=12400;window.localPages=[];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);let v={};
    if(r.op==='readThrough'&&window.pendingOpens)window.unexpectedRead=true;
    if(r.op==='addressBook')v.contacts=[{jid:'201@s.whatsapp.net',name:'New fixture'}];
    if(r.op==='startContact'&&window.lookups){
     lookups.push(()=>waReply(id,JSON.stringify({jid:r.jid,name:'New fixture'})));return
    }
    if(r.op==='state'){measure.states++;v={phase:'online',linked:true,rev:window.rev,privacyRev:window.revokedPhoto?1:0,avatarRev:window.avatarRev}}
    if(r.op==='list'){
     v={chats:r.text?chats.filter(c=>c.name.includes(r.text)||c.text.includes(r.text)):chats};
     if(window.delayList){window.finishList=()=>waReply(id,JSON.stringify(v));return}
    }
    if(r.op==='avatar'&&window.avatarQueue){
     window.avatarQueue.push({id,jid:r.jid});return
    }
    if(r.op==='preview'&&window.previewQueue){previewQueue.push({id,item:r.id});return}
    if(r.op==='thread'&&r.checkIDs){
     v.blocked=r.checkIDs.filter(key=>key===window.revokedPhoto).map(id=>({id,kind:'deleted',text:'Message deleted'}))
    }else if(r.op==='thread'){
     measure.thread++;
     const anchor=r.tail?Number(r.tail.slice(1)):0;
     const follow=window.recovering&&r.phase==='sync'&&anchor&&tail-anchor>80;
     const end=r.before?Number(r.before.slice(1))-1:follow?anchor+80:window.tail;
     const limit=r.phase==='recent'?24:r.phase==='page'?32:80;
     const size=Math.min(limit,end-(r.id?Number(r.id.slice(1))-1:0));
     v={messages:Array.from({length:size},(_,i)=>({id:'m'+(end-i),kind:'text',at:at+(end-i)*1000,text:'Message '+(end-i),mine:(end-i)%2===1})),more:end>size};
     if(follow)v.follow=true;
     if(window.failOneRead&&r.phase==='sync'){delete window.failOneRead;v={error:'busy'}}
     if(window.receiptStage&&v.messages)for(const item of v.messages)if(item.mine)item.receipt={status:receiptStage};
     if(window.previewQueue)for(const item of v.messages.slice(0,5))Object.assign(item,{kind:'photo',text:'',width:400,height:220,thumbRev:'test'});
     if(r.phase==='recent'&&window.pendingOpens){
      pendingOpens.push(()=>waReply(id,JSON.stringify(v)));return
     }
     if(r.before){localPages.push(r);window.finishPage=()=>{waReply(id,JSON.stringify(v));delete window.finishPage};return}
    }
    if(r.op==='earlier')window.requestedPhone=true;
    queueMicrotask(()=>waReply(id,JSON.stringify(v)))
   }};
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.waitForFunction(()=>window.waChat?.rows.length===200);
  await p.evaluate(()=>document.fonts.ready);
  const edit=await p.evaluate(async()=>{
   const list=document.querySelector('#chatRows');
   const contacts=()=>[...list.querySelectorAll(':scope > .contact[data-contact]')];
   const before=contacts(),focused=before[1];
   focused.focus({preventScroll:true});
   let removed=0;
   const record=changes=>{for(const c of changes)for(const r of c.removedNodes)if(r.matches?.('.contact[data-contact]'))removed++};
   const observer=new MutationObserver(record);
   observer.observe(list,{childList:true});
   fixtureChats[0].text='Revised preview';rev++;await tick();
   record(observer.takeRecords());observer.disconnect();
   return {removed,focus:document.activeElement===focused,preview:list.textContent.includes('Revised preview'),retained:before.slice(1).filter(r=>r.isConnected).length}
  });
  console.log('One preview changed',edit);
  assert.deepEqual(edit,{removed:1,focus:true,preview:true,retained:199});
  const anchoring=await p.evaluate(async()=>{
   const box=document.querySelector('#contacts'),list=document.querySelector('#chatRows');
   const settle=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   box.scrollTop=list.children[45].offsetTop+10;
   await settle();
   const reader=list.children[46],top=()=>reader.getBoundingClientRect().top-box.getBoundingClientRect().top;
   const y=top();
   const contact=fixtureChats[172],saved=contact.at;
   contact.at=fixtureChats[0].at+1000;rev++;await tick();await settle();
   const promoted=list.firstElementChild.textContent.includes(contact.name),drift=top()-y;
   contact.at=saved;rev++;await tick();await settle();
   const restored=top()-y;
   // If the user is reading the contact being promoted, the neighbours
   // that did not move to the head should retain their screen position.
   const neighbour=list.children[47],near=()=>neighbour.getBoundingClientRect().top-box.getBoundingClientRect().top,prior=near();
   const inView=fixtureChats[46],at=inView.at;
   inView.at=fixtureChats[0].at+1000;rev++;await tick();await settle();
   const adjacent=near()-prior;
   box.scrollTop=0;await settle();
   inView.at=at;rev++;await tick();await settle();
   return {promoted,drift,restored,adjacent,top:box.scrollTop}
  });
  console.log('Reader while a chat moves to the top',anchoring);
  assert.ok(anchoring.promoted&&Math.abs(anchoring.drift)<1&&Math.abs(anchoring.restored)<1);
  assert.ok(Math.abs(anchoring.adjacent)<1&&anchoring.top===0);
  const results=await p.evaluate(async()=>{
   const frames=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   const timings=[];
   for(let i=0;i<30;i++){
    const start=performance.now();
    await waChat.open(waChat.rows[i]);
    timings.push(performance.now()-start);
    if(i<29)document.querySelector('#leaveRoom').click()
   }
   await frames();
   timings.sort((a,b)=>a-b);
   // Measures the room-open promise, separately from drawing the next frame.
   return {medianOpenMs:+((timings[14]+timings[15])/2).toFixed(2),
    p95OpenMs:+timings[Math.ceil(timings.length*.95)-1].toFixed(2),
    retained:waChat.rows.slice(0,29).reduce((n,t)=>n+t.posts.length,0)}
  });
  await p.waitForFunction(()=>hasLayer('history'));
  await p.waitForTimeout(330);
  Object.assign(results,await p.evaluate(async()=>{
   const before={...stats};
   for(let i=0;i<5;i++){
    await tick();
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
   }
   return {idleRangeReads:stats.reads-before.reads,idleScenes:stats.scenes-before.scenes,states:stats.states-before.states}
  }));
  Object.assign(results,await p.evaluate(async()=>{
   const before=stats.dates,begin=performance.now();
   for(let i=0;i<5;i++){rev++;await tick()}
   return {syncMs:+(performance.now()-begin).toFixed(2),localeCalls:stats.dates-before}
  }));
  console.log('200 chats · 12,400 messages · 30 opens · 5 idle polls · 5 syncs',JSON.stringify(results));
  assert.equal(results.states,5);
  assert.deepEqual(errors,[]);
  if(process.argv.includes('--measure'))return;
  assert.equal(results.idleRangeReads,0);
  assert.equal(results.idleScenes,0);
  assert.equal(await p.locator('#history .post').count(),24,'sync widened the initial window');
  assert.equal(await p.evaluate(()=>localPages.length),0,'opening should not page automatically');
  assert(results.retained<=29,'Closed chats must release history');
  assert(results.localeCalls<20,'Repeated sync created per-row locale formatters');
  // A linked chat keeps its own drafts. No navigation or typing should
  // write the unrelated demo account or toggle unchanged input controls.
  const draftWork=await p.evaluate(async()=>{
   const save=Storage.prototype.setItem;
   let demoWrites=0;
   Storage.prototype.setItem=function(key,value){
    if(key==='nima.messages.demo.v1')demoWrites++;
    return save.call(this,key,value)
   };
   try{
    const t=waChat.rows[7],draft=document.querySelector('#draft');
    await waChat.open(t);
    const type=text=>{draft.value=text;draft.dispatchEvent(new Event('input',{bubbles:true}))};
    type('first');
    const observer=new MutationObserver(()=>{});
    for(const id of ['send','record','camera'])observer.observe(document.getElementById(id),{attributeFilter:['hidden','disabled']});
    type('first draft');type('first draft 2');
    const changes=observer.takeRecords().length;
    observer.disconnect();
    document.querySelector('#leaveRoom').click();
    await waChat.open(t);
    return {demoWrites,changes,restored:draft.value}
   }finally{Storage.prototype.setItem=save}
  });
  assert.deepEqual(draftWork,{demoWrites:0,changes:0,restored:'first draft 2'});
  // Keep typing responsive and the draft intact while repeated incoming
  // revisions, pending avatars, and a changing keyboard compete for frames.
  const typing=await p.evaluate(async()=>{
   const field=document.querySelector('#draft'),before=stats.thread;
   const input=[],frames=[];
   field.focus({preventScroll:true});
   for(let i=0;i<30;i++){
    const value='draft '+i+' שלום';
    const start=performance.now();
    field.value=value;
    field.dispatchEvent(new Event('input',{bubbles:true}));
    input.push(performance.now()-start);
    rev++;
    deviceInsets(390,900,32,24,Math.min(300,30*(i+1)),0,0,-1,i<9);
    await Promise.all([tick(),new Promise(done=>requestAnimationFrame(done))]);
    frames.push(performance.now()-start);
    if(field.value!==value||document.activeElement!==field)throw Error('sync interrupted typing')
   }
   deviceInsets(390,900,32,24,0);
   const p95=items=>+items.sort((a,b)=>a-b)[Math.ceil(items.length*.95)-1].toFixed(2);
   return {inputP95Ms:p95(input),syncAndFrameP95Ms:p95(frames),fetches:stats.thread-before,
    visible:document.querySelectorAll('#history .post').length}
  });
  console.log('30 inputs during sync and keyboard motion',JSON.stringify(typing));
  assert.equal(typing.visible,24);
  assert.equal(await p.evaluate(()=>localPages.length),0,'typing must not request history');
  // A busy inbox query may still be loading older pages when a receipt arrives.
  // The foreground thread should have applied it before that query completes.
  const delivery=await p.evaluate(async()=>{
   window.delayList=true;window.receiptStage=3;rev++;
   const rows=[...document.querySelectorAll('#history .post')];
   const receiptCount=()=>document.querySelectorAll('#history .waReceipt[data-status="3"]').length;
   const run=tick();
   await new Promise(done=>requestAnimationFrame(done));
   const visibleBeforeList=receiptCount();
   window.delayList=false;window.finishList();await run;
   return {visibleBeforeList,total:receiptCount(),rebuilt:rows.filter(row=>!row.isConnected).length}
  });
  console.log('Foreground receipts during a blocked inbox read',JSON.stringify(delivery));
  assert.deepEqual(delivery,{visibleBeforeList:12,total:12,rebuilt:0});
  const resumed=await p.evaluate(async()=>{
   window.recovering=true;
   const original=tail,field=document.querySelector('#draft'),draft=field.value;
   const loaded=()=>[...document.querySelectorAll('#history [data-wa-id]')].map(el=>Number(el.dataset.waId.slice(1)));
   const before=loaded(),start=stats.thread;
   tail+=315;rev++;await tick();
   const first=loaded().at(-1)-original;
   await tick();
   const all=loaded();
   const count=stats.thread-start;
   if(all.length!==before.length+315||all.some((id,i)=>id!==before[0]+i))throw Error('Disconnect left a history gap');
   window.failOneRead=true;tail++;rev++;await tick();
   await new Promise(done=>setTimeout(done,510));
   await tick();
   const recovered=loaded().at(-1)===tail;
   delete window.recovering;
   tail=original;
   return {first,count,recovered,draft:field.value===draft}
  });
  console.log('315 arrivals, bounded continuation and an interrupted read',resumed);
  assert.deepEqual(resumed,{first:240,count:4,recovered:true,draft:true});
  const reuse=await p.evaluate(async()=>{
   const t=waChat.rows[9],before=stats.thread;
   await Promise.all([waChat.open(t),waChat.open(t),waChat.open(t)]);
   const count=stats.thread-before;
   document.querySelector('#leaveRoom').click();
   await waChat.open(waChat.rows[10]);
   await new Promise(done=>setTimeout(done,420));
   return {count,visible:document.querySelectorAll('#history .post').length}
  });
  assert.deepEqual(reuse,{count:1,visible:24});
  const history=p.locator('#history');
  // A pinned thread moves toward zero while the keyboard closes. Both
  // mid-slide and last-frame scroll events must leave pagination alone.
  await history.evaluate(async el=>{
   el.scrollTop-=12;
   deviceInsets(390,900,32,24,170,0,0,-1,true);el.scrollTop=220;
   await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   el.scrollTop=140;deviceInsets(390,900,32,24,0);
   await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
  });
  assert.equal(await p.evaluate(()=>localPages.length),0,'keyboard movement paged history');
  await history.evaluate(el=>el.scrollTop=64);
  await p.waitForFunction(()=>!!window.finishPage);
  await history.evaluate(el=>el.scrollTop=28);
  await p.evaluate(async()=>{tail++;rev++;await tick()});
  await p.locator('[data-wa-id="m12401"]').waitFor();
  const anchor=p.locator('[data-wa-id="m12377"]');
  const offset=()=>anchor.evaluate(el=>el.getBoundingClientRect().top-el.closest('#history').getBoundingClientRect().top);
  const before=await offset();
  await p.evaluate(()=>finishPage());
  await p.waitForFunction(()=>document.querySelectorAll('#history .post').length===57);
  assert(Math.abs(await offset()-before)<2,'an older page moved the visible row');
  assert.deepEqual(await p.evaluate(()=>localPages.map(r=>[r.before,r.flag,r.phase])),[['m12377',false,'page']]);
  const ids=await history.locator('.post').evaluateAll(els=>els.map(el=>el.dataset.waId));
  assert.deepEqual(ids,Array.from({length:57},(_,i)=>'m'+(12345+i)));
  // A narrow sync must not rebuild an ID map or traverse the whole DOM
  // after a reader has loaded many pages into the same conversation.
  const deep=await p.evaluate(async()=>{
   const h=document.getElementById('history'),t=waChat.rows[10];
   const frames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   // Count integer ID index writes. Loading an older page should not
   // re-index every message already mounted, even with gap placeholders.
   let pageWrites=0;
   const set=Map.prototype.set;
   Map.prototype.set=function(k,v){
    if(typeof k==='string'&&/^m\d+$/.test(k)&&Number.isInteger(v))pageWrites++;
    return set.call(this,k,v)
   };
   try{for(let i=0;i<10;i++){
    h.scrollTop=42;
    const then=performance.now();
    while(!window.finishPage){
     if(performance.now()-then>3000)throw Error('Missing older page '+i);
     await frames()
    }
    finishPage();await frames()
   }}finally{Map.prototype.set=set}
   let reads=0,walks=0,ranges=0;
   const q=h.querySelectorAll,r=Range.prototype.getClientRects;
   t.posts=new Proxy(t.posts,{get(o,key){
    if(typeof key==='string'&&/^\d+$/.test(key)&&Number(key)<o.length-80)reads++;
    return Reflect.get(o,key)
   }});
   h.querySelectorAll=function(s){if(s==='.post'||s==='.post[data-wa-id]')walks++;return q.call(this,s)};
   Range.prototype.getClientRects=function(){
    if(h.contains(this.startContainer))ranges++;
    return r.call(this)
   };
   try{
    rev++;await tick();await frames(); // warm any new index
    reads=walks=ranges=0;
    for(let i=0;i<3;i++){rev++;await tick();await frames()}
    const idleReads=reads;
    for(const level of [2,3,4]){receiptStage=level;rev++;await tick();await frames()}
    return {length:t.posts.length,pageWrites,idleReads,reads,walks,ranges,
     same:h.querySelectorAll('[data-wa-id]').length===t.posts.length,
     following:t.posts.at(-1).receipt?.status,blue:h.querySelectorAll('.waReceipt[data-status="4"]').length}
   }finally{h.querySelectorAll=q;Range.prototype.getClientRects=r}
  });
  console.log('Deep scroll, 3 unchanged syncs and 3 receipt batches',deep);
  assert.equal(deep.length,377);assert(deep.pageWrites<=deep.length,'Existing messages re-indexed on older pages');
  assert(deep.same);assert.equal(deep.following,4);
  assert.equal(deep.ranges,0,'No text measurement for an already oversized conversation');
  assert.equal(deep.blue,40);assert.equal(deep.walks,0);assert(deep.idleReads<=6);
  await history.evaluate(el=>el.scrollTop=0);
  await p.waitForFunction(()=>!!window.finishPage);
  await p.evaluate(async()=>{
   document.querySelector('#leaveRoom').click();
   await waChat.open(waChat.rows[11]);finishPage()
  });
  assert.equal(await history.locator('.post').count(),24,'stale page crossed conversations');
  assert.equal(await p.evaluate(()=>!!window.requestedPhone),false);
  // Two in-flight previews complete during travel. Revoke one before
  // settle and ensure the other is reused without a second bridge call.
  await p.evaluate(async()=>{window.previewQueue=[];await waChat.open(waChat.rows[12])});
  await p.waitForFunction(()=>previewQueue.length===2);
  await p.evaluate(async()=>{
   deviceInsets(390,900,32,24,170,0,0,-1,true);
   const image=JSON.stringify({mime:'image/png',bytes:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='});
   for(const {id} of previewQueue.slice())waReply(id,image);
   await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   window.revokedPhoto=previewQueue[0].item;await tick()
  });
  assert.equal(await history.locator('.waThumb').count(),0,'image mounted during keyboard movement');
  assert.equal(await p.evaluate(()=>previewQueue.length),2,'new preview requested before settle');
  await history.getByText('Message deleted').waitFor();
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await history.locator('.waThumb').waitFor();
  await p.waitForFunction(()=>previewQueue.length>2);
  assert(await p.evaluate(()=>document.querySelector('#history .waThumb').closest('.post').dataset.waId===previewQueue[1].item));
  assert(await p.evaluate(()=>new Set(previewQueue.map(q=>q.item)).size===previewQueue.length));
  await p.evaluate(()=>{for(const {id} of previewQueue.slice(2))waReply(id,'{"status":"missing"}');delete window.previewQueue});
  await p.evaluate(()=>document.querySelector('#leaveRoom').click());
  await p.waitForFunction(()=>!document.querySelector('#history .post'));
  // Occupy the three avatar slots while the inbox is flung to the end.
  await p.evaluate(async()=>{
   waChat.trimImages();window.avatarQueue=[];window.avatarRev=1;await tick()
  });
  await p.waitForFunction(()=>avatarQueue.length===3);
  await p.evaluate(async()=>{
   const list=document.getElementById('contacts');
   list.scrollTop=list.scrollHeight;
   for(let i=0;i<4;i++)await new Promise(done=>requestAnimationFrame(done));
   for(const {id} of avatarQueue.slice())waReply(id,'{}')
  });
  await p.waitForFunction(()=>avatarQueue.length>=6);
  const next=await p.evaluate(()=>avatarQueue.slice(3).map(item=>parseInt(item.jid,10)));
  assert.equal(new Set(next).size,3);
  assert(next.every(index=>index>150),'Scrolled-away rows occupied an avatar slot: '+next);
  await idleLine(p);
  await inboxSearch(p);
  await interruptedOpen(p);
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
}

async function interruptedOpen(p){
 const results=await p.evaluate(async()=>{
  const $=s=>document.querySelector(s),first=()=>$('#chatRows .contact[data-contact]');
  const actions=['#compose','[data-dock="projects"]','#inboxMore','[data-filter="unread"]','search','Back','hide'];
  window.GenieHost.leaveChatTask=()=>window.leftDuringOpen=true;
  const failures=[];
  window.pendingOpens=[];
  const frame=()=>new Promise(done=>requestAnimationFrame(done));
  const resume=()=>{
   Object.defineProperty(document,'hidden',{value:true,configurable:true});
   document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;
   document.dispatchEvent(new Event('visibilitychange'))
  };
  for(const action of actions){
   first().click();first().click();
   if(pendingOpens.length!==1)throw Error('Repeated taps did not share the pending read');
   if(action==='Back')deviceBack();
   else if(action==='search'){
    $('#searchBox').value='Fixture 12';$('#searchBox').dispatchEvent(new Event('input'))
   }else if(action==='hide')resume();
   else $(action).click();
   if(!$('#menu').hidden)$('#veil').click();
   // Even returning to the same inbox must not revive the cancelled read.
   $('[data-dock="chat"]').click();
   if(action==='search'){$('#searchBox').value='';$('#searchBox').dispatchEvent(new Event('input'))}
   $('[data-filter="all"]').click();
   pendingOpens.shift()();
   await frame();
   if($('#glass').classList.contains('thread')||window.leftDuringOpen||window.unexpectedRead)failures.push(action)
  }
  // Native holds and swipes do not send a click. Back dismisses the
  // selection or action without reviving a previous tap on a different row.
  for(const action of ['nativeHold','revealChat']){
   first().click();chatSelection[action](first().nextElementSibling,1);
   if(action==='nativeHold'?!$('#glass').dataset.picking:$('#quickChatAction').hidden)throw Error('Missing '+action);
   deviceBack();pendingOpens.shift()();await frame();
   if($('#glass').classList.contains('thread')||window.unexpectedRead)throw Error('Late open after '+action)
  }
  // Hold both stages of a New Chat open. A cancelled lookup must release
  // its button immediately, and its late reply must leave a retry alone.
  window.lookups=[];$('#compose').click();await frame();
  const contact=()=>[...document.querySelectorAll('#chatRows .waStart')].find(row=>row.textContent.includes('New fixture'));
  contact().click();resume();contact().click();
  if(lookups.length!==2)throw Error('Contact still busy after resume');
  // Refresh the inbox while each of the two bridge requests is pending.
  const pendingContact=contact();
  rev++;await tick();
  lookups.shift()();await frame();
  if(pendingOpens.length||!contact().disabled)throw Error('Stale lookup took over a retry');
  if(contact()!==pendingContact)throw Error('Contact replaced during lookup');
  lookups.shift()();await frame();rev++;await tick();contact().click();
  if(lookups.length||pendingOpens.length!==1||contact()!==pendingContact||!contact().disabled)throw Error('Repeated New Chat tap restarted the read');
  deviceBack();pendingOpens.shift()();await frame();
  if($('#glass').classList.contains('thread')||!contact()||contact().disabled||window.unexpectedRead)throw Error('Late New Chat open after Back');
  contact().click();lookups.shift()();await frame();
  pendingOpens.shift()();delete window.lookups;delete window.pendingOpens;await frame();
  if($('#who strong')?.textContent!=='New fixture'||!$('#glass').classList.contains('thread'))throw Error('New Chat retry failed');
  deviceBack();window.pendingOpens=[];
  const t=first().chatPerson;
  const old=waChat.open(t);deviceBack();
  const fresh=waChat.open(t);
  if(pendingOpens.length!==2)throw Error('Back did not retire the first read');
  pendingOpens.shift()();await old;
  if($('#glass').classList.contains('thread'))failures.push('stale reopen');
  // The inbox can consume the new revision while the older first page
  // is held. The room must show the new tail without a subsequent event.
  const before=stats.thread;
  tail++;rev++;await tick();
  pendingOpens.shift()();delete window.pendingOpens;await fresh;
  if($('#who strong')?.textContent!==t.name)failures.push('fresh reopen');
  if(stats.thread!==before+1||t.posts.length!==24||t.posts.at(-1).id!=='m'+tail||
     !$('#history [data-wa-id="m'+tail+'"]'))failures.push('stale first page');
  deviceBack();
  // A second arrival during the retry should not postpone entry again.
  window.pendingOpens=[];
  const again=waChat.open(t);
  tail++;rev++;await tick();pendingOpens.shift()();
  await new Promise(done=>requestAnimationFrame(done));
  if(pendingOpens.length!==1)throw Error('Expected a single first-page retry');
  tail++;rev++;await tick();pendingOpens.shift()();
  await new Promise(done=>requestAnimationFrame(done));
  if(pendingOpens.length)throw Error('Traffic blocked entry with another first-page retry');
  delete window.pendingOpens;await again;
  if(t.posts.at(-1).id!=='m'+tail||!$('#history [data-wa-id="m'+tail+'"]'))failures.push('busy first page');
  return failures
 });
 assert.deepEqual(results,[]);
 console.log('Interrupted opens, duplicate taps, immediate reopen and arrivals during entry passed')
}

async function idleLine(p){
 // Count only this backing canvas. An obscured line can still be the
 // source for Composer, and removing one of two covers must not unpause it.
 const paints=await p.evaluate(async()=>{
  const strip=document.getElementById('voiceStrip'),ctx=strip.getContext('2d');
  const clear=ctx.clearRect,stage=document.getElementById('stage');
  const raf=window.requestAnimationFrame;
  let count=0,frames=0;
  window.requestAnimationFrame=cb=>raf.call(window,cb.name==='draw'?t=>{frames++;cb(t)}:cb);
  ctx.clearRect=function(...args){count++;return clear.apply(this,args)};
  async function painted(visible){
   const start=performance.now(),before=count;
   do await new Promise(done=>requestAnimationFrame(done));while(performance.now()-start<130);
   const style=getComputedStyle(strip);
   if((style.display!=='none'&&style.visibility==='visible')!==visible)throw Error('Unexpected Magic Line visibility');
   return count>before
  }
  // Count the line's own callbacks over eight display frames, separately from paints.
  async function stripFrames(){
   const before=frames;
   for(let i=0;i<8;i++)await new Promise(done=>requestAnimationFrame(done));
   return frames-before
  }
  try{
   const result=[await painted(true)],awake=await stripFrames();
   agentPeer.providers();result.push(await painted(false));
   const covered=await stripFrames();
   deviceEvent('chatCover','1');agentPeer.back();result.push(await painted(false));
   stage.setAttribute('data-gc','');result.push(await painted(false));
   stage.removeAttribute('data-gc');result.push(await painted(false));
   deviceEvent('chatCover','0');result.push(await painted(true));
   const resumed=await stripFrames();
   deviceEvent('chatCover','1');result.push(await painted(false));
   // Starting and ending a silent preview must resume metering without
   // opening a microphone or requiring any cover to be dismissed.
   const preview=document.getElementById('preview');
   preview.click();result.push(await painted(false));preview.click();
   const limit=performance.now()+1800;
   while(stage.dataset.glitter!=='0.000'&&performance.now()<limit)await new Promise(done=>requestAnimationFrame(done));
   if(stage.dataset.glitter!=='0.000')throw Error('Preview did not settle');
   result.push(await painted(false));
   document.getElementById('spark').click();result.push(await painted(false));
   deviceEvent('chatCover','0');result.push(await painted(true));
   return {result,awake,covered,resumed}
  }finally{delete ctx.clearRect;window.requestAnimationFrame=raf}
 });
 console.log('Idle Magic Line',JSON.stringify(paints));
 assert.equal(paints.awake,8);assert.equal(paints.covered,0);assert.equal(paints.resumed,8);
 assert.deepEqual(paints.result,[true,false,false,true,false,true,false,true,false,true,true],'Hidden idle paint or missing resume');
}

async function inboxSearch(p){
 // Exercise native input separately from the long-chat and media fixtures.
 await p.reload();
 await p.evaluate(()=>deviceInsets(390,900,32,24,0));
 await p.waitForFunction(()=>window.waChat?.rows.length===200&&hasLayer('search'));
 await p.evaluate(()=>document.fonts.ready);
 const frames=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 const type=async text=>{
  await p.waitForFunction(()=>hasLayer('search'));
  await p.evaluate(value=>typeSearch(value),text);
  await p.waitForFunction(value=>waChat.query===value,text)
 };
 const open=async title=>{
  await p.waitForFunction(()=>hasLayer('contacts'));
  await p.evaluate(()=>tapSearchResult());
  await p.locator('#glass.thread').waitFor();
  assert.equal(await p.locator('#who strong').textContent(),title);
  await p.evaluate(()=>deviceBack())
 };
 const row=id=>p.locator('#chatRows [data-contact="wa-'+id+'@s.whatsapp.net"]');
 for(const [dir,name] of [['rtl','משפחת'],['ltr','Fixture']]){
  await p.evaluate(async({dir,name})=>{
   document.querySelector('#stage').dir=dir;
   fixtureChats.forEach((c,i)=>{c.name=name+' '+i;c.text='Preview '+i});
   rev++;await tick()
  },{dir,name});
  await frames();
  const edits=await p.evaluate(async name=>{
   const rows=()=>[...document.querySelectorAll('#chatRows .contact[data-contact]')];
   const original=rows(),before=stats.reads;
   let removed=0;
   for(let i=1;i<=name.length;i++){
    const prior=rows();
    typeSearch(name.slice(0,i));
    removed+=prior.filter(el=>!el.isConnected).length;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
   }
   return {removed,kept:original.filter(el=>el.isConnected).length,reads:stats.reads-before}
  },name);
  console.log('Search prefix',dir,edits);
  assert.equal(edits.kept,200);assert.equal(edits.removed,0);
  const title=name+' 19',preview='Preview 18';
  await row(19).evaluate(el=>{window.kept=el});
  await type(title);assert.equal(await p.locator('#chatRows .contact[data-contact]').count(),11);
  assert(await row(19).evaluate(el=>el===kept));
  await open(title);
  assert.equal(await p.locator('#searchBox').inputValue(),title);
  // Widen, then match a different contact by message body rather than title.
  await type(name+' 1');
  assert.equal(await p.locator('#chatRows .contact[data-contact]').count(),111);
  await row(18).evaluate(el=>{window.kept=el});
  await type(preview);
  assert(await row(18).evaluate(el=>el!==kept&&!kept.isConnected));
  await open(name+' 18');
  assert.equal(await p.locator('#searchBox').inputValue(),preview);
  await type('');assert.equal(await p.locator('#chatRows .contact[data-contact]').count(),200)
 }
}
run().catch(e=>{console.error(e);process.exitCode=1});
