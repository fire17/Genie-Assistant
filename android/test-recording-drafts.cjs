// Exercise the packaged renderer with a synthetic audio source and fake link.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-note-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:path.resolve(__dirname,'..')});
  const p=await browser.newPage({viewport:{width:360,height:800},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  p.setDefaultTimeout(5500);
  const errors=[];p.on('pageerror',err=>{errors.push(err.message);console.error(err.message)});
  await p.route(/^https?:/,r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now();
   // Explicit review remains available to inspect the recording without sending it.
   localStorage.setItem('genie.chat.reviewBeforeSend','true');
   window.mics=[];window.writes=[];
   const objectURL=URL.createObjectURL;
   URL.createObjectURL=blob=>{
    if(blob.type.startsWith('audio/'))window.clip=blob;
    return objectURL(blob)
   };
   window.GenieWhatsApp={singleTapUploads:()=>true,request(id,raw){
    const r=JSON.parse(raw);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1,account:'a'.repeat(64)};break;
     case 'list':v.chats=['First','Other'].map((name,i)=>({jid:name+'@example',name,text:'Hi',at:at-i}));break;
     case 'thread':v.messages=[{id:'hello',text:'Hello',at,kind:'text'}];break;
     case 'uploadPart':v={staged:true};break;
     case 'upload':v={cached:true,id:'new',at:Date.now()};break;
    }
    if(r.op==='send'||r.op==='beginUpload'||r.op.startsWith('upload'))writes.push(r);
    setTimeout(()=>waReply(id,JSON.stringify(v)),5)
   }};
   Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
    if(window.deny)throw Error('Test denial');
    if(window.defer)await new Promise(resolve=>window.unlock=resolve);
    const ctx=new AudioContext(),tone=ctx.createOscillator(),out=ctx.createMediaStreamDestination();
    tone.frequency.value=mics.length%2?330:660;
    tone.connect(out);tone.start();await ctx.resume();
    mics.push(out.stream.getAudioTracks()[0]);return out.stream
   }});
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(360,800,32,24,0));
  const open=async name=>p.locator('#chatRows .contact').filter({hasText:name}).first().tap();
  const start=async()=>{await p.tap('#record');await p.waitForSelector('#sendNote:enabled');await p.waitForTimeout(540)};
  const back=()=>p.evaluate(()=>deviceBack());
  const stopped=async()=>assert(await p.evaluate(()=>mics.length&&mics.every(t=>t.readyState==='ended')));
  const noSend=async()=>assert.equal(await p.evaluate(()=>writes.length),0);
  const hidden=async value=>p.evaluate(v=>{
   Object.defineProperty(document,'hidden',{configurable:true,value:v});
   document.dispatchEvent(new Event('visibilitychange'))
  },value);
  const paused=async()=>{await p.waitForSelector('#voiceNote.paused #reviewNote:enabled');await stopped();await noSend()};
  await open('First');await start();await p.tap('#hearOnce');
  await back();await paused();assert(await p.isHidden('#noteChoice'));
  await back();await open('Other');await p.waitForSelector('#record');
  assert(await p.isHidden('#voiceNote'));
  await p.tap('#leaveRoom');await open('First');await paused();
  assert.equal(await p.getAttribute('#hearOnce','aria-pressed'),'true');
  await p.tap('#sendNote');await p.waitForSelector('#waUpload .waPlayer');
  await noSend();await p.tap('#waUpload .selClose');
  await p.evaluate(()=>localStorage.setItem('genie.chat.recordingBack','"ask"'));
  await start();await p.tap('#leaveRoom');await paused();
  await p.waitForSelector('#continueNote');assert(await p.isHidden('#sendNote'));
  await p.evaluate(()=>window.deny=true);await p.tap('#continueNote');await paused();
  await p.evaluate(()=>window.deny=false);await p.tap('#continueNote');
  await p.waitForSelector('#voiceNote:not(.paused) #sendNote:enabled');
  await p.waitForTimeout(550);await back();await p.tap('#keepNote');await paused();
  await p.tap('#sendNote');await p.waitForSelector('#waUpload .waPlayer');
  assert(await p.locator('#waUpload .waPlayer .waTrack').evaluate(el=>el.clientWidth>90));
  await p.tap('#waUpload .waPlayer .waDownload');
  await p.waitForFunction(()=>window.clip?.size>0);
  // The second microphone continues one decodable file, never a concatenation.
  const {duration,first,last}=await p.evaluate(async()=>{
   const data=await window.clip.arrayBuffer(),ctx=new AudioContext();
   try{
    const sound=await ctx.decodeAudioData(data),samples=sound.getChannelData(0);
    function frequency(seconds){
     const start=Math.floor(seconds*sound.sampleRate),end=start+Math.floor(.16*sound.sampleRate);
     let rises=0;
     for(let i=start;i<end;i++)if(samples[i]<0&&samples[i+1]>=0)rises++;
     return rises/.16
    }
    return {duration:sound.duration,first:frequency(.15),last:frequency(sound.duration-.33)}
   }finally{await ctx.close()}
  });
  assert(duration>.83&&Math.abs(first-330)<25&&Math.abs(last-660)<25,'missing audio after resume '+[duration,first,last]);
 await noSend();await p.tap('#waUpload .selClose');
  await start();await hidden(true);await hidden(false);await paused();
  assert(await p.isHidden('#noteChoice'));await p.tap('#trashNote');
  await start();await p.evaluate(()=>deviceEvent('pause',''));await paused();
  assert(await p.isHidden('#noteChoice'));await p.tap('#trashNote');
  await start();await p.evaluate(()=>mics.at(-1).dispatchEvent(new Event('mute')));await paused();
  await p.evaluate(()=>{window.originalRoute=chatFeeds.attachmentRoute;chatFeeds.attachmentRoute=()=>null});
  await p.tap('#sendNote');await paused();assert(await p.isHidden('#waUpload'));
  await p.evaluate(()=>chatFeeds.attachmentRoute=originalRoute);await p.tap('#trashNote');
  await start();await back();await p.evaluate(()=>window.defer=true);
  await p.tap('#continueNote');await p.waitForFunction(()=>window.unlock);
  await hidden(true);await hidden(false);await p.evaluate(()=>unlock());await p.waitForTimeout(220);
  await paused();await p.tap('#trashNote');
  await p.evaluate(()=>delete window.unlock);
  await p.tap('#record');await p.waitForFunction(()=>window.unlock);await back();await p.evaluate(()=>unlock());
  await p.waitForTimeout(160);await stopped();await noSend();
  assert(await p.isHidden('#voiceNote'));assert.deepEqual(errors,[]);
  console.log('Voice Back passed: isolated drafts, listen-once, pause, resume, interruptions, permissions, explicit review');
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
