const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const html=require('./build.cjs')();
 const browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--mute-audio']});
 try{
  const p=await browser.newPage({viewport:{width:390,height:980},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(5000);const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await p.goto('https://example.test/?messages=maya');
  const mic=p.locator('#record'),pause=p.locator('#pauseNote'),play=p.locator('#reviewNote');
  await mic.waitFor();await p.waitForTimeout(550);
  const box=await mic.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  await p.mouse.move(x,y);await p.mouse.down();await p.locator('.noteLock').waitFor();
  await p.mouse.move(x,y-75);await p.mouse.up();
  await pause.waitFor();await p.waitForTimeout(1450);
  for(let i=0;i<2;i++){
   await pause.click();await play.click();
   await p.waitForFunction(()=>+document.querySelector('.noteTrack input').value>.1);
   await play.click();
   await p.locator('.noteTrack input').evaluate(el=>{el.value=.8;el.dispatchEvent(new Event('input'))});
   await p.waitForFunction(()=>+document.querySelector('.noteTrack input').value>.7);
   await pause.click();await play.waitFor({state:'hidden'}); // Resume waits for new microphone permission.
   await p.waitForTimeout(700)
  }
  await p.locator('#trashNote').click();await mic.waitFor();await p.waitForTimeout(550);
  const rtl=await p.locator('#stage').evaluate(el=>el.dir==='rtl');
  await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+(rtl?90:-90),y);
  await p.locator('#voiceNote.cancelling').waitFor();await p.mouse.up();
  await p.locator('#voiceNote').waitFor({state:'hidden'});
  await mic.tap();await pause.waitFor();await p.locator('#trashNote').click();
  await mic.tap();await pause.waitFor();await p.waitForTimeout(1250);
  await p.locator('#sendNote').tap();
  const player=p.locator('#history .waVoiceNote .waPlayer').last();
  await player.locator('.waPlayedMic').waitFor();
  const duration=await player.locator('.waListenTime').innerText();
  assert.match(duration,/^0:0[1-9]$/);
  await player.locator('.waDownload').tap();
  await p.waitForFunction(()=>document.querySelector('audio.waMedia')?.currentTime>0);
  await p.locator('#leaveRoom').tap();
  const summary=p.locator('#chatRows .contact[data-contact="maya"] .summary');
  await summary.locator('.voicePreview').waitFor();
  assert((await summary.locator('small').textContent()).endsWith('('+duration+')'));
  assert.deepEqual(errors,[]);console.log('Hold, lock, pause, review, resume twice, send, playback and inbox duration passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
