// All bridge replies, files, and WebRTC microphone input are synthetic.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-attachments-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(5500);
  await p.route(/^https?:/,r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now(),chat={jid:'test@example',name:'Test',text:'Hello',at};
   window.requests=[];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=[chat];break;
     case 'thread':v.messages=[{id:'hello',text:'Hello',at,kind:'text'}];break;
     case 'uploadPart':v={staged:true};break;
     case 'upload':v=window.failure?{error:window.failure}:{cached:true,id:'new',at:Date.now()};break;
    }
    if(r.op==='upload'&&window.hold)window.confirmItem=()=>{window.hold=false;waReply(id,JSON.stringify(v))};
    else setTimeout(()=>waReply(id,JSON.stringify(v)),5)
   }};
   Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
    const ctx=new AudioContext(),tone=ctx.createOscillator(),out=ctx.createMediaStreamDestination();
    tone.connect(out);tone.start();await ctx.resume();return out.stream
   }});
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const events=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  const choose=async(data,kind='gallery')=>{
   const wait=p.waitForEvent('filechooser');
   if(kind==='camera')await p.locator('#camera').click();
   else {
    await p.locator('#photo').click();
    await p.locator('[data-attach='+kind+']').click()
   }
   const chooser=await wait;assert.equal(chooser.isMultiple(),kind==='gallery');await chooser.setFiles(data)
  };
  const tray=p.locator('#waUpload'),send=tray.locator('.selPrimary'),close=tray.locator('.selClose');
  await p.locator('#chatRows .contact').first().click();
  await p.locator('#record').waitFor();
  await p.evaluate(()=>{waChat.createPoll=t=>{window.pollFor=t.jid}});
  await p.locator('#photo').click();
  assert.equal(await tray.locator('[data-attach]').count(),8);
  if(process.env.SHOTS){await p.waitForTimeout(360);await p.screenshot({path:path.join(process.env.SHOTS,'tray.png')})}
  await p.keyboard.press('Escape');await tray.waitFor({state:'hidden'});
  await p.locator('#photo').click();await tray.locator('[data-attach=poll]').click();
  assert.equal(await p.evaluate(()=>window.pollFor),'test@example');
  await p.locator('#photo').click();await tray.locator('[data-attach=stickers]').click();
  await p.locator('#stickerShelf').waitFor();
  await p.evaluate(()=>window.genieEmoji.hide());
  await choose(path.join(root,'src/chat/photos/sun.jpg'),'camera');
  await tray.locator('img').waitFor();await close.click();
  assert.equal((await events('uploadPart')).length,0);
  await p.locator('[data-wa-id=hello] .bubble').dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  await p.locator('[data-act=reply]').click();
  await p.locator('#draft').fill('שלום');
  await choose(path.join(root,'src/chat/photos/sun.jpg'));
  assert.equal(await tray.locator('textarea').inputValue(),'שלום');
  await tray.locator('textarea').fill('תמונה');
  if(process.env.SHOTS){await p.waitForTimeout(300);await p.screenshot({path:path.join(process.env.SHOTS,'upload-photo.png')})}
  await p.evaluate(()=>window.failure='cancelled');await send.click();
  await tray.locator('.waFileStatus').filter({hasText:'בוטלה'}).waitFor();
  assert.equal(await p.locator('#draft').inputValue(),'שלום');
  assert.equal((await events('uploadCancel')).length,1);
  await p.evaluate(()=>window.failure='');await send.click();await tray.waitFor({state:'hidden'});
  const photo=(await events('upload')).at(-1);
  assert.equal(photo.id,'hello');assert.equal(photo.text,'תמונה');assert.equal(photo.mime,'image/jpeg');
  assert.ok(photo.thumbnail&&photo.width&&photo.height);assert.equal(photo.jid,'test@example');
  assert.equal(await p.locator('#draft').inputValue(),'');
  await choose({name:'test.txt',mimeType:'text/plain',buffer:Buffer.alloc(131073,65)},'doc');
  await send.click();await tray.waitFor({state:'hidden'});
  const doc=(await events('upload')).at(-1);
  assert.equal(doc.filename,'test.txt');assert.equal(doc.mime,'text/plain');
  const chunks=(await events('uploadPart')).filter(r=>r.transfer===doc.transfer);
  assert.deepEqual(chunks.map(r=>r.cursor),[0,61440,122880]);
  assert(chunks.every(r=>JSON.stringify(r).length<100000));
  const film=fs.readFileSync(path.join(root,'src/chat/media/opal.mp4')),large=Buffer.alloc(9<<20);
  large.writeUInt32BE(large.length);large.write('free',4);
  await choose({name:'sample.mp4',mimeType:'video/mp4',buffer:Buffer.concat([film,large])});
  await send.click();await tray.waitFor({state:'hidden'});
  const video=(await events('upload')).at(-1);
  assert(video.size>8*1024*1024);assert.equal(video.mime,'video/mp4');assert.ok(video.thumbnail&&video.width&&video.height&&video.seconds);
  const wav=Buffer.alloc(32044);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
  wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);
  wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(32000,40);
  await p.locator('#draft').fill('טיוטה');
  await choose({name:'sample.wav',mimeType:'audio/wav',buffer:wav},'audio');
  await tray.locator('audio').waitFor();
  assert.equal(await tray.locator('textarea').count(),0);
  await send.click();await tray.waitFor({state:'hidden'});
  const sound=(await events('upload')).at(-1);
  assert.equal(sound.mime,'audio/wav');assert.equal(sound.seconds,1);assert.equal(sound.text,'');
  assert.equal(await p.locator('#draft').inputValue(),'טיוטה');await p.locator('#draft').fill('');
  // Known amplitudes at the beginning and end, separated by silence.
  await p.evaluate(()=>{
   window.amplitude=9;window.ticks=0;
   AnalyserNode.prototype.getByteTimeDomainData=data=>{data.fill(128+window.amplitude);window.ticks++}
  });
  await p.locator('#record').tap();await p.locator('#sendNote:enabled').waitFor();
  await p.waitForFunction(()=>window.ticks>=2);
  // Simulate a long note with greatly varying frame intervals.
  await p.evaluate(()=>{
   const clock=performance.now.bind(performance);
   window.jump=1850000;window.amplitude=0;window.ticks=0;
   performance.now=()=>clock()+window.jump
  });
  await p.waitForFunction(()=>window.ticks>=2);
  await p.evaluate(()=>{
   window.amplitude=65;window.jump=3700000;window.ticks=0
  });
  await p.waitForFunction(()=>window.ticks>=2);
  await p.waitForTimeout(380);
  assert.equal(await p.locator('#voiceNote.paused').count(),0);
  await p.locator('#pauseNote').click();await p.locator('#pauseNote').click();
  assert.equal(await p.locator('#voiceNote.paused').count(),0);
  await p.locator('#hearOnce').click();await p.locator('#sendNote').tap();
  await tray.locator('audio').waitFor();
  if(process.env.SHOTS){await p.waitForTimeout(300);await p.screenshot({path:path.join(process.env.SHOTS,'upload-voice.png')})}
  await p.evaluate(()=>window.failure='uncertain');await send.click();await send.waitFor({state:'hidden'});
  const audio=(await events('upload')).at(-1);
  assert.ok(audio.flag&&audio.waveform&&audio.seconds);assert.match(audio.mime,/^audio\/(webm|ogg)$/);
  assert.equal(audio.text,'');assert(audio.seconds>=3700);
  const peaks=Buffer.from(audio.waveform,'base64');
  assert.equal(peaks.length,64);
  assert(peaks[0]>0&&peaks[63]>peaks[0]&&peaks[63]<=100);
  assert(peaks.subarray(1,63).every(x=>x===0));
  const voiceParts=(await events('uploadPart')).filter(v=>v.transfer===audio.transfer);
  assert.equal(voiceParts[0].cursor,0);assert.equal(voiceParts[0].mime,audio.mime);
  await close.click();await tray.waitFor({state:'hidden'});
  assert.equal((await events('send')).length,0);assert.equal((await events('upload')).length,6);
  // Multi-select is an ordered local review, never an implied send-all.
  const image={name:'beach.jpg',mimeType:'image/jpeg',buffer:fs.readFileSync(path.join(root,'src/chat/photos/sun.jpg'))};
  const clip={name:'sample.mp4',mimeType:'video/mp4',buffer:film};
  const frames=tray.locator('.waFrame'),caption=tray.locator('textarea');
  const state=async i=>frames.nth(i).getAttribute('data-state');
  const selected=i=>tray.locator('.waFrame[aria-pressed=true]').evaluate((e,i)=>e===e.parentNode.children[i],i);
  const changeResult=result=>p.evaluate(r=>{window.failure=r},result);
  const waitReady=()=>tray.locator('.selPrimary:enabled').waitFor();
  const waitCount=async n=>assert.equal((await events('upload')).length,6+n);
  await p.locator('#draft').fill('Original');
  await choose([image,clip,{...image,name:'coast.jpg'}]);
  await waitReady();assert.equal(await frames.count(),3);
  assert.equal(await caption.inputValue(),'Original');
  await caption.fill('My first');
  await frames.nth(1).click();await waitReady();
  await tray.locator('video').waitFor();
  assert.equal(await caption.inputValue(),'');
  await caption.fill('סרטון');
  await frames.nth(0).click();await waitReady();
  assert.equal(await caption.inputValue(),'My first');
  await waitCount(0);
  await changeResult('cancelled');await p.evaluate(()=>{window.hold=true});await send.click();
  await p.waitForFunction(()=>!!window.confirmItem);
  assert(await send.isDisabled()&&await close.isDisabled()&&await caption.isDisabled());
  assert(await frames.nth(1).isDisabled()&&await tray.locator('.waDrop').isDisabled());
  await p.keyboard.press('Escape');assert(await tray.isVisible());
  await p.evaluate(()=>window.confirmItem());
  await tray.locator('.waFrame[data-state=cancelled]').waitFor();
  assert.equal(await caption.inputValue(),'My first');
  assert.equal(await p.locator('#draft').inputValue(),'Original');
  await waitCount(1);
  await changeResult('');await send.click();
  await tray.locator('.waFrame[data-state=sent]').waitFor();await waitReady();
  assert.equal(await state(0),'sent');assert(await selected(1));
  assert.equal(await p.locator('#draft').inputValue(),'');
  assert.equal(await caption.inputValue(),'סרטון');await waitCount(2);
  await changeResult('uncertain');await send.click();
  await tray.locator('.waFrame[data-state=uncertain]').waitFor();await waitCount(3);
  assert(await send.isHidden());
  await frames.nth(0).click();assert(await send.isHidden());
  await frames.nth(1).click();assert(await send.isHidden());
  assert.equal(await caption.inputValue(),'סרטון');
  await frames.nth(2).click();await waitReady();await caption.fill('Last');
  await changeResult('');await send.click();
  await tray.locator('.waFrame[data-state=sent]').nth(1).waitFor();
  assert(await selected(1));assert(await send.isHidden());
  assert.deepEqual((await events('upload')).slice(6).map(x=>[x.mime,x.text]),[
   ['image/jpeg','My first'],['image/jpeg','My first'],['video/mp4','סרטון'],['image/jpeg','Last']
  ]);
  await close.click();await tray.waitFor({state:'hidden'});
  await p.locator('#draft').fill('Retain if first is removed');
  await choose([{name:'empty.jpg',mimeType:'image/jpeg',buffer:Buffer.alloc(0)},image]);
  await tray.locator('.waFrame[data-state=failed]').waitFor();
  await tray.locator('.waDrop').click();await waitReady();
  assert.equal(await frames.count(),1);assert.equal(await caption.inputValue(),'');
  await send.click();await tray.waitFor({state:'hidden'});await waitCount(5);
  assert.equal(await p.locator('#draft').inputValue(),'Retain if first is removed');
  assert.equal((await events('send')).length,0);
  assert.deepEqual(errors,[]);
  console.log('Confirmed per-item gallery review, attachment previews, quote, chunks, cancel/retry, video, microphone simulation, listen once and uncertain result handling.')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
