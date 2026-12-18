// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-receipts-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now(),out={id:'1',kind:'text',mine:true,text:'בדיקה',at};
   const first={jid:'test@example',name:'אור',...out};
   window.statusCode=2;
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw),receipt={status:statusCode};
    if(statusCode>2)receipt.deliveredAt=at+1500;
    if(statusCode>3)receipt.readAt=at+2500;
    const v=r.op==='state'?{phase:'online',linked:true,rev:statusCode}:
     r.op==='list'?{chats:[{...first,receipt}]}:
     r.op==='thread'?{messages:[{...out,receipt},{id:'2',text:'שלום',at:at-1500}]}:{};
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const check=status=>p.locator('#history .waReceipt[data-status="'+status+'"]').waitFor();
  await p.locator('#chatRows .waReceipt[data-status="2"]').click();
  await check(2);
  assert.equal(await p.locator('#history .waReceipt').count(),1);
  for(const status of [3,4]){
   await p.evaluate(n=>{window.statusCode=n;document.dispatchEvent(new Event('visibilitychange'))},status);
   await check(status)
  }
  await p.locator('[data-wa-id="1"] .bubble').dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  await p.locator('#pickBar [data-act=more]').click();
  await p.locator('[data-act="info"]').click();
  const text=await p.locator('.waTimeline').innerText();
  assert(text.includes('נמסרה')&&text.includes('נקראה')&&!text.includes('אין אישור'));
  assert.deepEqual(errors,[]);
  console.log('Linked receipt updates in the list, visible thread and message details passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
