// The fixture is the only bridge. No real group, participants or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'shared-')),file=path.join(dir,'index.html');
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
     case 'thread':v.messages=r.jid!==alice.jid?[]:[
      {id:'card',kind:'contact',caption:'',shared:{contacts:[{name:'<img> Adam',phone:'+15550100124'}]},at:Date.now()},
      {id:'coords',kind:'location',caption:'',shared:{place:{name:'Here',address:'Road',lat:-12,lon:0}},at:Date.now()+1000}];break;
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

  const cards=p.locator('#history .waShared');
  await cards.nth(1).waitFor();
  assert.equal(await cards.locator('img').count(),0);
  assert((await cards.filter({hasText:'+15550100124'}).textContent()).includes('+15550100124'));
  assert.deepEqual(await p.evaluate(()=>opened),[]);
  assert.equal(await p.evaluate(()=>requests.some(x=>x.op==='startContact')),false);
  await cards.filter({hasText:'Here'}).locator('button').tap();
  assert.deepEqual(await p.evaluate(()=>opened),['https://www.google.com/maps/search/?api=1&query=-12%2C0']);
  await p.evaluate(()=>{
   delete GenieWhatsApp.openWeb;opened.length=0;
   window.open=(...args)=>opened.push(args)
  });
  const maps=cards.filter({hasText:'Here'}).locator('button'),dialog=p.locator('#genieConsent');
  await maps.tap();assert.equal(await dialog.locator('#consentDetail').textContent(),'-12.00000, 0.00000');
  await dialog.locator('.consentCancel').tap();assert.deepEqual(await p.evaluate(()=>opened),[]);
  await maps.tap();await dialog.locator('.consentGo').tap();
  assert.deepEqual(await p.evaluate(()=>opened),[['https://www.google.com/maps/search/?api=1&query=-12%2C0','_blank','noopener,noreferrer']]);
  await cards.filter({hasText:'+15550100124'}).locator('button').tap();
  await p.waitForFunction(()=>requests.some(r=>r.op==='thread'&&r.jid==='15550100124@s.whatsapp.net'));
  assert.equal(await p.evaluate(()=>requests.find(r=>r.op==='startContact').phone),'+15550100124');
  assert.deepEqual(errors,[]);console.log('Shared contacts and locations stay local until tapped. No automatic lookup or send.');
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
