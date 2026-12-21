// Synthetic Meta phone bridge. Never reaches a provider or opens a real login.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const html=require('../src/chat/build.cjs')();
function mock({linked,saved,native}){
 window.calls=[];
 window.GenieWhatsApp={request(id,json){
  const q=JSON.parse(json);
  const result=q.op==='state'?{linked,phase:linked?'online':'idle',account:'a'.repeat(64),rev:1}:{chats:[]};
  if(!['state','list'].includes(q.op))calls.push({op:'wa-'+q.op});
  queueMicrotask(()=>waReply(id,JSON.stringify(result)))
 }};
 if(!native)return;
 const providers={instagram:'b'.repeat(32),messenger:'c'.repeat(32)};
 const phase={messenger:saved?'ready':'off',instagram:'off'},at=Date.now()-30000;
 const messages=[{id:'m1',at,text:'Synthetic note',sender:'Aster',mine:false}];
 window.setPhase=(id,value,account)=>{
  phase[id]=value;if(account)providers[id]=account;window.metaChanged(id)
 };
 window.GenieMeta={request(ticket,json){
  const q=JSON.parse(json),id=q.provider,account=providers[id],p=phase[id];
  const done=v=>queueMicrotask(()=>metaReply(ticket,JSON.stringify(v)));
  calls.push(q);
  if(q.op==='state'){
   const exists=!['login','off'].includes(p);
   return done({enabled:p==='ready',saved:exists,phase:p,...(exists?{account}:{})})
  }
  if(q.op==='connect'||q.op==='retry'){
   phase[id]=q.op==='connect'?'login':'connecting';
   return done({phase:phase[id]})
  }
  if(q.account!==account)return done({error:'invalid'});
  if(q.op==='disconnect'){phase[id]='off';return done({ok:true})}
  if(q.op==='list'){
   const more=id==='instagram'&&!q.before;
   const respond=()=>done({chats:[q.before?
    {jid:'secondary',name:'Library',at:at-2000,text:'Read only',canSend:false}:
    {jid:'primary',name:'Orchard',address:'private',at,text:'Synthetic note',group:true,unread:1,canSend:true}],
    more,before:more?at:0});
   if(window.holdList){window.holdList=false;window.finishList=respond;return}
   return respond()
  }
  if(q.op==='thread'){
   if(q.before)return done({messages:[{id:'m0',at:at-900,text:'First post',mine:false}]});
   const respond=()=>done({messages,more:true,before:at});
   if(window.holdThread){window.holdThread=false;window.finishThread=respond;return}
   return respond()
  }
  if(q.op==='send'){
   if(q.text==='uncertain')return done({error:'uncertain'});
   window.ack=()=>{
    messages.push({id:'m2',at:Date.now(),text:q.text,mine:true});
    done({sent:true,id:'m2'})
   };
   return
  }
  done({error:'unsupported'})
 }}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
 try{
  for(const setup of [{native:true},{native:true,linked:true,saved:true},{native:true,saved:true},{native:false}]){
   const p=await browser.newPage({viewport:{width:393,height:851},isMobile:true,hasTouch:true});
   const errors=[];
   p.setDefaultTimeout(3800);
   p.on('pageerror',e=>errors.push(e.message));
   await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
   await p.addInitScript(mock,setup);
   await p.goto('https://example.invalid/');
   await p.evaluate(he=>{document.querySelector('#stage').dir=he?'rtl':'ltr';waChat.start()},!!setup.saved);
   const q=s=>p.locator(s);
   const calls=op=>p.evaluate(op=>calls.filter(q=>q.op===op),op);
   const showSources=async()=>{
    await p.tap('#inboxMore');await q('#menu button').filter({hasText:/Message sources|מקורות הודעות/}).tap()
   };
   const source=id=>q('#chatInfo .feedItem[data-provider='+id+']');
   const chat=id=>q('#chatRows .contact').filter({has:q('.summary [data-source='+id+']')});
   const phase=(id,status,account)=>p.evaluate(args=>setPhase(...args),[id,status,account]);
   if(!setup.native){
    await q('.waGate').waitFor();
    assert.equal(await q('.metaWelcome').count(),0)
   }else if(setup.saved){
    await chat('messenger').waitFor();
    assert.equal((await calls('connect')).length,0);
    assert.equal(await q('.metaWelcome').count(),0);
    await showSources();
    await source('messenger').tap();
    assert.match(await q('.metaHero h3').textContent(),/מחובר/);
    await q('.metaSecondary').tap();await q('.metaSecondary').tap(); // Cancel disconnect.
    assert.equal((await calls('disconnect')).length,0);
    await q('.metaSecondary').tap();await q('.metaDanger').tap();
    await source('messenger').waitFor();
    assert.equal((await calls('disconnect'))[0].account,'c'.repeat(32));
    assert.equal(await chat('messenger').count(),0)
   }else{
    await q('.metaWelcome button[data-source=messenger]').tap();
    assert.match(await q('.metaPrivacy').innerText(),/Unofficial.*encrypted/);
    assert.equal(await q('#chatInfo input').count(),0);
    await q('.metaPrimary').evaluate(el=>el.click());
    assert.equal((await calls('connect')).length,0);
    await q('.metaPrimary').tap();
    assert.deepEqual(await calls('connect'),[{provider:'messenger',op:'connect'}]);
    await phase('messenger','connecting');
    await p.evaluate(()=>{window.holdList=true});
    await phase('messenger','ready');
    await p.waitForFunction(()=>typeof finishList==='function');
    await phase('messenger','ready');
    assert.equal((await calls('list')).length,1);
    assert(await q('.metaHero').isVisible());
    await p.evaluate(()=>finishList());
    await q('#chatInfo').waitFor({state:'hidden'});
    await chat('messenger').tap();
    const posts=q('#history .post[data-feed=messenger]');
    await posts.filter({hasText:'Synthetic note'}).waitFor();
    assert.equal(await posts.locator('.waSender').textContent(),'Aster');
    for(const id of ['photo','camera','record'])assert.equal(await q('#'+id).getAttribute('aria-disabled'),'true');
    await q('#history .feedEarlier').tap();
    await posts.filter({hasText:'First post'}).waitFor();
    assert((await calls('thread')).at(-1).before>0);
    await p.fill('#draft','Hello there');
    await p.tap('#send');
    const optimistic=posts.filter({hasText:'Hello there'});
    await optimistic.locator('.waReceipt[data-status="1"]').waitFor();
    assert.deepEqual(await calls('send'),[{provider:'messenger',op:'send',account:'c'.repeat(32),jid:'primary',text:'Hello there'}]);
    await p.fill('#draft','keep this draft');
    await p.evaluate(()=>ack());
    await p.waitForFunction(()=>calls.filter(q=>q.op==='thread').length>=3);
    await optimistic.locator('.waReceipt[data-status="2"]').waitFor();
    assert.equal(await optimistic.count(),1);
    assert.equal(await p.inputValue('#draft'),'keep this draft');
    const prior=(await calls('list')).length;
    await phase('messenger','connecting');
    await p.tap('#send');
    assert.equal((await calls('send')).length,1);
    assert.equal(await p.inputValue('#draft'),'keep this draft');
    await phase('messenger','ready');
    await p.waitForFunction(count=>calls.filter(q=>q.op==='list').length>count,prior);
    await p.fill('#draft','uncertain');await p.tap('#send');
    await p.waitForFunction(()=>document.querySelector('#draft').value==='uncertain');
    assert.equal((await calls('send')).length,2);
    assert.equal((await calls('read')).length,0);
    await p.tap('#leaveRoom');
    await showSources();
    await source('instagram').tap();await q('.metaPrimary').tap();
    await phase('instagram','challenge');
    await q('.metaHero h3').filter({hasText:'Verification'}).waitFor();
    await phase('instagram','offline');
    await q('.metaPrimary').filter({hasText:'Retry'}).tap();
    assert.equal((await calls('retry'))[0].provider,'instagram');
    await phase('instagram','ready');
    await chat('instagram').waitFor();
    assert.equal(await q('#chatRows .contact').filter({hasText:'Orchard'}).count(),2);
    await q('#chatRows .waLoad').filter({hasText:'Instagram'}).tap();
    await q('#chatRows .contact').filter({hasText:'Library'}).tap();
    await q('#glass[data-telegram-readonly]').waitFor();
    await p.tap('#leaveRoom');
    await p.evaluate(()=>{window.holdThread=true});
    await chat('messenger').tap();
    await p.waitForFunction(()=>typeof finishThread==='function');
    await phase('messenger','ready','d'.repeat(32));
    await p.waitForFunction(()=>calls.some(q=>q.op==='list'&&q.account==='d'.repeat(32)));
    await p.evaluate(()=>finishThread());
    await chat('messenger').tap();
    assert.equal(await p.inputValue('#draft'),'');
    assert(!await p.evaluate(()=>/Synthetic note|Hello there|uncertain/.test(JSON.stringify(localStorage))));
    assert.deepEqual(await p.evaluate(()=>calls.filter(q=>q.op.startsWith('wa-'))),[])
   }
   assert.deepEqual(errors,[]);
   await p.close()
  }
  console.log('Meta phone onboarding, account isolation, shared rooms, paging and send passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
