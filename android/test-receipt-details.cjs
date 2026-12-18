// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-details-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now(),out={id:'1',kind:'text',mine:true,text:'בדיקה',at,receipt:{status:2,delivered:2,read:1,deliveredAt:at+200,readAt:at+450}};
   const first={jid:'test@g.us',name:'צוות',group:true,...out};
   window.ops=[];window.choice='cancelled';
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);ops.push(r);
    const v=r.op==='state'?{phase:'online',linked:true,rev:1}:
     r.op==='list'?{chats:[first]}:
     r.op==='thread'?{messages:[out,{id:'2',kind:'text',hasPeer:true,sender:'אור',text:'שלום',at:at-1500}]}:
     r.op==='receiptPeople'?{people:[{label:'אור',status:4,deliveredAt:at+200,readAt:at+450},{label:'',status:3,deliveredAt:at+340}]}:
     r.op==='sendReadReceipt'?choice?{error:choice}:{submitted:true}:{};
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.locator('#chatRows .waReceipt').click();
  async function info(id){
   await p.locator('[data-wa-id="'+id+'"] .bubble').dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
   await p.locator('#pickBar [data-act=more]').click();
   await p.locator('[data-act="info"]').click()
  }
  await info(1);
  assert.equal(await p.evaluate(()=>ops.some(r=>r.op==='receiptPeople')),false);
  await p.locator('[data-act=receiptPeople]').click();
  const people=p.locator('.waPeople summary');
  await people.first().click();
  assert.equal(await people.count(),2);
  assert((await people.first().innerText()).includes('אור'));
  assert.equal(await p.locator('.waPeople details[open] .waMoment').count(),2);
  await p.locator('#chatActions [data-act=cancel]').click();
  await info(2);
  const send=p.locator('[data-act=sendReadReceipt]');
  assert.equal(await p.evaluate(()=>ops.some(r=>r.op==='sendReadReceipt')),false);
  await send.click();
  await p.locator('[data-act=sendReadReceipt]:enabled').waitFor();
  await p.evaluate(()=>{window.choice=''});
  await send.click();
  await p.locator('#chatActions').getByText('אישור הקריאה נשלח ל־WhatsApp').waitFor();
  const calls=await p.evaluate(()=>ops.filter(r=>r.op==='sendReadReceipt'));
  assert.equal(calls.length,2);
  assert(calls.every(x=>x.id==='2'&&x.jid==='test@g.us'&&!x.phase));
  assert.deepEqual(errors,[]);
  console.log('Receipt detail drilldown, cancellation and explicit read request only passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
