// A host without this capability must never receive a private visual as an
// ordinary attachment. All requests and responses here stay in the fixture.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-once-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5200);
  await p.route(/^https?:/,r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now();
   window.requests=[];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);
    const result=r.op==='state'?{phase:'online',linked:true,rev:1,visualOnce:window.supported}:
     r.op==='list'?{chats:[{jid:'111@s.whatsapp.net',name:'Example',text:'Hello',at}]}:
     r.op==='thread'?{messages:[{id:'hello',text:'Hello',at,kind:'text'}]}:
     r.op==='uploadVisualPart'?{staged:true}:
     r.op==='uploadVisualOnce'?window.failure?{error:window.failure}:{cached:true,id:'done'}:{};
    if(r.op==='uploadVisualOnce'&&!window.failure)window.confirmPrivate=()=>{
     delete window.confirmPrivate;waReply(id,JSON.stringify(result))
    };
    else setTimeout(()=>waReply(id,JSON.stringify(result)),5)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const tray=p.locator('#waUpload'),send=tray.locator('.selPrimary'),close=tray.locator('.selClose'),key=tray.locator('.waVisualOnce');
  const photo=path.join(root,'src/chat/photos/sun.jpg'),video=path.join(root,'src/chat/media/opal.mp4');
  const choose=async files=>{
   await p.locator('#photo').click();
   const [chooser]=await Promise.all([p.waitForEvent('filechooser'),tray.locator('[data-attach=gallery]').click()]);
   await chooser.setFiles(files);
   await p.waitForFunction(()=>document.querySelector('#waUpload .selPrimary')?.disabled===false)
  };
  const capability=async on=>{
   await p.evaluate(on=>{window.supported=on;document.dispatchEvent(new Event('visibilitychange'))},on);
   await p.waitForFunction(on=>waChat.visualOnce===on,on)
  };
  await p.locator('#chatRows .contact').first().click();
  await choose(photo);assert.equal(await key.count(),0);await close.click();
  await capability(true);
  await choose([photo,photo]);assert.equal(await key.count(),0);await close.click();
  await choose(photo);await key.tap();await capability(false);await send.tap();
  await tray.waitFor({state:'hidden'});
  assert(!await p.evaluate(()=>requests.some(r=>r.op.startsWith('upload'))),'Revoked capability must stop staging');
  await capability(true);
  for(const item of [photo,video]){
   await choose(item);
   assert.equal(await key.getAttribute('aria-pressed'),'false');
   await key.tap();
   assert.equal(await key.getAttribute('aria-pressed'),'true');
   await tray.locator('textarea').fill('Example caption');
   if(item===photo){
    await p.evaluate(()=>window.failure='cancelled');
    await send.tap();
    await p.waitForFunction(()=>requests.some(r=>r.op==='uploadCancel'));
    assert.equal(await key.getAttribute('aria-pressed'),'true');
    await p.evaluate(()=>window.failure='')
   }
   await send.tap();
   await p.waitForFunction(()=>!!window.confirmPrivate);
   const uploading=p.locator('#history [data-outgoing-media][data-outgoing-state=pending]');
   assert(await uploading.locator('.waSendingFile').isVisible());
   assert.equal(await uploading.locator('img,video,.caption').count(),0,'Never copy a private preview or its caption into the timeline');
   await p.evaluate(()=>window.confirmPrivate());
   await tray.waitFor({state:'hidden'})
  }
  const uploads=await p.evaluate(()=>requests.filter(r=>r.op.startsWith('upload')).map(r=>({...r,text:r.op==='uploadVisualOnce'?r.text:''})));
  assert(!uploads.some(r=>['upload','uploadPart'].includes(r.op)),'Never downgrade to ordinary uploads');
  const approved=uploads.filter(r=>r.op==='uploadVisualOnce');
  assert.deepEqual(approved.map(r=>r.mime),['image/jpeg','image/jpeg','video/mp4']);
  for(const r of approved){
   assert(r.flag===true&&!r.localAlbum&&!r.thumbnail&&!r.phase&&r.text==='Example caption');
   assert(uploads.some(part=>part.op==='uploadVisualPart'&&part.flag===true&&part.transfer===r.transfer))
  }
  assert.deepEqual(errors,[]);
  console.log('Visual view-once capability gating, no downgrade, cancelled approvals and private photo/video staging passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
