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
   const alice={jid:'111@s.whatsapp.net',name:'אלה',kind:'text',
    text:'🤖*עדכון 12–14*🧪 _test_ ~ישן~ \n> 12. `*literal*`\n* https://example.org/a_b_c \n```x\n~y~```'};
   const photo={id:'pic',kind:'photo',at:Date.now()-1000,width:320,height:180,
    caption:'*שלום _world_* __קו__ **bold** ~~old~~\r\n  2. פרק\n* רשימה\n> *ציטוט*\n_~https://example.org/a_b~_.\n```*literal* @1234567\nhttps://example.org/x```\nuser_name_x 3*4*5 1.23 ~unclosed',
    mentions:{'@1234567':'@Test'}};
   window.requests=[];window.approve=false;
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=r.text?[]:[{...alice,at:Date.now()}];break;
     case 'thread':v.messages=[photo,{id:'msg',kind:'text',linkPreview:{matched:'https://example.org/a?q=1',title:'<img> שלום',description:'Demo',jpeg:'https://invalid.example/pixel'},at:Date.now(),mentions:{'@1234567':'@<img> דנה'},text:"@1234567 joe@1234567 @12345678 @1234567X @4567890 "+String.fromCharCode(96)+"@1234567"+String.fromCharCode(96)+" *שלום* _hello_ ~gone~ "+String.fromCharCode(96)+"code"+String.fromCharCode(96)+" <img onerror=alert()> https://example.org/a?q=1. https://x@y.example/ javascript:void(0)\n> quote\n- list"}];break;
     case 'addressBook':v={contacts:[alice,{name:'חדש',jid:'15550100123@s.whatsapp.net'}],self:'123@s.whatsapp.net'};break;
     case 'startContact':v={jid:r.jid||'15550100124@s.whatsapp.net',name:r.phone||'חדש'};break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),15)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.evaluate(()=>{window.opened=[];window.GenieWhatsApp.openWeb=url=>opened.push(url)});
  const row=p.locator('#chatRows .contact').first(),summary=row.locator('.summary small');
  await summary.waitFor();
  assert.equal(await summary.locator('strong').textContent(),'עדכון 12–14');
  assert.equal(await summary.locator('strong').evaluate(n=>getComputedStyle(n).display),'inline');
  assert.equal(await row.locator('.meta > strong').evaluate(n=>getComputedStyle(n).fontWeight),'400');
  assert(await summary.locator('strong').evaluate(n=>Number(getComputedStyle(n).fontWeight)>=600),'Preserve bold preview text');
  assert.equal(await summary.locator('em').textContent(),'test');
  assert.equal(await summary.locator('s').textContent(),'ישן');
  assert.equal(await summary.locator('.waCite .waListMark').textContent(),'12.');
  assert.deepEqual(await summary.locator('code').allTextContents(),['*literal*','x\n~y~']);
  assert((await summary.textContent()).includes('• https://example.org/a_b_c'));
  assert.equal(await summary.locator('button,a,img').count(),0);
  assert(await summary.evaluate(n=>n.scrollHeight===n.clientHeight));
  await row.tap();
  const caption=p.locator('#history [data-wa-id="pic"] .caption');
  await caption.waitFor();
  assert.deepEqual(await caption.locator('strong').allTextContents(),['שלום world','bold','ציטוט']);
  assert.equal(await caption.locator('strong em').textContent(),'world');
  assert.equal(await caption.locator('u').textContent(),'קו');
  assert.equal(await caption.locator('s').first().textContent(),'old');
  assert.deepEqual(await caption.locator('.waListMark').allTextContents(),['2.','•']);
  assert.equal(await caption.locator('.waCode').textContent(),'*literal* @1234567\nhttps://example.org/x');
  assert.equal(await caption.locator('.waMention').count(),0);
  assert.equal(await caption.locator('em s .waTextLink').textContent(),'https://example.org/a_b');
  assert((await caption.textContent()).endsWith('user_name_x 3*4*5 1.23 ~unclosed'));
  const c=p.locator('#history [data-wa-id="msg"] .waFormatted');await c.waitFor();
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
  // Browser fallback, including keyboard, Android Back, cancellation and a stale target.
  await p.evaluate(()=>{
   delete GenieWhatsApp.openWeb;opened.length=0;
   window.open=(...args)=>opened.push(args)
  });
  const prompt=p.locator('#genieConsent[role=alertdialog]'),link=c.locator('.waTextLink');
  await card.tap();await prompt.waitFor();
  assert.equal(await prompt.locator('#consentDetail').textContent(),'example.org\nhttps://example.org/a?q=1');
  assert(await prompt.locator('.consentCancel').evaluate(el=>el===document.activeElement));
  await prompt.locator('.consentGo').evaluate(el=>el.click());
  assert(await prompt.isVisible());
  await p.keyboard.press('Escape');await prompt.waitFor({state:'detached'});
  assert(await card.evaluate(el=>el===document.activeElement));
  await link.tap();assert(await p.evaluate(()=>deviceBack()));
  await prompt.waitFor({state:'detached'});assert(await link.isVisible());
  assert.deepEqual(await p.evaluate(()=>opened),[]);
  await link.tap();await prompt.locator('.consentGo').tap();
  assert.deepEqual(await p.evaluate(()=>opened.splice(0)),[['https://example.org/a?q=1','_blank','noopener,noreferrer']]);
  await link.tap();await prompt.waitFor();
  await p.evaluate(()=>document.querySelector('#leaveRoom').click());
  await prompt.waitFor({state:'detached'});
  assert.deepEqual(await p.evaluate(()=>opened),[]);
  assert.deepEqual(errors,[]);console.log('Inbox and caption formatting, inert markup, link validation and explicit opening passed');
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
