// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-activity-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const later=window.setTimeout;
   window.setTimeout=(fn,ms,...args)=>later(fn,ms===1750?120:ms,...args);
   window.mode='typing';window.requests=[];window.delayed=[];
   const at=Date.now(),people=[{jid:'111@s.whatsapp.net',name:'First',at,text:'One'},{jid:'222@g.us',name:'Second',at:at-5000,text:'Two',group:true}];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let out={};
    if(r.op==='state'){
     out={phase:mode==='offline'?'offline':'online',linked:mode!=='unlink',rev:1};
     if(r.phase==='chat'&&r.jid&&mode!=='pause'){
      out.activity={typing:mode==='recording'?0:mode==='short'?220:5000,recording:['recording','both'].includes(mode)?5300:0};
      if(mode==='short')window.mode='freeze';
      else if(mode==='freeze'){delayed.push(()=>waReply(id,JSON.stringify(out)));return}
     }
    }else if(r.op==='list')out.chats=people;
    else if(r.op==='thread')out.messages=[{id:'sample',kind:'text',text:'Hello',at}];
    else if(r.op==='readThrough')out={ok:true,unread:0};
    later(()=>waReply(id,JSON.stringify(out)),6)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const mode=x=>p.evaluate(x=>window.mode=x,x);
  const wait=kind=>p.waitForFunction(x=>document.querySelector('#who small')?.dataset.activity===x,kind);
  const who=p.locator('#who small');
  await p.locator('#chatRows .contact').getByText('First').click();
  await wait('typing');assert.match(await who.textContent(),/בהקלדה/);
  await p.waitForFunction(()=>requests.some(r=>r.op==='readThrough'&&r.jid==='111@s.whatsapp.net'));
  await mode('recording');await wait('recording');
  await p.locator('#who').click();await p.locator('.infoHero').waitFor();
  assert.doesNotMatch(await p.locator('.infoHero').textContent(),/הקלטת/);
  await p.locator('.infoBack').click();
  await mode('pause');await wait(undefined);
  assert.equal(await who.textContent(),'WhatsApp');
  await mode('short');await wait('typing');await wait(undefined);
  assert.equal(await who.textContent(),'WhatsApp');
  await p.waitForFunction(()=>delayed.length>0);
  await p.locator('#leaveRoom').click();await p.locator('#chatRows .contact').getByText('Second').click();
  await p.waitForFunction(()=>document.querySelector('#who strong')?.textContent==='Second');
  await p.evaluate(()=>{window.mode='pause';delayed.splice(0).forEach(reply=>reply())});
  assert.equal(await who.getAttribute('data-activity'),null);
  await p.evaluate(()=>document.querySelector('#stage').dir='ltr');
  await mode('both');await wait('both');assert.equal(await who.textContent(),'Typing and recording…');
  await mode('offline');await wait(undefined);
  assert.match(await who.textContent(),/WhatsApp/);
  await mode('typing');await wait('typing');await mode('unlink');await p.locator('#waGate').waitFor();
  assert.equal(await who.count(),0);
  const ops=await p.evaluate(()=>requests);
  assert(ops.every(r=>['state','list','thread','avatar','readThrough'].includes(r.op)));
  // Presence refreshes must never cause repeat reads or publish typing.
  const reads=ops.filter(r=>r.op==='readThrough');
  assert.equal(new Set(reads.map(r=>r.jid)).size,reads.length);
  for(const r of reads){
   assert(['111@s.whatsapp.net','222@g.us'].includes(r.jid));
   assert.deepEqual(r,{op:'readThrough',jid:r.jid,id:'sample'});
  }
  assert(ops.filter(r=>r.op==='state'&&r.jid).every(r=>r.phase==='chat'&&Object.keys(r).length===3));
  assert.deepEqual(errors,[]);
  console.log('Passive typing, recording, group, profile, expiry, stale reply, disconnect and unlink passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
