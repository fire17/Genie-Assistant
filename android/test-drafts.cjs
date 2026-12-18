// The fixture is the only bridge. No real group, participants or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-groups-')),file=path.join(dir,'index.html');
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
     case 'thread':v.messages=[];v.draft='restored text';break;
     case 'saveDraft':setTimeout(()=>waReply(id,JSON.stringify({ok:true})),450);return;
     case 'sendContact':v=window.approve?{cached:true,id:'card',at:Date.now()}:{error:'cancelled'};break;
     case 'addressBook':if(window.cards){
      v={contacts:[{jid:'15550100123@s.whatsapp.net',name:'Sam'},ben,team,{name:'אור',jid:'15550100124@s.whatsapp.net'},{jid:'15550100125@s.whatsapp.net',name:'self'}],self:'15550100125@s.whatsapp.net'};break
     }
     v={contacts:[alice,{name:'חדש',jid:'15550100123@s.whatsapp.net'}],self:'123@s.whatsapp.net'};break;
     case 'startContact':v={jid:r.jid||'15550100124@s.whatsapp.net',name:r.phone||'חדש'};break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),15)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.locator('#chatRows .contact').first().tap();
  await p.locator('#draft').waitFor();
  assert.equal(await p.locator('#draft').inputValue(),'restored text');
  await p.locator('#draft').fill('edited');
  await p.waitForFunction(()=>requests.some(r=>r.op==='saveDraft'));
  await p.locator('#draft').fill('revised again');
  await p.locator('#draft').fill('');
  await p.locator('#leaveRoom').tap();
  await p.waitForFunction(()=>requests.some(r=>r.op==='saveDraft'&&r.text===''));
  await p.locator('#chatRows .contact').first().tap();
  await p.locator('#draft').waitFor();
  assert.equal(await p.locator('#draft').inputValue(),'');
  const writes=await p.evaluate(()=>requests.filter(r=>r.op==='saveDraft').map(r=>[r.jid,r.text]));
  assert.deepEqual(writes,[['111@s.whatsapp.net','edited'],['111@s.whatsapp.net','']]);
  assert.deepEqual(errors,[]);
  console.log('Local draft recovery, delayed writes and explicit clearing passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
