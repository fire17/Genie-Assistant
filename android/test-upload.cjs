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
    setTimeout(()=>waReply(id,JSON.stringify(v)),5)
   }};
   Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
    const ctx=new AudioContext(),tone=ctx.createOscillator(),out=ctx.createMediaStreamDestination();
    tone.connect(out);tone.start();await ctx.resume();return out.stream
   }});
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const events=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  const choose=async(data,id='photo')=>{
   const wait=p.waitForEvent('filechooser');await p.locator('#'+id).click();
   const chooser=await wait;await chooser.setFiles(data)
  };
  const tray=p.locator('#waUpload'),send=tray.locator('.selPrimary'),close=tray.locator('.selClose');
  await p.locator('#chatRows .contact').first().click();
  await p.locator('#record').waitFor();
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
  await choose({name:'test.txt',mimeType:'text/plain',buffer:Buffer.alloc(131073,65)});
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
  await p.locator('#record').tap();await p.locator('#sendNote:enabled').waitFor();
  // Cross the old timer limit without waiting ten real minutes.
  await p.evaluate(()=>{
   const clock=performance.now.bind(performance);
   performance.now=()=>clock()+3700000
  });
  await p.waitForTimeout(820);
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
  const voiceParts=(await events('uploadPart')).filter(v=>v.transfer===audio.transfer);
  assert.equal(voiceParts[0].cursor,0);assert.equal(voiceParts[0].mime,audio.mime);
  await close.click();await tray.waitFor({state:'hidden'});
  assert.equal((await events('send')).length,0);assert.equal((await events('upload')).length,5);
  assert.deepEqual(errors,[]);
  console.log('Confirmed attachment previews, quote, chunks, cancel/retry, video, microphone simulation, listen once and uncertain result handling.')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
