// Fake host and in-memory files only. Network navigation is denied.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-documents-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true,acceptDownloads:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(5000);
  await p.route(/^https?:/,r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now(),chat={jid:'demo@example',name:'Test',text:'sample.txt',at};
   const file={id:'text',at,text:'sample.txt',caption:'',kind:'file',filename:'sample.txt',mime:'text/plain',size:5,canRead:true,canSave:true,thumbRev:'rev1'};
   window.requests=[];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);
    let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=[chat];break;
     case 'thread':v.messages=[file,{...file,id:'large',at:at-1000,size:18700000,canRead:false,canSave:false,docStatus:'too_large'}];break;
     case 'documentText':v={text:'<img src=x onerror="alert(1)">'};break;
     case 'document':
      if(window.expire)v={status:'expired'};
      else if(this.desktop)v={filename:'sample.txt',size:5,bytes:btoa('hello')};
      else v={saved:window.waDocument.current(r.transfer)};
      break;
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),6)
   }};
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.locator('#chatRows .contact').first().click();
  const card=p.locator('[data-wa-id=text] .waDoc'),save=card.getByText('שמירה',{exact:true});
  await card.waitFor();
  assert.equal(await p.locator('[data-wa-id=large] .waDoc button').count(),0);
  await card.getByText('קריאה',{exact:true}).click();await card.locator('pre').waitFor();
  assert.equal(await card.locator('pre img').count(),0);
  assert.match(await card.locator('pre').textContent(),/<img/);
  if(process.env.SHOTS){await p.waitForTimeout(360);await p.screenshot({path:path.join(process.env.SHOTS,'document.png')})}
  await card.getByText('סגירה',{exact:true}).click();
  await save.click();await card.getByText('הקובץ נשמר',{exact:true}).waitFor();
  await p.evaluate(()=>GenieWhatsApp.desktop=true);
  const wait=p.waitForEvent('download');await save.click();
  const download=await wait;assert.equal(download.suggestedFilename(),'sample.txt');
  assert.equal(fs.readFileSync(await download.path(),'utf8'),'hello');await download.delete();
  await p.evaluate(()=>window.expire=true);
  await save.click();await p.locator('.waRecover').waitFor();
  assert.equal(await p.evaluate(()=>requests.filter(r=>r.op==='document').every(r=>r.before==='rev1'&&r.id==='text')),true);
  assert.deepEqual(errors,[]);
  console.log('Document previews as inert text, explicit Android/desktop save, oversized and expired handling passed.')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
