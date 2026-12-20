// Offline timeline + preview. The only audio is an eight-second synthetic WAV.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const html=require('../src/chat/build.cjs')();
function fixture(){
 const size=8000*8,bytes=new Uint8Array(44+size),wav=new DataView(bytes.buffer);
 const tag=(offset,value)=>bytes.set(new TextEncoder().encode(value),offset);
 tag(0,'RIFF');wav.setUint32(4,size+36,true);tag(8,'WAVEfmt ');wav.setUint32(16,16,true);
 wav.setUint16(20,1,true);wav.setUint16(22,1,true);wav.setUint32(24,8000,true);
 wav.setUint32(28,8000,true);wav.setUint16(32,1,true);wav.setUint16(34,8,true);
 tag(36,'data');wav.setUint32(40,size,true);
 for(let i=0;i<size;i++)bytes[44+i]=128+60*Math.sin(i/11)*Math.cos(i*5/size);
 const audio=new Blob([bytes],{type:'audio/wav'}),key='a'.repeat(64);
 const post=(n,props)=>({id:String(n).repeat(32),at:Date.now()+n,...props});
 const peer={key,name:'Test agent',scope:'agent',harness:'Codex',device:'Test device',session:'Session',posts:[
  post(1,{text:'Hi',mine:true,status:'read',reaction:'❤️'}),
  post(2,{text:'Voice.webm',mine:true,voice:true}),
  post(3,{text:'1/5 · Topic',audio,reaction:'👍'}),
  post(4,{text:'Voice.webm',audio,mine:true,status:'delivered'})
 ]};
 const other={...peer,key:'b'.repeat(64),name:'Other agent',posts:[]};
 window.geniePeerStorage={async item(k){
  if(k==='contacts')return [key,other.key];
  if(k==='p:'+key)return peer;
  if(k==='p:'+other.key)return other
 }};
 // Exercise the real preview transition without opening a microphone.
 const captures=window.captures=[];
 let context;
 Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{
  if(window.delayCapture)await new Promise(resolve=>window.grant=resolve);
  context??=new AudioContext();
  const out=context.createMediaStreamDestination();
  captures.push(out.stream.getAudioTracks()[0]);return out.stream
 }}});
 window.resumes=0;
 window.MediaRecorder=class{
  constructor(stream){this.stream=stream;this.mimeType=audio.type}
  start(){this.state='recording';this.ondataavailable({data:audio})}
  pause(){this.state='paused'}
  resume(){this.state='recording';window.resumes++}
  stop(){this.state='inactive';queueMicrotask(()=>this.onstop())}
 };
 window.revoked=new Set();
 const revoke=URL.revokeObjectURL.bind(URL);
 URL.revokeObjectURL=src=>{window.revoked.add(src);revoke(src)}
}
async function run(browser,dir){
 const page=await browser.newPage({viewport:{width:360,height:720},isMobile:true,hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(5500);
 await page.route('**/*',route=>route.request().resourceType()==='document'?
  route.fulfill({contentType:'text/html',body:html}):route.abort());
 await page.addInitScript(fixture);
 await page.goto('https://example.invalid/?phone&messages');
 const q=sel=>page.locator(sel);
 await q('#stage.in-chat').waitFor();
 await q('#stage').evaluate((e,d)=>e.dir=d,dir);
 const open=(prefix='a')=>q('.agentRow[data-contact^=agent-'+prefix+']').tap(),back=()=>q('.gcBack').tap();
 await open();
 const received=q('.received .gcVoice'),sent=q('.mine .gcVoice');
 await received.locator('.waListenTime').getByText('0:08').waitFor();
 assert.equal(await received.locator('.gcText').textContent(),'1/5 · Topic');
 assert.equal(await q('.gcVoiceUnavailable').count(),1);
 assert.equal(await q('.gcStream audio[controls]').count(),0);
 await page.waitForFunction(()=>{
  const path=document.querySelector('.received .waTrack path').getAttribute('d');
  return new Set(path.split('M').slice(1).map(x=>x.split('v')[1])).size>3
 });
 for(const bubble of [sent,received]){
  const {height,time,stamp,portrait,box}=await bubble.evaluate(b=>{
   const rect=sel=>b.querySelector(sel).getBoundingClientRect();
   return {height:b.offsetHeight,time:rect('.waListenTime'),stamp:rect('.gcStamp'),
    portrait:rect('.face'),box:b.getBoundingClientRect()}
  });
  assert(height<=100&&Math.abs(time.top-stamp.top)<2,'duration and timestamp should share a line');
  assert(stamp.left>time.right||stamp.right<time.left);
  assert(portrait.left>=box.left&&portrait.right<=box.right)
 }
 assert(await q('.gcPeerRow:first-child').evaluate(row=>{
  const box=sel=>row.querySelector(sel).getBoundingClientRect();
  return box('.gcStamp').top<box('.gcText').bottom&&box('.gcReact').bottom>box('.bubble').bottom
 }),'one-line message with the reaction outside');
 const play=received.locator('.waDownload'),speed=received.locator('.waRate');
 await play.tap();await speed.tap();
 assert.equal(await received.locator('audio').evaluate(el=>el.playbackRate),1.5);
 await play.tap();await speed.waitFor({state:'hidden'});
 await received.locator('.waTrack input').press('ArrowRight');
 assert(await received.locator('audio').evaluate(el=>el.currentTime>=5));
 // Keep a paused note's position while relinquishing the media decoder.
 const before=await received.locator('audio').getAttribute('src');
 await q('.gcStream').evaluate(el=>{
  const spacer=document.createElement('div');spacer.style.height='1600px';
  el.append(spacer);el.scrollTop=el.scrollHeight
 });
 await page.waitForFunction(url=>window.revoked.has(url),before);
 await q('.gcStream').evaluate(el=>el.lastChild.remove());
 await received.locator('.waTrack input').scrollIntoViewIfNeeded();
 await play.tap();await speed.waitFor();
 await page.waitForFunction(()=>document.querySelector('.received audio').currentTime>=5);
 await sent.locator('.waDownload').tap();await sent.locator('.waRate').waitFor();
 assert(await received.locator('audio').evaluate(el=>el.paused));
 await q('.gcEdit .chatMic').tap();await q('.gcFile .gcFinish').tap();
 assert(await sent.locator('audio').evaluate(el=>el.paused));
 await q('.gcFile .waDownload').tap();await q('.gcFile .waRate').waitFor();
 assert(await q('.gcFile').evaluate(e=>e.scrollWidth===e.clientWidth&&e.querySelector('audio').hidden));
 const sources=await q('#agentPanel audio').evaluateAll(els=>els.map(el=>el.src));
 assert.equal(sources.length,3);
 await q('.gcFile button:first-child').first().tap();
 await q('.gcBack').tap();
 assert(await page.evaluate(urls=>urls.every(url=>window.revoked.has(url)),sources),'release preview and both note URLs');
 const record=async()=>{await q('.gcEdit .chatMic').tap();await q('.gcFile .gcFinish').waitFor()};
 const saved=async()=>{
  await q('.gcFile .waDownload').waitFor();
  assert(await page.evaluate(()=>captures.every(track=>track.readyState==='ended'&&!track.onended&&!track.onmute)));
  assert(await q('.gcFile .gcSend').isDisabled())
 };
 const remove=()=>q('.gcFile > button').first().tap();
 await open();await record();await back();await saved();
 await back();await open('b');assert.equal(await q('.gcFile').count(),0);
 await back();await open();await saved();await remove();
 await page.evaluate(()=>localStorage.setItem('genie.chat.recordingBack',JSON.stringify('ask')));
 await record();await back();await q('.gcContinueRecording').waitFor();
 assert(await page.evaluate(()=>captures.every(track=>track.readyState==='ended')&&resumes===0));
 assert(await q('.gcRecordingChoice').evaluate(e=>e.scrollWidth===e.clientWidth));
 await q('.gcContinueRecording').tap();await q('.gcFinish').waitFor();
 assert(await page.evaluate(()=>captures.length===4&&captures.at(-1).readyState==='live'&&resumes===1));
 await back();await q('.gcSaveVoice').tap();await saved();await remove();
 await record();
 await page.evaluate(()=>{
  Object.defineProperty(document,'hidden',{value:true,configurable:true});
  document.dispatchEvent(new Event('visibilitychange'));
  delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))
 });
 await saved();assert(await page.evaluate(()=>captures.length===5&&resumes===1));
 await remove();await back();await open();assert.equal(await q('.gcFile').count(),0);
 // A late permission response after saving must release the new stream,
 // even if another agent room has opened in the meantime.
 await record();await back();await page.evaluate(()=>window.delayCapture=true);
 await q('.gcContinueRecording').tap();await page.waitForFunction(()=>window.grant);
 await q('.gcSaveVoice').tap();await saved();await back();await open('b');
 await page.evaluate(()=>window.grant());
 await page.waitForFunction(()=>captures.length===7&&captures.at(-1).readyState==='ended');
 assert.equal(await q('.gcFile').count(),0);assert.equal(await page.evaluate(()=>resumes),1);
 await back();await open();await saved();await remove();
 await page.evaluate(()=>window.delayCapture=false);
 await record();await page.evaluate(()=>captures.at(-1).dispatchEvent(new Event('mute')));
 await saved();await remove();
 await record();await page.evaluate(()=>window.dispatchEvent(new Event('genieRecordingInterrupted')));
 await saved();
 await page.evaluate(()=>{
  const schedule=window.setTimeout;
  window.setTimeout=(callback,delay,...args)=>{
   if(delay===30*60*1000){window.expireVoice=callback;return}
   return schedule(callback,delay,...args)
  }
 });
 await back();await page.evaluate(()=>expireVoice());await open();
 assert.equal(await q('.gcFile').count(),0);
 // All chat routes share the button order. A disabled action is not
 // allowed to open a picker on a different conversation.
 const calls=q('.gcHead .gcCall[aria-disabled=true]');
 assert.equal(await calls.count(),2);
 await calls.first().evaluate(b=>b.click());
 assert(await q('#agentNotice').textContent());
 const file=q('.gcEdit .chatFile');
 await file.tap();
 const grid=q('.chatAttachmentSheet .waAttachGrid');
 assert.deepEqual(await grid.locator('button').evaluateAll(bs=>bs.map(b=>b.dataset.attach)),
  ['gallery','camera','place','contact','doc','poll','event','audio','stickers']);
 assert.deepEqual(await grid.locator('button:not([aria-disabled=true])').evaluateAll(bs=>bs.map(b=>b.dataset.attach)),
  ['gallery','camera','doc','audio']);
 await grid.locator('[data-attach=place]').evaluate(b=>b.click());
 assert(await grid.isVisible());await q('.chatAttachMask .gcFinish').tap();
 const mic=q('.gcEdit .chatMic');
 async function press(){
  const b=await mic.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
  await page.mouse.move(x,y);await page.mouse.down();
  await q('.gcRecording.holding:not(.pending) .noteLock').waitFor();
  return {x,y,scale:b.width/46}
 }
 const swipe=await press();
 await page.mouse.move(swipe.x+(dir==='ltr'?-88:88)*swipe.scale,swipe.y);
 await q('.gcRecording.cancelling').waitFor();await page.mouse.up();await mic.waitFor();
 assert(await page.evaluate(()=>captures.at(-1).readyState==='ended'));
 const lock=await press();
 await page.mouse.move(lock.x,lock.y-76*lock.scale);await page.mouse.up();
 await q('.gcRecording:not(.holding) .gcPause').tap();
 await q('.gcRecording.paused').waitFor();
 assert(await page.evaluate(()=>captures.at(-1).readyState==='ended'));
 await q('.gcRecording .gcContinueRecording').tap();
 await q('.gcRecording:not(.paused) .gcDiscard').tap();await mic.waitFor();
 await press();await page.waitForTimeout(500);await page.mouse.up();
 await saved();await remove();await mic.waitFor();
 assert.deepEqual(errors,[]);await page.context().close()
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  for(const dir of ['ltr','rtl'])await run(browser,dir);
  console.log('Paired voice playback, seeking, preview, interruption, layout and cleanup passed in both directions')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
