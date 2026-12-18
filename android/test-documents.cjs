// Fake host and in-memory files only. Only local loopback traffic for a synthetic browser download.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-documents-')),file=path.join(dir,'index.html');
 const server=require('node:http').createServer();
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true,acceptDownloads:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(5000);
  const bytes=Buffer.alloc((9<<20)+13,65);
  server.on('request',(req,res)=>{
   if(req.url==='/genie-document/'+'T'.repeat(26)){
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':bytes.length,'Content-Disposition':'attachment; filename="large.txt"'}).end(bytes)
   }else if(req.url==='/')res.writeHead(200,{'Content-Type':'text/html'}).end(fs.readFileSync(file));
   else res.writeHead(404).end()
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  await p.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now(),chat={jid:'demo@example',name:'Test',text:'sample.txt',kind:'file',mine:true,receipt:{status:4},at};
   const file={id:'text',at,text:'sample.txt',caption:'',kind:'file',filename:'sample.txt',mime:'text/plain',size:5,canRead:true,canSave:true,thumbRev:'rev1'};
   window.requests=[];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);
    let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=[chat,{...chat,jid:'video@example',kind:'video',text:'🎥 Video'},
      {...chat,jid:'text@example',kind:'text',text:'sample.txt'},{...chat,jid:'photo@example',kind:'photo',text:'📷 A caption'}];break;
     case 'thread':v.messages=[{...file,id:'apk',at:at+1000,size:21*1048576,filename:'Genie-120-arm64.apk',canRead:false,caption:'New build, ready to install.',mime:'application/vnd.android.package-archive',canForward:false},file,{...file,id:'large',at:at-1000,size:9437197,canRead:false,canSave:true,filename:'large.txt'}];break;
     case 'documentText':v={text:'<img src=x onerror="alert(1)">'};break;
     case 'document':window.doc=r.id;v={token:'T'.repeat(26)};break;
     case 'pollDocument':
      if(window.expire)v={status:'expired'};
      else if(window.hold)v={status:'loading',size:9437197,received:4720000};
      else v={status:'ready',filename:doc==='apk'?'Genie-120-arm64.apk':'large.txt',size:doc==='apk'?21*1048576:doc==='text'?5:9437197};
      break;
     case 'documentOpen':v=window.noViewer?{error:'noViewer'}:{opened:window.waDocument.current(r.transfer)};break;
     case 'documentSave':v={saved:window.waDocument.current(r.transfer)};break;
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),6)
   }};
  });
  await p.goto(origin);
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const rows=p.locator('#chatRows .contact .summary');
  await rows.nth(3).waitFor();
  await rows.first().locator('.waReceipt[data-status="4"] + .previewKind .previewFile').waitFor();
  assert.deepEqual(await rows.locator('small').allTextContents(),['sample.txt','Video','sample.txt','📷 A caption']);
  assert.equal(await rows.nth(2).locator('.previewKind').count(),0);
  assert.equal(await p.evaluate(()=>requests.some(r=>['document','preview','media'].includes(r.op))),false);
  await p.locator('#chatRows .contact').first().click();
  const card=p.locator('[data-wa-id=text] .waDoc'),save=card.locator('.waDocSave');
  await card.waitFor();
  const apk=p.locator('[data-wa-id=apk] .waDoc');
  await apk.getByText('Genie-120-arm64.apk',{exact:true}).waitFor();
  assert.equal(await apk.locator('.waDocMeta').innerText(),'21 MB · APK');
  assert.equal(await p.locator('[data-wa-id=apk] .caption').innerText(),'New build, ready to install.');
  const bounds=await apk.evaluate(doc=>{
   const rect=e=>e.getBoundingClientRect(),bubble=doc.closest('.bubble');
   const b=rect(bubble),head=rect(doc.querySelector('.waDocPanel')),caption=rect(bubble.querySelector('.caption'));
   return {edges:['left','top','right'].map(edge=>Math.abs(b[edge]-head[edge])),gap:caption.top-head.bottom}
  });
  assert(bounds.edges.every(delta=>delta<1)&&bounds.gap>=0&&bounds.gap<=12,JSON.stringify(bounds));
  assert.equal(await p.evaluate(()=>requests.filter(r=>r.op==='document').length),0);
  await apk.locator('.waDocHead').tap();
  await p.waitForFunction(()=>requests.some(r=>r.op==='documentOpen'));
  await apk.locator('.waDocHead:not([aria-busy])').waitFor();
  assert.equal(await p.evaluate(()=>requests.filter(r=>r.op==='closeDocument').length),0,'viewer owns the lease');
  assert(await p.evaluate(()=>requests.some(r=>r.id==='apk'&&r.op==='document'&&r.phase==='open')));
  await p.evaluate(()=>window.noViewer=true);
  await apk.locator('.waDocHead').tap();
  await apk.locator('.waDocInfo:not(:empty)').waitFor();
  assert(await apk.locator('.waDocSave').isEnabled());
  await p.evaluate(()=>window.noViewer=false);
  await apk.locator('.waDocSave').click();await apk.getByText('הקובץ נשמר',{exact:true}).waitFor();
  const large=p.locator('[data-wa-id=large] .waDoc');
  assert.equal(await large.locator('[aria-label^="קריאה "]').count(),0);
  await card.locator('[aria-label^="קריאה "]').click();await card.locator('pre').waitFor();
  assert.equal(await card.locator('pre img').count(),0);
  assert.match(await card.locator('pre').textContent(),/<img/);
  if(process.env.SHOTS){await p.waitForTimeout(360);await p.screenshot({path:path.join(process.env.SHOTS,'document.png')})}
  await card.locator('[aria-expanded=true]').click();
  await save.click();await card.getByText('הקובץ נשמר',{exact:true}).waitFor();
  await p.evaluate(()=>GenieWhatsApp.desktop=true);
  await p.evaluate(()=>window.hold=true);
  await large.locator('.waDocSave').click();
  await large.getByText('הכנת הקובץ · 50%').waitFor();
  await large.locator('.waDocCancel').click();
  await large.locator('.waDocSave').waitFor();
  await p.evaluate(()=>window.hold=false);
  const wait=p.waitForEvent('download');await large.locator('.waDocSave').click();
  const download=await wait;assert.equal(download.suggestedFilename(),'large.txt');
  assert(fs.readFileSync(await download.path()).equals(bytes));await download.delete();
  await p.evaluate(()=>window.expire=true);
  await save.click();await p.locator('.waRecover').waitFor();
  assert.equal(await p.evaluate(()=>requests.filter(r=>r.op==='document').every(r=>r.before==='rev1'&&['text','large','apk'].includes(r.id))),true);
  assert.deepEqual(errors,[]);
  console.log('Document previews as inert text, explicit Android/desktop save, large file streaming, cancellation and expired handling passed.')
 }finally{await browser.close();server.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
