// The fixture is the only bridge. No real group, participants or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-unread-')),file=path.join(dir,'index.html');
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
   window.rev=1;window.requests=[];window.approve=false;
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:window.rev};break;
     case 'list':v.chats=r.text?[]:[{...alice,unread:17,at:Date.now()}];break;
     case 'thread':v.messages=Array.from({length:39+window.rev},(_,i)=>({id:'item'+i,kind:'text',at:100000+i*1000,text:'Message '+i+' and some sample text'})).reverse();break;
     case 'addressBook':v={contacts:[alice,{name:'חדש',jid:'15550100123@s.whatsapp.net'}],self:'123@s.whatsapp.net'};break;
     case 'startContact':v={jid:r.jid||'15550100124@s.whatsapp.net',name:r.phone||'חדש'};break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),15)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.evaluate(()=>{window.opened=[];window.GenieWhatsApp.openWeb=url=>opened.push(url)});
  await p.locator('#chatRows .contact').first().tap();

  const line=p.locator('.waUnread'),jump=p.locator('.waCatchUp');
  await line.waitFor();
  assert.equal(await line.evaluate(el=>el.nextElementSibling.dataset.waId),'item23');
  await jump.waitFor();
  const before=await p.locator('#history').evaluate(el=>el.scrollTop);
  await p.evaluate(()=>window.rev++);
  await p.locator('.waPending').waitFor();
  assert.equal(await p.locator('.waPending').textContent(),'1');
  assert(Math.abs(before-await p.locator('#history').evaluate(el=>el.scrollTop))<4);
  await jump.tap();await jump.waitFor({state:'hidden'});
  await p.waitForFunction(()=>{const h=document.querySelector('#history');return h.scrollHeight-h.clientHeight-h.scrollTop<3});
  await p.evaluate(()=>window.rev++);
  await p.locator('[data-wa-id="item41"]').waitFor();
  assert(await jump.isHidden());
  assert.deepEqual(errors,[]);
  console.log('Unread divider, viewport retention, pending counter and live tail passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
