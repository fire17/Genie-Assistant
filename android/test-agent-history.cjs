// Exercise the real receipt drain and provider snapshots without any network,
// device, account or persistent data. Assert work counts, not machine timings.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const html=require('../src/chat/build.cjs')();
function fixture(){
 const key='a'.repeat(64),room='b'.repeat(32),other='c'.repeat(32),at=Date.now()-250000;
 const id=n=>n.toString(16).padStart(32,'0');
 const post=(n,extra={})=>({id:id(n+1),at:at+n*1000,mine:n%2===0,text:'Message '+n+' · '+'sample '.repeat(8),...extra});
 const peer={key,scope:'agent',name:'Paired',harness:'Codex',unread:0,posts:Array.from({length:250},(_,n)=>
  post(n,{status:n%2===0?'stored':undefined,reaction:n%4===1?'👍':''}))};
 for(let n=0;n<40;n++)peer.posts[n].at=new Date(n<30?2021:2022,3,2,12,0,n).getTime();
 peer.posts[42].text='Long message. '.repeat(120)+'Target [4.2] · ג׳יני [4.2]';
 const queue=[];
 window.geniePeerStorage={async item(k,value){
  if(k==='p:'+key&&value?.posts.at(-1)?.text==='Held send'){
   return new Promise((_,reject)=>sample.failSave=()=>reject(Error('storage')))
  }
  if(k==='p:'+key&&value)sample.savedUnread=value.unread;
  if(k==='contacts')return [key];
  if(k==='p:'+key)return peer
 }};
 window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,
  agentAllow:()=>key,agentNext:()=>queue.length?JSON.stringify(queue[0]):'',
  agentConfirm(){queue.shift();return true},agentRevoke(){}};
 const message=n=>post(n,{provider:'codex',status:'done'});
 const messages=Array.from({length:158},(_,n)=>message(n));
 messages[42].extras={steps:[{tool:'media_info'}]};
 let done;
 window.GenieProviders={request(ticket,raw){
  const {op,room:target}=JSON.parse(raw);
  if(op==='thread')sample.reads.push(target);
  const result=op==='state'?{chatTools:true,agentTools:true,
   providers:[{id:'codex',status:'ready'}],
   rooms:[{id:room,provider:'codex',title:sample.title,at:messages.at(-1).at},
    {id:other,provider:'codex',title:'Other',at:at-1000}].slice(sample.removed?1:0)}:
   op==='thread'?{messages:target===other?[message(999)]:messages,pending:false}:{error:'unexpected'};
  const snapshot=JSON.stringify(result);
  const reply=()=>{
   genieProviderReply(ticket,snapshot);
   if(op==='thread'&&done){requestAnimationFrame(done);done=null}
  };
  if(op==='thread'&&sample.slow)sample.slow.push(reply);
  else if(op==='state'&&sample.hold){sample.hold=false;sample.release=reply}
  else queueMicrotask(reply)
 }};
 window.sample={messages,message,room,other,title:'Phone',reads:[],hidden(value){
  if(value)Object.defineProperty(document,'hidden',{value:true,configurable:true});
  else delete document.hidden;
  document.dispatchEvent(new Event('visibilitychange'))
 },async refresh(){
  await new Promise(resolve=>{done=resolve;genieProvidersChanged()})
 },async drain(entries){
  queue.push(...entries);agentPeer.resume();
  while(queue.length)await new Promise(requestAnimationFrame)
 },id};
}
async function pairedSearch(page,dir){
 const row=page.locator('.agentRow[data-contact^="agent-a"]'),search=page.locator('#searchBox');
 const term=dir==='ltr'?'target [4.2]':'גיני [4.2]',hit=page.locator('.gcBubble[data-search-hit]');
 const jump=page.locator('.gcRule .waCatchUp'),back=page.locator('#agentPanel .gcBack');
 const count=n=>page.waitForFunction(n=>sample.savedUnread===n&&
  document.querySelector('.gcRule .waPending:not([hidden])')?.textContent===String(n),n);
 const centered=()=>hit.evaluate(el=>{
  const box=el.closest('.gcStream').getBoundingClientRect(),mark=el.querySelector('mark').getBoundingClientRect();
  return Math.abs(mark.top+mark.height/2-box.top-box.height/2)<8
 });
 await search.fill(term);
 await row.tap();await count(12);
 assert(await centered(),'open at the matching words even inside a tall message');
 assert.equal(await hit.locator('mark').textContent(),dir==='ltr'?'Target [4.2]':'ג׳יני [4.2]');
 assert(await hit.evaluate(b=>b===document.activeElement&&b.dataset.id===sample.id(43)));
 assert.equal(await hit.getAttribute('aria-description'),dir==='ltr'?'Search result':'תוצאת חיפוש');
 const draft=page.locator('#agentPanel .chatDraft'),find=page.locator('.gcFindBar input');
 const countText=page.locator('.gcFindBar [role=status]'),selected=page.locator('.gcText[data-find-hit]');
 const before=await hit.locator('mark').elementHandle();
 const beforeTop=await before.evaluate(el=>el.getBoundingClientRect().top);
 await draft.fill('Unsent');await draft.press('Control+f');
 assert.equal(await find.getAttribute('aria-label'),dir==='ltr'?'Find in loaded messages':'חיפוש בהודעות שנטענו');
 await find.fill(term);await countText.filter({hasText:'1 / 1'}).waitFor();
 assert.equal(await selected.locator('mark').textContent(),dir==='ltr'?'Target [4.2]':'ג׳יני [4.2]');
 await find.fill('Hidden');await countText.filter({hasText:'1 / 12'}).waitFor();
 assert.equal(await selected.textContent(),'Hidden 11');
 await find.press('Enter');assert.equal(await selected.textContent(),'Hidden 10');
 await find.press('Shift+Enter');assert.equal(await selected.textContent(),'Hidden 11');
 assert(await page.locator('.gcFindBar').evaluate(b=>{
  b.style.width='320px';
  const fits=b.scrollWidth<=b.clientWidth&&b.querySelector('input').clientWidth>=80;
  b.style.width='';return fits
 }));
 await page.evaluate(()=>sample.drain([{kind:'text',id:sample.id(710),text:'Later arrival'}]));
 await page.waitForFunction(()=>sample.savedUnread===13);
 assert.equal(await selected.textContent(),'Hidden 11');
 await find.press('Escape');
 assert.equal(await selected.count(),0);assert.equal(await draft.inputValue(),'Unsent');
 assert(await draft.evaluate(el=>el===document.activeElement));
 assert(await before.evaluate((el,top)=>el.isConnected&&Math.abs(el.getBoundingClientRect().top-top)<1.5,beforeTop),
  'preserve the original inbox highlight and position');await before.dispose();
 await count(13);assert(await centered(),'a new arrival must not replace the search anchor');
 await back.tap();
 assert.equal(await hit.count(),0);assert.equal(await search.inputValue(),term);
 assert(await row.evaluate(el=>el===document.activeElement));
 await search.press('Enter');await count(13);assert(await centered());
 const days=page.locator('.gcFindNav select'),go=page.locator('.gcFindGo');
 await page.locator('.gcFind').tap();
 assert.equal(await days.getAttribute('aria-label'),dir==='ltr'?'Loaded days':'ימים שנטענו');
 const options=await days.locator('option').allTextContents();
 const index=options.findIndex(name=>name.includes('2022'));
 assert(index>0&&options.some(name=>name.includes('2021')));
 // These adjacent batches share a day and month. Keep distinct dividers.
 assert.deepEqual(await page.locator('.gcPeerRow[data-day]').evaluateAll(rows=>rows.slice(0,2).map(el=>el.dataset.day)),['2.4.2021','2.4.2022']);
 assert(await go.isDisabled());await days.selectOption({index});await go.tap();
 await count(13);
 assert(await page.locator('.gcBubble:focus').evaluate(el=>el.dataset.id===sample.id(31)&&
  Math.abs(el.closest('.gcPeerRow').getBoundingClientRect().top-el.closest('.gcStream').getBoundingClientRect().top)<22));
 await page.locator('.gcFind').tap();await find.fill(term);await countText.filter({hasText:'1 / 1'}).waitFor();
 assert.equal(await go.textContent(),dir==='ltr'?'Go to message':'מעבר להודעה');
 // Shrink only after selection, as when the keyboard finishes opening.
 const pane=page.locator('#agentPanel');
 await pane.evaluate(el=>el.style.height='420px');
 await page.waitForFunction(()=>{
  const mark=document.querySelector('.gcText[data-find-hit] mark').getBoundingClientRect();
  const box=document.querySelector('.gcStream').getBoundingClientRect();
  return box.height<270&&mark.top>=box.top&&mark.bottom<=box.bottom
 });
 await pane.evaluate(el=>el.style.height='');
 await go.tap();await count(13);assert(await centered());
 assert(await hit.evaluate(el=>el===document.activeElement));assert.equal(await draft.inputValue(),'Unsent');
 await page.locator('.gcText').getByText('Hidden 4',{exact:true}).evaluate(el=>{
  el.closest('.gcPeerRow').scrollIntoView({block:'end'});el.closest('.gcStream').scrollTop+=13
 });
 await count(8);
 await jump.tap();await page.waitForFunction(()=>sample.savedUnread===0);
 // The attachment sheet makes history inert even at the latest message.
 await page.locator('#agentPanel .chatFile').tap();await page.locator('.chatAttachMask').waitFor();
 await page.keyboard.press('Control+f');assert.equal(await find.count(),0);
 await page.evaluate(()=>sample.drain([{kind:'text',id:sample.id(711),text:'While covered'}]));
 await page.locator('.gcPeerRow').last().filter({hasText:'While covered'}).waitFor();
 assert.equal(await page.evaluate(()=>sample.savedUnread),1);
 await page.locator('.chatAttachMask .gcFinish').tap();await page.waitForFunction(()=>sample.savedUnread===0);
 await back.tap();
 // The oldest result can be evicted by an arrival between render and tap.
 const oldest=await row.evaluate(el=>el.chatPerson.posts[0].text.split(' · ')[0]+' ·');
 await search.fill(oldest);
 const stale=await row.elementHandle();
 await page.evaluate(()=>sample.drain([{kind:'text',id:sample.id(712),text:'Window advanced'}]));
 await row.waitFor({state:'detached'});
 await stale.evaluate(el=>el.click());await stale.dispose();
 assert(await page.locator('#agentPanel').isHidden());
 assert.equal(await page.evaluate(()=>sample.savedUnread),1,'a stale hit must not read new arrivals');
 assert.deepEqual(await page.evaluate(()=>sample.reads),[],'local hits never fetch provider history');
 await search.fill('')
}
async function run(browser,dir){
 const page=await browser.newPage({viewport:{width:375,height:800},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(5500);
 await page.route('**/*',route=>route.request().resourceType()==='document'?
  route.fulfill({contentType:'text/html',body:html}):route.abort());
 await page.addInitScript(fixture);await page.goto('https://example.invalid/?phone&messages');
 await page.locator('#stage.in-chat').evaluate((el,d)=>el.dir=d,dir);
 await page.locator('.agentRow[data-contact^="agent-a"]').tap();
 const paired=await page.locator('.gcStream').evaluate(async box=>{
  const {id,drain}=sample,header=document.querySelector('.gcWho').firstChild;
  box.scrollTop=box.scrollHeight/3;
  const top=box.scrollTop;
  let edits=0;
  const observer=new MutationObserver(records=>edits+=records.filter(r=>r.target.closest?.('.gcReact')).length);
  observer.observe(box,{childList:true,subtree:true});
  const start=performance.now();
  await drain(Array.from({length:24},(_,n)=>({kind:'receipt',id:id(n*2+1),token:id(300+n),status:'delivered'})));
  const ms=Math.round(performance.now()-start);
  observer.disconnect();
  const delivered=box.querySelectorAll('.gcMessageReceipt[data-status="delivered"]').length;
  const drift=Math.abs(box.scrollTop-top);
  await drain([{kind:'reaction',id:id(500),target:id(249),emoji:'🎉'}]);
  const reaction=box.querySelector('[data-id="'+id(249)+'"] .gcReact').textContent;
  await drain([{kind:'text',id:id(501),text:'New arrival'}]);
  return {ms,delivered,edits,drift,reaction,rows:box.children.length,tail:box.lastChild.dataset.id,
   retainedHeader:header.isConnected}
 });
 await page.waitForFunction(()=>sample.savedUnread===1&&document.querySelector('.gcRule .waPending')?.textContent==='1');
 await page.locator('.gcRule .waCatchUp').tap();
 await page.waitForFunction(()=>sample.savedUnread===0&&document.querySelector('.gcRule .waCatchUp')?.hidden);
 const background=await page.locator('.gcStream').evaluate(async box=>{
  box.scrollTop=box.scrollHeight/3;
  await new Promise(requestAnimationFrame);
  sample.hidden(true);
  let hiddenEdits=0;
  const observer=new MutationObserver(records=>hiddenEdits+=records.length);
  observer.observe(box,{childList:true,subtree:true});
  const {id,drain}=sample;
  await drain(Array.from({length:12},(_,n)=>({kind:'text',id:id(600+n),text:'Hidden '+n})));
  observer.disconnect();
  const unread=sample.savedUnread;
  sample.hidden(false);
  return {hiddenEdits,unread}
 });
 await page.waitForFunction(()=>document.querySelector('.gcStream .gcPeerRow:last-child').textContent.includes('Hidden 11'));
 await page.locator('#agentPanel .gcBack').tap();
 await pairedSearch(page,dir);
 // Reopening during a write at capacity temporarily displaces the oldest row.
 // On rollback the entire retained window must return in the same order.
 await page.locator('.agentRow[data-contact^="agent-a"]').tap();
 const order=()=>page.locator('.gcPeerRow').evaluateAll(rows=>rows.map(row=>row.dataset.id));
 const original=await order();
 assert.equal(original.length,250);
 await page.locator('.gcEdit textarea').fill('Held send');
 await page.locator('.gcEdit .gcSend').tap();
 await page.waitForFunction(()=>sample.failSave);
 await page.locator('.gcWho').tap();await page.locator('.gcBack').tap();
 await page.evaluate(async()=>{sample.failSave();await new Promise(requestAnimationFrame)});
 assert.deepEqual(await order(),original);
 assert.equal(await page.locator('.gcEdit textarea').inputValue(),'Held send');
 await page.locator('.gcBack').tap();
 async function holdState(){
  await page.evaluate(()=>{sample.release=null;sample.hold=true;genieProvidersChanged()});
  await page.waitForFunction(()=>sample.release)
 }
 const release=()=>page.evaluate(async()=>{
  const before=sample.reads.length;
  sample.release();await new Promise(requestAnimationFrame);
  return sample.reads.length-before
 });
 // Keep the first thread request in flight while several state updates
 // arrive. The same-ID edit needs one reconciliation after first paint.
 await page.evaluate(()=>{sample.slow=[]});
 await page.locator('.agentRow[data-contact^="pr-phone-b"]').tap();
 await page.evaluate(()=>{sample.messages.at(-1).text='New revision'});
 for(let n=0;n<4;n++){await holdState();assert.equal(await release(),0,'identical state must not restart the initial read')}
 const releaseThread=index=>page.evaluate(async index=>{
  sample.slow[index]();await new Promise(requestAnimationFrame);
  return sample.slow.length
 },index);
 assert.equal(await releaseThread(0),2);
 await page.locator('#providerHistory .post').nth(157).waitFor();
 const tail=page.locator('#providerHistory .caption').last();
 assert.match(await tail.textContent(),/^Message 157 /);
 assert(await page.locator('#providerSwitch').isEnabled());
 assert.equal(await releaseThread(1),2);
 assert.equal(await tail.textContent(),'New revision');
 // A changed room must still supersede a stale read even mid-refresh.
 await holdState();assert.equal(await release(),1);
 await page.evaluate(()=>{const m=sample.messages.at(-1);m.at++;m.text='Newest revision'});
 await holdState();assert.equal(await release(),1);
 await releaseThread(3);await releaseThread(2);
 assert.equal(await tail.textContent(),'Newest revision');
 await holdState();assert.equal(await release(),1);
 await page.evaluate(()=>{sample.hidden(true);sample.messages.at(-1).text='New in background';sample.hidden(false)});
 await page.waitForFunction(()=>sample.slow.length===6);
 await releaseThread(5);await releaseThread(4);
 assert.equal(await tail.textContent(),'New in background');
 await page.evaluate(()=>{delete sample.slow});
 const provider=await page.locator('#providerHistory').evaluate(async box=>{
  const {messages,message,refresh}=sample,rows=()=>[...box.querySelectorAll('.post')];
  const initial=rows(),activity=initial[42].querySelector('details');
  activity.open=true;activity.scrollIntoView({block:'center'});
  await new Promise(requestAnimationFrame);
  const top=initial[42].getBoundingClientRect().top;
  messages.push(message(158),message(159));await refresh();
  const retained=initial.filter(row=>row.isConnected).length;
  const open=!!box.querySelector('details[open]');
  const drift=Math.abs(rows()[42].getBoundingClientRect().top-top);
  const previous=rows();
  messages[159].text='Edited in place';messages[110].status='cancelled';
  await refresh();
  const edited=rows().at(-1).querySelector('.caption').textContent==='Edited in place';
  const status=!!rows()[110].querySelector('.prDelivery');
  const replaced=previous.filter(row=>!row.isConnected).length;
  const prior=rows(),oldTop=prior[42].getBoundingClientRect().top;
  messages.splice(0,2);messages.push(message(160),message(161));await refresh();
  return {retained,open,drift,edited,status,replaced,afterTrim:prior.filter(row=>row.isConnected).length,
   trimDrift:Math.abs(rows()[40].getBoundingClientRect().top-oldTop),rows:rows().length,days:box.querySelectorAll('.day').length}
 });
 const searchButton=page.locator('.gcFind'),field=page.locator('.gcFindBar input');
 const result=page.locator('.prContent[data-find-hit]'),counts=page.locator('.gcFindBar [role=status]');
 const requests=await page.evaluate(()=>sample.reads.length);
 const heading=await page.locator('#providerHistory .prActivity summary').first().innerText();
 await searchButton.tap();await field.fill(heading);await counts.filter({hasText:'0 / 0'}).waitFor();
 await field.fill('Message 999');await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 assert.equal(await result.count(),0);assert.equal(await page.evaluate(()=>sample.reads.length),requests);
 await field.fill('Edited in place');await result.waitFor();
 await page.evaluate(async()=>{sample.messages.find(m=>m.text==='Edited in place').text='Revised';await sample.refresh()});
 await counts.filter({hasText:'0 / 0'}).waitFor();assert.equal(await result.count(),0);
 assert(await page.locator('.gcFindGo').isHidden());
 await field.press('Control+Enter');assert(await field.isVisible(),'a removed match cannot be opened');
 await page.evaluate(()=>agentPeer.back());
 assert(await searchButton.evaluate(b=>b===document.activeElement));
 assert(await page.locator('#providerHistory details[open]').count());
 const beforeJump=await page.evaluate(async()=>{
  sample.messages[0].at=new Date(2020,2,12,12).getTime();await sample.refresh();
  return sample.reads.length
 });
 await searchButton.tap();
 const days=page.locator('.gcFindNav select');
 await days.selectOption({label:(await days.locator('option').allTextContents()).find(d=>d.includes('2020'))});
 await page.locator('.gcFindGo').tap();
 assert(await page.locator('#providerHistory .post').first().evaluate(row=>row.contains(document.activeElement)));
 assert.equal(await page.evaluate(()=>sample.reads.length),beforeJump,'choosing the oldest loaded day must not fetch history');
 await searchButton.tap();await field.fill('Revised');await result.waitFor();
 await field.press('Control+Enter');
 assert.equal(await field.count(),0);
 assert(await page.locator('#providerHistory .prBubble:focus').evaluate(el=>el.textContent.includes('Revised')));
 assert.equal(await page.evaluate(()=>sample.reads.length),beforeJump,'target must already be loaded');
 // Release an in-flight state snapshot after hiding, then again after opening
 // another room. Neither should issue a second, unsolicited thread request.
 await holdState();await page.evaluate(()=>sample.hidden(true));
 background.hiddenReads=await release();
 await page.evaluate(()=>{sample.messages.at(-1).text='After resume';sample.hidden(false)});
 await page.locator('#providerHistory .caption').filter({hasText:'After resume'}).waitFor();
 await holdState();
 await searchButton.tap();await field.fill('After resume');await result.waitFor();
 const old=await page.locator('.gcFindBar button').last().elementHandle();
 await page.evaluate(()=>agentPeer.open({providerRoom:'phone:'+sample.other}));
 await page.locator('#providerHistory .caption').filter({hasText:'Message 999'}).waitFor();
 assert.equal(await field.count(),0);assert.equal(await result.count(),0);
 await searchButton.tap();await field.fill('Message 999');await result.waitFor();
 await old.evaluate(el=>el.click());await old.dispose();
 assert.equal(await result.count(),1,'stale controls cannot close another room’s search');
 await field.press('Escape');
 background.duplicateReads=await release();
 await page.locator('#agentPanel .gcBack').tap();
 if(await page.locator('#agentPanel .prHome').isVisible())await page.locator('#agentPanel .gcBack').tap();
 await page.locator('#agentPanel').waitFor({state:'hidden'});
 await holdState();
 const inbox=await page.locator('.agentRow[data-contact^="pr-phone-b"]').elementHandle();
 await release();background.keptInboxRow=await inbox.evaluate(el=>el.isConnected);
 await inbox.dispose();
 await page.evaluate(()=>sample.title='Renamed room');
 await holdState();await release();
 await page.locator('.agentRow[data-contact^="pr-phone-b"]').filter({hasText:'Renamed room'}).waitFor();
 // Agent activity must leave the hidden Chat tab alone. A revoked room
 // must still disappear immediately, even if the tab never becomes visible.
 const tab=async name=>page.locator('[data-dock='+name+']').tap();
 const pairedRow=page.locator('.agentRow[data-contact^="agent-a"]');
 const phoneRow=page.locator('.agentRow[data-contact^="pr-phone-b"]');
 await tab('projects');
 await page.locator('#inbox[hidden]').waitFor({state:'attached'});
 const prior=await pairedRow.elementHandle();
 await page.evaluate(async()=>{
  sample.title='Updated while away';
  await sample.drain(Array.from({length:6},(_,n)=>({kind:'text',id:sample.id(800+n),text:'While away '+n})))
 });
 await holdState();await release();
 background.keptHiddenRow=await prior.evaluate(el=>el.isConnected);
 await prior.dispose();
 await tab('chat');
 // Incoming activity must refresh the underlying timeline and unread
 // count while the unsent draft remains the visible inbox preview.
 await pairedRow.filter({hasText:'Held send'}).waitFor();
 await page.waitForFunction(()=>document.querySelector('.agentRow[data-contact^="agent-a"]')?.chatPerson.posts.at(-1)?.text==='While away 5');
 assert.equal(await pairedRow.locator('.count').textContent(),'6');
 await phoneRow.filter({hasText:'Updated while away'}).waitFor();
 await tab('projects');
 await page.evaluate(()=>sample.removed=true);
 await holdState();await page.evaluate(()=>sample.hidden(true));
 await release();
 assert.equal(await phoneRow.count(),0);
 await page.evaluate(()=>sample.hidden(false));
 await tab('chat');
 assert.equal(await phoneRow.count(),0);
 console.log(dir,JSON.stringify({paired,provider,background}));
 await page.context().close();
 assert.deepEqual(errors,[]);
 assert.equal(paired.delivered,24);assert.equal(paired.edits,0);
 assert.equal(paired.reaction,'🎉');assert.equal(paired.rows,250);
 assert.equal(paired.tail,(501).toString(16).padStart(32,'0'));
 assert(paired.retainedHeader&&paired.drift<=1);
 assert.equal(provider.retained,158);assert(provider.open&&provider.drift<=1);
 assert(provider.edited&&provider.status);assert(provider.replaced<=2);
 assert.equal(provider.afterTrim,158);assert(provider.trimDrift<=1);
 assert.equal(provider.rows,160);assert(provider.days>=1&&provider.days<=2);
 assert.deepEqual(background,{hiddenEdits:0,unread:12,hiddenReads:0,duplicateReads:0,keptInboxRow:true,keptHiddenRow:true})
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{for(const dir of ['ltr','rtl'])await run(browser,dir)}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
