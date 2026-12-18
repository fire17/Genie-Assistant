// Two isolated app documents. Only the native bridges are synthetic here.
// FriendNativeTest exercises actual Iroh and SQL. Never contact a real number.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{createHash}=require('node:crypto');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const url='https://appassets.androidplatform.net/index.html';
const identity=jid=>createHash('sha256').update('genie.chat.v1|'+jid).digest('hex');
const make=(n,name)=>({
 self:n+'@s.whatsapp.net',lid:n+'@lid',key:String(n).at(-1).repeat(64),name,wa:[],text:[],grants:new Set(),
 rev:1,attempts:[],requests:[]
});
const a=make(15550100001,'Alpha'),b=make(15550100002,'Beta');
const sides=[a,b],errors=[];
let index=0;
const append=(side,text)=>side.wa.unshift({id:String(++index),kind:'text',at:Date.now(),text,mine:false});
const receive=(side,q)=>{
 const other=side.other;
 if(q.op==='state')return {linked:true,phase:'online',rev:side.rev,account:identity(side.self),accountLid:identity(side.lid)};
 if(q.op==='list')return {chats:[{jid:side.jid,name:other.name,...side.wa[0]},{jid:'123456789@g.us',group:true,name:'Group'}]};
 if(q.op==='thread')return {messages:q.jid===side.jid?side.wa:[]};
 if(q.op==='friendSignals'){
  assert.equal(q.jid,side.jid);assert.equal(q.revision,identity(side.self));
  return {messages:side.wa.filter(p=>!p.mine)}
 }
 if(q.op==='send'){
  assert.equal(q.jid,side.jid);
  if(side.cancel)return {error:'cancelled'};
  const msg={at:Date.now(),kind:'text',text:q.text,id:String(++index)};
  side.wa.unshift({...msg,mine:true});other.wa.unshift({...msg,mine:false});side.rev++;other.rev++;
  return {...msg,cached:true}
 }
 return {}
};
function direct(s,q){
 s.requests.push(q.op);
 assert.equal(q.account,identity(s.self));
 const d=s.other;
 if(q.op==='start'){s.grants=new Set(q.peers.filter(k=>s.grants.has(k)));return {key:s.key}}
 if(q.op==='list')return {peers:[...s.grants].map(peer=>({peer,unread:0,at:0,...s.text.at(-1)}))};
 if(q.op==='stop')return {ok:true};
 assert.equal(q.peer,d.key);
 if(q.op==='allow')s.grants.add(q.peer);
 else if(q.op==='revoke')s.grants.delete(q.peer);
 else if(!s.grants.has(q.peer))return {error:'denied'};
 else if(q.op==='thread')return {messages:s.text};
 else if(q.op==='send'){
  s.attempts.push(q.id);assert.match(q.id,/^[a-f0-9]{32}$/);
  if(!d.grants.has(s.key))return {error:'offline'};
  const msg={id:q.id,text:q.text,at:Date.now()};
  if(!d.text.some(m=>m.id===q.id))d.text.push({...msg,mine:false});
  if(s.loseAck)return {error:'offline'};
  s.text.push({...msg,mine:true})
 }
 return {ok:true}
}
async function launch(browser,html,s){
 const p=s.page=await browser.newPage({viewport:{width:s===a?360:320,height:780},isMobile:true,hasTouch:true});
 p.setDefaultTimeout(7100);
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',body:html}):r.abort());
 for(const [name,fn] of Object.entries({fakeWA:receive,fakePeer:direct}))
  await p.exposeFunction(name,q=>{try{return fn(s,q)}catch(e){errors.push(e.message);return {error:'invalid'}}});
 await p.addInitScript(()=>{
  window.GenieHost={
   chatReady(){},chatTask:()=>true,leaveChatTask(){},overlay:()=>false,selected:()=>false,paired:()=>false,
   overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,sharingHealth:()=>false,linkState:()=>'offline',
   linkHealth(){},shareHealth(){},send(){},listen(){},realtime(){},story(){},storyEnabled:()=>false,
   friendRequest:(id,raw)=>fakePeer(JSON.parse(raw)).then(r=>friendReply(id,JSON.stringify(r)))
  };
  window.GenieWhatsApp={request:(id,raw)=>fakeWA(JSON.parse(raw)).then(r=>waReply(id,JSON.stringify(r)))}
 });
 await p.goto(url);
 await p.locator('#chatRows .contact').first().waitFor();
 if(s===b)await p.evaluate(()=>document.querySelector('#stage').dir='ltr')
}
const room=s=>s.page.locator('#chatRows .contact').filter({hasText:s.other.name}).tap();
async function checkRoute(p){
 const route=p.locator('.roomHead .feedRoute');
 const measure=async ime=>{
  const {rect,head,overlaps,gaps,center,hit}=await route.evaluate((button,inset)=>{
   if(inset!=null)deviceInsets(innerWidth,innerHeight,32,24,inset);
   const box=s=>document.querySelector(s).getBoundingClientRect();
   const r=button.getBoundingClientRect(),h=box('.roomHead'),line=box('#stripe');
   const y=line.top+line.height/2,scale=innerWidth/390;
   const overlaps=['#who .face','#who','#waDial','#star','#roomMore','#leaveRoom'].filter(s=>{
    const b=box(s);
    return b.left<r.right&&b.right>r.left&&b.top<r.bottom-.5&&b.bottom>r.top+.5
   });
   return {rect:r.toJSON(),head:h.toJSON(),overlaps,center:y,
    gaps:[(y-box('#history').bottom)/scale,(box('#sendForm').top-y)/scale],
    hit:button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))}
  },ime);
  assert(hit&&rect.left>=head.left&&rect.right<=head.right&&rect.top>=head.top&&rect.bottom<=head.bottom);
  assert.deepEqual(overlaps,[]);
  for(const gap of gaps)assert(Math.abs(gap-21)<1.5,'Magic Line gap '+gap);
  return {center,rect}
 };
 const start=await measure(304);
 const closed=await measure(0);
 assert.deepEqual(start.rect,closed.rect);
 assert(Math.abs(closed.center-start.center-280)<1);
 for(const id of ['genie','whatsapp']){
  await route.tap();
  await p.locator('.feedItem[data-route='+id+']').tap();
  assert.equal(await p.locator('#glass').getAttribute('data-feed-route'),id);
  assert.equal((await measure()).center,closed.center);
 }
}
async function panel(p){
 await p.locator('#roomMore').tap();
 await p.locator('#menu button').filter({hasText:/Genie Direct|ג׳יני ישיר/}).tap()
}
const save=async(s,name)=>{
 if(!process.env.GENIE_UI_DIR)return;
 await s.page.screenshot({path:path.join(process.env.GENIE_UI_DIR,name+'.png')})
};
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'friends-'));
 let browser;
 try{
  const file=path.join(dir,'index.html');
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:path.resolve(__dirname,'..')});
  const html=fs.readFileSync(file,'utf8');
  browser=await chromium.launch({channel:'chrome'});
  a.other=b;b.other=a;a.jid=b.self;b.jid=a.lid;
  for(const s of sides){append(s,'WhatsApp history');await launch(browser,html,s)}
  const A=a.page,B=b.page;
  assert.deepEqual(a.requests,[],'no endpoint for a contact without a grant');
  await A.locator('#chatRows .contact').filter({hasText:'Group'}).tap();
  await A.locator('#roomMore').tap();assert.doesNotMatch(await A.locator('#menu').innerText(),/Genie Direct|ג׳יני ישיר/);
  await A.evaluate(()=>deviceBack());await A.locator('#leaveRoom').tap();
  await room(a);
  await A.locator('#draft').fill('unsent');
  await panel(A);await A.locator('.friendPrimary').waitFor();await save(a,'invite');
  a.cancel=true;await A.locator('.friendPrimary').tap();
  await A.waitForFunction(()=>!document.querySelector('.friendPrimary').disabled);
  assert.equal(a.wa.length,1);assert(!a.grants.size);
  a.cancel=false;await A.locator('.friendPrimary').tap();
  await A.locator('.friendQuiet').waitFor();
  await A.locator('.friendPrimary').tap();assert.equal(await A.locator('#draft').inputValue(),'unsent');
  assert.match(b.wa[0].text,/^✦ Genie Chat · Invite\nGCF1\.I\./);
  const valid=b.wa[0].text,original=a.wa[0].id;
  // A changed binding must not produce an Accept action or a grant.
  b.wa[0].text=valid.slice(0,-45)+(valid.at(-45)==='x'?'y':'x')+valid.slice(-44);
  await room(b);await B.locator('.friendCard').first().tap();
  await B.getByText('Invite via WhatsApp',{exact:true}).waitFor();
  assert.equal(b.grants.size,0);
  // Simulate simultaneous invitations. Both devices have an outstanding
  // offer before the original arrives intact. Neither gets a check yet.
  await B.locator('.friendPrimary').tap();
  await B.getByText('Invitation sent',{exact:true}).waitFor();
  await B.locator('#chatInfo .infoBar button').tap();b.wa[1].text=valid;b.rev++;
  assert.equal(await A.locator('#history .friendCheck').count(),0);
  assert.equal(await B.locator('#history .friendCheck').count(),0);
  await B.locator('#who strong').tap();
  await B.locator('.infoItem').filter({hasText:'Genie Direct'}).tap();
  await B.getByText('Accept via WhatsApp',{exact:true}).waitFor();await save(b,'accept');
  await B.locator('.friendPrimary').tap();
  await B.locator('.friendRoutes').waitFor();await save(b,'connected');
  await B.locator('#chatInfo .infoBar button').tap();
  await A.locator('.feedRoute').waitFor();assert.match(await A.locator('.feedRoute').innerText(),/WhatsApp/);
  assert(a.grants.has(b.key)&&b.grants.has(a.key));
  for(const p of [A,B]){
   await p.locator('#history .friendCheck').waitFor();
   const card=p.locator('#history .friendCard');
   assert.equal(await card.count(),1);
   assert.equal(await card.evaluate(k=>k.closest('.post').dataset.waId),original);
   assert.match(await card.innerText(),p===A?/מחוברים בג׳יני/:/Connected on Genie/);
   assert.equal(await p.locator('#history .post:visible').count(),2)
   await checkRoute(p)
  }
  assert.equal(await A.locator('#draft').inputValue(),'unsent');
  await A.locator('#draft').fill('');
  await A.locator('#history .friendCard').tap();await A.locator('.friendChoice[data-route=genie]').tap();
  await A.locator('#chatInfo .infoBar button').tap();
  await A.reload();await room(a);await A.locator('.feedRoute').filter({hasText:'Genie'}).waitFor();
  await A.locator('#history .friendCheck').waitFor();
  assert.equal(await A.locator('#history .friendCard').count(),1);
  assert.doesNotMatch(await A.locator('#history').innerText(),/GCF1/);
  a.loseAck=true;
  await A.locator('#draft').fill('לילה טוב 🌙');await A.locator('#send').tap();
  await A.locator('#notice').waitFor();
  assert.equal(await A.locator('#draft').inputValue(),'לילה טוב 🌙');
  a.loseAck=false;
  await A.locator('#send').tap();
  await A.locator('#history [data-feed=genie]').waitFor();
  assert.equal(a.attempts.length,2);assert.equal(a.attempts[0],a.attempts[1]);
  assert.equal(b.text.length,1);assert.equal(a.wa.length,4);
  await B.evaluate(()=>friendChanged());await B.getByText('לילה טוב 🌙',{exact:true}).waitFor();
  assert.match(await B.locator('#history').innerText(),/WhatsApp history/);
  await save(a,'thread');await save(b,'thread-en');
  // Old grants carry only a peer key. An invite from a different device
  // beside the original must remain an independent, unchecked card.
  await A.evaluate(path=>{
   const records=JSON.parse(localStorage.getItem(path));
   delete records[0][1].approved;
   localStorage.setItem(path,JSON.stringify(records))
  },'genie.friends.v1.'+identity(a.self));
  const otherDevice=a.wa[1];
  otherDevice.text=otherDevice.text.slice(0,-112)+Buffer.alloc(84,3).toString('base64url');
  await A.reload();await room(a);
  await A.locator('#history .friendCheck').waitFor();
  assert.equal(await A.locator('#history .friendCard').count(),2);
  assert.equal(await A.locator('#history .friendCheck').evaluate(k=>k.closest('.post').dataset.waId),original);
  assert.equal(await A.locator('#history .post:visible .friendCard').count(),2);
  await B.locator('#leaveRoom').tap();
  await B.getByText('לילה טוב 🌙',{exact:true}).first().waitFor();
  assert.equal(await B.locator('#chatRows .contact').count(),2);
  assert.equal(await B.locator('#chatRows .meta [data-source=genie]').count(),1);
  await room(b);await panel(B);await B.locator('.friendQuiet').tap();
  await B.locator('.friendDanger').tap();await B.locator('#chatInfo').waitFor({state:'hidden'});
  assert(!b.grants.size);await B.reload();await B.evaluate(()=>document.querySelector('#stage').dir='ltr');
  await room(b);
  assert.equal(await B.locator('#history .friendCheck').count(),0);
  await panel(B);
  await B.getByText('Invite via WhatsApp',{exact:true}).waitFor();
  assert(!b.grants.size);assert.equal(b.wa.length,4);assert.deepEqual(errors,[]);
  console.log('Genie Direct · private invite, PN ↔ LID approval, cancel, changed invite, crossed invitations on one card, pin, reload, lost receipt retry, one timeline and disconnect passed')
 }catch(err){
  console.error(errors);
  for(const s of sides)if(s.page){
   await save(s,'error-'+s.name);
   console.error(s.name,await s.page.evaluate(()=>document.querySelector('#glass')?.innerText.slice(-400)))
  }
  throw err
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
