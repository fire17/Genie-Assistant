// The fixture is the only bridge. No real group, participants or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-format-')),file=path.join(dir,'index.html');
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
     case 'thread':v.messages=[{id:'msg',kind:'text',linkPreview:{matched:'https://example.org/a?q=1',title:'<img> שלום',description:'Demo',jpeg:'https://invalid.example/pixel'},at:Date.now(),mentions:{'@1234567':'@<img> דנה'},text:"@1234567 joe@1234567 @12345678 @1234567X @4567890 "+String.fromCharCode(96)+"@1234567"+String.fromCharCode(96)+" *שלום* _hello_ ~gone~ "+String.fromCharCode(96)+"code"+String.fromCharCode(96)+" <img onerror=alert()> https://example.org/a?q=1. https://x@y.example/ javascript:void(0)\n> quote\n- list"}];break;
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
  const c=p.locator('#history .waFormatted');await c.waitFor();
  assert.equal(await c.locator('strong').textContent(),'שלום');
  assert.equal(await c.locator('em').textContent(),'hello');
  assert.equal(await c.locator('s').textContent(),'gone');
  assert.equal(await c.locator('code').allTextContents().then(x=>x.join('/')),'@1234567/code');
  assert.equal(await c.locator('.waCite').textContent(),'quote');
  assert((await c.textContent()).includes('• list'));
  assert.equal(await c.locator('.waMention').count(),1);
  assert.equal(await c.locator('.waMention').textContent(),'@<img> דנה');
  assert.equal(await c.locator('img').count(),0);
  assert.equal(await c.locator('.waTextLink').count(),1);
  assert.deepEqual(await p.evaluate(()=>opened),[]);
  const card=p.locator('.waLinkCard');await card.waitFor();
  assert.equal(await card.locator('.waLinkDomain').textContent(),'example.org');
  assert.equal(await card.locator('.title').textContent(),'<img> שלום');
  assert.equal(await card.locator('img').count(),0);
  await card.tap();
  assert.deepEqual(await p.evaluate(()=>opened.splice(0)),['https://example.org/a?q=1']);
  await c.locator('.waTextLink').tap();
  assert.deepEqual(await p.evaluate(()=>opened),['https://example.org/a?q=1']);
  assert.deepEqual(errors,[]);console.log('Formatting, inert markup, link validation and explicit opening passed');
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
