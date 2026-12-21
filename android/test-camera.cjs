// Synthetic browser camera, fake host and local-only WhatsApp responder.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.join(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-camera-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6000);
  await p.route(/^https?:/,r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={cameraCapture:()=>true,chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   window.pages=0;
   Object.assign(GenieHost,{galleryPage(){pages++},galleryPick(){},closeGallery(){}});
   const at=Date.now(),chat={jid:'test@example',name:'Test',text:'Hello',at};
   window.requests=[];window.tracks=[];
   const devices=navigator.mediaDevices,acquire=devices.getUserMedia.bind(devices);
   devices.getUserMedia=async options=>{
    const media=await acquire(options);tracks.push(...media.getTracks());
    if(window.delayDevice)await new Promise(resolve=>window.resumeDevice=resolve);
    return media
   };
   window.GenieWhatsApp={singleTapUploads:()=>true,request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=[chat];break;
     case 'thread':v.messages=[{id:'hello',text:'Hello',at,kind:'text'}];break;
     case 'uploadPart':v={staged:true};break;
     case 'upload':v={cached:true,id:'new',at:Date.now()};break;
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),5)
   }};
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.locator('#chatRows .contact').first().click();
  const camera=p.locator('#camera');
  assert.equal(await p.evaluate(()=>tracks.length),0);
  await camera.tap();
  const shutter=p.locator('.camShutter:enabled');
  await shutter.waitFor();
  assert.equal((await p.locator('.camRecents').boundingBox()).height,76);
  await p.locator('.camWandKey').tap();
  await p.locator('.camSample').nth(1).tap();
  assert.match(await p.locator('.camLive').evaluate(v=>v.style.filter),/sepia/);
  assert(!await p.locator('.genieCam.recording').count());
  await p.locator('.camFxTabs button').last().tap();
  await p.locator('.camSample').nth(1).tap();
  await p.locator('.camFramed').waitFor();
  await p.locator('.camTools button').first().tap();
  assert.equal(await p.locator('.camLive').evaluate(v=>v.style.filter),'');
  await p.locator('.camClose').tap();
  await p.locator('.camModes [data-mode=note]').tap();
  await shutter.waitFor();
  assert(await p.locator('.camLive.mirror').isVisible());
  assert(!await p.locator('.camStrip').isVisible());
  await p.locator('.camModes [data-mode=photo]').tap();
  await shutter.waitFor();
  await p.locator('.camFlip:enabled').click();
  await shutter.waitFor();
  await p.keyboard.press('Escape');
  assert(await p.evaluate(()=>tracks.every(t=>t.readyState==='ended')&&!requests.some(r=>r.op==='beginUpload'||r.op==='uploadPart')));
  await camera.tap();
  await p.locator('.camGallery').tap();
  await p.locator('.gaSheet').waitFor();
  await p.keyboard.press('Escape');
  await shutter.waitFor();
  const frame=await p.locator('.camView').evaluate(v=>v.clientWidth/v.clientHeight);
  await shutter.tap();
  await p.waitForFunction(()=>document.querySelector('.waFilePreview img')?.naturalWidth);
  const captured=await p.locator('.waFilePreview img').evaluate(v=>v.naturalWidth/v.naturalHeight);
  assert(Math.abs(captured/frame-1)<.01,'Photo must match preview even on a landscape camera');
  await p.locator('#waUpload .selClose').tap();
  assert(await p.evaluate(()=>tracks.every(t=>t.readyState==='ended')&&!requests.some(r=>r.op==='beginUpload'||r.op==='uploadPart')));
  const box=await camera.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  // A release while permission is still being granted must not reopen the
  // camera, start the microphone, or leave a capture track running.
  await p.evaluate(()=>{window.delayDevice=true;window.pages=0});
  await p.mouse.move(x,y);await p.mouse.down();
  await p.waitForFunction(()=>!!window.resumeDevice);
  assert(!await p.locator('.camLive').isVisible());
  await p.mouse.up();
  await p.evaluate(()=>{window.delayDevice=false;resumeDevice()});
  await p.waitForFunction(()=>tracks.every(t=>t.readyState==='ended'));
  assert.equal(await p.locator('.genieCam').count(),0);
  assert.equal(await p.evaluate(()=>pages),0);
  await p.mouse.move(x,y);await p.mouse.down();
  await p.locator('.genieCam.camRunning[data-mode=note]').waitFor();
  await p.mouse.move(x,y-95);await p.mouse.up();
  await p.locator('.genieCam.camLocked .camRing').waitFor();
  await p.locator('.camFlip').tap();
  await shutter.waitFor();
  await p.waitForTimeout(1100);
  await shutter.click();
  await p.locator('.camPlay').waitFor();
  assert(await p.locator('.camStill').isVisible());
  assert(!await p.locator('.camPlayback').isVisible());
  await p.locator('.camPlay').tap();
  await p.locator('.camPlayback').waitFor();
  await p.locator('.camPlayback').tap();
  await p.locator('.camPlay').waitFor();
  assert(await p.evaluate(()=>tracks.every(t=>t.readyState==='ended')&&!requests.some(r=>r.op==='beginUpload'||r.op==='uploadPart')));
  await p.locator('.camSend').click();
  await p.waitForFunction(()=>requests.some(r=>r.op==='upload'));
  await p.locator('#waUpload').waitFor({state:'hidden'});
  assert.equal(await p.evaluate(()=>requests.filter(r=>r.op==='upload').length),1);
  const media=await p.evaluate(()=>requests.find(r=>r.op==='upload'));
  assert(await p.evaluate(()=>requests.filter(r=>r.op==='uploadPart').map(r=>atob(r.text)).join('').includes('soun')));
  assert.deepEqual(await p.evaluate(()=>requests.filter(r=>r.op==='beginUpload').map(r=>[r.jid,r.kind,r.transfer])),
   [[media.jid,'upload',media.transfer]]);
  assert.equal(media.ptv,true);assert.equal(media.width,480);assert.equal(media.height,480);
  assert.deepEqual(errors,[]);
  console.log('Camera strip, effects, modes, switch, close, gallery return, photo framing, fast release, hold, lock, flip while recording, playback, PTV and track cleanup passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
