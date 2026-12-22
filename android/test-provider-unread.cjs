// One synthetic phone, a paired agent and independent WhatsApp rows. No network.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
function fixture(){
 localStorage.setItem('genie.inbox',JSON.stringify('both'));
 const paired='a'.repeat(64),room='b'.repeat(32),other='c'.repeat(32),at=new Date().setHours(12,0,0,0);
 localStorage.setItem('genie.inbox.lists',JSON.stringify([{id:'custom-focus',name:'Focus',
  members:['pr-phone-'+room,'wa-Delta@s.whatsapp.net']}]));
 const id=n=>n.toString(16).padStart(32,'0');
 const peer={key:paired,scope:'agent',name:'Paired',harness:'Codex',unread:1,
  posts:[{id:id(500),at,text:'Sample'}]};
 window.geniePeerStorage={async item(k,v){
  if(k==='p:'+paired&&v)test.saved=v.unread;
  if(k==='contacts')return [paired];
  if(k==='p:'+paired)return peer
 }};
 window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,
  linkHealth(){},shareHealth(){},pinChat(){},overlayAllowed:()=>false,homeAccess:()=>false,lineMode:()=>'off',
  sharingHealth:()=>false,linkState:()=>'offline',storyEnabled:()=>false,story(){},
  agentAllow:()=>paired,agentNext:()=>test.event?JSON.stringify(test.event):'',
  agentConfirm(){test.event=null;return true},agentRevoke(){}};
 const people=['Alpha','Delta','Archived'].map((name,n)=>({name,jid:name+'@s.whatsapp.net',text:'Test',at,unread:n+1,archived:n===2}));
 window.GenieWhatsApp={request(ticket,raw){
  const {op,jid,text,flag}=JSON.parse(raw);
  if(op==='seen'){
   test.wa.push([jid,flag]);people.find(p=>p.jid===jid).unread=0
  }
  const response={state:{phase:'online',linked:true,rev:1},list:{chats:people.filter(p=>p.name.includes(text||''))}}[op]||{};
  queueMicrotask(()=>waReply(ticket,JSON.stringify(response)))
 }};
 const turns=Array.from({length:85},(_,n)=>n+1),missing=new Set([1,10,85]),more=new Set([200]);
 window.test={room,other,wa:[],calls:[],hidden(value){
  if(value)Object.defineProperty(document,'hidden',{value:true,configurable:true});
  else delete document.hidden;
  document.dispatchEvent(new Event('visibilitychange'))
 },add(n){
  turns.push(n);missing.add(n);genieProvidersChanged()
 },otherReply(){more.add(201);genieProvidersChanged()},
 pages(){
  test.paging=true;test.requests=[];
  while(turns.length<200)turns.push(turns.length+1);
  missing.add(110);missing.add(10);genieProvidersChanged()
 },
 missing:()=>[...missing],mark:()=>test.calls.filter(x=>x.op==='markRepliesRead'),
 async frames(){for(let i=0;i<4;i++)await new Promise(requestAnimationFrame)}};
 function badges(){
  const result={};
  for(const [key,unread] of [[room,missing],[other,more]])if(unread.size)
   result[key]={count:unread.size,through:[id(Math.max(...unread))]};
  return result
 }
 window.GenieProviders={request(ticket,raw){
  const q=JSON.parse(raw);test.calls.push(q);
  let out;
  if(q.op==='state')out={providers:[{id:'codex',status:'ready'}],badges:badges(),rooms:[
   {id:room,provider:'codex',title:'Primary',at},{id:other,provider:'codex',title:'Secondary',at,recordingSeconds:10}]};
  else if(q.op==='thread'){
   const row=(n,mine)=>({id:(mine?'':'a-')+id(n),mine,provider:'codex',text:'Sample '+n,
    status:'done',at:at+n*600,unread:!mine&&missing.has(n)});
   let window=turns.slice(-80);
   if(test.paging){
    const cursor=parseInt(q.before||q.after,16);
    if(cursor){
     test.requests.push(q);
     window=q.before?turns.filter(n=>n<cursor).slice(-24):turns.filter(n=>n>cursor).slice(0,24);
    }
   }
   out={messages:window.flatMap(n=>[row(n,true),row(n,false)])};
   if(test.paging){
    if(window[0]>1)out.before=id(window[0]);
    if(window.at(-1)<turns.at(-1))out.after=id(window.at(-1));
    for(const m of out.messages)if(parseInt(m.id.replace(/^a-/,''),16)<=140)m.at-=86400000;
    if(q.before||q.after){
     if(test.fail){test.fail=false;out={error:'offline'}}
     if(test.hold){test.hold=false;test.release=()=>genieProviderReply(ticket,JSON.stringify(out));return}
    }
   }
  }else if(['visibleReplies','markRepliesRead'].includes(q.op)){
   for(const item of q.entries){
    const unread=item.room===room?missing:more;
    for(const n of unread)if(item.id===id(n)||q.op==='markRepliesRead'&&id(n)<item.id)unread.delete(n)
   }
   out={ok:true,badges:badges()}
  }else out={error:'unexpected'};
  queueMicrotask(()=>genieProviderReply(ticket,JSON.stringify(out)))
 }}
}
async function pages(page,dir){
 const stream=page.locator('#providerHistory'),older=stream.locator('[data-page=before]'),newer=stream.locator('[data-page=after]');
 const post=n=>stream.locator('.received[data-id="a-'+n.toString(16).padStart(32,'0')+'"]');
 const top=()=>stream.evaluate(el=>el.scrollTop=0);
 const frame=()=>page.evaluate(()=>test.frames());
 await page.evaluate(()=>test.pages());await post(200).waitFor();await frame();
 assert.equal(await stream.locator('.post').count(),160);
 assert.equal(await page.evaluate(()=>test.requests.length),0);
 assert.equal(await older.textContent(),dir==='ltr'?'Load older messages':'טעינת הודעות קודמות');
 const find=page.locator('.gcFind'),field=page.locator('.gcFindBar input'),mark=stream.locator('[data-find-hit] mark');
 const header=page.locator('#agentPanel .gcHead');
 const initial=await stream.evaluate(el=>el.scrollTop);
 await find.tap();await field.fill('sample 121');await mark.waitFor();await frame();
 assert.equal(await mark.textContent(),'Sample 121');
 assert.equal(await stream.evaluate(el=>el.scrollTop),0);
 assert.equal(await page.evaluate(()=>test.requests.length),0,'jumping to the first match must not request older pages');
 await page.getByRole('button',{name:dir==='ltr'?'Close search':'סיום החיפוש'}).tap();await frame();
 assert(Math.abs(initial-await stream.evaluate(el=>el.scrollTop))<1.5);
 assert(await header.evaluate(el=>el.scrollWidth<=el.clientWidth));
 await find.tap();await page.locator('.gcFindNav select').selectOption({index:2});await page.locator('.gcFindGo').tap();await frame();
 assert.equal(await page.evaluate(()=>test.requests.length),0,'day jump must not load first history page');
 assert(await post(121).evaluate(el=>{
  const post=el.getBoundingClientRect(),box=el.closest('.prStream').getBoundingClientRect();
  return post.top<box.bottom&&post.bottom>box.top
 }));
 await stream.evaluate((b,top)=>b.scrollTop=top,initial);await frame();
 await page.evaluate(()=>test.hold=true);
 await top();await page.waitForFunction(()=>!!test.release);
 assert(await find.isDisabled());
 await page.keyboard.press('Control+f');assert.equal(await field.count(),0);
 const anchor=await post(121).elementHandle(),y=await anchor.evaluate(el=>el.getBoundingClientRect().top);
 await stream.evaluate(el=>{el.dispatchEvent(new Event('scroll'));el.dispatchEvent(new Event('scroll'))});
 await page.evaluate(()=>test.release());await post(97).waitFor({state:'attached'});await frame();
 assert(await anchor.evaluate((el,y)=>el.isConnected&&Math.abs(el.getBoundingClientRect().top-y)<1.5,y),'retain the viewport anchor across prepend and tail trim');
 await anchor.dispose();
 assert.equal(await page.evaluate(()=>test.requests.length),1);
 assert.equal(await stream.locator('.day').count(),2);
 assert.deepEqual(await page.evaluate(()=>test.missing()),[110,10]);
 await find.tap();await field.fill('Sample 110');await mark.waitFor();await frame();
 assert.deepEqual(await page.evaluate(()=>test.missing()),[110,10],'a temporary search jump consumed an unread reply');
 await page.evaluate(()=>deviceBack());await frame();
 assert.equal(await page.evaluate(()=>test.requests.length),1);
 assert.deepEqual(await page.evaluate(()=>test.missing()),[110,10]);
 await post(110).evaluate(el=>el.scrollIntoView({block:'center'}));
 await page.waitForFunction(()=>!test.missing().includes(110));
 await page.evaluate(()=>test.fail=true);await top();
 await older.filter({hasText:/Retry|חוזר/}).waitFor();
 await older.focus();await page.keyboard.press('Enter');await post(73).waitFor({state:'attached'});await frame();
 assert.equal(await stream.locator('.day').count(),1);
 assert(await stream.evaluate(box=>box.contains(document.activeElement)));
 for(const n of [49,25,1]){await top();await post(n).waitFor({state:'attached'});await frame()}
 assert.equal(await older.count(),0);
 assert(await stream.evaluate(box=>{
  const rows=Array.from(box.querySelectorAll('.post'),el=>el.dataset.id);
  return rows.length===96&&new Set(rows).size===96
 }));
 await page.evaluate(()=>test.add(201));
 await page.waitForFunction(()=>test.calls.at(-1).op==='thread'&&!test.calls.at(-1).before);
 await frame();
 assert.equal(await post(201).count(),0,'a live tail update must leave the older page in place');
 assert.deepEqual(await page.evaluate(()=>test.missing()),[10,201]);
 assert.equal(await page.locator('.prLatest .waPending').textContent(),'1');
 await page.locator('#providerSwitch').tap();
 await page.keyboard.press('Control+f');assert.equal(await field.count(),0);
 const include=page.locator('#providerContext');
 assert(!await include.isChecked());await include.check();
 const handoff=await page.locator('#providerPicker .prPreview').inputValue();
 assert.deepEqual(handoff.match(/Sample \d+/g),['Sample 201','Sample 201'],'only the latest exchange may be proposed');
 await page.locator('.prSheet .prLink').first().tap();
 await newer.tap();await post(72).waitFor({state:'attached'});
 await page.locator('.prLatest .waCatchUp').tap();await post(201).waitFor();
 await page.waitForFunction(()=>!test.missing().includes(201));
 assert.deepEqual(await page.evaluate(()=>test.missing()),[10]);
 assert.equal(await page.locator('#providerDraft').inputValue(),'Unsent draft');
 await page.evaluate(()=>{test.release=null;test.hold=true});await top();
 await page.waitForFunction(()=>!!test.release);
 await stream.evaluate(el=>el.scrollTop=el.scrollHeight);
 await page.evaluate(()=>test.release());await frame();
 assert.equal(await stream.locator('.post').count(),160,'ignore a stale request on scroll reversal');
 await page.evaluate(()=>{test.release=null;test.hold=true});await top();
 await page.waitForFunction(()=>!!test.release)
}
async function run(browser,dir,html){
 const page=await browser.newPage({viewport:{width:375,height:800},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4800);
 await page.route('**/*',r=>r.request().resourceType()==='document'?
  r.fulfill({contentType:'text/html',body:html}):r.abort());
 await page.addInitScript(fixture);await page.goto('https://example.invalid/?phone&messages');
 await page.locator('#stage.in-chat').evaluate((el,d)=>el.dir=d,dir);
 const q=s=>page.locator(s),tap=s=>q(s).tap(),primary=q('[data-contact^="pr-phone-b"]');
 async function kind(name){await tap('#chatKinds');await tap('#chatKinds [data-kind="'+name+'"]')}
 async function mark(open=true){
  if(open)await tap('#inboxMore');
  await q('#menu button').filter({hasText:/^(Mark (all|listed chats) as read|סימון .* כנקרא[ו]?)$/}).tap()
 }
 await q('[data-contact^="wa-Alpha"]').waitFor();
 await primary.waitFor();assert.equal(await primary.locator('.count').textContent(),'3');
 const note=q('[data-contact^="pr-phone-c"] .summary');
 assert.equal(await note.locator('.voicePreview').count(),1);
 assert.match(await note.textContent(),/(?:Voice message|הודעה קולית) \(0:10\)/);
 // A private visit never consumes a phone agent badge or updates a paired
 // agent's locally persisted read position. Closing it restores normal reads.
 for(const [row,history] of [[primary,'#providerHistory .received'],[q('[data-contact^="agent-"]'),'#agentPanel .gcStream .gcBubble']]){
  await row.dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  await tap('#pickBar [data-act=incognito]');
  await q(history).first().waitFor({state:'attached'});await page.evaluate(()=>test.frames());
  assert(await page.evaluate(()=>geniePrivacy.incognito()));
  await tap('#agentPanel .gcBack');
  if(await q('#agentPanel .prHome').isVisible())await tap('#agentPanel .gcBack');
  await row.locator('.count').waitFor();
  assert.equal(await page.evaluate(()=>geniePrivacy.incognito()),false)
 }
 assert.deepEqual(await page.evaluate(()=>[test.calls.filter(q=>q.op==='visibleReplies').length,test.saved??null]),[0,null]);
 await kind('people');await q('#searchBox').fill('Alpha');await mark();
 await page.waitForFunction(()=>test.wa.length);
 assert.deepEqual(await page.evaluate(()=>test.wa),[['Alpha@s.whatsapp.net',false]]);
 assert.deepEqual(await page.evaluate(()=>[test.mark().length,test.saved??null]),[0,null]);
 await kind('agents');await tap('[data-filter=unread]');
 await primary.tap();await page.waitForFunction(()=>!test.missing().includes(85));
 assert.deepEqual(await page.evaluate(()=>test.missing()),[1,10],'opening at the tail must not read old or unrendered answers');
 const stream=q('#providerHistory');
 await q('#providerDraft').fill('Unsent draft');
 await stream.evaluate(el=>el.scrollTop=el.scrollHeight/2);
 await page.evaluate(()=>test.add(86));
 await stream.locator('.received').filter({hasText:'Sample 86'}).waitFor({state:'attached'});
 await page.evaluate(()=>test.frames());
 assert.deepEqual(await page.evaluate(()=>test.missing()),[1,10,86]);
 await tap('#providerSwitch');
 await stream.evaluate(el=>el.scrollTop=el.scrollHeight);await page.evaluate(()=>test.frames());
 assert.deepEqual(await page.evaluate(()=>test.missing()),[1,10,86],'picker covers the history');
 await q('.prSheet .prLink').first().tap();await page.waitForFunction(()=>!test.missing().includes(86));
 await page.evaluate(()=>{test.hidden(true);test.add(87)});
 await page.waitForTimeout(180);
 assert.deepEqual(await page.evaluate(()=>test.missing()),[1,10,87]);
 await page.evaluate(()=>test.hidden(false));await page.waitForFunction(()=>!test.missing().includes(87));
 await page.evaluate(()=>{
  Object.defineProperty(document,'hasFocus',{value:()=>false,configurable:true});
  test.add(88)
 });
 await stream.locator('.received').filter({hasText:'Sample 88'}).waitFor({state:'attached'});
 await page.evaluate(()=>test.frames());
 assert.deepEqual(await page.evaluate(()=>test.missing()),[1,10,88]);
 await page.evaluate(()=>{delete document.hasFocus;window.dispatchEvent(new Event('focus'))});
 await page.waitForFunction(()=>!test.missing().includes(88));
 await tap('#agentPanel .gcBack');
 if(await q('#agentPanel .prHome').isVisible())await tap('#agentPanel .gcBack');
 await primary.waitFor();assert.equal(await primary.locator('.count').textContent(),'2');
 await q('#searchBox').fill('Primary');await tap('#inboxMore');
 await page.evaluate(()=>test.add(89));
 await primary.locator('.count').filter({hasText:'3'}).waitFor();
 await mark(false);
 await page.waitForFunction(()=>test.mark().length===1);
 assert.deepEqual(await page.evaluate(()=>[test.missing(),test.mark()[0].entries.length,test.saved??null]),[[89],1,null]);
 await q('#searchBox').fill('');await mark();
 await page.waitForFunction(()=>test.saved===0&&test.mark().length===2);
 await q('.agentRow.unseen').first().waitFor({state:'detached'});
 assert.deepEqual(await page.evaluate(()=>[test.missing(),test.wa.length,test.mark()[1].entries.length]),[[],1,2]);
 await kind('both');
 await page.evaluate(()=>{test.add(90);test.otherReply()});
 const secondary=q('[data-contact^="pr-phone-c"]');
 await secondary.locator('.count').filter({hasText:'1'}).waitFor();
 await tap('[data-filter=custom-focus]');
 await q('[data-contact^="wa-Delta"]').waitFor();await mark();
 await page.waitForFunction(()=>test.mark().length===3&&test.wa.length===2);
 assert.deepEqual(await page.evaluate(()=>[test.wa[1],test.mark()[2].entries.length,test.missing()]),[['Delta@s.whatsapp.net',false],1,[]]);
 await tap('[data-filter=all]');
 assert.equal(await secondary.locator('.count').textContent(),'1');
 await primary.tap();assert.equal(await q('#providerDraft').inputValue(),'Unsent draft');
 // Language can change while the existing transcript remains mounted.
 const opposite=dir==='ltr'?'rtl':'ltr',today=d=>d==='ltr'?'Today':'היום';
 await q('#providerHistory .day').filter({hasText:today(dir)}).waitFor();
 await page.evaluate(d=>{document.querySelector('#stage').dir=d;genieProvidersChanged()},opposite);
 await q('#providerHistory .day').filter({hasText:today(opposite)}).waitFor();
 await pages(page,opposite);
 await tap('#agentPanel .gcBack');
 if(await q('#agentPanel .prHome').isVisible())await tap('#agentPanel .gcBack');
 await tap('[data-contact^="agent-a"]');
 await page.evaluate(()=>test.release());await page.evaluate(()=>test.frames());
 assert.equal(await q('#providerHistory').count(),0,'ignore a historical response after Back');
 await q('.gcPeerRow[data-day="'+today(opposite)+'"]').waitFor();
 await page.evaluate(d=>{
  document.querySelector('#stage').dir=d;
  test.event={kind:'text',id:'e'.repeat(32),text:'Refresh'};agentPeer.resume()
 },dir);
 await q('.gcPeerRow[data-day="'+today(dir)+'"]').first().waitFor();
 assert(await page.evaluate(()=>test.calls.every(q=>['state','thread','visibleReplies','markRepliesRead'].includes(q.op))));
 assert.deepEqual(errors,[]);await page.close();
 console.log(dir,'phone badges, scoped bulk read, 200-turn paging, anchor, retry, handoff and stale history passed')
}
(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'genie-provider-badges-'));
 let browser;
 try{
  const file=path.join(temp,'app.html');
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:path.resolve(__dirname,'..')});
  const html=fs.readFileSync(file,'utf8');
  browser=await chromium.launch({channel:'chrome'});
  for(const dir of ['ltr','rtl'])await run(browser,dir,html)
 }finally{fs.rmSync(temp,{recursive:true,force:true});await browser?.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
