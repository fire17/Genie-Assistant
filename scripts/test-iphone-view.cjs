// Isolated viewer. No account, camera, real screen, or network.
const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright-core');
const {seed}=require('./test-iphone-chats.cjs');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
// Chromium fetches worklet modules outside page.route. Serve the real
// production paths on loopback and reject everything else.
const server=http.createServer((req,res)=>{
 const file=req.url==='/'?'/index.html':req.url;
 const type={'/index.html':'text/html','/iphone/app.html':'text/html','/iphone/app.css':'text/css','/iphone/view-mic.js':'text/javascript'}[file];
 if(!type){res.writeHead(404).end();return}
 res.writeHead(200,{'Content-Type':type+'; charset=utf-8'}).end(fs.readFileSync(path.join(__dirname,'../docs',file)))
});
const ua='Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const stub=`export default async()=>{}; export const IrohLink={bind:async(_,opts)=>{
 if(JSON.parse(opts).publish!==false||JSON.parse(opts).alpns)throw Error("other link offline");
 return window.testEndpoint
}}`;
async function run(b,legacy){
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,userAgent:ua,
  locale:legacy?'he-IL':'en-US',serviceWorkers:'block'});
 p.setDefaultTimeout(7000);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 const origin='http://127.0.0.1:'+server.address().port;
 await p.route(/^https?:/,r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 await p.route(origin+'/iphone/irohman_web.js',r=>r.fulfill({contentType:'text/javascript',body:stub}));
 await p.addInitScript(()=>{
  Object.defineProperty(navigator,'standalone',{value:true});
  localStorage.setItem('genie.iphone.welcome.v1','1');
  const frames=window.framesSeen=[];
  window.attempts=0;window.closes=0;
  window.testEndpoint={connect:async(host,alpn)=>({
   remoteId:()=>window.wrong?'1'.repeat(64):host,alpn:()=>alpn,close(){},
   async write(bytes){
    const data=bytes.slice(4),split=data.indexOf(10);
    const header=JSON.parse(new TextDecoder().decode(data.slice(0,split)));
    const image=data.slice(split+1+header.pcm);
    if(header.pcm){
     const chunk=data.slice(split+1,split+1+header.pcm);
     if(new Int16Array(chunk.buffer).some(x=>Math.abs(x)>1000))window.gotSignal=true
    }
    if(image.length&&!window.sampleImage)window.sampleImage=new Blob([image],{type:'image/jpeg'});
    frames.push({header,image:image.length,size:new DataView(bytes.buffer).getUint32(0)===data.length})
   },
   async readExact(){return Uint8Array.of(1)}
  }),close(){window.closes++}};
  Object.defineProperty(navigator,'mediaDevices',{value:{async getUserMedia(opts){
   if(!opts.audio||opts.video)throw Error('unexpected camera');
   const ac=window.tone=new AudioContext(),osc=ac.createOscillator(),dest=ac.createMediaStreamDestination();
   osc.connect(dest);osc.start();await ac.resume();
   window.mic=dest.stream.getAudioTracks()[0];return dest.stream
  },async getDisplayMedia(opts){
   window.attempts++;
   if(opts.audio!==false)throw Error('unexpected audio');
   const canvas=document.createElement('canvas');canvas.width=320;canvas.height=600;
   const ctx=canvas.getContext('2d');
   ctx.fillStyle='#ff0000';ctx.fillRect(0,0,320,400);
   ctx.fillStyle='#00ff00';ctx.fillRect(0,400,320,200);
   const loop=()=>{ctx.fillRect(0,400,320,200);if(window.track?.readyState==='live')requestAnimationFrame(loop)};
   const source=canvas.captureStream(15);
   window.track=source.getVideoTracks()[0];loop();
   return source
  }}});
 });
 await p.goto(origin+'/'+(legacy?'iphone/app.html':''));
 await p.locator('.iphoneWelcome').waitFor();
 await seed(p);await p.reload();
 await p.locator('#chatRows .contact').first().waitFor();
 const start=async(screen=false,mic=false)=>{
  await p.locator('#inboxMore').tap();
  await p.getByText(legacy?'מצב פיתוח':'Dev Mode',{exact:true}).tap();
  const entry=p.locator('#iosView input');
  await entry.fill('invalid');
  assert.equal(await p.locator('#iosView strong').count(),0);
  await entry.fill('GD2:'+'b'.repeat(64));
  await p.locator('#iosView strong').waitFor();
  assert.equal(await p.locator('#iosView strong').innerText(),'bbbbbbbb');
  const options=p.locator('#iosView input[type=checkbox]');
  assert.equal(await options.locator('..').count(),2);
  assert.equal(await p.locator('#iosView :checked').count(),0);
  if(mic&&screen)await options.first().check();
  if(mic)await options.last().check();
  await p.locator('#iosView div').first().locator('button').nth(screen?0:1).tap()
 };
 await p.evaluate(()=>window.wrong=true);
 await start();
 await p.waitForFunction(()=>window.closes===1);
 assert.equal(await p.evaluate(()=>window.framesSeen.length),0,'pin the expected viewer before sending');
 await p.evaluate(()=>window.wrong=false);
 await start();
 const stop=p.locator('#iosViewStop');await stop.waitFor();
 await p.locator('[data-dock=calls]').tap();
 await p.waitForFunction(()=>window.framesSeen.some(f=>f.header.view==='calls'));
 const received=await p.evaluate(()=>window.framesSeen);
 assert(received.every(f=>f.size&&!f.image&&!f.header.mic&&!f.header.pcm&&f.header.source==='metrics'));
 assert(!JSON.stringify(received).includes('QA person'));
 assert.equal(await p.evaluate(()=>window.attempts),0);
 await stop.tap();
 assert.equal(await p.evaluate(()=>window.closes),2);
 await p.locator('[data-dock=chat]').tap();
 if(!legacy){
  await start(true);await stop.waitFor();
  await p.waitForFunction(()=>!!window.sampleImage);
  const cropped=await p.evaluate(async()=>{
   const image=new Image();image.src=URL.createObjectURL(window.sampleImage);await image.decode();
   const canvas=document.createElement('canvas');canvas.width=320;canvas.height=200;
   const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
   return [image.width,image.height,ctx.getImageData(10,12,1,1).data[1]]
  });
  assert.deepEqual(cropped.slice(0,2),[320,200]);assert(cropped[2]>220,'lower third only');
  await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  assert.equal(await p.evaluate(()=>window.track.readyState),'ended');
  assert.equal(await stop.count(),0);
  assert.equal(await p.evaluate(()=>window.closes),3)
 }
 await p.evaluate(()=>{window.framesSeen.length=0;window.sampleImage=null});
 await start(!legacy,true);await stop.waitFor();
 await p.waitForFunction(full=>window.gotSignal&&(!full||window.sampleImage),!legacy);
 const info=await p.evaluate(async()=>{
  const img=new Image();
  if(window.sampleImage){img.src=URL.createObjectURL(window.sampleImage);await img.decode()}
  return [img.height,window.framesSeen.every(f=>f.size&&f.header.mic===1&&f.header.pcm%6400===0),
   window.framesSeen[0].header.source]
 });
 assert.deepEqual(info,[legacy?0:600,true,legacy?'metrics':'full']);
 await stop.tap();
 assert.equal(await p.evaluate(()=>window.mic.readyState),'ended');
 await p.evaluate(()=>window.tone.close());
 assert.deepEqual(errors,[]);
 await p.close()
}
(async()=>{
 const b=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  for(const legacy of [false,true])await run(b,legacy)
 }finally{server.close();await b.close()}
 console.log('iPhone Dev Mode viewer pin, diagnostics, crop, full frames, microphone and stop passed')
})().catch(e=>{console.error(e);process.exitCode=1})
