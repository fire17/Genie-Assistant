// A single device contact across three reserved numbers. All bridges end
// here. No phone, account, address book, external request or carrier.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const markup=require('../src/chat/build.cjs')();
const numbers=['+12025550110','+12025550111','+12025550112','+12025550113'];
function fixture([a,b,c,other]){
 localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{sms:true}}));
 // Keep the initial messages in one calendar minute, even near midnight.
 const at=Math.floor(Date.now()/60000)*60000-60000,name='River';
 const jid=n=>n.slice(1)+'@s.whatsapp.net';
 const card={name,phones:[{number:a,label:'Mobile',primary:true},{number:b,label:'Home'},{number:c,label:'Work'}]};
 const fields=[{label:'Email',type:'Work',value:'card@example.invalid'},{label:'Company',value:'Test Lab'}];
 const records={
  '11@sms':[{phone:b,text:'First home text',at,id:'sms:10'},{phone:b,text:'Home text',at:at+1000,id:'sms:11'}],
  '12@sms':[{phone:c,text:'Work text',at:at+3000,id:'sms:12'}]
 };
 const paged=location.pathname==='/paged';
 const split=location.pathname==='/split-threads';
 if(split)records['14@sms']=[{phone:b,text:'Same line, second thread',at:at+4000,id:'sms:14'}];
 const f=window.multiFixture={sent:[],detail:[],wa:[],contacts:true,lookups:[]};
 f.receive=()=>{
  records['11@sms'].push({phone:b,text:'New home text',id:'sms:13',at:Date.now()+500});
  return smsChanged(true,true)
 };
 window.GenieWhatsApp={request(id,json){
  const q=JSON.parse(json);
  f.wa.push(q);
  if(q.op==='send')f.sent.push(q);
  const result={
   startContact:q.op==='startContact'?{jid:jid(q.phone),name}:undefined,
   state:{linked:true,phase:'online',rev:1,account:'a'.repeat(64)},
   list:{chats:[{jid:location.pathname==='/late'?'98765@lid':jid(a),name,at:at+2000,text:'Primary WA'},{jid:jid(other),name,at,text:'Other person'}]},
   thread:{lastInbound:at+2000,messages:[{id:'wa',kind:'text',at:at+2000,text:q.jid===jid(a)||q.jid==='98765@lid'?'Primary WA':q.jid===jid(b)?'Alternate WA':'Other person'}]}
  }[q.op]||{};
  queueMicrotask(()=>waReply(id,JSON.stringify(result)))
 }};
 window.GenieSms={request(id,json){
  const q=JSON.parse(json);
  if(q.op==='send'||q.op==='sendNumber')f.sent.push(q);
  if(q.op==='contact'&&q.detail)f.detail.push(q.phone);
  const list=Object.entries(records).map(([jid,items])=>{
   const {phone,text,at}=items.at(-1);
   // Two different cards now claim the same WhatsApp number. Neither
   // endpoint may bridge another contact through the shared number.
   const contact=f.conflict?{name,phones:card.phones.filter(x=>x.number===a||x.number===phone)}:card;
   return {jid,phone,text,name,at,lastInbound:at,canSend:true,...(f.contacts&&!f.omitRowCards?{contact}:{})}
  });
  const page={chats:f.empty?[]:f.work||split?list:list.slice(0,1)};
  if(paged&&q.op==='list'){
   f.lookups.push(q);
   page.before='cursor';
   page.chats=[{jid:'90@sms',phone:'Service',text:'Recent unrelated',at:at+5000}];
   if(q.contactPhone===a){page.chats.push(...list);page.contact=card}
  }
  const result={
   state:{enabled:true,contacts:f.contacts,compose:true,contactCards:f.contacts},
   list:page,thread:{messages:records[q.jid]},
   contact:f.contacts&&[a,b,c].includes(q.phone)&&!f.conflict?{contact:q.detail?{...card,fields}:card}:{},
   pickContact:{phone:a,name,contact:card,ticket:'picked-number'},
   selectNumber:{phone:q.phone,ticket:'fixture-ticket'},send:{sent:true},sendNumber:{sent:true}
  }[q.op]||{};
  queueMicrotask(()=>smsReply(id,JSON.stringify(result)))
 }}
}
async function checkMultiNumber(browser){
 const p=await browser.newPage({viewport:{width:390,height:856},isMobile:true,hasTouch:true});
 const errors=[];p.on('pageerror',e=>errors.push(e.stack));p.setDefaultTimeout(5000);p.setDefaultNavigationTimeout(15000);
 try{
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:markup}):r.abort());
  await p.addInitScript(fixture,numbers);
  const [a,b,c]=numbers;
  const q=s=>p.locator(s),tap=s=>q(s).tap(),leave=()=>tap('#leaveRoom');
  const rows=q('#chatRows .contact[data-contact]'),entry=text=>rows.filter({hasText:text});
  const posts=q('#history .post:visible'),draft=q('#draft'),hint=q('.feedSendHint');
  const address=n=>q('#chatInfo [data-route=sms]').filter({hasText:n});
  const sent=()=>p.evaluate(()=>multiFixture.sent);
  const texts=()=>posts.locator('.caption').allTextContents();
  await p.goto('https://example.invalid/');
  await p.evaluate(()=>{document.getElementById('stage').dir='rtl';waChat.start()});
  await entry('Other person').waitFor();await entry('Primary WA').tap();
  await posts.filter({hasText:'Home text'}).last().waitFor();
  await posts.filter({hasText:'Primary WA'}).waitFor();
  assert.deepEqual(await texts(),['First home text','Home text','Primary WA']);
  // The work number first gets a thread while this contact is open.
  // Neither the old data nor the original WhatsApp timeline may disappear.
  await p.evaluate(()=>{multiFixture.work=true;return smsChanged(true,true)});
  await posts.filter({hasText:'Work text'}).waitFor();
  assert.deepEqual(await texts(),['First home text','Home text','Primary WA','Work text']);
  assert((await hint.innerText()).includes(c));
  await leave();await entry('Work text').waitFor();
  assert.equal(await rows.count(),2,'Only verified numbers on the same card should merge');
  await entry('Work text').tap();
  await posts.nth(3).waitFor();
  assert.deepEqual(await texts(),['First home text','Home text','Primary WA','Work text']);
  assert.deepEqual(await posts.evaluateAll(nodes=>nodes.map(x=>x.dataset.contactNumber)),[b,b,a,c]);
  assert.equal(await q('#roomFilters [data-channel=sms]').count(),1);
  assert.equal(await q('#roomFilters [data-channel=whatsapp]').count(),1);
  assert.deepEqual(await posts.locator('.contactLine:visible bdi:last-child').allTextContents(),[b,a,c],
   'Identify each change of number without repeating the same banner');
  assert((await hint.innerText()).includes(c),'Reply follows recent activity rather than card order');
  await draft.fill('Latest');await tap('#send');
  assert.deepEqual(await sent(),[{op:'send',jid:'12@sms',phone:c,text:'Latest'}]);
  await tap('.feedRoute');
  for(const n of [a,b,c])assert.equal(await address(n).count(),1,'One SMS route per number');
  assert.equal(await q('#chatInfo [data-route=sms][aria-pressed=true]').count(),1);
  assert.deepEqual(await q('#chatInfo [data-route=sms] .deviceDigits').evaluateAll(all=>all.map(e=>[e.textContent,getComputedStyle(e).direction])),
   [[a,'ltr'],[b,'ltr'],[c,'ltr']],'Keep the + prefix attached even before a Hebrew SMS rate notice');
  assert.equal(await address(c).getAttribute('aria-pressed'),'true');
  await address(b).tap();await draft.fill('Explicit home');await tap('#send');
  assert.deepEqual((await sent())[1],{op:'send',jid:'11@sms',phone:b,text:'Explicit home'});
  await tap('.feedRoute');await address(c).tap();
  await draft.fill('טיוטה 123');await draft.evaluate(el=>el.setSelectionRange(1,4));
  await p.evaluate(()=>multiFixture.receive());
  await posts.filter({hasText:'New home text'}).waitFor();
  assert.deepEqual(await draft.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el===document.activeElement]),['טיוטה 123',1,4,true]);
  await tap('#send');await address(b).waitFor();
  assert.equal((await sent()).length,2,'Do not retarget a draft to another number without an explicit choice');
  await address(c).tap();await tap('#send');
  assert.deepEqual((await sent())[2],{op:'send',jid:'12@sms',phone:c,text:'טיוטה 123'});
  // The WhatsApp number has never received an SMS on this phone.
  await tap('.feedRoute');await address(a).tap();
  assert.equal((await sent()).length,3);
  await draft.fill('New conversation');await tap('#send');
  assert.deepEqual((await sent())[3],{op:'sendNumber',phone:a,ticket:'fixture-ticket',text:'New conversation'});
  await leave();
  await p.evaluate(()=>chatFeeds.setUnified(false));
  assert.equal(await rows.count(),4);
  await entry('Primary WA').tap();await posts.first().waitFor();
  assert.deepEqual(await texts(),['Primary WA']);
  await leave();
  await p.evaluate(()=>{chatFeeds.setUnified(true);multiFixture.conflict=true;return smsChanged(true,true)});
  assert.equal(await rows.count(),4,'Inconsistent cards cannot form a transitive identity');
  await entry('Primary WA').tap();await posts.first().waitFor();
  assert.deepEqual(await texts(),['Primary WA']);
  await leave();
  await p.evaluate(()=>{multiFixture.conflict=false;return smsChanged(true,true)});
  assert.equal(await rows.count(),2);
  await p.evaluate(()=>{inboxSources.setDefault('sms',false);return smsChanged(true,true)});
  await entry('Primary WA').tap();await posts.filter({hasText:'New home text'}).waitFor();
  assert(await posts.filter({hasText:'Work text'}).isVisible(),'Hidden Main previews must not lose linked messages');
  assert.deepEqual(await p.evaluate(()=>multiFixture.detail),[]);
  await tap('#who strong');await tap('[data-device-card]');
  await q('.deviceCard').waitFor();
  assert.equal(await q('.deviceCard .devicePhone').count(),3);
  await q('.deviceField').filter({hasText:'card@example.invalid'}).waitFor();
  await q('.deviceField').filter({hasText:'Test Lab'}).waitFor();
  assert.equal(await p.evaluate(()=>multiFixture.detail.length),1);
  await q('.deviceNumber').filter({hasText:b}).tap();
  assert((await hint.innerText()).includes(b));
  assert.equal((await sent()).length,4,'A phone number on the device card only selects a destination');
  await tap('.feedRoute');await tap('[data-device-card]');await q('.deviceCard').waitFor();
  assert(!await p.evaluate(()=>JSON.stringify([multiFixture.wa,localStorage,sessionStorage]).includes('card@example.invalid')));
  await p.evaluate(()=>{multiFixture.contacts=false;return smsChanged(true,false)});
  await q('.deviceCard').waitFor({state:'hidden'});
  await entry('Primary WA').tap();await posts.first().waitFor();
  assert.deepEqual(await texts(),['Primary WA'],'Permission loss must drop the previous card and split its numbers');
  assert.equal((await sent()).length,4);
  await leave();
  // A WhatsApp-only history can display a local number label even before
  // the first SMS. Losing access must clear that already painted label.
  await p.evaluate(()=>{multiFixture.contacts=multiFixture.empty=true;return smsChanged(true,true)});
  await entry('Primary WA').tap();await posts.first().waitFor();
  await tap('.feedRoute');await address(b).waitFor();
  assert.equal(await q('#chatInfo [data-route=sms]').count(),3);
  await q('#history .contactLine').waitFor();
  await p.evaluate(()=>{multiFixture.contacts=false;return smsChanged(true,false)});
  await q('#chatInfo').waitFor({state:'hidden'});
  assert.equal(await q('#history .contactLine,#history [data-contact-number]').count(),0,'Clear contact labels after revocation');
  await leave();
  await p.evaluate(()=>{multiFixture.contacts=true;return smsChanged(true,true)});
  await entry('Primary WA').tap();await posts.first().waitFor();await tap('.feedRoute');
  const wa=n=>q('#chatInfo [data-route=whatsapp]').filter({hasText:n});
  const opened=()=>p.evaluate(()=>multiFixture.wa.filter(r=>r.op==='startContact').map(r=>r.phone));
  await wa(b).waitFor();
  for(const n of [a,b,c])assert.equal(await wa(n).count(),1);
  assert.deepEqual(await opened(),[],'Showing phone choices must never probe a sibling account');
  await wa(b).tap();await posts.filter({hasText:'Alternate WA'}).waitFor();
  assert.deepEqual(await opened(),[b]);
  assert.deepEqual(await texts(),['Alternate WA'],'An explicit choice opens the exact WhatsApp account');
  assert((await q('#send').getAttribute('aria-label')).includes(b));
  assert.equal((await sent()).length,4);
  // Both SMS threads are older than the first inbox page. Opening the
  // WhatsApp row should request this contact, without crawling the inbox.
  await p.goto('https://example.invalid/paged');
  await p.evaluate(()=>{document.getElementById('stage').dir='ltr';waChat.start()});
  await entry('Recent unrelated').waitFor();
  await entry('Primary WA').tap();await posts.nth(3).waitFor();
  assert.deepEqual(await texts(),['First home text','Home text','Primary WA','Work text']);
  await p.evaluate(()=>multiFixture.receive());
  await posts.filter({hasText:'New home text'}).waitFor();
  assert.deepEqual(await texts(),['First home text','Home text','Primary WA','Work text','New home text']);
  const lookups=await p.evaluate(()=>multiFixture.lookups);
  assert(lookups.filter(q=>q.contactPhone===a).length>=2);
  assert(!lookups.some(q=>q.before||q.contactPhone&&q.contactPhone!==a));
  assert.deepEqual(await sent(),[]);
  // A targeted lookup can prove the card even if individual summary rows
  // are missing it. Do not detach the open room on the next refresh.
  await p.evaluate(()=>{multiFixture.omitRowCards=true;return smsChanged(true,true)});
  assert.deepEqual(await texts(),['First home text','Home text','Primary WA','Work text','New home text']);
  await p.goto('https://example.invalid/split-threads');
  await p.evaluate(()=>waChat.start());
  await entry('Other person').waitFor();
  assert.equal(await rows.count(),2,'Every verified SMS history belongs to the contact, including two for one line');
  await entry('Same line, second thread').tap();await posts.nth(4).waitFor();
  assert.deepEqual(await texts(),['First home text','Home text','Primary WA','Work text','Same line, second thread']);
  await tap('.feedRoute');
  assert.equal(await address(b).count(),1,'Two histories must not duplicate the destination');
  assert.equal(await address(b).getAttribute('aria-pressed'),'true');
  await address(b).tap();await draft.fill('Current line');await tap('#send');
  assert.deepEqual(await sent(),[{op:'send',jid:'14@sms',phone:b,text:'Current line'}]);
  await p.evaluate(()=>multiFixture.receive());
  await posts.filter({hasText:'New home text'}).waitFor();
  await tap('.feedRoute');await address(b).tap();await draft.fill('Most recent');await tap('#send');
  assert.deepEqual((await sent()).at(-1),{op:'send',jid:'11@sms',phone:b,text:'Most recent'});
  await leave();await tap('#compose');await tap('[data-sms-contact]');
  await posts.filter({hasText:'New home text'}).waitFor();
  assert.deepEqual((await texts()).sort(),['First home text','Home text','Work text','Same line, second thread','New home text','Current line','Most recent'].sort());
  assert((await hint.innerText()).includes(a),'An explicit contact pick keeps the selected number, including a first SMS');
  await draft.fill('Picked primary');await tap('#send');
  assert.deepEqual((await sent()).at(-1),{op:'sendNumber',phone:a,ticket:'picked-number',text:'Picked primary'});
  await leave();await p.evaluate(()=>chatFeeds.setUnified(false));
  assert.equal(await rows.count(),5,'Split view keeps the separate provider records');
  await p.goto('https://example.invalid/late');
  await p.evaluate(()=>{chatFeeds.setUnified(true);waChat.start()});
  await entry('Primary WA').tap();await posts.first().waitFor();
  assert.deepEqual(await texts(),['Primary WA'],'An opaque WhatsApp ID cannot join contacts by display name');
  await p.evaluate(n=>{
   waChat.rows.find(t=>t.jid==='98765@lid').identityPhone=n;
   chatFeeds.checkIdentity()
  },a);
  await posts.nth(2).waitFor();
  assert.deepEqual(await texts(),['First home text','Home text','Primary WA']);
  assert.deepEqual(await sent(),[]);
  assert.deepEqual(errors,[]);
  console.log('Contact numbers, source changes, exact SMS replies, private details, conflict and permission boundaries passed')
 }finally{await p.close()}
}
module.exports=checkMultiNumber;
if(require.main===module)(async()=>{const b=await chromium.launch({channel:'chrome'});try{await checkMultiNumber(b)}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
