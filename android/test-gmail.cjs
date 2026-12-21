// Exercise only the feed adapter using in-memory transports.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../src/chat/gmail.js'),'utf8');
(async()=>{
 const phone=[],peer=[],events=[],notices=[];
 let paired=false,enabled=false,cancel=false;
 const saved={paired:()=>paired,open:()=>peer.push('open'),request:async(op,data)=>{
  peer.push({op,...data});return {enabled:true}
 }};
 const window={genieProviders:{gmail:saved},chatFeeds:{
  changed:id=>events.push([id,true]),drop:id=>events.push([id,false])
 }};
 const load=()=>vm.runInNewContext(source,{window,stage:{dir:'ltr'},notice:m=>notices.push(m)});
 load();
 assert.equal(window.genieProviders.gmail,saved);
 assert.equal(window.gmailReply,undefined);
 window.GenieGmail={request(ticket,data){
  const q=JSON.parse(data);phone.push(q);
  if(!cancel&&q.op==='open')enabled=!enabled;
  queueMicrotask(()=>window.gmailReply(ticket,JSON.stringify(cancel?{error:'cancelled'}:
    q.op==='send'?{sent:true}:q.op==='thread'?{messages:[]}:q.op==='list'?{chats:[]}:{enabled})))
 }};
 load();
 const gmail=window.genieProviders.gmail;
 assert.equal(gmail,window.geniePhoneGmail);
 assert.equal(await gmail.hasSaved(),false);
 assert.equal((await gmail.request('state')).enabled,false);
 cancel=true;await gmail.open();cancel=false;
 assert.deepEqual(events,[]);assert.deepEqual(notices,[]);
 await gmail.open();
 assert.equal(gmail.paired(),true);
 assert.deepEqual(events,[['gmail',true]]);
 assert.equal((await gmail.request('state')).enabled,true);
 const message={jid:'gm.aa.synthetic',address:'example@example.invalid',text:'draft'};
 await gmail.request('list',{before:'next'});
 await gmail.request('thread',{jid:message.jid});
 assert.equal((await gmail.request('send',message)).error,'confirmation');
 assert.equal((await gmail.request('send',{...message,confirmed:true})).sent,true);
 assert.equal(phone.filter(q=>q.op==='send').length,1);
 assert.equal(phone.at(-3).before,'next');
 for(const query of ['',null,'a\nb','x'.repeat(513)])assert.equal((await gmail.request('search',{query})).error,'invalid');
 await gmail.request('search',{query:' is:unread ',before:'next',text:'never forwarded'});
 assert.deepEqual(phone.at(-1),{op:'search',query:'is:unread',before:'next'});
 paired=true;
 assert.equal((await gmail.request('list',{before:'private'})).error,'cancelled');
 await gmail.request('state');await gmail.open();
 assert.equal(peer.at(-1),'open');
 assert.equal((await gmail.request('send',{...message,confirmed:true})).error,'cancelled');
 assert.equal((await gmail.request('thread',{jid:message.jid})).error,'cancelled');
 assert.equal((await gmail.request('search',{query:'private query'})).error,'cancelled');
 assert(!JSON.stringify(peer).includes('draft')&&!JSON.stringify(peer).includes('private query'));
 await gmail.request('thread',{jid:'aa.peer'});
 assert.equal(peer.at(-1).jid,'aa.peer');
 paired=false;
 await gmail.request('state');
 assert.equal((await gmail.request('thread',{jid:'aa.peer'})).error,'cancelled');
 await gmail.open();
 assert.equal(gmail.paired(),false);
 assert.deepEqual(events.at(-1),['gmail',false]);
 console.log('Gmail phone opt-in, cancellation, explicit send, peer isolation and disconnect passed');
 await phoneUi();
})().catch(e=>{console.error(e);process.exitCode=1});

