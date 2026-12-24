// All bridge replies, files, and WebRTC microphone input are synthetic.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
async function checkScreenshots(p,tray,close){
  const chip=p.locator('#recentShot'),draft=p.locator('#draft'),chat=p.locator('#chatRows .contact');
  const room=async()=>{
   await p.waitForFunction(()=>window.shotRoom);
   const token=await p.evaluate(()=>window.shotRoom);
   assert.match(token,/^[a-z0-9]{1,64}$/);return token
  };
  const thumb=await p.evaluate(()=>{
   const c=document.createElement('canvas');c.width=32;c.height=64;
   const ctx=c.getContext('2d');ctx.fillStyle='#005588';ctx.fillRect(0,0,32,64);
   return c.toDataURL('image/jpeg')
  });
  const offer=(key,options={})=>p.evaluate(({id,thumbnail,room=window.shotRoom,ttl=89000})=>{
   window.dispatchEvent(new CustomEvent('genieScreenshot',{detail:{room,id,thumbnail,expires:Date.now()+ttl}}))
  },{id:key.repeat(32),thumbnail:thumb,...options});
  // A delayed callback must not survive either a different recipient or a re-open.
  const previous=await room();
  await p.locator('#leaveRoom').tap();
  await p.evaluate(async()=>{
   window.genieProviders.gmail={async request(op){
    if(op==='state')return {enabled:true};
    if(op==='list')return {chats:[{jid:'mail',address:'mail@example.invalid',name:'Mail only',at:Date.now(),text:'Inbox',canSend:true}]};
    if(op==='thread')return {messages:[{id:'old',at:Date.now(),text:'One'}]}
   }};
   await chatFeeds.changed('gmail')
  });
  await chat.filter({hasText:'Mail only'}).tap();
  await p.locator('#glass[data-feed-route=gmail]').waitFor();
  assert(!await p.evaluate(()=>window.shotRoom));
  await offer('a',{room:previous});assert(await chip.isHidden());
  await p.locator('#leaveRoom').tap();await chat.filter({hasText:'Test'}).tap();
  assert.notEqual(await room(),previous);
  await offer('b',{room:previous});assert(await chip.isHidden());
  await offer('c',{ttl:-1});assert(await chip.isHidden());
  await offer('d',{ttl:750});await chip.waitFor();await chip.waitFor({state:'hidden'});
  const input=p.locator('#sendForm'),line=p.locator('#stripe');
  const geometry=()=>p.evaluate(()=>{
   const origin=document.querySelector('#stage').getBoundingClientRect();
   return ['#sendForm','#stripe','#history','#history .post'].map(selector=>{
    const {x,y,width,height}=document.querySelector(selector).getBoundingClientRect();
    return [x-origin.x,y-origin.y,width,height]
   })
  });
  assert(await p.locator('#history .post .bubble').first().evaluate(b=>{
   const text=b.querySelector('.caption').getBoundingClientRect(),time=b.querySelector('.stamp').getBoundingClientRect();
   return time.top<text.bottom&&(time.right<=text.left||time.left>=text.right)
  }));
  const before=await geometry();
  await offer('e');
  const image=chip.locator('img');await image.waitFor();
  await image.evaluate(img=>img.decode());
  assert.equal(await image.getAttribute('src'),thumb);
  assert.deepEqual(await geometry(),before);
  const tap=await chip.locator('.shotClose').boundingBox();
  await p.touchscreen.tap(tap.x+tap.width/2,tap.y+tap.height/2);await chip.waitFor({state:'hidden'});
  assert.deepEqual(await geometry(),before);
  assert.equal(await p.evaluate(()=>window.dismissedShot),'e'.repeat(32));
  // Both a one-use native handle and a generic capture callback require a
  // deliberate tap and open the same local review before any transfer.
  await draft.fill('Draft · שלום');
  for(const generic of [false,true]){
   await room();
   const key=generic?'1':'f';
   await offer(key,{thumbnail:generic?'':thumb});
   await chip.waitFor();
   if(generic)assert(await image.isHidden());
   // Both glyphs sit on the pill's centerline, regardless of text baseline.
   for(const dir of ['rtl','ltr']){
    const offsets=await chip.evaluate((chip,dir)=>{
     const before=chip.dir;
     chip.dir=dir;
     const box=chip.getBoundingClientRect();
     const icon=chip.querySelector('.shotClose svg').getBoundingClientRect();
     const leading=chip.querySelector('.shotPick img:not([hidden]),.shotPick span:not([hidden]) svg').getBoundingClientRect();
     const centerY=box.top+box.height/2;
     const endX=dir==='rtl'?box.left+box.height/2:box.right-box.height/2;
     if(before)chip.dir=before;else chip.removeAttribute('dir');
     return [icon.left+icon.width/2-endX,icon.top+icon.height/2-centerY,leading.top+leading.height/2-centerY]
    },dir);
    assert(offsets.every(delta=>Math.abs(delta)<.5),`Misaligned screenshot chip in ${dir}: ${offsets}`)
   }
   const [chooser]=await Promise.all([p.waitForEvent('filechooser'),chip.locator('.shotPick').tap()]);
   assert.equal(chooser.isMultiple(),false);
   assert.equal(await chooser.element().getAttribute('accept'),generic?'image/*':'application/x-genie-screenshot-'+key.repeat(32));
   await chooser.setFiles({name:'screen.jpg',mimeType:'image/jpeg',buffer:Buffer.from(thumb.split(',')[1],'base64')});
   await tray.locator('.selPrimary:enabled').waitFor();
   assert(await tray.locator('.waFilePreview img').isVisible());
   assert.equal(await tray.locator('textarea').inputValue(),'Draft · שלום');
   await tray.locator('textarea').fill('Review only');await close.tap();
   await tray.waitFor({state:'hidden'});assert(await chip.isHidden());
   assert.equal(await draft.inputValue(),'Draft · שלום');
  }
  assert(!await p.evaluate(()=>requests.some(r=>['send','upload','uploadPart'].includes(r.op))));
  await draft.fill('')
}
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
   Object.assign(window.GenieHost,{watchScreenshots:room=>window.shotRoom=room,dismissScreenshot:id=>window.dismissedShot=id,screenshotAccess:()=>true});
   if(sessionStorage.nativeGallery)Object.assign(window.GenieHost,{
    galleryPage(ticket){
     const id='a'.repeat(92);
     const items=[{id,mime:'image/jpeg',thumb:'https://appassets.androidplatform.net/genie-gallery/'+id}];
     setTimeout(()=>dispatchEvent(new CustomEvent('genieGalleryPage',{detail:{ticket,items,access:'images'}})),4)
    },
    galleryPick:()=>'application/x-genie-gallery-'+'a'.repeat(32),closeGallery(){}
   });
   const at=Date.now(),chat={jid:'test@example',name:'Test',text:'Hello',at};
   window.requests=[];
   window.GenieWhatsApp={singleTapUploads:()=>true,request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1,visualOnce:!!sessionStorage.nativeGallery};break;
     case 'list':v.chats=[chat];break;
     case 'thread':v.messages=[{id:'hello',text:'Hello',at,kind:'text'}];break;
     case 'uploadPart':case 'uploadVisualPart':v={staged:true};break;
     case 'uploadVisualOnce':v={cached:true,id:'private',at:Date.now()};break;
     case 'upload':v=window.failure?{error:window.failure}:{cached:true,id:'new',at:Date.now()};break;
    }
    if(r.op==='upload'&&window.hold)window.confirmItem=()=>{delete window.confirmItem;window.hold=false;waReply(id,JSON.stringify(v))};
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
  // A tap authorizes one exact destination and operation, before any staging.
  // Retrying after a cancellation must use a fresh transfer ID.
  const checkTaps=async()=>{
   const log=await p.evaluate(()=>requests.filter(r=>r.op==='beginUpload'||r.op.startsWith('upload'))
    .map(({op,jid,kind,transfer})=>({op,jid,kind,transfer})));
   const grants=new Map(),finished=new Set();
   for(const r of log){
    if(r.op==='beginUpload'){
     assert.match(r.transfer,/^[0-9a-f-]{36}$/i);
     assert(!grants.has(r.transfer),'Duplicate transfer grant');
     grants.set(r.transfer,r);continue
    }
    if(r.op==='uploadCancel')continue;
    const grant=grants.get(r.transfer);
    assert(grant,'Staging started before explicit send');
    assert.equal(grant.jid,r.jid);
    assert(!finished.has(r.transfer),'Reused a completed transfer');
    if(r.op==='uploadPart'||r.op==='uploadVisualPart'){
     assert.equal(grant.kind,r.op==='uploadPart'?'upload':'uploadVisualOnce');
    }else{
     assert.equal(grant.kind,r.op);
     finished.add(r.transfer)
    }
   }
   assert.equal(finished.size,grants.size)
  };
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
  const uploading=p.locator('#history [data-outgoing-media][data-outgoing-state=pending]');
  const hold=()=>p.evaluate(()=>{window.hold=true});
  const approve=async()=>{
   await p.waitForFunction(()=>!!window.confirmItem);
   assert.equal(await uploading.count(),1);
   assert(await uploading.locator('.stamp [data-outgoing-state=pending]').isVisible());
   assert(await uploading.evaluate(row=>{
    const clock=row.querySelector('.stamp').getBoundingClientRect(),history=row.parentElement.getBoundingClientRect();
    return clock.top>=history.top&&clock.bottom<=history.bottom&&row.inert&&!row.dataset.waId
   }));
   assert(await tray.locator('.waSending').isVisible());
   assert.equal(await tray.locator('.selPane').evaluate(pane=>getComputedStyle(pane).opacity),'0');
   await p.evaluate(()=>window.confirmItem())
  };
  await p.locator('#chatRows .contact').first().click();
  await p.locator('#record').waitFor();
  await checkScreenshots(p,tray,close);
  await p.evaluate(()=>{waChat.createPoll=t=>{window.pollFor=t.jid}});
  await p.locator('#photo').click();
  assert.equal(await tray.locator('[data-attach]').count(),9);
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
  await tray.locator('.meTools button').nth(2).click();
  await tray.locator('.meText').fill('Yo yo');
  await tray.locator('.meText').press('Enter');
  const art=tray.locator('.meOverlay');
  assert(await art.evaluate(c=>c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data[3]>0));
  if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'edit.png')});
  assert.equal((await events('beginUpload')).length,0,'Picking or editing a file must not authorize delivery');
  await p.evaluate(()=>window.failure='cancelled');await send.click();
  await tray.locator('.waFileStatus').filter({hasText:'בוטלה'}).waitFor();
  assert.equal(await p.locator('#draft').inputValue(),'שלום');
  assert.equal((await events('uploadCancel')).length,1);
  await p.evaluate(()=>window.failure='');await send.click();await tray.waitFor({state:'hidden'});
  const photo=(await events('upload')).at(-1);
  assert(!photo.localAlbum,'A single attachment has no album');
  assert.equal(photo.id,'hello');assert.equal(photo.text,'תמונה');assert.equal(photo.mime,'image/jpeg');
  assert.ok(photo.thumbnail&&photo.width&&photo.height);assert.equal(photo.jid,'test@example');
  assert.equal(await p.locator('#draft').inputValue(),'');
  await choose({name:'test.txt',mimeType:'text/plain',buffer:Buffer.alloc(131073,65)},'doc');
  await hold();await send.click();
  await uploading.locator('.waSendingFile').filter({hasText:'test.txt'}).waitFor();
  const docRow=await uploading.elementHandle();
  await approve();await tray.waitFor({state:'hidden'});
  assert(await docRow.evaluate(row=>row.isConnected&&row.dataset.outgoingState==='sent'&&!!row.querySelector('.stamp [data-outgoing-state=sent]')));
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
  await choose({name:'edit.mp4',mimeType:'video/mp4',buffer:film});
  await send.waitFor();
  await tray.locator('.meReview').waitFor();
  const editedCount=await tray.locator('.meTimeline').count();
  if(editedCount){
   await tray.locator('.meTrack input').last().evaluate(el=>{el.value=.65;el.dispatchEvent(new Event('input'))});
   await tray.locator('.meTools button').nth(1).click();
   await tray.locator('.meBar button').first().click();
   if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'video-edit.png')});
   await send.click();await tray.waitFor({state:'hidden',timeout:12000});
   const edited=(await events('upload')).at(-1);
   assert.equal(edited.seconds,1);assert.equal(edited.mime,'video/mp4');
   assert(edited.size>1000&&edited.thumbnail!==video.thumbnail)
  }else await close.click();
  const wav=Buffer.alloc(32044);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
  wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);
  wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(32000,40);
  await p.locator('#draft').fill('טיוטה');
  await choose({name:'sample.wav',mimeType:'audio/wav',buffer:wav},'audio');
  await tray.locator('.waPlayer .waDownload').waitFor();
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
  const beforeVoice=(await events('beginUpload')).length;
  await p.locator('#hearOnce').click();
  assert.equal((await events('beginUpload')).length,beforeVoice);
  await p.evaluate(()=>window.failure='uncertain');await hold();
  await p.locator('#sendNote').tap();
  await uploading.locator('.waSendingFile .previewVoice').waitFor();
  if(process.env.SHOTS){await p.waitForTimeout(300);await p.screenshot({path:path.join(process.env.SHOTS,'upload-voice.png')})}
  assert.equal(await uploading.locator('audio,.waSendingVoice').count(),0);
  await approve();await uploading.waitFor({state:'detached'});
  await send.waitFor({state:'hidden'});
  assert.equal(await uploading.count(),0);
  assert.equal((await events('beginUpload')).length,beforeVoice+1);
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
  assert.equal((await events('send')).length,0);assert.equal((await events('upload')).length,6+editedCount);
  // Multi-select is an ordered local review, never an implied send-all.
  const image={name:'beach.jpg',mimeType:'image/jpeg',buffer:fs.readFileSync(path.join(root,'src/chat/photos/sun.jpg'))};
  const clip={name:'sample.mp4',mimeType:'video/mp4',buffer:film};
  const frames=tray.locator('.waFrame'),caption=tray.locator('textarea');
  const state=async i=>frames.nth(i).getAttribute('data-state');
  const selected=i=>tray.locator('.waFrame[aria-pressed=true]').evaluate((e,i)=>e===e.parentNode.children[i],i);
  const changeResult=result=>p.evaluate(r=>{window.failure=r},result);
  const waitReady=()=>tray.locator('.selPrimary:enabled').waitFor();
  const waitCount=async n=>assert.equal((await events('upload')).length,6+editedCount+n);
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
  await uploading.locator('img.waSendingThumb').waitFor();
  assert.equal(await uploading.locator('.caption').textContent(),'My first');
  await approve();
  await tray.locator('.waFrame[data-state=cancelled]').waitFor();
  assert.equal(await uploading.count(),0);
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
  assert.deepEqual((await events('upload')).slice(6+editedCount).map(x=>[x.mime,x.text]),[
   ['image/jpeg','My first'],['image/jpeg','My first'],['video/mp4','סרטון'],['image/jpeg','Last']
  ]);
  const [cancelled,first,uncertain,after]=(await events('upload')).slice(6+editedCount).map(x=>x.localAlbum);
  assert.match(first.id,/^[a-f0-9-]{36}$/);
  assert.equal(first.index,0);assert.equal(uncertain.index,1);assert.equal(after.index,2);
  assert.equal(first.id,uncertain.id);
  assert.notEqual(after.id,uncertain.id,'An uncertain send breaks the local album');
  await close.click();await tray.waitFor({state:'hidden'});
  await p.locator('#draft').fill('Retain if first is removed');
  await choose([{name:'empty.jpg',mimeType:'image/jpeg',buffer:Buffer.alloc(0)},image]);
  await tray.locator('.waFrame[data-state=failed]').waitFor();
  await tray.locator('.waDrop').click();await waitReady();
  assert.equal(await frames.count(),1);assert.equal(await caption.inputValue(),'');
  await send.click();await tray.waitFor({state:'hidden'});await waitCount(5);
  assert.equal(await p.locator('#draft').inputValue(),'Retain if first is removed');
  assert(!(await events('upload')).at(-1).localAlbum);
  await choose([image,clip]);await waitReady();
  await frames.nth(1).click();await waitReady();await send.click();
  await tray.locator('.waFrame[data-state=sent]').waitFor();await waitReady();
  await send.click();await tray.waitFor({state:'hidden'});await waitCount(7);
  const [secondVideo,secondPhoto]=(await events('upload')).slice(-2).map(x=>x.localAlbum);
  assert.equal(secondVideo.id,secondPhoto.id);
  assert.deepEqual([secondVideo.index,secondPhoto.index],[1,0]);
  assert(![cancelled,first,after].some(a=>a.id===secondPhoto.id),'Review selections must be independent');
  assert((await events('uploadPart')).every(part=>!part.localAlbum),'Grouping applies only to confirmed uploads');
  assert.equal((await events('send')).length,0);
  await require('./test-media-quality.cjs')({p,tray,choose,send,events});
  // During transfer, only the waveform should shrink to fit a narrow screen.
  await p.locator('#draft').fill('');
  await p.locator('#record').tap();await p.locator('#sendNote:enabled').waitFor();
  await p.evaluate(()=>{window.jump+=3700000;window.ticks=0});
  await p.waitForFunction(()=>window.ticks>=2);
  await hold();await p.locator('#sendNote').tap();
  const duration=uploading.locator('.waSendingVoice bdi');
  await duration.waitFor();assert.match(await duration.textContent(),/^1:\d\d:\d\d$/);
  const originalDir=await p.locator('#stage').getAttribute('dir');
  for(const width of [320,375,390]){
   await p.setViewportSize({width,height:900});
   await p.evaluate(w=>deviceInsets(w,900,32,24,0),width);
   for(const dir of ['ltr','rtl']){
    assert(await duration.evaluate((time,dir)=>{
     document.querySelector('#stage').dir=dir;
     const row=time.parentElement,range=document.createRange();
     range.selectNodeContents(time);
     return range.getClientRects().length===1&&row.scrollWidth<=row.clientWidth&&row.querySelector(':scope>svg').clientWidth>0
    },dir),`Voice duration wrapped or overflowed at ${width} in ${dir}`)
   }
  }
  await p.evaluate(dir=>{document.querySelector('#stage').dir=dir},originalDir);
  await approve();await tray.waitFor({state:'hidden'});
  await checkTaps();
  // Native gallery handoff may return no file when an asset was deleted
  // or its permission was withdrawn. Keep the review attached to its item.
  await p.evaluate(()=>sessionStorage.nativeGallery='1');
  await p.reload();await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.locator('#chatRows .contact').first().click();
  await p.locator('#photo').tap();await tray.locator('[data-attach=gallery]').tap();
  await tray.locator('.gaTile').tap();
  const nativeCaption=tray.locator('.gaCaption'),once=tray.locator('.gaSingle');
  await nativeCaption.fill('Only this photo');await once.tap();
  const pick=async files=>{
   const [chooser]=await Promise.all([p.waitForEvent('filechooser'),tray.locator('.gaReview').tap()]);
   await chooser.setFiles(files)
  };
  for(const files of [[],[{...image,buffer:Buffer.alloc(0)}],[image,clip],[clip]]){
   await pick(files);await nativeCaption.waitFor();
   assert.equal(await nativeCaption.inputValue(),'Only this photo');
   assert.equal(await once.getAttribute('aria-pressed'),'true');
   assert(!await p.evaluate(()=>requests.some(r=>r.op==='beginUpload'||r.op.startsWith('upload'))))
  }
  await pick(image);await waitReady();
  assert.equal(await tray.locator('.waVisualOnce').getAttribute('aria-pressed'),'true');
  await send.tap();await tray.waitFor({state:'hidden'});
  assert.equal((await events('uploadVisualOnce')).at(-1).text,'Only this photo');
  // A two-item review reduced to one is eligible for view once, even if
  // the removed file was unavailable. Its caption stays with that file.
  await p.locator('#draft').fill('First photo only');
  await p.locator('#photo').tap();await tray.locator('[data-attach=gallery]').tap();
  const [chooser]=await Promise.all([p.waitForEvent('filechooser'),tray.locator('.gaBrowseFiles').tap()]);
  await chooser.setFiles([{...image,buffer:Buffer.alloc(0)},image]);
  await tray.locator('.waFrame[data-state=failed]').waitFor();
  await tray.locator('.waDrop').tap();await waitReady();
  assert.equal(await caption.inputValue(),'');
  await tray.locator('.waVisualOnce').tap();await send.tap();await tray.waitFor({state:'hidden'});
  const privatePhotos=await events('uploadVisualOnce');
  assert.equal(privatePhotos.length,2);
  await checkTaps();
  assert(privatePhotos.every(item=>item.flag&&!item.thumbnail&&!item.localAlbum));
  assert.equal(privatePhotos.at(-1).text,'');
  assert.equal(await p.locator('#draft').inputValue(),'First photo only');
  assert.equal((await events('upload')).length,0);
  assert.equal((await events('uploadPart')).length,0);
  // A route change during the first local staging ACK must stop subsequent
  // chunks, even if the old route is eventually selected again.
  await p.evaluate(()=>{
   const request=GenieWhatsApp.request;
   GenieWhatsApp.request=(id,raw)=>{
    if(JSON.parse(raw).op==='uploadPart')chatFeeds.attachmentRoute=()=>null;
    request(id,raw)
   }
  });
  await choose({name:'test.txt',mimeType:'text/plain',buffer:Buffer.alloc(131073,65)},'doc');
  await send.tap();await tray.waitFor({state:'hidden'});
  assert.equal((await events('uploadPart')).length,1);
  assert.equal((await events('uploadCancel')).length,1);
  assert.equal((await events('upload')).length,0);
  assert.equal(await p.locator('#draft').inputValue(),'First photo only');
  assert.deepEqual(errors,[]);
  console.log('Confirmed per-item gallery review, attachment previews, quote, chunks, cancel/retry, video, microphone simulation, listen once and uncertain result handling.')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
