// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-alerts-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   let enabled=false;
   const at=Date.now(),chat={jid:'test@example',name:'אור',at,text:'צילום'},second={jid:'other@example',name:'בר',at,text:'קפה'};
   window.operations=[];
   window.GenieWhatsApp={notificationOptions:en=>window.openedAlertOptions=en,alertsEnabled:()=>enabled,alertFocus:jid=>window.focused=jid,request(id,raw){
    const r=JSON.parse(raw);operations.push(r.op);
    if(r.op==='alertSettings')enabled=!enabled;
    const v=r.op==='state'?{phase:'online',linked:true,rev:1,alertChat:window.alertTap?second:undefined}:
     r.op==='list'?{chats:[chat]}:
     r.op==='thread'?{messages:[{id:'1',kind:'text',text:r.jid===second.jid?second.text:chat.text,at}]}:{};
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.locator('#chatRows .contact').first().waitFor();
  const key=p.locator('#inboxMore');
  const change=p.locator('#menu button').filter({hasText:'התראות ברקע'});
  await key.click();
  assert.equal(await change.innerText(),'הפעלת התראות ברקע');
  await change.click();await p.waitForTimeout(80);
  await key.click();assert.equal(await change.innerText(),'כיבוי התראות ברקע');
  await p.locator('#menu button').filter({hasText:'סגנון וצלילי התראות'}).click();
  assert.equal(await p.evaluate(()=>window.openedAlertOptions),false);
  await key.click();assert.equal(await change.innerText(),'כיבוי התראות ברקע');
  // Dismiss beside the menu even when actions are added or wrap in Hebrew.
  const panel=await p.locator('#menu').boundingBox(),veil=await p.locator('#veil').boundingBox();
  const x=panel.x-veil.x>veil.width/2?12:veil.width-12;
  await p.locator('#veil').click({position:{x,y:veil.height/2}});
  await p.locator('#menu').waitFor({state:'hidden'});
  await p.locator('#chatRows .contact').first().click();
  await p.locator('#history [data-wa-id="1"]').waitFor();
  await p.locator('#draft').fill('טיוטה');
  await p.evaluate(()=>{window.alertTap=true;document.dispatchEvent(new Event('visibilitychange'))});
  await p.waitForFunction(()=>window.focused==='other@example');
  assert((await p.locator('#history').innerText()).includes('קפה'));
  assert.equal(await p.locator('#draft').inputValue(),'');
  assert(!(await p.evaluate(()=>operations)).includes('send'));
  assert.deepEqual(errors,[]);
  console.log('Opt-in, notification route outside loaded page and no draft cross-over passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
