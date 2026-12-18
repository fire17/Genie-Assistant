// The fixture is the only bridge. No real calls or microphone.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-incoming-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(4100);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   window.requests=[];
   window.current={jid:'peer@example',name:'אורי',id:'offer-a',phase:'incoming'};
   window.reviews=[];
   window.GenieWhatsApp={canUpgradeVideo:()=>true,videoUpgrade:id=>reviews.push(id),request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1,call:current};break;
     case 'list':v.chats=[];break;
     case 'answer':
      if(!window.accept){v.error='cancelled';break}
      v.call=window.current={...current,phase:'active',videoAvailable:true,since:Date.now()};break;
     case 'hangup':case 'reject':window.current=null;break;
     case 'mute':current.muted=r.flag;v.call=current;break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),8)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const click=name=>p.locator('#waGate').getByRole('button',{name,exact:true}).click();
  const ops=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  await p.locator('.waAnswer').waitFor();
  if(process.env.SHOTS){await p.waitForTimeout(500);await p.screenshot({path:path.join(process.env.SHOTS,'incoming.png')})}
  assert.equal((await ops('answer')).length,0);
  assert.equal((await ops('dial')).length,0);
  await click('Answer');
  await p.waitForTimeout(80);
  assert.equal((await ops('answer'))[0].id,'offer-a');
  assert.equal((await ops('answer'))[0].phase,undefined);
  assert(await p.locator('.waAnswer').isVisible());
  await p.evaluate(()=>window.accept=true);
  assert.equal(await p.locator('.waCameraUpgrade').count(),0);
  await click('Answer');
  await p.locator('.waCameraUpgrade').waitFor();
  assert.deepEqual(await p.evaluate(()=>reviews),[]);
  await click('Request video');
  assert.deepEqual(await p.evaluate(()=>reviews),['offer-a']);
  await p.evaluate(()=>current.videoRequest=true);
  await click('Mute');
  await p.getByRole('button',{name:'Review video request'}).waitFor();
  assert.deepEqual(await p.evaluate(()=>reviews),['offer-a']);
  await click('Review video request');
  assert.deepEqual(await p.evaluate(()=>reviews),['offer-a','offer-a']);
  await p.evaluate(()=>current.group=true);
  await click('Unmute');
  await p.locator('.waCameraUpgrade').waitFor({state:'detached'});
  await click('End call');
  await p.locator('#waGate').waitFor({state:'hidden'});
  await p.evaluate(()=>window.current={jid:'two@example',name:'נועה',id:'offer-b',phase:'incoming'});
  await click('Decline');
  await p.locator('#waGate').waitFor({state:'hidden'});
  assert.equal((await ops('reject'))[0].id,'offer-b');
  assert.equal((await ops('reject'))[0].jid,'two@example');
  assert.deepEqual(errors,[]);
  console.log('Incoming prompts, cancellation, acceptance, mute, hangup and distinct second offer passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
