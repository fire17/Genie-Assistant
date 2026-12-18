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
     case 'thread':v.messages=[];break;
     case 'addressBook':v={contacts:[alice,{name:'חדש',jid:'15550100123@s.whatsapp.net'}],self:'123@s.whatsapp.net'};break;
     case 'startContact':v={jid:r.jid||'15550100124@s.whatsapp.net',name:r.phone||'חדש'};break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),15)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const search=p.locator('#searchBox'),calls=()=>p.evaluate(()=>requests.filter(r=>r.op==='startContact'));
  await p.locator('#chatRows .contact').first().waitFor();
  await p.locator('#compose').tap();
  await p.getByText('הודעות לעצמי',{exact:true}).waitFor();
  await p.getByText('חדש',{exact:true}).click();
  await p.locator('#draft').fill('טיוטה');
  await p.locator('#leaveRoom').click();await p.locator('#compose').click();
  await search.fill('+1 (555) 010-0124');
  await p.waitForTimeout(410);assert.deepEqual(await calls(),[{op:'startContact',jid:'15550100123@s.whatsapp.net'}]);
  await p.locator('.waStart').filter({hasText:'פתיחת שיחה ב־WhatsApp'}).click();
  await p.locator('#draft').waitFor();
  assert.equal(await p.locator('#draft').inputValue(),'');
  assert.equal((await calls())[1].phone,'+15550100124');
  await p.locator('#leaveRoom').click();await p.locator('#compose').click();
  await p.getByText('חדש',{exact:true}).click();
  await p.locator('#draft').waitFor();
  assert.equal(await p.locator('#draft').inputValue(),'טיוטה');
  assert.equal(await p.evaluate(()=>requests.filter(r=>r.op==='send').length),0);
  assert.deepEqual(errors,[]);
  console.log('Synced contacts, explicit international lookup and draft isolation passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
