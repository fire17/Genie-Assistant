// The fixture is the only bridge. No real group, participants or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-polls-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(4100);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const alice={jid:'111@s.whatsapp.net',name:'אלה'},ben={jid:'222@lid',name:'בן'},
    team={jid:'100@g.us',group:true,name:'הטיול שלנו',at:Date.now()};
   window.requests=[];window.approve=false;
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=r.text?[]:[{...alice,at:Date.now()}];break;
     case 'thread':v.messages=window.ballot?[window.ballot]:[];break;
     case 'createPoll':
      if(!window.approve){v.error='cancelled';break}
      window.ballot={id:'poll',at:Date.now(),kind:'poll',mine:true,text:r.text,poll:{options:r.options,max:r.flag?0:1,voters:0,counts:[0,0,0],mine:[false,false,false]}};
      v.id='poll';break;
     case 'votePoll':{
      const poll=window.ballot.poll;
      poll.mine=poll.options.map(o=>r.options.includes(o));poll.counts=poll.mine.map(Number);poll.voters=Number(!!r.options.length);
      v.id='vote';break
     }
     case 'addressBook':v={contacts:[alice,{name:'חדש',jid:'15550100123@s.whatsapp.net'}],self:'123@s.whatsapp.net'};break;
     case 'startContact':v={jid:r.jid||'15550100124@s.whatsapp.net',name:r.phone||'חדש'};break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),15)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const q=sel=>p.locator(sel);
  await q('#chatRows .contact').first().tap();
  await q('#draft').fill('untouched');
  await q('#photo').tap();await q('[data-attach=poll]').tap();
  const fields=q('.pollInput'),send=q('#chatInfo .pollSubmit'),apply=q('.waPoll .pollSubmit');
  await fields.nth(0).fill('Where?');await fields.nth(1).fill('Park');await fields.nth(2).fill(' PARK ');
  assert(await send.isDisabled());assert(await send.evaluate(el=>el.clientWidth>=el.scrollWidth));
  await fields.nth(2).fill('Lake');
  await q('.pollAdd').tap();await fields.nth(3).fill('Sea');await q('.pollToggle input').uncheck();
  await send.tap();await p.waitForFunction(()=>document.querySelector('.pollStatus')?.textContent);
  assert.equal(await fields.nth(0).inputValue(),'Where?');
  await p.evaluate(()=>window.approve=true);await send.tap();
  await q('.waPoll').waitFor();
  assert.equal(await q('#draft').inputValue(),'untouched');
  await q('.pollChoice').first().tap();await q('.pollChoice').nth(1).tap();
  assert.equal(await q('.pollChoice[aria-pressed=true]').count(),1);
  assert.equal(await p.evaluate(()=>requests.filter(r=>r.op==='votePoll').length),0);
  await apply.tap();await p.waitForFunction(()=>document.querySelector('.pollTally').textContent.endsWith('1'));
  assert.deepEqual(await p.evaluate(()=>requests.find(r=>r.op==='votePoll').options),['Lake']);
  await q('.pollChoice').nth(1).tap();await apply.tap();
  await p.waitForFunction(()=>document.querySelector('.pollTally').textContent.endsWith('0'));
  assert.equal(await q('.pollChoice[aria-pressed=true]').count(),0);
  await q('#roomMore').tap();await p.getByText(/^(סקר חדש|New poll)$/).first().tap();
  await q('#chatInfo .infoBack').tap();await q('#chatInfo').waitFor({state:'hidden'});
  assert.equal(await q('#draft').inputValue(),'untouched');
  assert.deepEqual(errors,[]);console.log('Poll creation, duplicate check, cancelled confirmation, vote, withdrawal and draft isolation passed.');
 } finally {await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
