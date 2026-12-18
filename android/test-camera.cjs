// Synthetic browser camera, fake host and local-only WhatsApp responder.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.join(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-camera-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  p.on('pageerror',console.error);p.setDefaultTimeout(6000);
  await p.route(/^https?:/,r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={cameraCapture:()=>true,chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now(),chat={jid:'test@example',name:'Test',text:'Hello',at};
   window.requests=[];window.tracks=[];
   const devices=navigator.mediaDevices,acquire=devices.getUserMedia.bind(devices);
   devices.getUserMedia=async options=>{const media=await acquire(options);tracks.push(...media.getTracks());return media};
   window.GenieWhatsApp={request(id,raw){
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
  await p.locator('.camFlip:enabled').click();
  await p.locator('.camShutter:enabled').waitFor();
  await p.keyboard.press('Escape');
  assert(await p.evaluate(()=>tracks.every(t=>t.readyState==='ended')&&!requests.some(r=>r.op==='uploadPart')));
  const box=await camera.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  await p.mouse.move(x,y);await p.mouse.down();
  await p.locator('.genieCam.recording[data-mode=note]').waitFor();
  await p.mouse.move(x,y-95);await p.mouse.up();
  await p.waitForTimeout(1100);
  await p.locator('.camShutter').click();
  await p.locator('.camPlay').waitFor();
  assert(await p.evaluate(()=>tracks.every(t=>t.readyState==='ended')&&!requests.some(r=>r.op==='uploadPart')));
  await p.locator('.camSend').click();
  await p.waitForFunction(()=>requests.some(r=>r.op==='upload'));
  const media=await p.evaluate(()=>requests.find(r=>r.op==='upload'));
  assert(await p.evaluate(()=>requests.filter(r=>r.op==='uploadPart').map(r=>atob(r.text)).join('').includes('soun')));
  assert.equal(media.ptv,true);assert.equal(media.width,480);assert.equal(media.height,480);
  console.log('Camera switch, close, hold, lock, stop, review, PTV and track cleanup passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
