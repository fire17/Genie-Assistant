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
 window.geniePeerStorage={async item(k){if(k==='contacts')return [key];if(k==='p:'+key)return peer}};
 // Exercise the real preview transition without opening a microphone.
 Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>({getTracks:()=>[]})}});
 window.MediaRecorder=class{
  constructor(stream){this.stream=stream;this.mimeType=audio.type}
  start(){this.state='recording';this.ondataavailable({data:audio})}
  stop(){this.state='inactive';this.onstop()}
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
 await q('.agentRow[data-contact^=agent-]').tap();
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
 assert.deepEqual(errors,[]);await page.context().close()
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  for(const dir of ['ltr','rtl'])await run(browser,dir);
  console.log('Paired voice playback, seeking, preview, interruption, layout and cleanup passed in both directions')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
