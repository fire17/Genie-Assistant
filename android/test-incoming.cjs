// The fixture is the only bridge. No real calls or microphone.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-incoming-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  // Exercise the actual Android voice toggle against an offline microphone.
  const fixture=fs.readFileSync(file,'utf8').replace('function ui(){','window.testToggle=toggle;function ui(){');
  fs.writeFileSync(file,fixture);
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(4100);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   window.requests=[];window.listening=[];
   GenieHost.listen=on=>listening.push(on);
   GenieHost.openCalls=()=>window.opened=true;
   window.current={jid:'peer@example',name:'אורי',id:'offer-a',phase:'incoming'};
   window.reviews=[];window.videoActions=[];
   window.GenieWhatsApp={canUpgradeVideo:()=>true,videoUpgrade:id=>reviews.push(id),request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1,call:current,avatarRev:window.photoRev||1};break;
     case 'avatar':{
      const canvas=document.createElement('canvas');
      canvas.width=180;canvas.height=140;
      if(!window.photoRev)v={bytes:canvas.toDataURL('image/jpeg').split(',')[1],mime:'image/jpeg',ttl:90};
      else v={missing:true};
      break
     }
     case 'list':v.chats=[];break;
     case 'answer':
      if(!window.accept){v.error='cancelled';break}
      v.call=window.current={...current,phase:'active',videoAvailable:true,since:Date.now(),speaker:false};break;
     case 'hangup':if(window.deferEnd){window.held=id;return}
     case 'reject':window.current=null;break;
     case 'mute':current.muted=r.flag;v.call=current;break;
     case 'speaker':current.speaker=r.flag;v.call=current;break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),8)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>{document.querySelector('#stage').dir='ltr';deviceInsets(390,900,32,24,0)});
  const click=name=>p.locator('#waGate').getByRole('button',{name,exact:true}).click();
  const ops=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  await p.locator('.waAnswer').waitFor();
  const gate=p.locator('#waGate'),photo=gate.locator('.waCallPhoto img.waPortrait');
  await photo.waitFor();
  assert.equal((await ops('avatar'))[0].jid,'peer@example');
  await gate.locator('.waCallMin').tap();
  await p.locator('.waReturnCall').waitFor();
  await p.waitForFunction(()=>requests.filter(r=>r.op==='state').length>=3);
  assert(await gate.isHidden(),'a state poll must not reopen a minimized call');
  await p.locator('.waReturnCall').tap();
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
  async function layout(w,h,dir,left=0,right=0){
   await p.setViewportSize({width:w,height:h});
   await p.evaluate(([w,h,d,l,r])=>{document.querySelector('#stage').dir=d;deviceInsets(w,h,24,16,0,l,r)},[w,h,dir,left,right]);
   await p.waitForFunction(d=>document.querySelector('.waCallScreen')?.dir===d,dir);
   await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   const controls=await gate.locator('.waCallTray button').evaluateAll(keys=>keys.map(k=>{
    const {x,y,width,height}=k.firstChild.getBoundingClientRect();
    return {x,y,width,height,hit:k.contains(document.elementFromPoint(x+width/2,y+height/2))}
   }));
   assert.equal(controls.length,6);
   for(const {x,y,width,height,hit} of controls)
    assert(hit&&x>=left&&x+width<=w-right&&y>=24&&y+height<=h-16&&Math.abs(width-height)<1,'safe circular hit targets');
   assert(controls[0].x<controls[1].x&&controls[1].x<controls[2].x&&controls[2].y<controls[5].y);
   const face=await photo.boundingBox(),tray=await gate.locator('.waCallTray').boundingBox();
   assert(face&&Math.abs(face.width-face.height)<1);
   assert(w>h?face.x+face.width<tray.x:face.y+face.height<tray.y);
   if(w<h){
    assert(Math.abs(face.width/w-.54)<.025);
    assert(Math.abs((face.y+face.height/2)/h-.41)<.05);
    assert(Math.abs(controls[0].width/w-.185)<.02)
   }
  }
  await layout(390,900,'ltr');
  await layout(660,320,'rtl',0,40);
  await layout(320,700,'ltr');
  assert(await gate.locator('.waCallShare').isDisabled()&&await gate.locator('.waCallAdd').isDisabled());
  await click('More');assert(await gate.locator('.waCallChat').isVisible());
  await p.evaluate(()=>deviceBack());assert(await gate.locator('.waCallChat').isHidden());
  await p.evaluate(()=>deviceBack());assert(await gate.isHidden());
  await p.evaluate(()=>{
   window.recOps=[];
   GenieHost.callRec=raw=>{
    const r=JSON.parse(raw);recOps.push(r);
    if(r.op==='waStart')current.recording=true;
    if(r.op==='stop')current.recording=false;
    requestAnimationFrame(()=>genieCallRec(r.request,{ok:true}))
   }
  });
  await p.locator('.waReturnCall').tap();
  const record=gate.locator('.waRec');
  await record.tap();
  await gate.locator('.waRecAccept').waitFor();
  assert.deepEqual(await p.evaluate(()=>recOps),[]);
  await gate.locator('.waRecCancel').tap();
  assert.deepEqual(await p.evaluate(()=>recOps),[]);
  await record.tap();await gate.locator('.waRecAccept').tap();
  await gate.locator('.waRec[aria-pressed=true]').waitFor();
  assert.equal(await p.evaluate(()=>recOps[0].callId),'offer-a');
  await layout(660,320,'rtl',0,40);
  await layout(390,900,'ltr');
  await gate.locator('.waRec[aria-pressed=true]').tap();
  await gate.locator('.waRec[aria-pressed=false]').waitFor();
  assert.deepEqual(await p.evaluate(()=>recOps.map(x=>x.op)),['waStart','stop']);
  await click('Speaker');
  await gate.locator('.waSpeaker[aria-pressed=true]').waitFor();
  assert.deepEqual(await ops('speaker'),[{op:'speaker',id:'offer-a',flag:true}]);
  assert.deepEqual(await p.evaluate(()=>reviews),[]);
  await click('Video');
  assert.deepEqual(await p.evaluate(()=>reviews),['offer-a']);
  await p.evaluate(()=>GenieWhatsApp.videoAction=(id,incoming)=>videoActions.push([id,incoming]));
  await click('Video');
  await p.evaluate(()=>{current.videoRequest=true;window.photoRev=2});
  await click('Mute');
  await p.getByRole('button',{name:'Accept video'}).waitFor();
  await photo.waitFor({state:'detached'});
  assert.deepEqual(await p.evaluate(()=>videoActions),[['offer-a',false]]);
  assert.deepEqual(await p.evaluate(()=>reviews),['offer-a']);
  await click('Accept video');
  assert.deepEqual(await p.evaluate(()=>videoActions),[['offer-a',false],['offer-a',true]]);
  await p.evaluate(()=>current.group=true);
  await click('Unmute');
  await p.locator('.waCameraUpgrade').waitFor({state:'detached'});
  assert(await gate.locator('.waCallVideo').isDisabled());
  await click('End call');
  assert.equal((await ops('hangup'))[0].id,'offer-a');
  assert((await ops('mute')).every(r=>r.id==='offer-a'));
  await p.locator('#waGate').waitFor({state:'hidden'});
  await p.evaluate(()=>window.current={jid:'two@example',name:'נועה',id:'offer-b',phase:'incoming'});
  await click('Decline');
  await p.locator('#waGate').waitFor({state:'hidden'});
  assert.equal((await ops('reject'))[0].id,'offer-b');
  assert.equal((await ops('reject'))[0].jid,'two@example');
  await p.evaluate(()=>{window.current={jid:'three@example',name:'C',id:'offer-c',phase:'incoming'};return testToggle('live')});
  await click('End Genie & answer');
  assert.deepEqual(await p.evaluate(()=>listening),[true,false]);
  await gate.locator('.waCallMin').tap();
  await p.evaluate(()=>{
   window.deferEnd=true;document.querySelector('#stage').classList.remove('in-chat');
   geniePhoneChanged({count:2,ringing:true});
   return testToggle('live')
  });
  const end=p.locator('.miniCallEnd');
  await p.locator('.phoneCallOpen').tap();assert(await p.evaluate(()=>window.opened));
  assert(await p.locator('.genieCallStop').isVisible());
  assert(await p.locator('.waReturnCall').isVisible());
  await end.tap();
  assert(await end.isDisabled());
  await p.waitForFunction(()=>!document.querySelector('.miniCallEnd')?.disabled,null,{timeout:6000});
  assert(await end.isVisible(),'no acknowledgement is not an end event');
  await p.evaluate(()=>{
   window.previousEnd=document.querySelector('.miniCallEnd');
   window.current={jid:'next@example',id:'offer-d',name:'D',phase:'incoming'}
  });
  await gate.locator('.waAnswer').waitFor();
  await p.evaluate(()=>{previousEnd.click();waReply(held,'{}')});
  assert.equal((await ops('hangup')).length,2);
  assert.equal(await gate.locator('#waCallName').textContent(),'D');
  await p.locator('.genieCallStop').tap();
  assert.deepEqual(await p.evaluate(()=>listening),[true,false,true,false]);
  await gate.locator('.waCallMin').tap();
  await end.tap();
  await end.waitFor({state:'detached'});
  assert.equal((await ops('reject')).at(-1).id,'offer-d');
  assert(await p.locator('.phoneCallOpen').isVisible());
  await p.evaluate(()=>geniePhoneChanged({count:0}));
  assert(await p.locator('.callStrip').isHidden());
  assert.deepEqual(errors,[]);
  console.log('Incoming prompts, cancellation, acceptance, mute, hangup and distinct second offer passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