async function phoneUi(){
 const browser=await require('playwright-core').chromium.launch({channel:'chrome'});
 try{
  const markup=require('../src/chat/build.cjs')();
  const p=await browser.newPage({viewport:{width:410,height:920},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4200);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:markup}):r.abort());
  await p.addInitScript(()=>{
   window.GenieWhatsApp={request(id,json){queueMicrotask(()=>waReply(id,'{"linked":false,"phase":"idle"}'))}};
   window.sent=[];window.searches=[];
   let enabled=false;
   window.GenieGmail={request(id,json){
    const q=JSON.parse(json);
    if(q.op==='open')enabled=!enabled;
    if(q.op==='send')sent.push(q);
    if(q.op==='search')searches.push(q);
    const at=Date.now()-30000;
    const response=({open:{enabled},state:{enabled},list:{chats:[{jid:'gm.ab.synthetic',address:'alex@example.invalid',name:'Mail subject',text:'Mail preview',at,canSend:true}]},
      search:q.query==='none'?{chats:[]}:{chats:[{jid:'gm.cd.synthetic',name:'Found mail',text:'Result',address:'sender@example.invalid',at},
       ...(q.before?[{jid:'gm.ef.synthetic',name:'Next match',text:'Second',address:'sender@example.invalid',at}]:[])],before:q.before?'':'cursor'},
      thread:{messages:[{id:'ab',text:q.jid==='gm.ef.synthetic'?'Found thread':'Example mail',at}]},send:{error:'cancelled'}})[q.op];
    queueMicrotask(()=>gmailReply(id,JSON.stringify(response)))
   }};
  });
  await p.goto('https://example.invalid/');
  await p.evaluate(()=>window.waChat.start());
  await p.getByText('Other message sources',{exact:true}).tap();
  const gmail=p.locator('.feedItem[data-provider=gmail]');
  await gmail.tap();
  const row=p.locator('#chatRows .contact[data-contact]').filter({hasText:'Mail preview'});
  await row.tap();
  await p.getByText('Example mail',{exact:true}).waitFor();
  const draft=p.locator('#draft');
  await draft.fill('synthetic draft');await p.locator('#send').tap();
  await p.waitForFunction(()=>sent.length===1);
  assert(await p.locator('.feedReview').isHidden());
  assert.equal(await p.evaluate(()=>sent[0].text),'synthetic draft');
  assert.equal(await p.evaluate(()=>sent[0]?.confirmed),true);
  assert.equal(await draft.inputValue(),'synthetic draft');
  // An explicit local preference can still request an extra review before sending.
  await p.evaluate(()=>localStorage.setItem('genie.chat.reviewBeforeSend','true'));
  await p.locator('#send').tap();
  await p.locator('.feedReview').waitFor();
  assert.equal(await p.evaluate(()=>sent.length),1);
  await gmail.tap();await p.waitForFunction(()=>sent.length===2);
  assert.equal(await p.evaluate(()=>sent[1]?.confirmed),true);
  assert.equal(await draft.inputValue(),'synthetic draft');
  await p.locator('#leaveRoom').tap();
  await p.evaluate(()=>window.chatFeeds.sources());
  await p.getByText(/Search Gmail Inbox|חיפוש בדואר הנכנס של Gmail/).tap();
  const input=p.locator('[data-gmail-search] input'),submit=p.locator('[data-gmail-search] .waLoad');
  await input.fill('none');
  assert.equal(await p.evaluate(()=>searches.length),0);
  await submit.tap();
  await p.getByText(/No matching Inbox threads|אין תוצאות בדואר הנכנס/).waitFor();
  await input.fill('is:unread');await submit.tap();
  await p.getByText(/More results|תוצאות נוספות/).tap();
  assert.equal(await p.getByText('Found mail',{exact:true}).count(),1);
  assert.deepEqual(await p.evaluate(()=>searches.at(-1)),{op:'search',query:'is:unread',before:'cursor'});
  await p.getByText('Next match',{exact:true}).tap();
  await p.getByText('Found thread',{exact:true}).waitFor();
  await p.locator('#leaveRoom').tap();
  await p.evaluate(()=>window.chatFeeds.sources());await gmail.tap();
  await row.waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  console.log('Gmail standalone UI, thread, explicit send, native cancellation and disconnect passed');
 }finally{await browser.close()}
}
